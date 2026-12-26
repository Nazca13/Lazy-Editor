# Architecture Blueprint — LazyEditor

**Arsitektur:** Tauri 2.0 Hybrid Native (Rust Core Engine + OS WebView Frontend)  
**Frontend:** Vanilla JavaScript (ES Modules, tanpa TypeScript) + Vanilla CSS (tanpa Tailwind)  
**Dev Bundler:** Vite (hanya untuk build-time → output static `dist/` tanpa overhead framework)  
**Backend:** Rust 2021 Edition (modular di `src-tauri/src/`)

---

## 1. Diagram Arsitektur Tingkat Tinggi

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                          OS WebView (Frontend)                          │
│                   Vanilla JS + Vanilla CSS (dist/)                      │
│                                                                         │
│  ┌──────────────┐  ┌────────────────────┐  ┌────────────────────────┐   │
│  │  File Tree   │  │   CodeMirror 6     │  │   Runtime Modal & UI   │   │
│  │  & Search UI │  │  (EditorState Map) │  │   (scaleX progress)    │   │
│  └──────┬───────┘  └─────────┬──────────┘  └───────────┬────────────┘   │
│         │                    │                         │                │
│  ┌──────┴────────────────────┴─────────────────────────┴────────────┐   │
│  │                  UI State Store + Motion Controller              │   │
│  │             (Event Delegation, RAF Scheduler, FLIP)              │   │
│  └──────────────────────────┬───────────────────────────────────────┘   │
│                             │                                           │
│  ┌──────────────────────────┴───────────┐   ┌───────────────────────┐   │
│  │  src/js/ipc.js (Typed-by-Convention) │   │  xterm.js + FitAddon  │   │
│  │  invoke() / listen() wrapper         │   │  (RAF write batcher)  │   │
│  └──────────────────────────┬───────────┘   └───────────▲───────────┘   │
└─────────────────────────────┼───────────────────────────┼───────────────┘
                              │ Tauri 2.0 IPC Bridge      │ Batched Stream
                              │ (Commands + Events/Chan)  │ (16ms / 16KB)
┌─────────────────────────────▼───────────────────────────┴───────────────┐
│                         Rust Backend (src-tauri)                        │
│                                                                         │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ lib.rs  (Builder, State Registry, Mobile Entrypoint, Commands)    │  │
│  └──┬──────────────┬─────────────────┬──────────────────┬────────────┘  │
│     │              │                 │                  │               │
│  ┌──▼───────┐  ┌───▼──────────┐  ┌───▼────────────┐  ┌──▼────────────┐  │
│  │ fs_ops   │  │   search     │  │    pty.rs      │  │ runtime_mgr   │  │
│  │ Atomic   │  │ ignore crate │  │ portable-pty   │  │ reqwest+rustls│  │
│  │ PathGuard│  │ fast ripgrep │  │ session map    │  │ sha2 + tar    │  │
│  │ BinaryChk│  │              │  │ 16ms flush buf │  │ zstd unpack   │  │
│  └──┬───────┘  └───┬──────────┘  └───┬────────────┘  └──┬────────────┘  │
│     │              │                 │                  │               │
│  ┌──▼──────────────▼─────────────────▼──────────────────▼────────────┐  │
│  │  runner.rs (One-Click Python / Java Command Builder & Env Inject) │  │
│  │  settings.rs (Local JSON Settings & Session State Persistence)    │  │
│  │  error.rs (Unified LazyError → Serializable IPC Error Payload)    │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────┬──────────────────────────────────────┘
                                   │
                    ┌──────────────▼──────────────┐
                    │         Host OS Layer       │
                    │  macOS 12+ / Windows 10-11  │
                    │  • File System & app_data   │
                    │  • Zsh/Bash / PowerShell    │
                    │  • Local Portable Runtimes  │
                    │    (python3, javac, java)   │
                    └─────────────────────────────┘
```

---

## 2. Keputusan Arsitektur (ADR — Architecture Decision Records)

### ADR-001: Tauri 2.0 dibanding Electron / Neutralinojs
- **Keputusan:** Pilih **Tauri 2.0**.
- **Alasan:** Electron membawa Chromium + Node.js (~150 MB+ baseline & RAM boros). Tauri 2.0 memakai WebView bawaan OS (WKWebView di macOS, WebView2 di Windows), memberi biner mini (5–20 MB), akses backend Rust native yang aman, dan satu jalur kode menuju **Android** di Fase 2.

### ADR-002: CodeMirror 6 + Vanilla JS dibanding Pure Rust UI (`egui` / `iced` / `GPUI`) atau Monaco
- **Keputusan:** Gunakan **CodeMirror 6** di atas **Vanilla JS + Vanilla CSS**.
- **Alasan:**
  - *Monaco* terlalu besar & boros RAM untuk perangkat kentang dan kurang ramah layar sentuh.
  - *Pure Rust UI* memaksa pembangunan ulang text-shaping, IME, selection loupe, dan scroll physics (terutama untuk Android nanti), plus rawan glitch shader WGPU/OpenGL di GPU lawas.
  - *CodeMirror 6* berukuran ratusan KB, mendukung viewport-only rendering, IME/touch solid, dan membiarkan frontend ditulis ultra-tipis tanpa framework berat.

### ADR-003: Vite (Dev-Only) untuk Frontend Vanilla JS
- **Keputusan:** Gunakan **Vite** hanya sebagai bundler build-time untuk `src/` → `dist/`, tanpa React/Vue/Svelte dan tanpa TypeScript.
- **Alasan:** `codemirror` dan `@xterm/xterm` didistribusikan sebagai modul npm dengan *bare specifiers* (`import { ... } from "codemirror"`). Vite menyelesaikan modul tersebut, membundel CSS xterm, melakukan tree-shaking + minifikasi, dan **0 byte** runtime Vite ikut masuk ke aplikasi akhir.

### ADR-004: On-Demand `.tar.zst` Runtimes (Bukan Bundled SDK)
- **Keputusan:** Tidak menyertakan binary compiler di dalam installer utama.
- **Alasan:** JDK + CPython + runtime tambahan akan menembus 400–900 MB. Format `.tar.zst` memberi rasio kompresi tinggi sekaligus kecepatan dekompresi sangat cepat di CPU dual-core lawas.

### ADR-005: `rustls-tls` pada `reqwest`
- **Keputusan:** Gunakan `default-features = false, features = ["stream", "rustls-tls"]`.
- **Alasan:** Menghilangkan dependensi `openssl-sys` yang sering gagal cross-compile atau bentrok versi di Windows & macOS Monterey.

### ADR-006: `lib.rs` Entrypoint (Mobile-Ready)
- **Keputusan:** Semua registrasi Tauri builder dan command diletakkan di `src-tauri/src/lib.rs` dengan `#[cfg_attr(mobile, tauri::mobile_entry_point)]`, sementara `main.rs` hanya memanggil `lazy_editor_lib::run()`.
- **Alasan:** Persiapan gratis untuk Fase 2 Android (`tauri android init`) tanpa refactor arsitektur.

### ADR-007: Batched Streaming PTY (16ms / 16 KB)
- **Keputusan:** Thread pembaca PTY tidak memanggil `emit()` setiap kali `read()` mengembalikan beberapa byte. Output diakumulasi dalam buffer dan dikirim maksimal setiap **16 ms** (selaras 60Hz) atau segera saat mencapai **16 KB**.
- **Alasan:** Mencegah badai IPC saat perintah membanjiri stdout (misalnya `while True: print("x")`), menjaga UI tetap 60fps dan tombol **Stop** selalu responsif.

### ADR-008: GPU-Only Motion & Zero Blur Policy
- **Keputusan:** Semua transisi UI hanya memanipulasi `transform` dan `opacity`; melarang `backdrop-filter: blur()` dan animasi layout (`width`, `height`, `top`, `left`, `margin`).
- **Alasan:** GPU terintegrasi lama (contoh: Intel HD Graphics lawas) mengalami *frame drop* tajam saat melakukan compositing blur multi-lapis.

---

## 3. Struktur Folder Proyek Final (`lazy-editor/`)

```text
lazy-editor/
├── index.html                        # Shell HTML tunggal (root mount UI)
├── package.json                      # Dependencies CM6, xterm.js, Tauri API, Vite
├── vite.config.js                    # Config Vite minimal (root: src/ atau public)
├── .gitignore
├── src/                              # Frontend 100% Vanilla JS + Vanilla CSS
│   ├── styles/
│   │   ├── tokens.css                # Palet Obsidian/Paper, spacing, typography, z-index
│   │   ├── motion.css                # Kurva easing, durasi, keyframe GPU-only, reduced-motion
│   │   ├── base.css                  # Reset ringan, scrollbar ramping, focus ring
│   │   ├── layout.css                # CSS Grid app shell, titlebar, sidebar, editor, statusbar
│   │   └── components.css            # File tree, tabs, buttons, modals, toast, runtime cards
│   ├── js/
│   │   ├── main.js                   # Entrypoint bootstrap, hydrate state, bind shortcuts
│   │   ├── store.js                  # Pub/sub state store ringan (tanpa library eksternal)
│   │   ├── ipc.js                    # Wrapper tunggal ke invoke()/listen() Tauri
│   │   ├── motion.js                 # Helper FLIP, sliding tab indicator, RAF resize scheduler
│   │   ├── editor.js                 # Manager CodeMirror 6 + EditorState cache per tab
│   │   ├── tabs.js                   # Multi-tab bar, dirty state, keyboard switching
│   │   ├── file-tree.js              # Lazy-loaded file tree + event delegation + context menu
│   │   ├── search-panel.js           # Workspace text search & Quick Open (Cmd/Ctrl+P)
│   │   ├── terminal.js               # Multi-session xterm.js + FitAddon + RAF write queue
│   │   ├── runtime-ui.js             # Modal Runtime Manager + scaleX progress bar
│   │   ├── runner-ui.js              # Tombol Run/Stop + auto-prompt install runtime
│   │   ├── command-palette.js        # Palette aksi cepat (Cmd/Ctrl+Shift+P)
│   │   ├── settings-ui.js            # Modal pengaturan lokal + toggle tema
│   │   └── toast.js                  # Notifikasi ringan auto-dismiss (GPU slide)
│   └── assets/
│       └── icons.js                  # Inline SVG icon sprite ultra-ringan (<10 KB, nol font icon)
│
└── src-tauri/                        # Backend 100% Rust
    ├── Cargo.toml
    ├── Cargo.lock
    ├── build.rs
    ├── tauri.conf.json
    ├── capabilities/
    │   └── default.json              # Tauri 2.0 least-privilege permissions
    ├── icons/                        # Ikon aplikasi (.icns, .ico, .png)
    └── src/
        ├── main.rs                   # Thin wrapper memanggil lazy_editor_lib::run()
        ├── lib.rs                    # Setup Tauri Builder, managed state, invoke_handler
        ├── error.rs                  # LazyError enum + Serialize ke ApiErrorPayload
        ├── state.rs                  # AppState (workspace root, PTY map, download cancel flags)
        ├── path_guard.rs             # Canonicalize & path traversal validation
        ├── fs_ops.rs                 # CRUD file/folder, lazy dir list, atomic write, binary check
        ├── search.rs                 # Pencarian teks cepat berbasis `ignore` crate
        ├── pty.rs                    # Manajemen multi-session portable-pty + 16ms batcher
        ├── runtime_mgr.rs            # Manifest fetch, download stream, cancel, SHA-256, tar.zst
        ├── runner.rs                 # Builder command Python/Java + temp build dir management
        └── settings.rs               # Persistensi settings.json & session.json di app_data_dir
```

---

## 4. Manajemen Data Lokal (`app_data_dir`)

Semua data runtime, cache, dan pengaturan pengguna disimpan di direktori data aplikasi OS (bukan di dalam folder `.app` atau `Program Files` yang sering read-only):

- **macOS:** `~/Library/Application Support/id.lazyeditor.app/`
- **Windows:** `%APPDATA%\id.lazyeditor.app\`

```text
<app_data_dir>/
├── settings.json                     # Preferensi UI, font, tema, auto-save on run
├── session.json                      # Workspace terakhir, tab aktif, ukuran panel
├── runtimes/
│   ├── manifest-cache.json           # Cache lokal manifest runtime terbaru
│   ├── python/
│   │   └── 3.12.8/                   # Hasil ekstrak runtime Python (bin/python3 atau python.exe)
│   └── java/
│       └── 21.0.5-slim/              # Hasil ekstrak OpenJDK jlink (bin/javac, bin/java)
├── tmp/
│   ├── downloads/                    # File .tar.zst.part saat sedang diunduh (auto-clean)
│   └── java-build/                   # Output .class hasil kompilasi Run sementara (per workspace hash)
└── logs/
    └── lazyeditor.log                # Log ringan ter-rotasi (opsional debug, maks 2 MB)
```

---

## 5. Arsitektur Concurrency & Threading Rust

| Tugas | Eksekutor | Alasan |
|---|---|---|
| Operasi file kecil (`read_file`, `write_file`, `list_dir`) | `tokio::task::spawn_blocking` atau async ringan | Tidak memblokir event loop IPC saat disk HDD tua sedang sibuk. |
| Pencarian teks workspace (`search_in_workspace`) | `tokio::task::spawn_blocking` + `ignore::WalkBuilder` | CPU-bound + I/O-bound; berjalan paralel dengan pembatasan hasil & cancellation flag. |
| Unduhan `.tar.zst` | `tokio::spawn` async task (`reqwest::bytes_stream`) | Non-blocking network I/O; mengirim progress throttled setiap **80ms** atau **+1%** ke UI. |
| Verifikasi SHA-256 & ekstraksi `.tar.zst` | `tokio::task::spawn_blocking` | Komputasi berat; harus terpisah dari thread UI dan Tokio async worker. |
| PTY Reader Loop | Dedicated OS thread (`std::thread::spawn`) per sesi | `portable-pty` reader bersifat synchronous blocking; tidak boleh diletakkan di Tokio thread pool! |
| PTY Batch Flusher | `std::sync::mpsc::recv_timeout(16ms)` atau timer loop | Menggabungkan potongan byte hingga 16 KB / 16 ms sebelum dikirim ke WebView via `Channel`. |

---

## 6. Strategi Performa Startup (Target < 1.2 Detik)

1. **HTML/CSS awal minimal:** shell aplikasi (titlebar, sidebar kosong, editor container, status bar) dirender langsung dari DOM statis tanpa menunggu panggilan Rust.
2. **Lazy Load Language Packs:** CodeMirror 6 dimulai dengan plain text; `@codemirror/lang-python` dan `@codemirror/lang-java` di-import dinamis (`import()`) hanya saat file `.py` atau `.java` dibuka pertama kali.
3. **Lazy Init xterm.js:** Instance `Terminal` hanya dibuat ketika panel terminal pertama kali dibuka atau saat tombol **Run** ditekan (hemat ~20–30 ms boot time dan ~10–15 MB RAM saat hanya membaca kode!).
4. **Deferred Session Hydration:** Setelah first paint (`requestAnimationFrame`), frontend baru memanggil `get_settings`, `list_installed_runtimes`, dan membuka kembali folder terakhir secara asinkron.
5. **No Blocking Network on Boot:** Aplikasi **tidak pernah** menghubungi internet saat startup; manifest runtime hanya di-fetch saat user membuka modal Runtime Manager atau menekan Run pada bahasa yang belum terpasang.
