mod android_java;
mod app_update;
mod error;
mod fs_ops;
mod path_guard;
mod project;
mod pty;
mod runner;
mod runtime_mgr;
mod search;
mod settings;
mod state;
mod storage;
mod web_runtime;

use tauri::{Manager, RunEvent};

use state::AppState;

/// The default macOS menu binds Cmd+W to "Close Window" and Cmd+Q to an instant
/// quit, both bypassing unsaved-changes checks. Keep Edit (clipboard/undo need
/// it in WKWebView), add a VS Code-style File menu, and route every custom item
/// to the frontend as `lazy://menu` (Quit as `lazy://quit-requested`).
#[cfg(target_os = "macos")]
fn install_macos_menu(app: &mut tauri::App, auto_save: bool) -> tauri::Result<()> {
    use tauri::menu::{AboutMetadata, CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
    use tauri::Emitter;

    let item = |id: &str, label: &str, accel: Option<&str>| MenuItem::with_id(app, id, label, true, accel);
    let sep = || PredefinedMenuItem::separator(app);
    let quit = item("quit", "Quit LazyEditor", Some("CmdOrCtrl+Q"))?;
    let settings = item("settings", "Settings…", Some("CmdOrCtrl+,"))?;
    let app_menu = Submenu::with_items(
        app,
        "LazyEditor",
        true,
        &[
            &PredefinedMenuItem::about(
                app,
                Some("About LazyEditor"),
                Some(AboutMetadata {
                    name: Some("LazyEditor".into()),
                    version: Some(env!("CARGO_PKG_VERSION").into()),
                    copyright: Some("© 2026 Nazca13 · MIT License".into()),
                    website: Some("https://github.com/Nazca13/Lazy-Editor".into()),
                    website_label: Some("github.com/Nazca13/Lazy-Editor".into()),
                    ..Default::default()
                }),
            )?,
            &item("check-update", "Check for Updates…", None)?,
            &sep()?,
            &settings,
            &sep()?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &sep()?,
            &quit,
        ],
    )?;
    let auto_save_item = CheckMenuItem::with_id(app, "auto-save", "Auto Save", true, auto_save, None::<&str>)?;
    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &item("new-untitled", "New Text File", Some("CmdOrCtrl+N"))?,
            &item("new-file", "New File…", Some("CmdOrCtrl+Alt+N"))?,
            &item("new-window", "New Window", Some("CmdOrCtrl+Shift+N"))?,
            &sep()?,
            &item("open-file", "Open File…", Some("CmdOrCtrl+Shift+O"))?,
            &item("open-folder", "Open Folder…", Some("CmdOrCtrl+O"))?,
            &item("open-recent", "Open Recent…", Some("Ctrl+R"))?,
            &item("open-sample", "Open Sample Project", None)?,
            &sep()?,
            &item("duplicate-workspace", "Duplicate Workspace", None)?,
            &sep()?,
            &item("save", "Save", Some("CmdOrCtrl+S"))?,
            &item("save-as", "Save As…", Some("CmdOrCtrl+Shift+S"))?,
            &item("save-all", "Save All", Some("CmdOrCtrl+Alt+S"))?,
            &sep()?,
            &auto_save_item,
            &sep()?,
            &item("revert-file", "Revert File", None)?,
            &item("close-tab", "Close Editor", Some("CmdOrCtrl+W"))?,
            &item("reopen-tab", "Reopen Closed Editor", Some("CmdOrCtrl+Shift+T"))?,
            &item("close-folder", "Close Folder", None)?,
            &item("close-window", "Close Window", Some("CmdOrCtrl+Shift+W"))?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &sep()?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &item("command-palette", "Command Palette…", Some("CmdOrCtrl+Shift+P"))?,
            &item("quick-open", "Go to File…", Some("CmdOrCtrl+P"))?,
            &sep()?,
            &item("explorer", "Explorer", Some("CmdOrCtrl+Shift+E"))?,
            &item("search", "Search", Some("CmdOrCtrl+Shift+F"))?,
            &item("problems", "Problems", Some("CmdOrCtrl+Shift+M"))?,
            &item("output", "Output", Some("CmdOrCtrl+Shift+U"))?,
            &item("toggle-terminal", "Terminal", Some("CmdOrCtrl+J"))?,
            &sep()?,
            &item("toggle-sidebar", "Toggle Sidebar", Some("CmdOrCtrl+B"))?,
            &item("theme", "Color Theme…", None)?,
        ],
    )?;
    let run = Submenu::with_items(
        app,
        "Run",
        true,
        &[
            &item("run", "Run File", Some("F5"))?,
            &item("stop", "Stop", Some("Shift+F5"))?,
            &sep()?,
            &item("open-runtimes", "Runtime Manager…", None)?,
        ],
    )?;
    // The special id makes macOS treat this as its Window menu (window list, Cmd+` cycling).
    let window = Submenu::with_id_and_items(
        app,
        tauri::menu::WINDOW_SUBMENU_ID,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::fullscreen(app, None)?,
            &sep()?,
            &PredefinedMenuItem::bring_all_to_front(app, None)?,
        ],
    )?;
    app.set_menu(Menu::with_items(app, &[&app_menu, &file, &edit, &view, &run, &window])?)?;
    app.on_menu_event(|handle, event| {
        let id = event.id().as_ref();
        let result =
            if id == "quit" { handle.emit("lazy://quit-requested", ()) } else { handle.emit("lazy://menu", id) };
        if let Err(e) = result {
            eprintln!("[menu] event {id} failed: {e}");
        }
    });
    Ok(())
}

/// Keep the native "Auto Save" check mark in sync when the setting changes elsewhere.
#[tauri::command]
fn menu_set_auto_save(app: tauri::AppHandle, checked: bool) {
    #[cfg(target_os = "macos")]
    if let Some(item) = app.menu().and_then(|m| m.get("auto-save")) {
        if let Some(check) = item.as_check_menuitem() {
            if let Err(e) = check.set_checked(checked) {
                eprintln!("[menu] auto-save check failed: {e}");
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, checked);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default();
    // Opening the app again (Dock, Start menu, double-click) focuses the running window
    // instead of a twin that restores the same session. Registered first, as the plugin
    // requires; New Window processes skip it so they can run side by side.
    #[cfg(desktop)]
    if !fs_ops::launched_as_new_window() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                if let Err(e) = window.unminimize().and_then(|_| window.show()).and_then(|_| window.set_focus()) {
                    eprintln!("[single-instance] could not focus the window: {e}");
                }
            }
        }));
    }
    #[cfg(desktop)]
    {
        // Signed in-app updates (see app_update.rs); the key and endpoint are in tauri.conf.json.
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    #[cfg(target_os = "android")]
    {
        builder = builder.plugin(storage::plugin());
    }
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_asynchronous_uri_scheme_protocol(web_runtime::SCHEME, web_runtime::protocol)
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            // Leftover .part files from a crash/kill mid-download; off the startup path.
            let downloads = data_dir.join("tmp").join("downloads");
            std::thread::spawn(move || {
                if let Err(e) = std::fs::remove_dir_all(&downloads) {
                    if e.kind() != std::io::ErrorKind::NotFound {
                        eprintln!("[startup] could not clean {}: {e}", downloads.display());
                    }
                }
            });
            #[cfg(target_os = "macos")]
            install_macos_menu(app, settings::load_settings(&data_dir).auto_save)?;
            app.manage(AppState::new(data_dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fs_ops::set_workspace,
            fs_ops::list_dir,
            fs_ops::list_all_files,
            fs_ops::read_file,
            fs_ops::write_file,
            fs_ops::create_entry,
            fs_ops::rename_entry,
            fs_ops::delete_entry,
            fs_ops::register_single_file,
            fs_ops::sample_workspace,
            fs_ops::projects_list,
            fs_ops::project_create,
            storage::storage_status,
            storage::storage_request,
            app_update::app_install_update,
            app_update::app_apply_update,
            fs_ops::close_workspace,
            fs_ops::open_new_window,
            fs_ops::startup_folder,
            menu_set_auto_save,
            runtime_mgr::app_check_update,
            web_runtime::webrun_stdin,
            web_runtime::webrun_end,
            android_java::java_run,
            android_java::java_stdin,
            android_java::java_stop,
            search::search_in_workspace,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            runtime_mgr::runtime_get_catalog,
            runner::runtime_versions,
            runtime_mgr::runtime_install,
            runtime_mgr::runtime_cancel_install,
            runtime_mgr::runtime_uninstall,
            runner::runner_build_command,
            runner::runner_detect_project,
            settings::settings_get,
            settings::settings_update,
            settings::session_get,
            settings::session_save,
        ])
        .build(tauri::generate_context!());

    match app {
        Ok(app) => app.run(|handle, event| {
            if let RunEvent::Exit = event {
                pty::kill_all(&handle.state::<AppState>());
            }
        }),
        Err(e) => {
            eprintln!("LazyEditor failed to start: {e}");
            std::process::exit(1);
        }
    }
}
