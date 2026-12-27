//! Native pseudo-terminals. Each session gets a dedicated blocking reader thread
//! plus a flusher thread that batches output (16ms / 16KB) before crossing IPC,
//! so `while True: print(x)` cannot flood the WebView.

use std::io::{Read, Write};
use std::path::Path;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::State;

use crate::error::{LazyError, LazyResult};
use crate::state::{lock, AppState};

const FLUSH_INTERVAL: Duration = Duration::from_millis(16);
const FLUSH_BYTES: usize = 16 * 1024;

pub struct PtySession {
    writer: Box<dyn Write + Send>,
    master: Box<dyn MasterPty + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PtyOutput {
    session_id: String,
    data: String,
    eof: bool,
    exit_code: Option<u32>,
}

#[derive(Serialize)]
pub struct Ack {
    ok: bool,
}

#[derive(Serialize)]
pub struct Killed {
    killed: bool,
}

fn pty_err(e: impl std::fmt::Display) -> LazyError {
    LazyError::Pty(e.to_string())
}

fn validate_session_id(id: &str) -> LazyResult<()> {
    let valid =
        !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if valid {
        Ok(())
    } else {
        Err(LazyError::InvalidInput("sessionId tidak valid.".into()))
    }
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { rows: rows.clamp(2, 500), cols: cols.clamp(2, 1000), pixel_width: 0, pixel_height: 0 }
}

fn shell_command() -> CommandBuilder {
    #[cfg(windows)]
    {
        let mut cmd = CommandBuilder::new("powershell.exe");
        cmd.arg("-NoLogo");
        cmd
    }
    #[cfg(not(windows))]
    {
        if cfg!(target_os = "android") {
            // Android has no login shells or $SHELL; the system mksh is always present.
            return CommandBuilder::new("/system/bin/sh");
        }
        let fallback = if cfg!(target_os = "macos") {
            "/bin/zsh"
        } else if Path::new("/bin/bash").is_file() {
            "/bin/bash"
        } else {
            "/bin/sh"
        };
        let shell = std::env::var("SHELL").ok().filter(|s| Path::new(s).is_file()).unwrap_or_else(|| fallback.into());
        let mut cmd = CommandBuilder::new(shell);
        // Login shell: GUI apps on macOS get a bare PATH; -l runs path_helper/.zprofile.
        cmd.arg("-l");
        cmd
    }
}

/// Byte length of the longest prefix that does not end inside a UTF-8 sequence,
/// so a multi-byte character split across two reads is never mangled.
fn utf8_boundary(bytes: &[u8]) -> usize {
    let n = bytes.len();
    for back in 1..=n.min(3) {
        let b = bytes[n - back];
        if b & 0xC0 != 0x80 {
            let need = match b {
                0xF0.. => 4,
                0xE0.. => 3,
                0xC0.. => 2,
                _ => 1,
            };
            return if need > back { n - back } else { n };
        }
    }
    n
}

pub(crate) fn take_text(pending: &mut Vec<u8>, all: bool) -> String {
    let cut = if all { pending.len() } else { utf8_boundary(pending) };
    let text = String::from_utf8_lossy(&pending[..cut]).into_owned();
    pending.drain(..cut);
    text
}

#[tauri::command]
pub async fn pty_spawn(
    state: State<'_, AppState>,
    session_id: String,
    cwd: Option<String>,
    cols: u16,
    rows: u16,
    on_output: Channel<PtyOutput>,
) -> LazyResult<Ack> {
    validate_session_id(&session_id)?;
    if lock(&state.ptys).contains_key(&session_id) {
        return Err(LazyError::AlreadyExists(session_id));
    }

    let pair = native_pty_system().openpty(size(cols, rows)).map_err(pty_err)?;
    let mut cmd = shell_command();
    match cwd.as_deref().map(Path::new).filter(|p| p.is_dir()) {
        Some(dir) => cmd.cwd(dir),
        None => {
            if let Some(home) = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }) {
                cmd.cwd(home);
            }
        }
    }
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    cmd.env("PYTHONUNBUFFERED", "1");
    // Finder-launched apps have no LANG; without it zsh/python fall back to ASCII.
    if cfg!(target_os = "macos") && std::env::var_os("LANG").is_none() {
        cmd.env("LANG", "en_US.UTF-8");
    }

    let mut child = pair.slave.spawn_command(cmd).map_err(pty_err)?;
    // Drop our slave handle so the reader sees EOF once the shell exits.
    drop(pair.slave);
    let killer = child.clone_killer();
    let mut reader = pair.master.try_clone_reader().map_err(pty_err)?;
    let writer = pair.master.take_writer().map_err(pty_err)?;

    let (tx, rx) = mpsc::channel::<Vec<u8>>();
    std::thread::Builder::new()
        .name(format!("pty-read-{session_id}"))
        .spawn(move || {
            let mut buf = [0u8; 8192];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        if tx.send(buf[..n].to_vec()).is_err() {
                            break;
                        }
                    }
                }
            }
        })
        .map_err(pty_err)?;

    let sid = session_id.clone();
    std::thread::Builder::new()
        .name(format!("pty-flush-{session_id}"))
        .spawn(move || {
            let send = |data: String, eof: bool, exit_code: Option<u32>| {
                if let Err(e) = on_output.send(PtyOutput { session_id: sid.clone(), data, eof, exit_code }) {
                    eprintln!("[pty] channel send failed for {sid}: {e}");
                }
            };
            let mut pending: Vec<u8> = Vec::with_capacity(FLUSH_BYTES);
            let mut deadline: Option<Instant> = None;
            loop {
                let msg = match deadline {
                    Some(d) => rx.recv_timeout(d.saturating_duration_since(Instant::now())),
                    None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
                };
                match msg {
                    Ok(chunk) => {
                        pending.extend_from_slice(&chunk);
                        deadline.get_or_insert_with(|| Instant::now() + FLUSH_INTERVAL);
                        if pending.len() >= FLUSH_BYTES {
                            send(take_text(&mut pending, false), false, None);
                            deadline = None;
                        }
                    }
                    Err(RecvTimeoutError::Timeout) => {
                        let text = take_text(&mut pending, false);
                        if !text.is_empty() {
                            send(text, false, None);
                        }
                        deadline = None;
                    }
                    Err(RecvTimeoutError::Disconnected) => break,
                }
            }
            let exit_code = child.wait().ok().map(|s| s.exit_code());
            send(take_text(&mut pending, true), true, exit_code);
        })
        .map_err(pty_err)?;

    lock(&state.ptys).insert(session_id, PtySession { writer, master: pair.master, killer });
    Ok(Ack { ok: true })
}

#[tauri::command]
pub async fn pty_write(state: State<'_, AppState>, session_id: String, data: String) -> LazyResult<Ack> {
    // shortcut: the write happens under the sessions lock; pasting >4KB into a program
    // that never reads stdin can block other PTY commands. Upgrade to a per-session
    // writer thread if that shows up in practice.
    let mut ptys = lock(&state.ptys);
    let session = ptys.get_mut(&session_id).ok_or_else(|| LazyError::NotFound(session_id.clone()))?;
    session.writer.write_all(data.as_bytes()).map_err(pty_err)?;
    session.writer.flush().map_err(pty_err)?;
    Ok(Ack { ok: true })
}

#[tauri::command]
pub async fn pty_resize(state: State<'_, AppState>, session_id: String, cols: u16, rows: u16) -> LazyResult<Ack> {
    let ptys = lock(&state.ptys);
    let session = ptys.get(&session_id).ok_or_else(|| LazyError::NotFound(session_id.clone()))?;
    session.master.resize(size(cols, rows)).map_err(pty_err)?;
    Ok(Ack { ok: true })
}

#[tauri::command]
pub async fn pty_kill(state: State<'_, AppState>, session_id: String) -> LazyResult<Killed> {
    let mut session = lock(&state.ptys).remove(&session_id).ok_or_else(|| LazyError::NotFound(session_id.clone()))?;
    // The shell may already be gone; dropping master/writer closes the PTY either way.
    if let Err(e) = session.killer.kill() {
        eprintln!("[pty] kill {session_id}: {e}");
    }
    Ok(Killed { killed: true })
}

/// Called on app exit so no orphan shells/programs survive the window.
pub fn kill_all(state: &AppState) {
    for (id, mut session) in lock(&state.ptys).drain() {
        if let Err(e) = session.killer.kill() {
            eprintln!("[pty] kill {id} on exit: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf8_boundary_keeps_split_sequences() {
        let text = "aé€😀".as_bytes(); // 1 + 2 + 3 + 4 bytes
        assert_eq!(utf8_boundary(text), text.len());
        assert_eq!(utf8_boundary(&text[..2]), 1); // é cut in half
        assert_eq!(utf8_boundary(&text[..5]), 3); // € missing a byte
        assert_eq!(utf8_boundary(&text[..9]), 6); // 😀 missing a byte
        assert_eq!(utf8_boundary(b""), 0);
    }

    #[test]
    fn take_text_carries_partial_bytes_to_next_flush() {
        let euro = "€".as_bytes();
        let mut pending = vec![b'x', euro[0], euro[1]];
        assert_eq!(take_text(&mut pending, false), "x");
        pending.push(euro[2]);
        assert_eq!(take_text(&mut pending, false), "€");
        assert!(pending.is_empty());
    }

    #[test]
    fn session_ids_are_restricted() {
        assert!(validate_session_id("term-1").is_ok());
        assert!(validate_session_id("").is_err());
        assert!(validate_session_id("../x").is_err());
    }
}
