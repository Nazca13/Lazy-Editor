//! Where projects live. Android: `<internal storage>/LazyEditor` once the app may
//! write there ("All files access", requested through StoragePlugin.kt). That folder
//! shows up in the phone's file manager and survives reinstalls; projects made in
//! the private `<app_data_dir>/Projects` earlier are moved into it. Desktop (and
//! Android without the permission): `<app_data_dir>/Projects`.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::error::LazyResult;
use crate::fs_ops::path_str;
use crate::state::blocking;

pub const SHARED_FOLDER: &str = "LazyEditor";

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StorageStatus {
    /// Projects are in the shared, user-visible folder.
    shared: bool,
    /// May ask for the permission (Android without it).
    can_request: bool,
    root: String,
}

/// Kotlin `StoragePlugin.status()` / `request()` answer.
#[derive(Deserialize)]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
struct PluginStatus {
    granted: bool,
}

fn private_root(data_dir: &Path) -> PathBuf {
    data_dir.join("Projects")
}

/// `<base>/LazyEditor` if it can be created and written to.
fn writable_shared_root(base: &Path) -> Option<PathBuf> {
    let root = base.join(SHARED_FOLDER);
    fs::create_dir_all(&root).ok()?;
    let probe = root.join(".lazyeditor-write-test");
    fs::write(&probe, b"").ok()?;
    if let Err(e) = fs::remove_file(&probe) {
        eprintln!("[storage] could not remove {}: {e}", probe.display());
    }
    Some(root)
}

fn shared_base() -> PathBuf {
    std::env::var_os("EXTERNAL_STORAGE").map_or_else(|| PathBuf::from("/storage/emulated/0"), PathBuf::from)
}

fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    for entry in walkdir::WalkDir::new(from).follow_links(false) {
        let entry = entry?;
        let rel = entry.path().strip_prefix(from).unwrap_or(Path::new(""));
        let dest = to.join(rel);
        if entry.file_type().is_dir() {
            fs::create_dir_all(&dest)?;
        } else if entry.file_type().is_file() {
            fs::copy(entry.path(), &dest)?;
        }
    }
    Ok(())
}

/// Move every project of the private folder into `shared` (names already taken there
/// are kept private, never overwritten). Copy + delete: the two are different filesystems.
pub fn migrate_projects(private: &Path, shared: &Path) {
    let Ok(entries) = fs::read_dir(private) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let dest = shared.join(&name);
        if dest.exists() || !entry.path().is_dir() {
            continue;
        }
        let moved = fs::rename(entry.path(), &dest).or_else(|_| {
            copy_tree(&entry.path(), &dest)?;
            fs::remove_dir_all(entry.path())
        });
        if let Err(e) = moved {
            eprintln!("[storage] could not move {} to {}: {e}", entry.path().display(), dest.display());
        }
    }
}

/// The folder new projects go to (migrating private ones once the shared one works).
pub fn projects_root(data_dir: &Path) -> PathBuf {
    let private = private_root(data_dir);
    if cfg!(target_os = "android") {
        if let Some(shared) = writable_shared_root(&shared_base()) {
            migrate_projects(&private, &shared);
            return shared;
        }
    }
    private
}

#[cfg(target_os = "android")]
pub struct StorageHandle(pub tauri::plugin::PluginHandle<tauri::Wry>);

#[cfg(target_os = "android")]
pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    use tauri::Manager;
    tauri::plugin::Builder::<tauri::Wry, ()>::new("lazystorage")
        .setup(|app, api| {
            let handle = api.register_android_plugin("id.lazyeditor.app", "StoragePlugin")?;
            app.manage(StorageHandle(handle));
            Ok(())
        })
        .build()
}

#[cfg(target_os = "android")]
fn ask_plugin(app: &AppHandle, command: &str) -> bool {
    use tauri::Manager;
    let Some(handle) = app.try_state::<StorageHandle>() else { return false };
    match handle.0.run_mobile_plugin::<PluginStatus>(command, ()) {
        Ok(s) => s.granted,
        Err(e) => {
            eprintln!("[storage] {command}: {e}");
            false
        }
    }
}

/// Android: ask the system installer to install `apk` (StoragePlugin.kt `installApk`).
#[cfg(target_os = "android")]
pub async fn install_apk(app: &AppHandle, apk: &Path) -> LazyResult<crate::app_update::InstallOutcome> {
    use tauri::Manager;
    #[derive(Serialize)]
    struct Args {
        path: String,
    }
    let (app, path) = (app.clone(), path_str(apk));
    blocking(move || {
        let handle = app
            .try_state::<StorageHandle>()
            .ok_or_else(|| crate::error::LazyError::Io("Plugin Android tidak aktif.".into()))?;
        handle
            .0
            .run_mobile_plugin::<crate::app_update::InstallOutcome>("installApk", Args { path })
            .map_err(|e| crate::error::LazyError::Io(e.to_string()))
    })
    .await
}

#[cfg(not(target_os = "android"))]
pub async fn install_apk(_app: &AppHandle, _apk: &Path) -> LazyResult<crate::app_update::InstallOutcome> {
    Err(crate::error::LazyError::InvalidInput("Pembaruan APK hanya untuk Android.".into()))
}

#[cfg(not(target_os = "android"))]
fn ask_plugin(_app: &AppHandle, _command: &str) -> bool {
    true // desktop: no permission to ask for
}

fn status(app: &AppHandle, data_dir: &Path, command: &str) -> StorageStatus {
    let granted = ask_plugin(app, command);
    let root = projects_root(data_dir);
    let shared = root.ends_with(SHARED_FOLDER);
    StorageStatus { shared, can_request: cfg!(target_os = "android") && !granted, root: path_str(&root) }
}

#[tauri::command]
pub async fn storage_status(
    app: AppHandle,
    state: tauri::State<'_, crate::state::AppState>,
) -> LazyResult<StorageStatus> {
    let data_dir = state.data_dir.clone();
    blocking(move || Ok(status(&app, &data_dir, "status"))).await
}

/// Android: opens the system "All files access" screen (or the permission dialog).
#[tauri::command]
pub async fn storage_request(
    app: AppHandle,
    state: tauri::State<'_, crate::state::AppState>,
) -> LazyResult<StorageStatus> {
    let data_dir = state.data_dir.clone();
    blocking(move || Ok(status(&app, &data_dir, "request"))).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lazy-storage-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn shared_root_is_created_and_probed() {
        let base = temp("base");
        let root = writable_shared_root(&base).unwrap();
        assert_eq!(root, base.join("LazyEditor"));
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0, "the write test leaves nothing behind");
    }

    #[test]
    fn private_projects_move_without_overwriting() {
        let (private, shared) = (temp("private"), temp("shared"));
        fs::create_dir_all(private.join("tugas/src")).unwrap();
        fs::write(private.join("tugas/src/main.py"), "print(1)").unwrap();
        fs::create_dir_all(private.join("Contoh")).unwrap();
        fs::write(private.join("Contoh/hello.py"), "old").unwrap();
        fs::create_dir_all(shared.join("Contoh")).unwrap();
        fs::write(shared.join("Contoh/hello.py"), "mine").unwrap();
        fs::write(private.join("stray.txt"), "x").unwrap();
        migrate_projects(&private, &shared);
        assert_eq!(fs::read_to_string(shared.join("tugas/src/main.py")).unwrap(), "print(1)");
        assert!(!private.join("tugas").exists());
        assert_eq!(fs::read_to_string(shared.join("Contoh/hello.py")).unwrap(), "mine", "never overwrite");
        assert!(private.join("Contoh").exists(), "a clashing name stays private");
        assert!(!shared.join("stray.txt").exists(), "only folders are projects");
    }
}
