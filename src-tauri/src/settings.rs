//! `settings.json` / `session.json` in `app_data_dir`, written atomically and
//! falling back to defaults when missing or corrupt.

use std::fs;
use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::error::{LazyError, LazyResult};
use crate::fs_ops::atomic_write;
use crate::state::{blocking, AppState};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    // Appearance
    pub theme: String,
    pub reduced_motion: bool,
    // Editor
    pub editor_font_family: String,
    pub editor_font_size: u8,
    /// Line height ×10 (16 = 1.6) so the JSON stays integer-only.
    pub editor_line_height: u8,
    pub tab_size: u8,
    pub use_spaces: bool,
    pub word_wrap: bool,
    pub line_numbers: bool,
    pub highlight_active_line: bool,
    pub auto_close_brackets: bool,
    pub autocomplete: bool,
    pub render_whitespace: bool,
    // Files
    pub auto_save: bool,
    pub auto_save_delay_ms: u32,
    pub trim_trailing_whitespace: bool,
    pub insert_final_newline: bool,
    // Terminal & Run
    pub terminal_font_size: u8,
    pub terminal_cursor_blink: bool,
    pub auto_save_on_run: bool,
    pub clear_terminal_on_run: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "onedark".into(),
            reduced_motion: false,
            editor_font_family: "default".into(),
            editor_font_size: 14,
            editor_line_height: 16,
            tab_size: 4,
            use_spaces: true,
            word_wrap: false,
            line_numbers: true,
            highlight_active_line: true,
            auto_close_brackets: true,
            autocomplete: true,
            render_whitespace: false,
            // On by default: beginners lose work far more often than they want manual saves.
            auto_save: true,
            auto_save_delay_ms: 1000,
            trim_trailing_whitespace: false,
            insert_final_newline: false,
            terminal_font_size: 13,
            terminal_cursor_blink: true,
            auto_save_on_run: true,
            clear_terminal_on_run: false,
        }
    }
}

/// Theme ids accepted from the frontend (must match `[data-theme]` blocks in tokens.css).
pub const THEMES: [&str; 7] = ["onedark", "aurora", "midnight", "arctic", "mocha", "paper", "sepia"];

/// Font stacks the frontend knows (`default` = the bundled monospace stack).
pub const FONT_FAMILIES: [&str; 6] = ["default", "jetbrains", "fira", "sf", "cascadia", "consolas"];

impl Settings {
    fn sanitized(mut self) -> Self {
        if !THEMES.contains(&self.theme.as_str()) {
            self.theme = Settings::default().theme;
        }
        if !FONT_FAMILIES.contains(&self.editor_font_family.as_str()) {
            self.editor_font_family = Settings::default().editor_font_family;
        }
        self.editor_font_size = self.editor_font_size.clamp(10, 28);
        self.editor_line_height = self.editor_line_height.clamp(10, 25);
        self.auto_save_delay_ms = self.auto_save_delay_ms.clamp(200, 10_000);
        self.terminal_font_size = self.terminal_font_size.clamp(10, 28);
        self.tab_size = self.tab_size.clamp(1, 8);
        self
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Session {
    pub last_workspace: Option<String>,
    pub open_tabs: Vec<String>,
    pub active_tab: Option<String>,
    pub sidebar_open: bool,
    pub sidebar_width: u32,
    pub terminal_open: bool,
    pub terminal_height: u32,
    /// Most recent first; trimmed to `RECENT_LIMIT` on save.
    pub recent_folders: Vec<String>,
    pub recent_files: Vec<String>,
}

pub const RECENT_LIMIT: usize = 15;

impl Default for Session {
    fn default() -> Self {
        Self {
            last_workspace: None,
            open_tabs: Vec::new(),
            active_tab: None,
            sidebar_open: true,
            sidebar_width: 240,
            terminal_open: false,
            terminal_height: 230,
            recent_folders: Vec::new(),
            recent_files: Vec::new(),
        }
    }
}

fn load<T: DeserializeOwned + Default>(path: &Path) -> T {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|e| {
            eprintln!("[settings] {} corrupt, using defaults: {e}", path.display());
            T::default()
        }),
        Err(_) => T::default(),
    }
}

fn save<T: Serialize>(path: &Path, value: &T) -> LazyResult<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let json = serde_json::to_vec_pretty(value).map_err(|e| LazyError::Io(e.to_string()))?;
    atomic_write(path, &json)
}

/// Merge only known keys from `patch` into the stored settings; wrong types are
/// rejected instead of silently resetting the user's preferences.
fn merge(current: &Settings, patch: &serde_json::Value) -> LazyResult<Settings> {
    let patch = patch.as_object().ok_or_else(|| LazyError::InvalidInput("settings harus berupa objek.".into()))?;
    let mut value = serde_json::to_value(current).map_err(|e| LazyError::Io(e.to_string()))?;
    if let Some(obj) = value.as_object_mut() {
        for (k, v) in patch {
            if obj.contains_key(k) {
                obj.insert(k.clone(), v.clone());
            }
        }
    }
    let merged: Settings =
        serde_json::from_value(value).map_err(|e| LazyError::InvalidInput(format!("settings tidak valid: {e}")))?;
    Ok(merged.sanitized())
}

/// Settings at startup (before `AppState` exists), for the native macOS menu.
#[cfg(target_os = "macos")]
pub fn load_settings(data_dir: &Path) -> Settings {
    load::<Settings>(&data_dir.join("settings.json")).sanitized()
}

fn settings_path(state: &AppState) -> PathBuf {
    state.data_dir.join("settings.json")
}

fn session_path(state: &AppState) -> PathBuf {
    state.data_dir.join("session.json")
}

#[tauri::command]
pub async fn settings_get(state: State<'_, AppState>) -> LazyResult<Settings> {
    let path = settings_path(&state);
    blocking(move || Ok(load::<Settings>(&path).sanitized())).await
}

#[tauri::command]
pub async fn settings_update(state: State<'_, AppState>, settings: serde_json::Value) -> LazyResult<Settings> {
    let path = settings_path(&state);
    blocking(move || {
        let merged = merge(&load::<Settings>(&path).sanitized(), &settings)?;
        save(&path, &merged)?;
        Ok(merged)
    })
    .await
}

#[tauri::command]
pub async fn session_get(state: State<'_, AppState>) -> LazyResult<Session> {
    let path = session_path(&state);
    blocking(move || Ok(load::<Session>(&path))).await
}

#[tauri::command]
pub async fn session_save(state: State<'_, AppState>, session: Session) -> LazyResult<Session> {
    let path = session_path(&state);
    blocking(move || {
        let mut session = session;
        session.open_tabs.truncate(50);
        session.recent_folders.truncate(RECENT_LIMIT);
        session.recent_files.truncate(RECENT_LIMIT);
        save(&path, &session)?;
        Ok(session)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lazy-settings-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn missing_or_corrupt_files_fall_back_to_defaults() {
        let dir = temp("fallback");
        assert_eq!(load::<Settings>(&dir.join("nope.json")), Settings::default());
        fs::write(dir.join("settings.json"), "{ not json").unwrap();
        assert_eq!(load::<Settings>(&dir.join("settings.json")), Settings::default());
        // Older files missing newer keys keep their values and gain defaults.
        fs::write(dir.join("old.json"), r#"{"theme":"paper"}"#).unwrap();
        let old: Settings = load(&dir.join("old.json"));
        assert_eq!(old.theme, "paper");
        assert_eq!(old.tab_size, 4);
    }

    #[test]
    fn partial_update_merges_and_sanitizes() {
        let base = Settings::default();
        let merged =
            merge(&base, &serde_json::json!({ "theme": "paper", "editorFontSize": 99, "unknownKey": 1 })).unwrap();
        assert_eq!(merged.theme, "paper");
        assert_eq!(merged.editor_font_size, 28);
        assert_eq!(merged.terminal_font_size, base.terminal_font_size);
        assert!(merge(&base, &serde_json::json!({ "tabSize": "four" })).is_err());
        assert!(merge(&base, &serde_json::json!([1, 2])).is_err());
        assert_eq!(merge(&base, &serde_json::json!({ "theme": "neon" })).unwrap().theme, "onedark");
        assert_eq!(merge(&base, &serde_json::json!({ "theme": "mocha" })).unwrap().theme, "mocha");
    }

    #[test]
    fn new_settings_are_clamped_and_old_files_get_defaults() {
        let base = Settings::default();
        assert!(base.auto_save, "auto save is on by default");
        let m = merge(
            &base,
            &serde_json::json!({ "editorLineHeight": 99, "autoSaveDelayMs": 5, "editorFontFamily": "comic" }),
        )
        .unwrap();
        assert_eq!(m.editor_line_height, 25);
        assert_eq!(m.auto_save_delay_ms, 200);
        assert_eq!(m.editor_font_family, "default");
        // A settings.json from v0.1 (no new keys) still loads with defaults filled in.
        let old: Settings = serde_json::from_str(r#"{"theme":"paper","editorFontSize":16}"#).unwrap();
        assert_eq!(old.editor_font_size, 16);
        assert!(old.line_numbers && old.auto_close_brackets && old.auto_save);
        let session: Session = serde_json::from_str(r#"{"lastWorkspace":"/w"}"#).unwrap();
        assert!(session.recent_folders.is_empty());
    }

    #[test]
    fn save_roundtrip_is_atomic() {
        let dir = temp("roundtrip");
        let path = dir.join("nested/session.json");
        let session =
            Session { last_workspace: Some("/w".into()), open_tabs: vec!["/w/a.py".into()], ..Session::default() };
        save(&path, &session).unwrap();
        assert_eq!(load::<Session>(&path), session);
    }
}
