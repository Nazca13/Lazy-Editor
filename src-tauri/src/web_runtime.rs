//! Runtimes that run inside the WebView, for Android (10+ forbids executing
//! downloaded binaries): Python is Pyodide (CPython on WebAssembly), downloaded
//! once into `runtimes/python/pyodide-<ver>` and served to a Web Worker through
//! the `lazyrt` URI scheme; JavaScript needs nothing. `input()` in the worker is a
//! synchronous XHR to `lazyrt://…/stdin/<run>` that waits for `webrun_stdin`.

use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, Runtime, State, UriSchemeContext, UriSchemeResponder};
use tokio::io::AsyncWriteExt;

use crate::error::{LazyError, LazyResult};
use crate::fs_ops::{atomic_write, path_str};
use crate::runtime_mgr::{
    emit, http_client, net, now_nanos, verify_sha256, InstalledMarker, Progress, MARKER_FILE, POLL, PROGRESS_INTERVAL,
    STALL_TIMEOUT,
};
use crate::state::{blocking, lock, AppState};

pub const SCHEME: &str = "lazyrt";
pub const PYODIDE_VERSION: &str = "314.0.8";
pub const PYTHON_VERSION: &str = "3.14";
const PYODIDE_CDN: &str = "https://cdn.jsdelivr.net/npm/pyodide@314.0.8/";

/// Pyodide core (npm `pyodide@314.0.8`), pinned by SHA-256 (name, sha256, bytes).
pub const PYODIDE_FILES: &[(&str, &str, u64)] = &[
    ("pyodide.mjs", "1bb8cc14f9405aaa7cd4e00c12edd0a8539de9cc026618d6ee5a9663f367dc70", 17_758),
    ("pyodide.asm.mjs", "22514b8be6980e28a02c8b1d6387ce8dfe666fc4edf8d547cff5dce29ff4d972", 1_250_259),
    ("pyodide.asm.wasm", "e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329", 9_597_892),
    ("python_stdlib.zip", "2bd3394a145bfbbe5bbc9d9d6ab9136abbb986c6fef6c142b3a2962227aa5c28", 2_545_550),
    ("pyodide-lock.json", "5dc2fc119108bc148c7457dc86e7675b5c87e1cafd420b9c34c1eaef7b36c010", 119_077),
];

/// In-app runtimes replace the native ones on Android. `LAZYEDITOR_WEB_RUNTIMES=1`
/// turns them on elsewhere, for development.
pub fn enabled() -> bool {
    cfg!(target_os = "android") || std::env::var_os("LAZYEDITOR_WEB_RUNTIMES").is_some_and(|v| v == "1")
}

pub fn total_bytes() -> u64 {
    PYODIDE_FILES.iter().map(|f| f.2).sum()
}

fn pyodide_dir(runtimes_dir: &Path) -> PathBuf {
    runtimes_dir.join("python").join(format!("pyodide-{PYODIDE_VERSION}"))
}

// ---------- Install ----------

struct Job {
    app: AppHandle,
    client: reqwest::Client,
    cancel: Arc<AtomicBool>,
    started: Instant,
    done: u64,
    last_emit: Option<Instant>,
}

impl Job {
    fn report(&mut self, phase: &'static str, message: String, force: bool) {
        if force || self.last_emit.is_none_or(|t| t.elapsed() >= PROGRESS_INTERVAL) {
            let speed = (self.done as f64 / self.started.elapsed().as_secs_f64().max(0.001)) as u64;
            emit(&self.app, Progress::new("python", phase, self.done, total_bytes(), speed, message));
            self.last_emit = Some(Instant::now());
        }
    }
}

async fn fetch_file(job: &mut Job, name: &str, size: u64, dest: &Path) -> LazyResult<()> {
    let resp = job.client.get(format!("{PYODIDE_CDN}{name}")).send().await.map_err(net)?;
    if !resp.status().is_success() {
        return Err(LazyError::Network(format!("{name}: HTTP {}", resp.status())));
    }
    let limit = size + size / 10;
    let mut file = tokio::fs::File::create(dest).await?;
    let mut stream = resp.bytes_stream();
    let (mut got, mut idle) = (0u64, Duration::ZERO);
    let label = format!("Mengunduh Python {PYTHON_VERSION} (WebAssembly)...");
    loop {
        if job.cancel.load(Ordering::Relaxed) {
            return Err(LazyError::DownloadCancelled);
        }
        let next = match tokio::time::timeout(POLL, stream.next()).await {
            Err(_) => {
                idle += POLL;
                if idle >= STALL_TIMEOUT {
                    return Err(LazyError::Network("Koneksi terhenti terlalu lama.".into()));
                }
                continue;
            }
            Ok(next) => next,
        };
        idle = Duration::ZERO;
        let Some(chunk) = next else { break };
        let chunk = chunk.map_err(net)?;
        got += chunk.len() as u64;
        if got > limit {
            return Err(LazyError::Network(format!("{name} lebih besar dari yang tercatat.")));
        }
        file.write_all(&chunk).await?;
        job.done += chunk.len() as u64;
        job.report("downloading", label.clone(), false);
    }
    file.flush().await?;
    file.sync_all().await?;
    Ok(())
}

async fn run_install(job: &mut Job, runtimes_dir: &Path) -> LazyResult<InstalledMarker> {
    let parent = runtimes_dir.join("python");
    let staging = parent.join(format!(".staging-{}", now_nanos()));
    tokio::fs::create_dir_all(&staging).await?;
    let result = async {
        job.report("connecting", "Menghubungkan ke server Pyodide...".into(), true);
        for &(name, _, size) in PYODIDE_FILES {
            fetch_file(job, name, size, &staging.join(name)).await?;
        }
        job.report("verifying", "Memverifikasi SHA-256...".into(), true);
        let (dir, final_dir) = (staging.clone(), pyodide_dir(runtimes_dir));
        blocking(move || {
            for &(name, sha, _) in PYODIDE_FILES {
                verify_sha256(&dir.join(name), sha)?;
            }
            if final_dir.exists() {
                fs::remove_dir_all(&final_dir)?;
            }
            fs::rename(&dir, &final_dir)?;
            let marker = InstalledMarker {
                id: "python".into(),
                version: format!("{PYTHON_VERSION} (Pyodide {PYODIDE_VERSION})"),
                variant: "wasm".into(),
                sha256: PYODIDE_FILES[2].1.into(),
                installed_at: now_nanos() as u64 / 1_000_000_000,
                binary_path: path_str(&final_dir.join("pyodide.asm.wasm")),
                compiler_path: None,
            };
            let json = serde_json::to_vec_pretty(&marker).map_err(|e| LazyError::Io(e.to_string()))?;
            atomic_write(&final_dir.join(MARKER_FILE), &json)?;
            Ok(marker)
        })
        .await
    }
    .await;
    if staging.exists() {
        if let Err(e) = tokio::fs::remove_dir_all(&staging).await {
            eprintln!("[web-runtime] could not delete {}: {e}", staging.display());
        }
    }
    result
}

/// `runtime_install("python")` on Android: same progress events as native installs.
pub fn start_install(app: AppHandle, state: &AppState) -> LazyResult<()> {
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut installs = lock(&state.installs);
        if installs.contains_key("python") {
            return Err(LazyError::InvalidInput("Python sedang dipasang.".into()));
        }
        installs.insert("python".into(), cancel.clone());
    }
    let runtimes_dir = state.runtimes_dir();
    tauri::async_runtime::spawn(async move {
        let result = match http_client() {
            Ok(client) => {
                let mut job =
                    Job { app: app.clone(), client, cancel, started: Instant::now(), done: 0, last_emit: None };
                run_install(&mut job, &runtimes_dir).await
            }
            Err(e) => Err(e),
        };
        lock(&app.state::<AppState>().installs).remove("python");
        let total = total_bytes();
        let p = match result {
            Ok(_) => Progress::new(
                "python",
                "completed",
                total,
                total,
                0,
                format!("Python {PYTHON_VERSION} siap dipakai di HP ini."),
            ),
            Err(LazyError::DownloadCancelled) => {
                Progress::new("python", "cancelled", 0, total, 0, "Instalasi dibatalkan.".into())
            }
            Err(e) => Progress::new("python", "error", 0, total, 0, e.to_string()).with_error(e.code()),
        };
        emit(&app, p);
    });
    Ok(())
}

// ---------- lazyrt:// scheme ----------

/// Pending `input()` of one run: the waiting XHR (with a generation number) and/or
/// lines typed ahead of it.
#[derive(Default)]
pub struct StdinSlot {
    waiting: Option<(u64, UriSchemeResponder)>,
    queued: VecDeque<Option<String>>,
    generation: u64,
}

/// wry on Android drops a custom-protocol response after 30 s, so an unanswered
/// read is released with 202 ("ask again") before that and the worker re-polls.
const STDIN_POLL: Duration = Duration::from_secs(20);

pub type StdinMap = Mutex<HashMap<String, StdinSlot>>;

fn valid_run_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn reply(status: StatusCode, mime: &str, body: Vec<u8>) -> Response<Vec<u8>> {
    let mut builder = Response::builder()
        .status(status)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "no-store");
    if !mime.is_empty() {
        builder = builder.header(header::CONTENT_TYPE, mime);
    }
    builder.body(body).unwrap_or_else(|_| Response::new(Vec::new()))
}

fn line_reply(line: Option<String>) -> Response<Vec<u8>> {
    match line {
        Some(text) => reply(StatusCode::OK, "text/plain; charset=utf-8", text.into_bytes()),
        None => reply(StatusCode::NO_CONTENT, "", Vec::new()),
    }
}

fn mime_for(name: &str) -> &'static str {
    match name.rsplit('.').next() {
        Some("mjs" | "js") => "text/javascript",
        Some("wasm") => "application/wasm",
        Some("json") => "application/json",
        Some("zip") => "application/zip",
        _ => "application/octet-stream",
    }
}

/// `GET /python/<file>` (only the pinned Pyodide files) and `GET /stdin/<run>`.
pub fn protocol<R: Runtime>(ctx: UriSchemeContext<'_, R>, request: Request<Vec<u8>>, responder: UriSchemeResponder) {
    let app = ctx.app_handle().clone();
    let path = request.uri().path().trim_start_matches('/').to_string();
    let state = app.state::<AppState>();
    if let Some(run) = path.strip_prefix("stdin/") {
        if !valid_run_id(run) {
            return responder.respond(reply(StatusCode::BAD_REQUEST, "", Vec::new()));
        }
        let mut map = lock(&state.stdin);
        let slot = map.entry(run.to_string()).or_default();
        if let Some(line) = slot.queued.pop_front() {
            return responder.respond(line_reply(line));
        }
        slot.generation += 1;
        let generation = slot.generation;
        // A newer read replaces a stale one (that XHR was abandoned).
        if let Some((_, old)) = slot.waiting.replace((generation, responder)) {
            old.respond(reply(StatusCode::ACCEPTED, "", Vec::new()));
        }
        drop(map);
        let (app, run) = (app.clone(), run.to_string());
        std::thread::spawn(move || {
            std::thread::sleep(STDIN_POLL);
            let state = app.state::<AppState>();
            let mut map = lock(&state.stdin);
            let Some(slot) = map.get_mut(&run) else { return };
            if slot.waiting.as_ref().is_some_and(|(g, _)| *g == generation) {
                if let Some((_, responder)) = slot.waiting.take() {
                    responder.respond(reply(StatusCode::ACCEPTED, "", Vec::new()));
                }
            }
        });
        return;
    }
    let Some(name) = path.strip_prefix("python/") else {
        return responder.respond(reply(StatusCode::NOT_FOUND, "", Vec::new()));
    };
    let Some(&(name, _, _)) = PYODIDE_FILES.iter().find(|f| f.0 == name) else {
        return responder.respond(reply(StatusCode::NOT_FOUND, "", Vec::new()));
    };
    let file = pyodide_dir(&state.runtimes_dir()).join(name);
    std::thread::spawn(move || {
        let response = match fs::read(&file) {
            Ok(bytes) => reply(StatusCode::OK, mime_for(name), bytes),
            Err(e) => {
                eprintln!("[web-runtime] {}: {e}", file.display());
                reply(StatusCode::NOT_FOUND, "", Vec::new())
            }
        };
        responder.respond(response);
    });
}

/// A line for the run's pending `input()` (`None` = EOF, e.g. Ctrl+D).
#[tauri::command]
pub async fn webrun_stdin(state: State<'_, AppState>, run_id: String, line: Option<String>) -> LazyResult<()> {
    if !valid_run_id(&run_id) {
        return Err(LazyError::InvalidInput("Run id tidak valid.".into()));
    }
    let mut map = lock(&state.stdin);
    let slot = map.entry(run_id).or_default();
    match slot.waiting.take() {
        Some((_, responder)) => responder.respond(line_reply(line)),
        None => slot.queued.push_back(line),
    }
    Ok(())
}

/// Run finished or stopped: release a blocked `input()` and forget the slot.
#[tauri::command]
pub async fn webrun_end(state: State<'_, AppState>, run_id: String) -> LazyResult<()> {
    if let Some(slot) = lock(&state.stdin).remove(&run_id) {
        if let Some((_, responder)) = slot.waiting {
            responder.respond(line_reply(None));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pinned_files_are_well_formed() {
        assert_eq!(PYODIDE_FILES.len(), 5);
        for (name, sha, size) in PYODIDE_FILES {
            assert_eq!(sha.len(), 64, "{name}");
            assert!(sha.bytes().all(|b| b.is_ascii_hexdigit()), "{name}");
            assert!(*size > 0 && !name.contains('/'), "{name}");
        }
        assert!(PYODIDE_CDN.contains(PYODIDE_VERSION));
        assert_eq!(mime_for("pyodide.asm.wasm"), "application/wasm");
        assert_eq!(mime_for("pyodide.mjs"), "text/javascript");
    }

    #[test]
    fn run_ids_are_restricted() {
        assert!(valid_run_id("run-1a2b"));
        assert!(!valid_run_id(""));
        assert!(!valid_run_id("../x"));
        assert!(!valid_run_id(&"a".repeat(65)));
    }
}
