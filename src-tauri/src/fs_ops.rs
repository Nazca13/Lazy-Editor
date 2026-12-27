//! Workspace file operations. All paths go through `path_guard::Scope`; all
//! writes are atomic (sibling tmp → fsync → rename).

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use tauri::State;

use crate::error::{LazyError, LazyResult};
use crate::path_guard::{self, Scope};
use crate::state::{blocking, lock, AppState};

pub const MAX_EDIT_BYTES: u64 = 15 * 1024 * 1024;
const LARGE_FILE_BYTES: u64 = 5 * 1024 * 1024;
const BINARY_SNIFF_BYTES: usize = 8 * 1024;
/// Noise every user would hide anyway; everything else is shown.
const HIDDEN_NAMES: &[&str] = &[".git", ".DS_Store", "Thumbs.db"];
/// Heavy folders skipped by Quick Open and search even without a .gitignore.
pub const SKIP_DIRS: &[&str] = &[".git", "node_modules", "target", "dist"];

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified_ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    root_path: String,
    name: String,
    entries: Vec<FileEntry>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContent {
    path: String,
    content: String,
    size: u64,
    line_ending: &'static str,
    warning: Option<&'static str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteResult {
    path: String,
    bytes_written: u64,
    modified_ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickFile {
    rel_path: String,
    abs_path: String,
}

#[derive(Serialize)]
pub struct FileList {
    truncated: bool,
    files: Vec<QuickFile>,
}

#[derive(Serialize)]
pub struct Deleted {
    deleted: bool,
    path: String,
}

#[derive(Serialize)]
pub struct PathOnly {
    path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisteredPath {
    path: String,
    is_dir: bool,
}

pub fn path_str(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

fn modified_ms(meta: &fs::Metadata) -> u64 {
    meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64)
}

fn entry_for(path: &Path) -> LazyResult<FileEntry> {
    // Follow symlinks for type/size, but fall back to the link itself if broken.
    let meta = fs::metadata(path).or_else(|_| fs::symlink_metadata(path))?;
    Ok(FileEntry {
        name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        path: path_str(path),
        is_dir: meta.is_dir(),
        size: if meta.is_dir() { 0 } else { meta.len() },
        modified_ms: modified_ms(&meta),
    })
}

fn read_entries(dir: &Path) -> LazyResult<Vec<FileEntry>> {
    let mut entries = Vec::new();
    for item in fs::read_dir(dir)? {
        let item = item?;
        let name = item.file_name();
        if HIDDEN_NAMES.iter().any(|h| name == *h) {
            continue;
        }
        // One unreadable entry (permissions, race with delete) must not hide the rest.
        if let Ok(entry) = entry_for(&item.path()) {
            entries.push(entry);
        }
    }
    sort_entries(&mut entries);
    Ok(entries)
}

fn sort_entries(entries: &mut [FileEntry]) {
    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
}

/// Write `bytes` to `path` atomically so a crash/power loss never leaves a
/// half-written user file.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> LazyResult<()> {
    let dir = path.parent().ok_or_else(|| LazyError::InvalidInput("Path tanpa folder induk.".into()))?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let nanos = std::time::SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    let tmp = dir.join(format!(".{name}.{}-{nanos}.lazy.tmp", std::process::id()));

    let result = (|| -> LazyResult<()> {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        if let Ok(meta) = fs::metadata(path) {
            fs::set_permissions(&tmp, meta.permissions())?;
        }
        fs::rename(&tmp, path)?;
        #[cfg(unix)]
        if let Ok(d) = fs::File::open(dir) {
            // Persist the rename itself; failure here only weakens durability.
            let _ = d.sync_all();
        }
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

fn read_text(path: &Path) -> LazyResult<FileContent> {
    let meta = fs::metadata(path)?;
    if meta.is_dir() {
        return Err(LazyError::InvalidInput("Path adalah folder, bukan file.".into()));
    }
    if meta.len() > MAX_EDIT_BYTES {
        return Err(LazyError::FileTooLarge);
    }
    let bytes = fs::read(path)?;
    if bytes[..bytes.len().min(BINARY_SNIFF_BYTES)].contains(&0) {
        return Err(LazyError::BinaryFile);
    }
    let content = String::from_utf8(bytes).map_err(|_| LazyError::BinaryFile)?;
    Ok(FileContent {
        path: path_str(path),
        line_ending: if content.contains("\r\n") { "crlf" } else { "lf" },
        size: meta.len(),
        warning: (meta.len() > LARGE_FILE_BYTES).then_some("LARGE_FILE"),
        content,
    })
}

/// Walker shared by Quick Open and search: honors .gitignore even outside a git
/// repo (student folders often have one without `git init`).
pub fn workspace_walker(root: &Path) -> ignore::Walk {
    ignore::WalkBuilder::new(root)
        .require_git(false)
        .filter_entry(|e| !SKIP_DIRS.iter().any(|d| e.file_name() == *d))
        .build()
}

fn list_files(root: &Path, max: usize) -> FileList {
    let mut files = Vec::new();
    let mut truncated = false;
    for entry in workspace_walker(root).flatten() {
        if !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        if files.len() >= max {
            truncated = true;
            break;
        }
        let abs = entry.path();
        let rel = abs.strip_prefix(root).unwrap_or(abs);
        files.push(QuickFile { rel_path: rel.to_string_lossy().replace('\\', "/"), abs_path: path_str(abs) });
    }
    FileList { truncated, files }
}

/// Same directory entry (dev + inode), without following symlinks.
fn same_file(a: &Path, b: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        matches!((fs::symlink_metadata(a), fs::symlink_metadata(b)), (Ok(x), Ok(y)) if x.dev() == y.dev() && x.ino() == y.ino())
    }
    // shortcut: no stable file id on Windows in std; NTFS is case-insensitive by
    // default, so a name differing only in case is the same file there.
    #[cfg(not(unix))]
    {
        a.to_string_lossy().eq_ignore_ascii_case(&b.to_string_lossy())
    }
}

fn guarded<T, F>(state: &State<'_, AppState>, f: F) -> impl FnOnce() -> LazyResult<T>
where
    F: FnOnce(Scope) -> LazyResult<T>,
{
    let scope = state.scope();
    move || f(scope)
}

#[tauri::command]
pub async fn set_workspace(state: State<'_, AppState>, root_path: String) -> LazyResult<WorkspaceInfo> {
    let (root, entries) = blocking(move || {
        let root = path_guard::canonical_root(Path::new(&root_path))?;
        let entries = read_entries(&root)?;
        Ok((root, entries))
    })
    .await?;
    let info = WorkspaceInfo {
        root_path: path_str(&root),
        name: root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        entries,
    };
    lock(&state.scope).root = Some(root);
    Ok(info)
}

#[tauri::command]
pub async fn list_dir(state: State<'_, AppState>, dir_path: String) -> LazyResult<Vec<FileEntry>> {
    blocking(guarded(&state, move |scope| read_entries(&scope.resolve_existing(Path::new(&dir_path))?))).await
}

#[tauri::command]
pub async fn list_all_files(state: State<'_, AppState>, max_entries: Option<usize>) -> LazyResult<FileList> {
    let max = max_entries.unwrap_or(5000).clamp(1, 5000);
    blocking(guarded(&state, move |scope| Ok(list_files(scope.root()?, max)))).await
}

#[tauri::command]
pub async fn read_file(state: State<'_, AppState>, path: String) -> LazyResult<FileContent> {
    blocking(guarded(&state, move |scope| read_text(&scope.resolve_existing(Path::new(&path))?))).await
}

#[tauri::command]
pub async fn write_file(state: State<'_, AppState>, path: String, content: String) -> LazyResult<WriteResult> {
    blocking(guarded(&state, move |scope| {
        let target = scope.resolve_writable(Path::new(&path))?;
        if target.is_dir() {
            return Err(LazyError::InvalidInput("Tidak dapat menulis ke folder.".into()));
        }
        atomic_write(&target, content.as_bytes())?;
        let meta = fs::metadata(&target)?;
        Ok(WriteResult {
            path: path_str(&target),
            bytes_written: content.len() as u64,
            modified_ms: modified_ms(&meta),
        })
    }))
    .await
}

#[tauri::command]
pub async fn create_entry(
    state: State<'_, AppState>,
    parent_dir: String,
    name: String,
    is_dir: bool,
) -> LazyResult<FileEntry> {
    blocking(guarded(&state, move |scope| {
        let target = scope.resolve_child(Path::new(&parent_dir), &name)?;
        if target.symlink_metadata().is_ok() {
            return Err(LazyError::AlreadyExists(name));
        }
        if is_dir {
            fs::create_dir(&target)?;
        } else {
            fs::File::create_new(&target)?;
        }
        entry_for(&target)
    }))
    .await
}

#[tauri::command]
pub async fn rename_entry(state: State<'_, AppState>, old_path: String, new_name: String) -> LazyResult<FileEntry> {
    blocking(guarded(&state, move |scope| {
        let old = scope.resolve_entry(Path::new(&old_path))?;
        let parent = old.parent().ok_or_else(|| LazyError::InvalidInput("Path tanpa folder induk.".into()))?;
        let target = scope.resolve_child(parent, &new_name)?;
        // A case-only rename on a case-insensitive FS sees the target as existing;
        // only allow it when the "existing" target really is the same file.
        if target.symlink_metadata().is_ok() && !same_file(&old, &target) {
            return Err(LazyError::AlreadyExists(new_name));
        }
        fs::rename(&old, &target)?;
        entry_for(&target)
    }))
    .await
}

#[tauri::command]
pub async fn delete_entry(state: State<'_, AppState>, path: String) -> LazyResult<Deleted> {
    blocking(guarded(&state, move |scope| {
        let target = scope.resolve_entry(Path::new(&path))?;
        let meta = target.symlink_metadata()?;
        if meta.is_dir() {
            fs::remove_dir_all(&target)?;
        } else {
            fs::remove_file(&target)?;
        }
        Ok(Deleted { deleted: true, path: path_str(&target) })
    }))
    .await
}

/// Allow one file outside the workspace that the user picked via an OS dialog
/// (Open File / Save As without an open folder).
#[tauri::command]
pub async fn register_single_file(state: State<'_, AppState>, path: String) -> LazyResult<RegisteredPath> {
    let (resolved, is_dir) = blocking(move || resolve_single(Path::new(&path))).await?;
    // A dropped folder becomes the workspace through set_workspace; only files join the allow-list.
    if !is_dir {
        lock(&state.scope).allowed_files.insert(resolved.clone());
    }
    Ok(RegisteredPath { path: path_str(&resolved), is_dir })
}

/// "Close Folder": drop the workspace from the path guard so no file in it stays writable.
#[tauri::command]
pub async fn close_workspace(state: State<'_, AppState>) -> LazyResult<()> {
    lock(&state.scope).root = None;
    Ok(())
}

/// Env var a new window (separate process) reads to open a folder on start.
const OPEN_FOLDER_ENV: &str = "LAZYEDITOR_OPEN_FOLDER";

/// "New Window" / "Duplicate Workspace": a second LazyEditor process, so each
/// window keeps its own workspace scope, terminals and runs.
#[tauri::command]
pub async fn open_new_window(folder: Option<String>) -> LazyResult<()> {
    if cfg!(any(target_os = "android", target_os = "ios")) {
        return Err(LazyError::InvalidInput("Jendela baru tidak tersedia di HP.".into()));
    }
    let exe = std::env::current_exe()?;
    // Empty value = "start with an empty window" (no session restore).
    std::process::Command::new(exe).env(OPEN_FOLDER_ENV, folder.unwrap_or_default()).spawn()?;
    Ok(())
}

/// Started by New Window / Duplicate Workspace (those stay separate processes on
/// purpose, so the single-instance guard only applies to normal launches).
#[cfg(desktop)]
pub fn launched_as_new_window() -> bool {
    std::env::var_os(OPEN_FOLDER_ENV).is_some()
}

/// How this window was started: `None` = normal launch (restore the session),
/// `Some("")` = New Window (start empty), `Some(path)` = open that folder.
#[tauri::command]
pub async fn startup_folder() -> LazyResult<Option<String>> {
    Ok(std::env::var(OPEN_FOLDER_ENV).ok())
}

const SAMPLES: [(&str, &str); 3] = [
    ("hello.py", "name = input(\"Siapa namamu? \")\nprint(f\"Halo, {name}! Selamat ngoding di LazyEditor.\")\n"),
    (
        "Hello.java",
        "import java.util.Scanner;\n\npublic class Hello {\n    public static void main(String[] args) {\n        Scanner in = new Scanner(System.in);\n        System.out.print(\"Siapa namamu? \");\n        String name = in.nextLine();\n        System.out.println(\"Halo, \" + name + \"! Selamat ngoding di LazyEditor.\");\n    }\n}\n",
    ),
    (
        "hello.js",
        "const readline = require(\"node:readline\");\nconst rl = readline.createInterface({ input: process.stdin, output: process.stdout });\nrl.question(\"Siapa namamu? \", (name) => {\n  console.log(`Halo, ${name}! Selamat ngoding di LazyEditor.`);\n  rl.close();\n});\n",
    ),
];

/// `<app_data_dir>/Projects/Contoh`, seeded with one runnable file per language
/// the first time ("Try sample" only; Open Folder never seeds it).
#[tauri::command]
pub async fn sample_workspace(state: State<'_, AppState>) -> LazyResult<PathOnly> {
    let data_dir = state.data_dir.clone();
    blocking(move || {
        let dir = crate::storage::projects_root(&data_dir).join("Contoh");
        seed_samples(&dir)?;
        Ok(PathOnly { path: path_str(&path_guard::canonicalize(&dir)?) })
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectEntry {
    name: String,
    path: String,
}

/// Project folders (`storage::projects_root`: `<internal storage>/LazyEditor` on Android
/// with storage access): Android's "Open Folder". Nothing is created besides the root.
#[tauri::command]
pub async fn projects_list(state: State<'_, AppState>) -> LazyResult<Vec<ProjectEntry>> {
    let data_dir = state.data_dir.clone();
    blocking(move || list_projects(&crate::storage::projects_root(&data_dir))).await
}

fn list_projects(root: &Path) -> LazyResult<Vec<ProjectEntry>> {
    fs::create_dir_all(root)?;
    let mut out = Vec::new();
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || !entry.file_type()?.is_dir() {
            continue;
        }
        out.push(ProjectEntry { path: path_str(&entry.path()), name });
    }
    out.sort_by_key(|p| p.name.to_lowercase());
    Ok(out)
}

/// New empty project folder in the projects root (ALREADY_EXISTS if taken).
#[tauri::command]
pub async fn project_create(state: State<'_, AppState>, name: String) -> LazyResult<PathOnly> {
    let data_dir = state.data_dir.clone();
    blocking(move || create_project(&crate::storage::projects_root(&data_dir), &name)).await
}

fn create_project(root: &Path, name: &str) -> LazyResult<PathOnly> {
    let name = name.trim();
    path_guard::validate_name(name)?;
    fs::create_dir_all(root)?;
    let dir = root.join(name);
    fs::create_dir(&dir)?;
    Ok(PathOnly { path: path_str(&path_guard::canonicalize(&dir)?) })
}

fn seed_samples(dir: &Path) -> LazyResult<()> {
    fs::create_dir_all(dir)?;
    for (name, body) in SAMPLES {
        let file = dir.join(name);
        // Never overwrite the user's edits to a sample.
        if !file.exists() {
            atomic_write(&file, body.as_bytes())?;
        }
    }
    Ok(())
}

/// Canonical path for a user-picked/dropped entry (file may not exist yet) + whether it is a folder.
fn resolve_single(p: &Path) -> LazyResult<(PathBuf, bool)> {
    let parent = p.parent().ok_or_else(|| LazyError::InvalidInput("Path tanpa folder induk.".into()))?;
    let name = p
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| LazyError::InvalidInput("Nama file tidak valid.".into()))?;
    path_guard::validate_name(name)?;
    let resolved = path_guard::canonicalize(parent)?.join(name);
    let is_dir = resolved.is_dir();
    Ok((resolved, is_dir))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lazy-fs-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        path_guard::canonicalize(&dir).unwrap()
    }

    #[test]
    fn projects_are_listed_and_created_without_sample_files() {
        let root = temp_dir("projects").join("Projects");
        assert!(list_projects(&root).unwrap().is_empty(), "listing must not seed anything");
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        let made = create_project(&root, "  tugas-1 ").unwrap();
        assert!(Path::new(&made.path).is_dir());
        assert_eq!(fs::read_dir(&made.path).unwrap().count(), 0, "a new project starts empty");
        fs::create_dir(root.join(".hidden")).unwrap();
        fs::write(root.join("notes.txt"), "x").unwrap();
        create_project(&root, "Alpha").unwrap();
        let names: Vec<_> = list_projects(&root).unwrap().into_iter().map(|p| p.name).collect();
        assert_eq!(names, ["Alpha", "tugas-1"]);
        assert!(matches!(create_project(&root, "Alpha"), Err(LazyError::AlreadyExists(_))));
        assert!(create_project(&root, "../escape").is_err());
        assert!(create_project(&root, "").is_err());
    }

    #[test]
    fn seed_samples_creates_files_once_and_keeps_edits() {
        let dir = temp_dir("samples").join("Contoh");
        seed_samples(&dir).unwrap();
        for (name, _) in SAMPLES {
            assert!(dir.join(name).is_file(), "{name}");
        }
        fs::write(dir.join("hello.py"), "print('mine')").unwrap();
        seed_samples(&dir).unwrap();
        assert_eq!(fs::read_to_string(dir.join("hello.py")).unwrap(), "print('mine')");
    }

    #[test]
    fn resolve_single_reports_folders_and_new_files() {
        let dir = temp_dir("single");
        fs::create_dir_all(dir.join("proj")).unwrap();
        let (p, is_dir) = resolve_single(&dir.join("proj")).unwrap();
        assert!(is_dir);
        assert_eq!(p, dir.join("proj"));
        let (p, is_dir) = resolve_single(&dir.join("new.py")).unwrap();
        assert!(!is_dir);
        assert_eq!(p, dir.join("new.py"));
        assert!(resolve_single(&dir.join("missing").join("x.py")).is_err());
    }

    #[test]
    fn atomic_write_replaces_content_without_leftovers() {
        let dir = temp_dir("atomic");
        let file = dir.join("main.py");
        fs::write(&file, "old content that is longer").unwrap();
        atomic_write(&file, b"new").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "new");
        let leftovers: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty(), "tmp files left behind");
    }

    #[cfg(unix)]
    #[test]
    fn atomic_write_preserves_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let dir = temp_dir("perms");
        let file = dir.join("run.sh");
        fs::write(&file, "echo hi").unwrap();
        fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
        atomic_write(&file, b"echo bye").unwrap();
        assert_eq!(fs::metadata(&file).unwrap().permissions().mode() & 0o777, 0o755);
    }

    #[test]
    fn binary_and_text_detection() {
        let dir = temp_dir("binary");
        fs::write(dir.join("img.png"), [0x89, b'P', b'N', b'G', 0, 0, 1]).unwrap();
        assert!(matches!(read_text(&dir.join("img.png")), Err(LazyError::BinaryFile)));

        fs::write(dir.join("latin1.txt"), [b'c', b'a', b'f', 0xE9]).unwrap();
        assert!(matches!(read_text(&dir.join("latin1.txt")), Err(LazyError::BinaryFile)));

        fs::write(dir.join("win.py"), "a = 1\r\nprint(a)\r\n").unwrap();
        let text = read_text(&dir.join("win.py")).unwrap();
        assert_eq!(text.line_ending, "crlf");
        assert!(text.warning.is_none());
    }

    #[test]
    fn rejects_files_over_edit_limit() {
        let dir = temp_dir("large");
        let file = fs::File::create(dir.join("huge.log")).unwrap();
        file.set_len(MAX_EDIT_BYTES + 1).unwrap();
        assert!(matches!(read_text(&dir.join("huge.log")), Err(LazyError::FileTooLarge)));
    }

    #[test]
    fn entries_sort_folders_first_case_insensitive() {
        let dir = temp_dir("sort");
        fs::write(dir.join("b.py"), "").unwrap();
        fs::write(dir.join("A.java"), "").unwrap();
        fs::create_dir(dir.join("zeta")).unwrap();
        fs::create_dir(dir.join("Alpha")).unwrap();
        fs::create_dir(dir.join(".git")).unwrap();
        let names: Vec<_> = read_entries(&dir).unwrap().into_iter().map(|e| e.name).collect();
        assert_eq!(names, ["Alpha", "zeta", "A.java", "b.py"]);
    }

    #[test]
    fn same_file_distinguishes_entries() {
        let dir = temp_dir("same");
        fs::write(dir.join("a.py"), "a").unwrap();
        fs::write(dir.join("b.py"), "b").unwrap();
        assert!(same_file(&dir.join("a.py"), &dir.join("a.py")));
        assert!(!same_file(&dir.join("a.py"), &dir.join("b.py")));
        assert!(!same_file(&dir.join("a.py"), &dir.join("missing.py")));
    }

    #[test]
    fn list_files_respects_skips_and_limit() {
        let dir = temp_dir("list");
        fs::create_dir_all(dir.join("node_modules/pkg")).unwrap();
        fs::write(dir.join("node_modules/pkg/index.js"), "").unwrap();
        fs::create_dir_all(dir.join("src")).unwrap();
        for i in 0..5 {
            fs::write(dir.join(format!("src/f{i}.py")), "").unwrap();
        }
        let all = list_files(&dir, 100);
        assert_eq!(all.files.len(), 5);
        assert!(!all.truncated);
        assert!(all.files.iter().all(|f| f.rel_path.starts_with("src/")));
        let few = list_files(&dir, 2);
        assert_eq!(few.files.len(), 2);
        assert!(few.truncated);
    }
}
