# CLAUDE.md

LazyEditor: ultra-light code editor — Tauri 2 (Rust) + **Vanilla JS/CSS** + CodeMirror 6 + xterm.js, with on-demand Python/Java runtimes. Specs live in `Docs/` and are the source of truth (priority: user prompt → `Docs/NEGATIVE_PROMPT.md` → `Docs/API.md` → `ARCHITECTURE.md`/`SECURITY.md` → `MOTION_AND_PERFORMANCE.md`/`DESIGN.md` → `PROGRESS.md`). Report progress in `Docs/PROGRESS.md` and `Docs/CHANGELOG.md`.

## Commands
```bash
npm run tauri dev          # app in dev mode (Vite on 127.0.0.1:1420)
npm run build              # Vite → dist/ (must pass after frontend changes)
npm test                   # node:test, tests/js/**/*.test.js (pure modules only)
npm run test:e2e           # UI smoke test, mocked IPC (needs `npm run dev` + PLAYWRIGHT_MODULE + Chrome)
node tests/e2e/responsive.cjs  # same setup: screenshots + overflow check from 320 px phones to 13" tablets
cd src-tauri && cargo test # Rust unit tests (must pass after backend changes)
cd src-tauri && cargo clippy --all-targets -- -D warnings && cargo fmt --check
npm run tauri build        # release bundle (target ≤ 20 MB)
```

## Hard rules (see Docs/NEGATIVE_PROMPT.md)
- No TypeScript, no frameworks, no Tailwind/Sass. Plain ES modules + JSDoc.
- Animate only `transform`/`opacity`; never `backdrop-filter`/`filter: blur`; progress bars use `scaleX`.
- Never `innerHTML` with dynamic data (static SVG from `src/assets/icons.js` only). Use `textContent`, `DocumentFragment`, event delegation.
- Every `ipc.*` call is wrapped in try/catch → `showError`. No empty catches without a comment saying where the error is reported.
- Rust: no `unwrap/expect` on I/O, network, PTY or user input; IPC structs use `#[serde(rename_all = "camelCase")]`; blocking work goes through `state::blocking` (spawn_blocking); PTY readers run on dedicated threads.
- Every frontend path goes through `path_guard::Scope` (`resolve_existing` follows symlinks for read/write; `resolve_entry` does not follow the last component — use it for delete/rename).
- Changing a command name/field: update `src-tauri/src/*`, `src/js/ipc.js` and `Docs/API.md` together.
- New npm packages / crates need a size/RAM justification.

## Layout
- `src-tauri/src/`: `lib.rs` (builder, command registry, macOS menu), `error.rs` (`LazyError` → `ApiError {code,message,detail}`), `state.rs` (`AppState`, `lock`, `blocking`), `path_guard.rs`, `fs_ops.rs` (also `atomic_write`, `workspace_walker`), `search.rs`, `pty.rs`, `runtime_mgr.rs`, `web_runtime.rs` (Android in-app runtimes), `runner.rs`, `settings.rs`.
- `src/js/`: `main.js` (bootstrap, shortcuts, session, quit flow), `ipc.js`, `store.js` (pub/sub), `editor.js` (one `EditorView`, `Map<path, EditorState>`), `tabs.js` (document lifecycle), `file-tree.js`, `search-panel.js` (search + generic `openPicker` + Quick Open), `terminal.js`, `runtime-ui.js`, `runner-ui.js`, `settings-ui.js`, `command-palette.js`, `dialog.js` (modal/choose/confirm/prompt), `motion.js`, `toast.js`, `fuzzy.js`.
- `src/styles/main.css` imports `tokens.css` (all colors), `motion.css`, `base.css`, `layout.css`, `components.css`.

## Non-obvious behavior
- Untitled buffers use keys `untitled:<name>`; save-as calls `register_single_file` (dialog pick = consent), so files outside the workspace stay writable.
- Run commands end with a private OSC `ESC]7770;<exit>BEL`; `terminal.js` swallows it and fires `onRunFinished` (Stop → Run). POSIX commands start with `\x15` (Ctrl+U).
- Runtime manifest defaults to the built-in list of official builds; env `LAZYEDITOR_MANIFEST_URL` (HTTPS only) overrides it.
- Dev server is pinned to `127.0.0.1`: Node resolves `localhost` to `::1` and `tauri dev` then hangs silently.
- macOS menu is custom (no "Close Window"; Quit emits `lazy://quit-requested`) so Cmd+W closes a tab and Cmd+Q respects unsaved changes.
- New Window / Duplicate Workspace spawn a separate process with env `LAZYEDITOR_OPEN_FOLDER`; only normal launches register `tauri-plugin-single-instance` (a second launch focuses `main`).
- Android runs code in-app (`web_runtime.rs` + `web-runner.js`): Pyodide files on the `lazyrt` scheme, stdin = sync XHR to `lazyrt://…/stdin/<run>` answered by `webrun_stdin`. wry on Android drops scheme responses held > 30 s, hence the 202 re-poll. `LAZYEDITOR_WEB_RUNTIMES=1` enables this on desktop for dev.
- Java on Android (`android_java.rs`): ECJ 3.38 + D8 from `assets/java` (built by `scripts/build-java-android.sh`, Gradle `preBuild`) run under ART `dalvikvm` as child processes. Dex files must be read-only; ECJ ≥ 3.40 needs `Runtime.version()` (missing on ART).
- Android projects live in `<internal storage>/LazyEditor` once "All files access" is granted (`storage.rs` decides, `StoragePlugin.kt` only asks); private `<app_data_dir>/Projects` is the fallback and is migrated.
- Hover styles are wrapped in `@media (hover: hover)`; touch gets `:active` feedback. `tests/e2e/responsive.cjs` audits 320 px → 13" tablets.
- Target WebView floor is Safari 15 (macOS 12): avoid `color-mix()`, `:has()`, and other Safari 16+ CSS.
