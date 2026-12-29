//! Java on Android. ECJ + D8 ship in the APK (assets/java, copied to
//! `runtimes/java-android` by MainActivity; see `android-java/README.md`) and run
//! under ART's `dalvikvm` as child processes: compile, dex, then the program.
//! Output streams to the Run panel through a Channel, `java_stdin` feeds System.in,
//! Stop kills the child (so infinite loops and System.exit never touch the app).

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

use crate::error::{LazyError, LazyResult};
use crate::fs_ops::path_str;
use crate::pty::take_text;
use crate::runner::{java_compile_target, java_main_class, java_package, java_source_root};
use crate::state::{lock, AppState};

/// ART's launcher: inside the ART APEX since Android 11, the runtime APEX on 10,
/// `/system/bin` before that.
const DALVIKVM_CANDIDATES: &[&str] =
    &["/apex/com.android.art/bin/dalvikvm", "/apex/com.android.runtime/bin/dalvikvm", "/system/bin/dalvikvm"];

fn dalvikvm() -> LazyResult<&'static str> {
    DALVIKVM_CANDIDATES
        .iter()
        .copied()
        .find(|p| Path::new(p).exists())
        .ok_or_else(|| LazyError::NotFound("dalvikvm (mesin Java Android) tidak ditemukan di HP ini.".into()))
}
const HEAP: &str = "-Xmx256m";
/// Java language level ECJ 3.38 compiles (D8 desugars it for ART).
const JAVA_LEVEL: &str = "-21";

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum JavaEvent {
    Status {
        text: String,
    },
    Started,
    Stdout {
        text: String,
    },
    Stderr {
        text: String,
    },
    /// `code: None` = stopped by the user.
    Exit {
        code: Option<i32>,
    },
}

/// The run in progress: its id, the child being waited on and its stdin.
#[derive(Default)]
pub struct JavaSlot {
    id: String,
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    stopped: Option<Arc<AtomicBool>>,
}

pub type JavaState = Mutex<JavaSlot>;

pub fn toolchain_dir(runtimes_dir: &Path) -> PathBuf {
    runtimes_dir.join("java-android")
}

/// Shipped and unpacked (MainActivity copies it on first launch of a version).
pub fn toolchain_ready(runtimes_dir: &Path) -> bool {
    let dir = toolchain_dir(runtimes_dir);
    ["VERSION", "ecj.dex.jar", "compat.dex.jar", "d8.dex.jar", "java-stubs.jar"].iter().all(|f| dir.join(f).is_file())
}

pub fn enabled() -> bool {
    cfg!(target_os = "android")
}

fn ecj_args(tc: &Path, source_root: &Path, classes: &Path, file: &Path) -> Vec<String> {
    let jar = |n: &str| path_str(&tc.join(n));
    vec![
        HEAP.into(),
        "-cp".into(),
        format!("{}:{}", jar("ecj.dex.jar"), jar("compat.dex.jar")),
        "org.eclipse.jdt.internal.compiler.batch.Main".into(),
        JAVA_LEVEL.into(),
        "-encoding".into(),
        "UTF-8".into(),
        "-nowarn".into(),
        "-proc:none".into(),
        // `path:line: error: message`, the javac format Problems understands.
        "-Xemacs".into(),
        "-cp".into(),
        jar("java-stubs.jar"),
        "-sourcepath".into(),
        path_str(source_root),
        "-d".into(),
        path_str(classes),
        path_str(file),
    ]
}

fn d8_args(tc: &Path, dex: &Path, class_files: &[PathBuf]) -> Vec<String> {
    let mut args = vec![
        HEAP.into(),
        "-cp".into(),
        path_str(&tc.join("d8.dex.jar")),
        "com.android.tools.r8.D8".into(),
        "--min-api".into(),
        "24".into(),
        "--lib".into(),
        path_str(&tc.join("java-stubs.jar")),
        "--output".into(),
        path_str(dex),
    ];
    args.extend(class_files.iter().map(|p| path_str(p)));
    args
}

fn class_files(dir: &Path) -> Vec<PathBuf> {
    walkdir::WalkDir::new(dir)
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_file() && e.path().extension().is_some_and(|x| x == "class"))
        .map(|e| e.into_path())
        .collect()
}

/// Where a child's output goes: straight to the Run panel, or held back (compiler steps).
#[derive(Clone)]
enum Sink {
    Live(Channel<JavaEvent>),
    Hold(Arc<Mutex<String>>),
}

impl Sink {
    /// `false` = the receiver is gone, stop reading.
    fn emit(&self, text: String, err: bool) -> bool {
        match self {
            Sink::Live(out) => {
                let ev = if err { JavaEvent::Stderr { text } } else { JavaEvent::Stdout { text } };
                out.send(ev).is_ok()
            }
            Sink::Hold(buf) => {
                lock(buf).push_str(&text);
                true
            }
        }
    }
}

/// Forward a child's pipe in UTF-8-safe chunks.
fn pump(mut pipe: impl Read + Send + 'static, sink: Sink, err: bool) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        let mut pending = Vec::new();
        loop {
            match pipe.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    pending.extend_from_slice(&buf[..n]);
                    let text = take_text(&mut pending, false);
                    if !text.is_empty() && !sink.emit(text, err) {
                        break;
                    }
                }
            }
        }
        let text = take_text(&mut pending, true);
        if !text.is_empty() {
            sink.emit(text, err);
        }
    })
}

/// ECJ and D8 run on ART and print internals on failure (`org.eclipse.jdt.internal…`,
/// `IllegalAccess…`, stack frames). Keep what helps a student: the `file:line: error` lines.
pub(crate) fn clean_compiler_output(raw: &str) -> String {
    let noise = |l: &str| {
        let t = l.trim_start();
        t.starts_with("at ")
            || t.starts_with("Caused by")
            || t.starts_with("... ")
            || t.contains("org.eclipse.jdt.internal")
            || t.contains("java.lang.reflect")
            || t.contains("IllegalAccess")
            || t.contains("dalvik.system")
    };
    let kept: Vec<&str> = raw.lines().filter(|l| !l.trim().is_empty() && !noise(l)).collect();
    if kept.is_empty() && !raw.trim().is_empty() {
        return "Kompilasi gagal. Periksa kode kamu (tanda kurung, titik koma, nama kelas).\n".into();
    }
    kept.join("\n") + if kept.is_empty() { "" } else { "\n" }
}

/// Spawn one step, stream its output, and wait (Stop kills it through the slot).
/// `None` = stopped.
/// What a step is: a compiler (output held, shown cleaned only on failure) or the
/// student's program (interactive, output live).
enum Mode<'a> {
    Compile(&'a Arc<Mutex<String>>),
    Program,
}

fn step(
    slot: &JavaState,
    stopped: &AtomicBool,
    args: &[String],
    cwd: &Path,
    out: &Channel<JavaEvent>,
    mode: Mode,
) -> LazyResult<Option<i32>> {
    let interactive = matches!(mode, Mode::Program);
    let sink = || match &mode {
        Mode::Compile(buf) => Sink::Hold((*buf).clone()),
        Mode::Program => Sink::Live(out.clone()),
    };
    let mut child = Command::new(dalvikvm()?)
        .args(args)
        .current_dir(cwd)
        .stdin(if interactive { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| LazyError::Io(format!("dalvikvm tidak bisa dijalankan: {e}")))?;
    let readers =
        [child.stdout.take().map(|p| pump(p, sink(), false)), child.stderr.take().map(|p| pump(p, sink(), true))];
    {
        let mut s = lock(slot);
        s.stdin = child.stdin.take();
        s.child = Some(child);
    }
    let status = loop {
        if stopped.load(Ordering::Relaxed) {
            break None;
        }
        let mut s = lock(slot);
        let Some(child) = s.child.as_mut() else { break None };
        match child.try_wait() {
            Ok(Some(status)) => {
                s.child = None;
                s.stdin = None;
                break Some(status.code().unwrap_or(1));
            }
            Ok(None) => {}
            Err(e) => return Err(LazyError::Io(e.to_string())),
        }
        drop(s);
        std::thread::sleep(Duration::from_millis(40));
    };
    for r in readers.into_iter().flatten() {
        let _ = r.join();
    }
    Ok(status)
}

fn run(
    slot: &JavaState,
    stopped: &AtomicBool,
    tc: &Path,
    work: &Path,
    file: &Path,
    out: &Channel<JavaEvent>,
) -> LazyResult<Option<i32>> {
    let src = std::fs::read_to_string(file)?;
    let package = java_package(&src);
    let stem = file.file_stem().and_then(|s| s.to_str()).unwrap_or("Main");
    let main = java_main_class(&src, stem);
    let main = package.as_ref().map_or_else(|| main.clone(), |p| format!("{p}.{main}"));
    let root = java_source_root(file, package.as_deref());
    let (classes, dex) = (work.join("classes"), work.join("dex"));
    std::fs::create_dir_all(&classes)?;
    std::fs::create_dir_all(&dex)?;
    let cwd = file.parent().unwrap_or(Path::new("/"));

    // ECJ also wants `public class X` in X.java; compile a correctly named copy when needed.
    let target = java_compile_target(&src, file, work)?;
    let _ = out.send(JavaEvent::Status { text: "Mengompilasi Java…".into() });
    let held = Arc::new(Mutex::new(String::new()));
    match step(slot, stopped, &ecj_args(tc, &root, &classes, &target), cwd, out, Mode::Compile(&held))? {
        Some(0) => {}
        other => {
            report_compiler_failure(out, &held);
            return Ok(other.map(|_| 1));
        }
    }
    let _ = out.send(JavaEvent::Status { text: "Menyiapkan untuk Android…".into() });
    let classes_found = class_files(&classes);
    if classes_found.is_empty() {
        let _ = out.send(JavaEvent::Stderr { text: "Tidak ada kelas yang dihasilkan.\n".into() });
        return Ok(Some(1));
    }
    lock(&held).clear();
    match step(slot, stopped, &d8_args(tc, &dex, &classes_found), cwd, out, Mode::Compile(&held))? {
        Some(0) => {}
        other => {
            report_compiler_failure(out, &held);
            return Ok(other.map(|_| 1));
        }
    }
    // Android 14 refuses to load writable dex files.
    let dex_file = dex.join("classes.dex");
    let mut perms = std::fs::metadata(&dex_file)?.permissions();
    perms.set_readonly(true);
    std::fs::set_permissions(&dex_file, perms)?;

    let _ = out.send(JavaEvent::Started);
    let args = vec![HEAP.into(), "-cp".into(), path_str(&dex_file), main];
    step(slot, stopped, &args, cwd, out, Mode::Program)
}

fn report_compiler_failure(out: &Channel<JavaEvent>, held: &Arc<Mutex<String>>) {
    let text = clean_compiler_output(&lock(held));
    if !text.is_empty() {
        let _ = out.send(JavaEvent::Stderr { text });
    }
}

/// Compile and run one .java file; events arrive on `on_event`, ending with `exit`.
#[tauri::command]
pub async fn java_run(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    on_event: Channel<JavaEvent>,
) -> LazyResult<String> {
    if !enabled() {
        return Err(LazyError::InvalidInput("Java di dalam app hanya untuk Android.".into()));
    }
    let file = state.scope().resolve_existing(Path::new(&path))?;
    let tc = toolchain_dir(&state.runtimes_dir());
    if !toolchain_ready(&state.runtimes_dir()) {
        return Err(LazyError::InvalidInput(
            "Java sedang disiapkan (pertama kali app dibuka); coba lagi beberapa detik lagi.".into(),
        ));
    }
    let id = format!("java-{}", crate::runtime_mgr::now_nanos());
    let stopped = Arc::new(AtomicBool::new(false));
    {
        let mut s = lock(&state.java);
        if s.child.is_some() {
            return Err(LazyError::InvalidInput("Program Java lain masih berjalan.".into()));
        }
        *s = JavaSlot { id: id.clone(), child: None, stdin: None, stopped: Some(stopped.clone()) };
    }
    let work = state.tmp_dir().join("java-run").join(&id);
    let run_id = id.clone();
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        let slot = &state.java;
        let code = match run(slot, &stopped, &tc, &work, &file, &on_event) {
            Ok(code) => code,
            Err(e) => {
                let _ = on_event.send(JavaEvent::Stderr { text: format!("{e}\n") });
                Some(1)
            }
        };
        let _ = std::fs::remove_dir_all(&work);
        {
            let mut s = lock(slot);
            if s.id == run_id {
                *s = JavaSlot::default();
            }
        }
        let _ = on_event.send(JavaEvent::Exit { code: if stopped.load(Ordering::Relaxed) { None } else { code } });
    });
    Ok(id)
}

/// A line for System.in (`None` closes stdin, i.e. EOF).
#[tauri::command]
pub async fn java_stdin(state: State<'_, AppState>, run_id: String, line: Option<String>) -> LazyResult<()> {
    let mut s = lock(&state.java);
    if s.id != run_id {
        return Err(LazyError::NotFound(run_id));
    }
    match line {
        Some(line) => {
            if let Some(stdin) = s.stdin.as_mut() {
                stdin.write_all(format!("{line}\n").as_bytes())?;
                stdin.flush()?;
            }
        }
        None => s.stdin = None,
    }
    Ok(())
}

#[tauri::command]
pub async fn java_stop(state: State<'_, AppState>, run_id: String) -> LazyResult<()> {
    let mut s = lock(&state.java);
    if s.id != run_id {
        return Ok(());
    }
    if let Some(flag) = &s.stopped {
        flag.store(true, Ordering::Relaxed);
    }
    if let Some(child) = s.child.as_mut() {
        let _ = child.kill(); // already exited: nothing to do
    }
    s.stdin = None;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compiler_noise_is_dropped_but_real_errors_stay() {
        let raw = "/ws/Main.java:3: error: Syntax error, insert \";\" to complete BlockStatements\n\
                   \tat org.eclipse.jdt.internal.compiler.batch.Main.compile(Main.java:99)\n\
                   java.lang.IllegalAccessException: Class ... cannot access\n\
                   Caused by: foo\n\
                   \t... 12 more\n";
        let cleaned = clean_compiler_output(raw);
        assert_eq!(cleaned, "/ws/Main.java:3: error: Syntax error, insert \";\" to complete BlockStatements\n");
        // Only noise: a plain sentence instead of a wall of internals.
        let only_noise = clean_compiler_output("\tat org.eclipse.jdt.internal.Foo.bar(Foo.java:1)\n");
        assert!(only_noise.starts_with("Kompilasi gagal"));
        assert_eq!(clean_compiler_output(""), "");
    }

    #[test]
    fn ecj_gets_javac_style_errors_and_the_source_root() {
        let args = ecj_args(
            Path::new("/rt/java-android"),
            Path::new("/ws/src"),
            Path::new("/tmp/c"),
            Path::new("/ws/src/a/App.java"),
        );
        assert!(args.contains(&"-Xemacs".to_string()));
        assert!(args.contains(&"-proc:none".to_string()));
        let sp = args.iter().position(|a| a == "-sourcepath").unwrap();
        assert_eq!(args[sp + 1], "/ws/src");
        assert_eq!(args.last().unwrap(), "/ws/src/a/App.java");
        let tc = Path::new("/rt/java-android");
        let expected = format!("{}:{}", path_str(&tc.join("ecj.dex.jar")), path_str(&tc.join("compat.dex.jar")));
        assert_eq!(args[2], expected);
    }

    #[test]
    fn d8_dexes_every_class_for_min_api_24() {
        let files = vec![PathBuf::from("/c/App.class"), PathBuf::from("/c/App$Point.class")];
        let args = d8_args(Path::new("/rt"), Path::new("/d"), &files);
        let api = args.iter().position(|a| a == "--min-api").unwrap();
        assert_eq!(args[api + 1], "24");
        assert!(args.ends_with(&["/c/App.class".to_string(), "/c/App$Point.class".to_string()]));
    }

    #[test]
    fn toolchain_needs_every_file() {
        let dir = std::env::temp_dir().join(format!("lazy-java-{}", std::process::id()));
        let tc = toolchain_dir(&dir);
        std::fs::create_dir_all(&tc).unwrap();
        assert!(!toolchain_ready(&dir));
        for f in ["VERSION", "ecj.dex.jar", "compat.dex.jar", "d8.dex.jar", "java-stubs.jar"] {
            std::fs::write(tc.join(f), "x").unwrap();
        }
        assert!(toolchain_ready(&dir));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
