//! In-app update. Android: download the release APK into the app cache and hand it to
//! the system installer (StoragePlugin.kt `installApk`); the user only confirms Android's
//! own prompt. Desktop installers are handled by the updater plugin (see `lib.rs`).

use std::path::PathBuf;
use std::time::Duration;

use futures_util::StreamExt;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;

use crate::error::{LazyError, LazyResult};
use crate::runtime_mgr::http_client;

/// Only the project's own release assets may be downloaded and installed.
const ALLOWED_PREFIX: &str = "https://github.com/Nazca13/Lazy-Editor/releases/download/";
const MAX_APK_BYTES: u64 = 200 * 1024 * 1024;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UpdateProgress {
    downloaded: u64,
    total: u64,
}

#[derive(Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallOutcome {
    /// The system installer screen was opened.
    started: bool,
    /// Android first needs "install unknown apps" for LazyEditor; its settings screen was opened.
    needs_permission: bool,
}

fn validate_apk_url(url: &str) -> LazyResult<()> {
    let name = url.strip_prefix(ALLOWED_PREFIX).and_then(|rest| rest.rsplit('/').next()).unwrap_or("");
    if name.ends_with(".apk") && !url.contains("..") && !url.contains(['?', '#']) {
        Ok(())
    } else {
        Err(LazyError::InvalidInput("Alamat pembaruan tidak valid.".into()))
    }
}

fn update_path(app: &AppHandle) -> LazyResult<PathBuf> {
    let dir = app.path().app_cache_dir().map_err(|e| LazyError::Io(e.to_string()))?.join("update");
    std::fs::create_dir_all(&dir)?;
    Ok(dir.join("LazyEditor-update.apk"))
}

async fn download_apk(app: &AppHandle, url: &str, to: &PathBuf) -> LazyResult<()> {
    let resp = http_client()?.get(url).send().await.map_err(|e| LazyError::Network(e.to_string()))?;
    if !resp.status().is_success() {
        return Err(LazyError::Network(format!("GitHub HTTP {}", resp.status())));
    }
    let total = resp.content_length().unwrap_or(0);
    if total > MAX_APK_BYTES {
        return Err(LazyError::Network("File pembaruan terlalu besar.".into()));
    }
    let part = to.with_extension("part");
    let mut file = tokio::fs::File::create(&part).await?;
    let mut stream = resp.bytes_stream();
    let mut downloaded = 0u64;
    let mut last = std::time::Instant::now() - Duration::from_secs(1);
    while let Some(chunk) = tokio::time::timeout(Duration::from_secs(30), stream.next())
        .await
        .map_err(|_| LazyError::Network("Koneksi terhenti terlalu lama.".into()))?
    {
        let chunk = chunk.map_err(|e| LazyError::Network(e.to_string()))?;
        downloaded += chunk.len() as u64;
        if downloaded > MAX_APK_BYTES {
            return Err(LazyError::Network("File pembaruan terlalu besar.".into()));
        }
        file.write_all(&chunk).await?;
        if last.elapsed() >= Duration::from_millis(200) {
            let _ = app.emit("lazy://update-progress", UpdateProgress { downloaded, total });
            last = std::time::Instant::now();
        }
    }
    file.flush().await?;
    file.sync_all().await?;
    if downloaded == 0 || (total > 0 && downloaded != total) {
        return Err(LazyError::Network("Unduhan tidak lengkap. Coba lagi.".into()));
    }
    tokio::fs::rename(&part, to).await?;
    let _ = app.emit("lazy://update-progress", UpdateProgress { downloaded, total: downloaded });
    Ok(())
}

/// Android: download the APK from the project's releases and open the system installer.
#[tauri::command]
pub async fn app_install_update(app: AppHandle, url: String) -> LazyResult<InstallOutcome> {
    validate_apk_url(&url)?;
    if !cfg!(target_os = "android") {
        return Err(LazyError::InvalidInput("Pembaruan APK hanya untuk Android.".into()));
    }
    let apk = update_path(&app)?;
    let _ = tokio::fs::remove_file(&apk).await;
    download_apk(&app, &url, &apk).await?;
    crate::storage::install_apk(&app, &apk).await
}

/// Desktop: check the signed `latest.json`, download this platform's installer, verify its
/// signature, install and restart. `Ok(false)` = already up to date. Errors (no feed yet,
/// `.deb`/`.rpm` installs that cannot self-update) make the UI fall back to the download link.
/// The frontend saves the session and asks about unsaved files before calling this.
#[cfg(desktop)]
#[tauri::command]
pub async fn app_apply_update(app: AppHandle) -> LazyResult<bool> {
    use tauri_plugin_updater::UpdaterExt;
    let net = |e: tauri_plugin_updater::Error| LazyError::Network(e.to_string());
    let Some(update) = app.updater().map_err(net)?.check().await.map_err(net)? else {
        return Ok(false);
    };
    let mut downloaded = 0u64;
    let mut last = std::time::Instant::now() - Duration::from_secs(1);
    let progress = app.clone();
    update
        .download_and_install(
            move |chunk, total| {
                downloaded += chunk as u64;
                if last.elapsed() >= Duration::from_millis(200) {
                    let _ = progress
                        .emit("lazy://update-progress", UpdateProgress { downloaded, total: total.unwrap_or(0) });
                    last = std::time::Instant::now();
                }
            },
            || {},
        )
        .await
        .map_err(net)?;
    app.restart()
}

#[cfg(not(desktop))]
#[tauri::command]
pub async fn app_apply_update() -> LazyResult<bool> {
    Err(LazyError::InvalidInput("Pembaruan ini hanya untuk komputer.".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_release_apks_of_this_project_pass() {
        let ok = "https://github.com/Nazca13/Lazy-Editor/releases/download/v0.2.7/LazyEditor-android.apk";
        assert!(validate_apk_url(ok).is_ok());
        for bad in [
            "http://github.com/Nazca13/Lazy-Editor/releases/download/v1/a.apk",
            "https://evil.example/Nazca13/Lazy-Editor/releases/download/v1/a.apk",
            "https://github.com/Nazca13/Lazy-Editor/releases/download/v1/a.exe",
            "https://github.com/Nazca13/Lazy-Editor/releases/download/../../x/a.apk",
            "https://github.com/Nazca13/Lazy-Editor/releases/download/v1/a.apk?x=1",
            "https://github.com/Nazca13/Lazy-Editor/releases/latest",
        ] {
            assert!(validate_apk_url(bad).is_err(), "{bad}");
        }
    }
}
