# Changelog — LazyEditor

Semua perubahan penting pada proyek **LazyEditor** dicatat di sini mengikuti format [Keep a Changelog](https://keepachangelog.com/id-ID/1.1.0/) dan [Semantic Versioning](https://semver.org/).

## [Unreleased] — Fase 1 MVP (`v0.1.0`)
### Added (2026-12-26 — implementasi awal seluruh Sprint 1–5)
- **Backend Rust:** `error.rs` (15 kode `ApiError`), `state.rs`, `path_guard.rs` (canonicalize + `starts_with`, proteksi symlink & root), `fs_ops.rs` (atomic write `.tmp → fsync → rename`, guard biner/15 MB, CRUD, Quick Open list), `search.rs` (`ignore` + regex, kolom UTF-16), `pty.rs` (reader thread + batcher 16ms/16KB via `Channel`, aman untuk UTF-8 terpotong), `runtime_mgr.rs` (manifest cache/built-in, download HTTPS streaming + cancel + batas +10%, SHA-256 constant-time, ekstraksi anti Tar Slip, swap atomik + rollback, marker), `runner.rs` (quoting POSIX/PowerShell, deteksi `package`/main class Java, `-sourcepath`), `settings.rs` (settings/session atomik + fallback default).
- **Frontend Vanilla JS/CSS:** app shell Obsidian/Paper, CodeMirror 6 multi-tab dengan cache `EditorState`, lazy grammar Python/Java/JSON/Markdown, sliding tab indicator GPU, file tree lazy + context menu, workspace search, Quick Open, terminal xterm.js lazy + RAF write queue + multi-tab, ghost splitter, Runtime Manager (`scaleX` progress + shimmer), Run/Stop 1-klik + prompt install, Settings, Command Palette, toast, session restore, konfirmasi perubahan belum disimpan saat tutup tab/keluar.
- Menu macOS kustom: Cmd+W tidak lagi menutup jendela, Cmd+Q melewati cek perubahan belum disimpan.
- `register_single_file` command (file di luar workspace via dialog OS), field `remoteError` (katalog), `errorCode` (progress), status `installing`, penanda selesai OSC 7770 pada command Run.
- Test: 37 unit test Rust (`cargo test`), 4 test JS (`npm test`, `node:test` tanpa dependensi).

### Added (2026-12-26 — siap rilis: Android, runtime sistem, CI)
- **Run memakai runtime yang sudah terpasang di komputer** bila runtime portable belum ada: PATH + Homebrew, python.org, pyenv, nvm, Volta, asdf, SDKMAN, `JAVA_HOME`, `/usr/libexec/java_home`, JDK di `Program Files` (Adoptium/Oracle/Microsoft/Zulu/Corretto). Stub `/usr/bin/java` macOS dan alias Microsoft Store dilewati.
- **Run `.js` / `.mjs` / `.cjs` dengan Node.js.**
- `sample_workspace`: tombol **Coba contoh** membuat `Projects/Contoh` berisi `hello.py`, `Hello.java`, `hello.js` (interaktif). Workspace default di Android.
- **Android**: proyek `src-tauri/gen/android`, ikon adaptif, `adjustResize`, shell `/system/bin/sh`, navigasi bawah, sidebar laci + scrim, toolbar simbol di atas keyboard, target sentuh lebih besar, pesan Run khusus Android.
- Logo baru (`branding/`), ikon desktop & Android dibuat ulang; logo di README.
- GitHub Actions: `ci.yml` (3 OS), `release.yml` (installer + APK ke draft Release), `security.yml` (Strix).
- Signing APK rilis opsional lewat `keystore.properties`.
- Test: Rust 45 (pencarian runtime sistem, Java butuh `javac`+`java`, quoting Node, contoh proyek), JS 8 (ikon file), E2E 24 langkah termasuk skenario HP.

### Removed (2026-12-26)
- Ikon Tauri bawaan, ikon iOS/Windows Store, template `Docs/starter-config/*` kecuali contoh manifest, ikon & helper JS yang tidak dipakai, dependensi `@codemirror/theme-one-dark`, chip status runtime di layar welcome (menyesatkan setelah runtime sistem didukung).

### Fixed (2026-12-26)
- **Race terminal**: `pty_resize`/`pty_write` bisa terkirim sebelum `pty_spawn` selesai (toast "Tidak ditemukan: term-1" di perangkat lambat). Kini ditahan sampai PTY ada, lalu ukuran final dikirim sekali. Ditemukan di emulator, dikunci dengan test E2E spawn lambat (terbukti gagal tanpa perbaikan).
- **Toolbar simbol tidak muncul** di Android yang melaporkan keyboard/mouse fisik (`pointer: fine`). Android kini selalu dianggap perangkat sentuh; E2E HP berjalan tanpa `hasTouch` (terbukti gagal tanpa perbaikan).
- **Android edge-to-edge**: status bar menimpa title bar dan keyboard menutupi editor. `MainActivity` kini memberi padding sesuai inset status/navigation bar, notch, dan keyboard.
- **Ruang editor saat keyboard HP terbuka**: navigasi bawah, terminal, dan breadcrumb disembunyikan selama mengetik di editor (kembali saat editor tidak fokus); membuka file di HP tidak lagi memfokuskan editor otomatis (keyboard tidak muncul tiba-tiba, navigasi tetap terlihat).
- Save As file baru di Android (dialog sistem memberi `content://`): kini meminta nama file dan menyimpan di folder proyek.
- Label tab terminal (`sh` di Android, `bash` di Linux), strip hitam sisa baris terminal, indikator tab lebih lebar dari tab di perangkat sentuh, baris panjang di HP kini di-wrap otomatis, separator path Windows untuk proyek contoh.
- Test `install_archive_swaps_and_writes_marker` gagal sejak batas dekompresi ditambahkan (ukuran terpasang di test terlalu kecil).
- Lint clippy baru (`type_complexity`, `cloned_ref_to_slice_refs`).
- Lebar sidebar tersimpan bisa melebihi layar HP.

### Changed (2026-12-26 — redesign UI)
- UI dirombak ke layout editor standar: title bar overlay macOS (traffic lights di dalam bar), activity bar (Explorer/Cari/Runtime/Settings), sidebar, tab dengan ikon file + slot dirty/close, breadcrumb, panel terminal, status bar. Grid jarak 4px, ukuran baris/tab/bar konsisten.
- 7 tema (`onedark` default, `aurora`, `midnight`, `arctic`, `mocha`, `paper`, `sepia`) dengan syntax highlighting berwarna + palet ANSI terminal yang ikut tema; ganti tema memakai *fade* opacity-only. `obsidian` dihapus (settings lama otomatis kembali ke default).
- Ikon per jenis file (`src/assets/file-icons.js`) di explorer, tab, breadcrumb, Quick Open, hasil pencarian, dan Runtime Manager.
- `register_single_file` kini mengembalikan `isDir` dan tidak memasukkan folder ke allow-list.

### Added (2026-12-26 — redesign UI)
- Drag-and-drop folder/file ke jendela (overlay "Lepas untuk membuka").
- Highlight JavaScript/TypeScript/JSX/TSX/HTML/CSS, autocomplete kata dari dokumen, Go to Line (`Ctrl+G`, klik posisi di status bar), zoom font (`Mod+=/-/0`), `Mod+Shift+E`, Tutup Tab Lain / Semua Tab, Tutup Semua Folder, navigasi panah di file tree, Command Palette "Pilih Tema" dengan pratinjau langsung, galeri tema di Settings.
- Halaman penjelasan saat frontend dibuka di browser biasa (sebelumnya crash `Cannot read properties of undefined (reading 'invoke')`).

### Changed
- `README.md` ditulis ulang: fitur, platform, prasyarat, dev, build installer (lokasi output, Gatekeeper/SmartScreen, universal macOS), pintasan keyboard, pengujian, struktur, status.
- Scaffold `create-tauri-app` (Vanilla **TypeScript**) dikonversi ke Vanilla JS sesuai aturan proyek; `tsconfig.json`, `main.ts`, plugin `opener` dihapus.
- `reqwest` 0.13 (default TLS) → 0.12 `default-features = false, features = ["stream", "rustls-tls"]` (ADR-005). Edition 2024 → 2021. Release profile `opt-level = "s"`. Identifier `id.lazyeditor.app`, CSP ketat.
- Capabilities hanya `core:default`, `core:window:allow-destroy`, `dialog:allow-open`, `dialog:allow-save` (konfirmasi memakai modal in-app, bukan `dialog:ask/confirm`).

### Planned
- Core Tauri 2.0 + Rust backend (`lib.rs` mobile-ready) + Vanilla JS/CSS + CodeMirror 6.
- Tema *Obsidian Monochrome* & *Paper Monochrome* dengan sistem transisi GPU-only 60fps.
- File Explorer lazy-loaded, atomic save, proteksi path traversal, pencarian cepat (`ignore`), dan Quick Open.
- Terminal PTY multi-session (`portable-pty` + 16ms batching + `xterm.js` RAF queue).
- On-Demand Runtime Manager (`.tar.zst`, SHA-256 verify, cancel, safe extract, uninstall) untuk **Python** & **Java**.
- One-Click Run interaktif (`F5` / `Cmd+Ctrl+Enter`) & tombol Stop (`\x03`).
- Settings lokal, session restore, Command Palette, dan toast notification.

## [0.0.1-plan] — 2026-12-23
### Added
- Penetapan nama proyek **LazyEditor**, ruang lingkup MVP Desktop (macOS 12+ & Windows 10/11), serta penundaan sadar iOS & Claude Code.
- Penyusunan Starter Pack dokumentasi lengkap: `PRD.md`, `ARCHITECTURE.md`, `API.md`, `PROGRESS.md`, `DESIGN.md`, `MOTION_AND_PERFORMANCE.md`, `RUNTIME_SPEC.md`, `SECURITY.md`, `CODING_GUIDELINES.md`, `TESTING_AND_QA.md`, `ROADMAP.md`, `AGENT_GUIDE.md`, `MASTER_PROMPT.md`, `NEGATIVE_PROMPT.md`, `SETUP_GUIDE.md`, `TROUBLESHOOTING.md`, dan folder `starter-config/`.
