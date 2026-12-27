//! Shared application state managed by Tauri.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, MutexGuard};

use crate::error::{LazyError, LazyResult};
use crate::path_guard::Scope;
use crate::pty::PtySession;

pub struct AppState {
    /// `<app_data_dir>`: settings, session, runtimes, tmp.
    pub data_dir: PathBuf,
    pub scope: Mutex<Scope>,
    pub ptys: Mutex<HashMap<String, PtySession>>,
    /// Cancel flags of in-flight runtime installs, keyed by runtime id.
    pub installs: Mutex<HashMap<String, Arc<AtomicBool>>>,
    /// Pending `input()` of in-app (WebAssembly) runs, keyed by run id.
    pub stdin: crate::web_runtime::StdinMap,
    /// The in-app Java run on Android (one at a time).
    pub java: crate::android_java::JavaState,
}

impl AppState {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            data_dir,
            scope: Mutex::new(Scope::default()),
            ptys: Mutex::new(HashMap::new()),
            installs: Mutex::new(HashMap::new()),
            stdin: Mutex::default(),
            java: Mutex::default(),
        }
    }

    pub fn scope(&self) -> Scope {
        lock(&self.scope).clone()
    }

    pub fn runtimes_dir(&self) -> PathBuf {
        self.data_dir.join("runtimes")
    }

    pub fn tmp_dir(&self) -> PathBuf {
        self.data_dir.join("tmp")
    }
}

/// A panic while holding a lock must not brick every later command, so poisoned
/// locks are recovered instead of unwrapped.
pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Run blocking filesystem/CPU work off the async IPC workers.
pub async fn blocking<T, F>(f: F) -> LazyResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> LazyResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| LazyError::Io(format!("Tugas latar belakang gagal: {e}")))?
}
