# Progress Tracker — LazyEditor

**Target Aktif:** `v0.2.8` (manifest sudah dinaikkan ke `0.2.8`, siap di-tag & rilis)  
**Status Saat Ini:** Kode `v0.2.8` fase 1–3 + polish tab/paste/import selesai & terverifikasi (JS unit test + build) → menunggu tag/push & QA perangkat asli (HP Android & desktop)

> Tandai `[x]` hanya jika fitur telah selesai **dan** lolos verifikasi minimal di `TESTING_AND_QA.md`.
> Legenda: `[x]` selesai & terverifikasi (test/build) • `[~]` kode selesai, menunggu QA manual GUI / perangkat • `[ ]` belum.

---

## Fase 0 — Persiapan & Perencanaan
- [x] Finalisasi konsep ultra-ringan *on-demand runtime* (target 5–20 MB)
- [x] Penetapan arsitektur Tauri 2.0 + Rust + Vanilla JS + CodeMirror 6 + xterm.js
- [x] Penetapan keputusan scope MVP (macOS Monterey+ & Windows 10/11 dulu; iOS & Claude Code di-skip sementara)
- [x] Verifikasi ketersediaan `cargo` / Rust di mesin dev
- [x] Penyusunan Starter Pack dokumentasi lengkap (PRD, Architecture, API, Design, Motion, Runtime, Security, Prompts)

---

## Fase 1 — MVP Desktop (`v0.1.0`)

### Sprint 1 — Fondasi Proyek & Kerangka Ultra-Smooth
- [x] Inisialisasi proyek `lazy-editor` (Tauri 2.0 + Vanilla JS + Vite dev bundler) — scaffold TS dikonversi ke Vanilla JS
- [x] Install frontend packages (`@tauri-apps/api`, `@tauri-apps/plugin-dialog`, `codemirror`, `@codemirror/lang-python`, `@codemirror/lang-java`, `@codemirror/theme-one-dark`, `@xterm/xterm`, `@xterm/addon-fit`)
- [x] Salin & sesuaikan `starter-config/` (`Cargo.toml`, `package.json`, `tauri.conf.json`, `capabilities/default.json`, `motion.css`, `.gitignore`)
- [x] Setup `src-tauri/src/error.rs`, `state.rs`, `path_guard.rs`, dan `lib.rs` mobile-ready
- [~] Bangun CSS Grid App Shell (`tokens.css`, `base.css`, `layout.css`, `components.css`, `motion.css`) dengan tema *Obsidian Monochrome*
- [~] Verifikasi `npm run tauri dev` terbuka mulus di bawah 1.5 detik tanpa warning kritis

### Sprint 2 — Editor, File Explorer & Atomic I/O
- [x] Implementasi `fs_ops.rs` (`set_workspace`, `list_dir`, `list_all_files`, `read_file`, `write_file` atomik, `create_entry`, `rename_entry`, `delete_entry`)
- [x] Implementasi `src/js/ipc.js` dan `src/js/store.js`
- [~] Implementasi `src/js/file-tree.js` dengan lazy folder expansion + event delegation + `DocumentFragment`
- [~] Implementasi `src/js/editor.js` (CodeMirror 6 + lazy-load language Python/Java + `EditorState` cache per tab)
- [~] Implementasi `src/js/tabs.js` dengan *sliding active indicator* (`translateX` + `scaleX`) dan dirty indicator `•`
- [~] Shortcut dasar: `Cmd/Ctrl+S`, `Cmd/Ctrl+W`, `Cmd/Ctrl+Tab`, `Cmd/Ctrl+B` (toggle sidebar), `Cmd/Ctrl+J` (toggle terminal)
- [~] Dialog konfirmasi *unsaved changes* sebelum menutup tab / keluar aplikasi

### Sprint 3 — Integrated Terminal (PTY) & Fast Search
- [x] Implementasi `pty.rs` (`portable-pty` + dedicated reader thread + **16ms / 16KB batching** + Tauri `Channel`)
- [~] Implementasi `src/js/terminal.js` (`xterm.js` + `FitAddon` lazy-initialized + RAF write queue + multi-tab terminal)
- [~] Smooth splitter resize (drag guide `transform` + throttled `fitAddon.fit()` saat `pointerup`)
- [x] Implementasi `search.rs` berbasis `ignore` crate
- [~] Implementasi `src/js/search-panel.js` & Quick Open (`Cmd/Ctrl+P`) dengan modal GPU scale-in

### Sprint 4 — On-Demand Runtime Manager & One-Click Run
- [x] Implementasi `runtime_mgr.rs`:
  - [x] Load katalog runtime & cache manifest lokal
  - [~] Download streaming `reqwest` (`rustls-tls`) ke `.tar.zst.part` (butuh artefak ter-hosting untuk uji nyata)
  - [~] Progress emitter throttled 80ms (`runtime://progress`)
  - [~] Cancel download & auto-cleanup file temp
  - [x] Verifikasi integritas **SHA-256** (`sha2`; hex encode manual tanpa crate `hex`)
  - [x] Safe `.tar.zst` extraction di `spawn_blocking` (Tar Slip protection + `chmod +x` di Unix)
  - [~] Uninstall runtime & hitung ruang disk yang dibebaskan
- [x] ~~Siapkan paket host rilis pertama di GitHub Releases (`Nazca13/lazy-editor-runtimes`):~~ *(diganti manifest bawaan dari build resmi `.tar.gz`/`.zip` di `runtime_mgr.rs`; repo terpisah tidak diperlukan)*
  - [x] ~~Python Portable `.tar.zst` (macOS Intel/ARM64 & Windows x64) + SHA-256~~ *(memakai `python-build-standalone` `.tar.gz` resmi)*
  - [x] ~~Java OpenJDK 21 `jlink` slim `.tar.zst` (termasuk `jdk.compiler`!) + SHA-256~~ *(memakai Eclipse Temurin JDK 21 `.tar.gz`/`.zip` resmi)*
  - [x] ~~Publish `runtime-manifest.json`~~ *(manifest bawaan `builtin-2026.12`; `LAZYEDITOR_MANIFEST_URL` opsional untuk override)*
- [~] Implementasi `src/js/runtime-ui.js` dengan progress bar `scaleX` 60fps
- [~] Implementasi `runner.rs` & `runner-ui.js`:
  - [x] Deteksi `.py` & `.java` + auto-save on run
  - [x] Shell quoting aman (POSIX single-quote & PowerShell call operator)
  - [x] Dukungan `package` & kompilasi Java ke `<app_data_dir>/tmp/java-build/`
  - [~] Tombol Stop (`\x03`) & prompt auto-install jika runtime belum terpasang

### Sprint 5 — Polish "Super Duper Smooth" & Rilis `v0.1.0`
- [~] Implementasi `settings.rs` & `settings-ui.js` (tema Obsidian/Paper, ukuran font, tab size, word wrap, reduced motion)
- [~] Implementasi `session_get`/`session_save` untuk restore cepat
- [~] Implementasi `command-palette.js` (`Cmd/Ctrl+Shift+P`) dan `toast.js`
- [ ] Audit animasi 60fps (DevTools Performance): 0 blur, 0 layout animation, tidak ada jank saat streaming stdout atau ekstraksi runtime
- [ ] Audit ukuran release binary (`npm run tauri build`) — pastikan **≤ 20 MB**
- [ ] Uji menyeluruh di macOS Monterey 12+ dan Windows 10/11 (cek `TESTING_AND_QA.md`)

---

## Fase 2 — Android (`v0.2.0` / `v0.3.0`)
- [x] `npx tauri android init` & konfigurasi NDK/Gradle
- [x] Adaptasi UI sentuh (toolbar simbol coding di atas soft keyboard: `{} () [] ; : = -> Tab`)
- [x] Integrasi runtime ringan Pyodide WASM untuk eksekusi offline cepat
- [x] Integrasi Java 21 (ECJ 3.38 + D8 di ART `dalvikvm`) & JavaScript bawaan app (Web Worker)
- [ ] R&D integrasi userland/PRoot (mirip pendekatan Termux) untuk Python/Java native + shell Android
- [ ] Uji performa pada HP Android RAM 3–4 GB

---

## Fase 3 — Ekspansi Bahasa & Evaluasi Lanjutan
- [ ] Tambah runtime **JavaScript / Node.js** (`.tar.zst`)
- [ ] Tambah runtime **C / C++** (`tcc` / `zig cc` slim `.tar.zst`)
- [ ] Tambah runtime **Go** (single archive `.tar.zst`)
- [ ] Opsional integrasi **Tree-sitter** untuk outline/symbol ringan
- [ ] Evaluasi ulang dukungan **iOS** (WASM + SSH client)
- [ ] Evaluasi ulang integrasi **Claude Code** / AI CLI assistant (perhatikan syarat minimal OS)

---

## Laporan Sesi

### 2026-12-26 — Implementasi awal Sprint 1–5 (agent: Claude Code)
**Urutan kerja (paling krusial → paling aman terakhir):** fondasi & config → keamanan path (`path_guard`) → I/O atomik (`fs_ops`) → PTY → search → runtime manager (download/SHA/ekstraksi) → runner → settings/session → frontend shell → editor/tabs/tree → terminal → runtime UI/runner UI → palette/settings → audit.

**Verifikasi otomatis (semua hijau):**
- `cargo check` ✅ • `cargo clippy --all-targets -- -D warnings` ✅ • `cargo fmt --check` ✅ (`rustfmt.toml`: `max_width = 120`)
- `cargo test` ✅ 37 test: path traversal/symlink/root guard, nama terlarang, atomic write + izin file, deteksi biner/CRLF/15 MB, sorting, Quick Open skip/limit, search case/regex/.gitignore/kolom UTF-16, UTF-8 split PTY, SHA-256 cocok/gagal, 7 varian Tar Slip, swap install + marker + hapus versi lama, parsing manifest contoh, quoting POSIX/PowerShell (spasi, `'`, `$()`, kutip lengkung), deteksi `package`/main class/source root, settings fallback/merge.
- `npm run build` ✅ (xterm, grammar Python/Java/JSON/Markdown jadi chunk lazy) • `npm test` ✅ 4 test fuzzy matcher.

**Keputusan & asumsi (1 baris masing-masing):**
- `reqwest` 0.12 + `rustls-tls` (scaffold 0.13 default = aws-lc/native, melanggar ADR-005).
- Crate `hex` tidak ditambah (hex encode 1 baris); `regex` ditambah (sudah jadi dependensi transitif `ignore`, dipakai untuk search regex & deteksi `package`).
- Dependensi npm baru: `@codemirror/lang-json`, `@codemirror/lang-markdown` (PRD F1, lazy-loaded); paket `@codemirror/state|view|language|commands` + `@lezer/highlight` hanya dideklarasikan eksplisit (sudah ada di tree).
- Konfirmasi (hapus, unsaved, install) memakai modal in-app → capability `dialog:allow-ask/confirm` tidak diperlukan.
- Menu macOS kustom: tanpa "Close Window" (Cmd+W = tutup tab), Quit lewat cek unsaved.
- Penanda selesai OSC 7770 dipakai untuk mengembalikan tombol Stop → Run (di Windows/ConPTY mungkin tidak terkirim → tombol kembali saat Stop diklik).
- Dev server dipaksa `127.0.0.1` (Node me-resolve `localhost` ke `::1`, `tauri dev` menunggu selamanya).

**Audit keamanan (review independen read-only + perbaikan):**
- HIGH diperbaiki: nama folder berisi karakter kontrol (`^U`) bisa membobol quoting Run karena command diketik ke line editor shell → `runner.rs` kini menolak karakter kontrol (+ test regresi).
- MEDIUM diperbaiki: rantai symlink di arsip runtime (`a -> .`, lalu `a/a/x -> ../..`) lolos cek leksikal dan `make_executable` mengikuti symlink keluar → kebijakan symlink baru + verifikasi akhir + tidak mengikuti symlink (+ test).
- LOW diperbaiki: `javac -proc:none`; rename beda-kapital tidak lagi bisa menimpa file lain di FS case-sensitive (cek dev+inode); manifest di-stream dengan batas; batas dekompresi (anti zstd bomb); validasi `id` di katalog.
- Dicatat (belum): tanda tangan manifest runtime (lihat `SECURITY.md` §4.7); output program bisa mencetak OSC 7770 palsu untuk mengembalikan tombol Run (tanpa kapabilitas tambahan).
- Skrip bantu `scripts/pack-runtime.sh` untuk mengemas artefak `.tar.zst` + mencetak entri manifest (SHA-256, ukuran) — sudah diuji dengan folder dummy.

**Belum / butuh tindakan pemilik proyek:**
- [x] ~~Bangun & hosting artefak runtime + `runtime-manifest.json` di `Nazca13/lazy-editor-runtimes` (tanpa ini tombol Pasang menampilkan `NETWORK_ERROR` manifest 404).~~ → tidak perlu lagi: Runtime Manager memakai build resmi (lihat CHANGELOG 0.1.0).
- [ ] QA manual GUI sesuai `TESTING_AND_QA.md` §2 (item bertanda `[~]`), audit 60fps DevTools, ukuran release build ≤ 20 MB, uji Windows 10/11.
- [x] Drag-and-drop file/folder ke jendela (selesai 2026-12-26, redesign UI).

### 2026-12-26 — Redesign UI, 7 tema, drag-and-drop (agent: Claude Code)
- [x] Layout editor standar + spacing 4px, ikon file per bahasa, 7 tema berwarna + fade, galeri tema & picker pratinjau.
- [x] Drag-and-drop folder/file (`register_single_file` → `isDir`), highlight JS/TS/HTML/CSS, autocomplete kata, Go to Line, zoom, perintah tab/explorer baru.
- [x] Guard saat dibuka di browser biasa (tanpa Tauri).
- Verifikasi: `npm run build` ✅ • `npm test` ✅ 8 test • E2E Playwright ✅ 19 langkah (termasuk ikon .py, pratinjau+simpan tema, drop file, galeri tema) • `cargo test`/`clippy`/`fmt`: lihat baris berikut.
- [~] Butuh cek manual di app asli: posisi traffic lights (`trafficLightPosition` 14,19) dengan title bar 38px, drag jendela lewat title bar, drop dari Finder/Explorer, Windows (title bar native tetap dipakai).

### 2026-12-26 (lanjutan) — Android, runtime sistem, rilis GitHub (agent: Claude Code)
- [x] Run pakai runtime sistem (Python/Java/Node) bila portable belum ada; Run `.js` via Node.
- [x] Proyek contoh `Projects/Contoh` (tombol Coba contoh; default di Android).
- [x] Android: `tauri android init`, ikon adaptif, manifest (`adjustResize`, tanpa TV), UI sentuh + toolbar simbol, shell Android.
- [x] Logo baru, file tak terpakai dihapus, README/SETUP_GUIDE/ROADMAP/TROUBLESHOOTING ditulis ulang.
- [x] Workflow CI, Release (desktop + APK), Security (Strix).
- Verifikasi akhir: `cargo fmt` ✅ • `clippy -D warnings` ✅ • `cargo test` ✅ 45 • `npm test` ✅ 8 • `npm run build` ✅ • E2E ✅ 26 langkah (2× berturut-turut, termasuk HP tanpa `hasTouch` dan spawn PTY lambat) • `npm run tauri build` ✅ • APK ARM64 + x86_64 ✅ • uji emulator Android 14 ✅.
- Artefak lokal: `release-artifacts/` (DMG macOS x64, APK debug ARM64 & x86_64, `SHA256SUMS.txt`); folder ini di-ignore git.
- [x] Installer macOS rilis: `LazyEditor_0.1.0_x64.dmg` **4,5 MB**, `.app` **7,4 MB** (target ≤ 20 MB). App rilis dijalankan: hidup stabil, proses utama ~31 MB RAM.
- [x] APK Android (debug) ARM64 & x86_64 dibangun lokal. Diuji di emulator Android 14 (Pixel 6, x86_64): instalasi bersih, peluncuran tanpa crash, Coba contoh, highlight, terminal `/system/bin/sh` (perintah jalan), dialog Run Android, simpan file, ganti tema, sesi dipulihkan. Bug yang ketemu di perangkat (race PTY, deteksi sentuh, edge-to-edge, label terminal, Save As) sudah diperbaiki + test regresi.
- Catatan: ANR saat peluncuran pertama hanya muncul ketika CPU penuh oleh build paralel (renderer WebView baru start 46 dtk); diulang dengan CPU lega → normal.
- [ ] Butuh pemilik proyek: repo GitHub + push tag, secret `ANDROID_KEY_*` & `STRIX_LLM`/`LLM_API_KEY`, lisensi, hosting runtime portable, uji di HP fisik.

### 2026-12-26 (lanjutan) — Versi terlihat + Periksa Pembaruan (agent: Claude Code)
- [x] Dialog *Tentang LazyEditor* (versi, platform, lisensi, link GitHub), lencana versi di welcome + status bar, About native macOS berisi versi/copyright/website.
- [x] **Periksa Pembaruan** (`app_check_update`, GitHub Releases API): manual dari menu/palette/About, diam-diam 8 dtk setelah app dibuka (desktop saja); toast bisa diklik → halaman rilis via `tauri-plugin-opener` (scope `https://github.com/Nazca13/*`).
- [x] Satu sumber versi: `package.json` → vite `define`; `npm run version:set <versi>` menyamakan `tauri.conf.json` + `Cargo.toml`.
- [x] Test Rust yang Unix-only (symlink, karakter kontrol) diberi `#[cfg(unix)]` agar CI Windows hijau.
- Verifikasi: `cargo fmt` ✅ • `clippy -D warnings` ✅ • `cargo test` ✅ 55 (1 ignored) • `npm test` ✅ 15 • `npm run build` ✅ • E2E ✅ 36 langkah (termasuk About + toast pembaruan membuka halaman rilis).
- [~] Butuh cek di app asli: About native macOS, buka link di browser default, cek pembaruan setelah rilis v0.1.0 dipublikasikan.

### 2026-12-26 (lanjutan) — Rilis v0.1.0 di GitHub + fix app dobel (agent: Claude Code)
- [x] CI hijau di macOS/Windows/Ubuntu (`f59f850`, `19dfd19`); `checkout`/`setup-node` v5.
- [x] Tag `v0.1.0` di-push (pemilik). Run Release 1: token tanpa izin tulis (diubah pemilik di Settings → Actions) + `setup-android` gagal + runner macOS penuh. Run 2: build desktop sukses, upload/publish gagal → workflow dirombak (job `create-release`, upload via ID rilis, hapus draft duplikat).
- [x] App terbuka dobel → `tauri-plugin-single-instance` untuk peluncuran biasa (fokus jendela lama); proses Jendela Baru (`LAZYEDITOR_OPEN_FOLDER`) dilewati.
- Verifikasi: `cargo clippy -D warnings` ✅ • `cargo test` ✅ 55 • `cargo check` armv7/i686 Android ✅.
- [~] Butuh cek: klik ikon app dua kali di Windows/Linux/macOS → satu jendela saja; Jendela Baru tetap membuka jendela kedua.

### 2026-12-27 — Run Python/JS di Android + rapikan UI HP (agent: Claude Code)
- [x] Buka Proyek di HP tidak lagi membuat `hello.py` sendiri (picker proyek + Proyek baru).
- [x] Python (Pyodide 314.0.8, WebAssembly) & JavaScript jalan di dalam app Android: skema `lazyrt`, worker, panel Run dengan input, Problems, pemanasan di latar.
- [x] Diuji di emulator Android 14: unduh Pyodide asli → `input()` dijawab setelah 45 dtk → "Halo, Budi!". Temuan & perbaikan: DNS emulator 20 dtk (timeout 45 dtk + IPv4 dulu), wry memutus respons > 30 dtk (stdin 202 + poll ulang).
- [x] UI: welcome HP, Runtime Manager Indonesia, Stop hanya saat jalan, garis indentasi.
- Verifikasi: `cargo clippy -D warnings` ✅ • `cargo test` ✅ 59 • `npm test` ✅ 15 • `npm run build` ✅ • E2E ✅ 39 langkah (Pyodide asli di Chrome, dua kali Run Python, JS + prompt).
- [~] Di emulator memuat Python 75–176 dtk (tanpa GPU); perlu diukur di HP asli.
- [x] **Java 21 di HP**: ECJ 3.38 + D8 dibundel (±7 MB), dijalankan `dalvikvm` ART sebagai proses anak. Diuji di emulator: `Hello.java` (Scanner) → "Halo, Dewi!". Temuan: ECJ 3.40+ butuh `Runtime.version()` (tidak ada di ART) → 3.38; `javax.lang.model.SourceVersion` → enum sendiri; stub bootstrap lambda/concat/record → D8 desugar; dex harus read-only (Android 14); `dalvikvm` ada di APEX ART. Emulator 1 vCPU: 45 dtk per Run (berebut dengan WebView); lewat `run-as`: kompilasi 0,8 dtk + D8 1,7 dtk + start 0,4 dtk.

### 2026-12-27 (lanjutan) — v0.2.0 terbit, persiapan v0.2.1 (agent: Claude Code)
- [x] v0.2.0 terbit: Windows 2,9 MB, macOS 8,2 MB, Linux 4,3 MB, APK universal 42,8 MB (4 ABI ±34 MB + Java 7,3 MB). Semua link README 206.
- [x] Kunci rilis Android dibuat di `~/lazyeditor-android-key/` (di luar repo); pemilik mengisi secret `ANDROID_KEY_*`.
- [x] Release: APK per ABI (`--split-per-abi`, arm64/armv7/x86_64; `LazyEditor-android.apk` = arm64).
- [x] Notifikasi update: cek otomatis di Android + penanda menetap (☰, menu, lencana, Tentang). E2E ✅ 41 langkah.
- [x] Folder proyek `Penyimpanan internal › LazyEditor` (izin akses semua file via `StoragePlugin.kt`) + pindah otomatis dari folder privat. Diuji di emulator: izin → `Contoh` pindah → Proyek baru `tugas-1` → File baru `Main.java` → Run (Scanner) "Tahun depan 17".
- [x] Folder kosong di explorer kini bertuliskan + tombol File/Folder baru (penyebab "folder baru tidak bisa dibuka").
- [x] Pengaturan › Tentang & Pembaruan. Responsif 320 px–iPad 13" (`tests/e2e/responsive.cjs`). Sentuhan Android (tap highlight, hover nyangkut, overscroll).
- [~] v0.2.1 terbit dari `f29be68` (tag dibuat sebelum commit berikutnya): desktop saja, APK gagal di langkah tanda tangan (isi `ANDROID_KEY_BASE64` tidak valid). Langkah itu diperkuat (bersihkan spasi, validasi keytool, pesan per secret) → v0.2.2 berisi semua perbaikan + APK. WebView2 Windows: `embedBootstrapper` + installer offline.

### 2026-12-27 (lanjutan) — v0.2.3: UI HP bottom sheet + dialog update (agent: Claude Code)
- [x] Dialog jadi bottom sheet di HP, kartu runtime/pengaturan responsif, menu tidak lagi keluar layar (audit 320 px → iPad 13" tanpa overflow).
- [x] Update: dialog "Download sekarang" membuka installer/APK sesuai platform (`downloadUrl`); tes Rust `update_asset_per_platform`.
- [x] E2E diperbaiki: handler dialog update startup, `Stop:visible`. Verifikasi: `cargo clippy -D warnings` ✅ • `cargo test` ✅ 65 • `npm test` ✅ 15 • `npm run build` ✅ • E2E penuh + Pyodide asli ✅.
- [~] v0.2.2 tidak pernah di-tag (tag terakhir v0.2.1); semuanya ikut v0.2.3. Cek hasil run Release (APK, Windows, macOS) setelah tag.

### 2026-12-29 — Nyaman ngoding di HP: paste, Tab, keyboard, Java (agent: Claude Code)
- [x] `paste.js` (dibersihkan saat paste + tombol Tempel), Tab = terima saran, saran Java, keyboard turun → blur, Java nama file ≠ nama kelas, versi runtime di Tentang, link Ko-fi/Saweria, menu Window macOS.
- Verifikasi: `cargo clippy -D warnings` ✅ • `cargo test` ✅ 67 • `npm test` ✅ 20 • `npm run build` ✅ • E2E penuh + Pyodide asli ✅ (3 langkah HP baru) • audit responsif 320 px → iPad 13" tanpa overflow.
- [~] Belum terbukti di perangkat asli: perilaku keyboard Android (hanya disimulasikan lewat resize viewport), `Cmd+\`` (jendela baru adalah proses terpisah, mungkin tidak bisa dicycle), tombol Tempel (izin clipboard WebView).
- [ ] Tinggal: commit + tag v0.2.4 (versi sudah dinaikkan; push/tag sempat ditolak pengaman otomatis, menunggu keputusan pemilik).

### 2026-12-29 (lanjutan) — Logo baru + runner macOS → v0.2.5 (agent: Claude Code)
- [x] Logo lama dihapus total: `branding/*`, `src/assets/logo.png`, `src-tauri/icons/*`, mipmap Android semua diganti dari logo baru (tile putih membulat).
- [x] v0.2.4: Android/Windows/Linux sukses, macOS dibatalkan GitHub (kapasitas runner arm64) → tag v0.2.4 tidak pernah terbit; Release & CI sekarang `macos-15-intel`.
- [ ] Tinggal: commit + tag v0.2.5 oleh pemilik (push ditolak pengaman otomatis di sesi ini); hapus draft v0.2.4 di halaman Releases.

### 2026-12-29 (lanjutan) — v0.2.6: perbaikan buka proyek terakhir di Android (agent: Claude Code)
- [x] v0.2.5 terbit penuh (APK, DMG lewat `macos-15-intel`, Windows, Linux). README: tabel download dirapikan, perkiraan ukuran dihapus.
- [x] Android: path sesi/terakhir-dibuka dipetakan ke `LazyEditor/` setelah proyek privat dipindah; pesan jelas bila proyek terakhir gagal dibuka.
- [~] Penyebab masih dugaan; belum diuji di HP asli. Bila masih gagal, ambil pesan error persisnya.

### 2026-12-29 (lanjutan) — v0.2.8 fase 1: tombol aksi cepat di bilah simbol HP (agent: Claude Code)
- [x] Bilah simbol: outdent, komentar, Cari, Simpan, Gandakan baris, Hapus baris (baris yang sama, setelah ↶ ↷); label aria Indonesia. E2E ditambah.

### 2026-12-29 (lanjutan) — v0.2.8 fase 2: ketikan tidak hilang di HP (agent: Claude Code)
- [x] Saat halaman disembunyikan (`visibilitychange`/`pagehide`): file asli yang dirty langsung disimpan (jika Auto Save aktif) dan cadangan ditulis seketika. Auto Save default sudah `true` di `settings.rs` dan `settings-ui.js`/`store.js` (konsisten).
- [x] Hot exit: `backup.js` (murni, storage disuntikkan, batas 2 MB, buang tertua) + `localStorage` satu kunci; buffer Untitled dan file asli dirty (hanya bila Auto Save mati, dipulihkan hanya bila isi disk belum berubah) dipulihkan saat start dengan toast. Cadangan hilang saat disimpan/ditutup/dibuang.
- [~] Belum diuji di HP asli (dimatikan OS saat latar belakang). Dua jendela desktop berbagi satu kunci localStorage.

### 2026-12-29 (lanjutan) — v0.2.8 fase 3: tab seperti editor sungguhan (agent: Claude Code)
- [x] Buka lagi tab yang ditutup: `Mod+Shift+T`, palet "Tab: Buka lagi tab yang ditutup", menu File (macOS native `reopen-tab` dan menu dalam app/HP). Riwayat 10 file asli terakhir (`tab-order.js`, murni + `tests/js/tab-order.test.js`); file yang sudah hilang dilewati; tab yang hilang karena file dihapus/ditimpa tidak dicatat.
- [x] Menu konteks tab (klik kanan / tekan lama 500 ms di layar sentuh): Tutup, Tutup yang lain, Tutup di kanan, Tutup semua, Salin path, Buka lagi tab yang ditutup. Tab kotor ditanya satu per satu, Batal menghentikan sisanya. Menu dibagi dengan file tree lewat `context-menu.js`.
- [x] Urutkan tab dengan drag (pointer events, hanya `transform`); di layar sentuh drag aktif setelah tekan 300 ms lalu geser horizontal, geser cepat tetap menggulung strip. Urutan baru ikut tersimpan di sesi (`lazy:tabs:reordered`).
- [~] Tekan-lama dan drag sentuh belum diuji di HP asli (E2E desktop memakai mouse dan event `contextmenu`).
- [x] Polish tab/paste/import: `paste.js` (pertahankan ZWJ/ZWNJ + hapus soft hyphen `\u00AD`), `tabs.js` (drag `window` listeners, `Escape` cancel, `swallowClickUntil`/`suppressContextUntil`, `reopenClosed` pakai path aktif), `main.js` (import statis `clearRunProblems`, rapikan indentasi, perintah `close-right`), unit test & assertion E2E `smoke.cjs`. Manifest (`package.json`, `tauri.conf.json`, `Cargo.toml`) dinaikkan ke `0.2.8`.

## Log Keputusan Cepat (Decision Log)
| Tanggal | Keputusan | Alasan |
|---|---|---|
| 2026-12-23 | Gunakan Tauri 2.0 + Rust Core + Vanilla JS + CodeMirror 6 | Ukuran mini, ramah perangkat kentang, mudah ke Android |
| 2026-12-23 | Skip iOS & Claude Code untuk MVP | Fokus fondasi inti tanpa terhambat sandbox iOS / syarat macOS 13 |
| 2026-12-23 | Nama proyek resmi: **LazyEditor** | Menggambarkan "tinggal klik langsung run" |
| 2026-12-23 | Zero-blur, GPU-only 60fps transition standard | Jaminan transisi tetap super mulus di GPU lawas |
| 2026-12-26 | `reqwest` 0.12 `rustls-tls`, edition 2021, tanpa crate `hex` | Patuh ADR-005, biner ramping |
| 2026-12-26 | Menu macOS kustom (tanpa Close Window, Quit via frontend) | Cegah kehilangan perubahan belum disimpan |
| 2026-12-26 | OSC 7770 sebagai sinyal "Run selesai" | Tombol Stop/Run akurat tanpa shell integration berat |
| 2026-12-26 | UI gaya editor standar + 7 tema berwarna (menggantikan Obsidian Monochrome) | Permintaan pemilik: tampilan seperti code editor biasa, syntax berwarna |
| 2026-12-26 | Tema Aurora tanpa blur (gradien statis + panel transparan) | `backdrop-filter` dilarang: berat di GPU lawas |
| 2026-12-26 | Runtime sistem sebagai fallback Run | Artefak portable belum di-hosting; pemula sering sudah punya Python/Java/Node |
| 2026-12-26 | Workspace Android di folder aplikasi | Pemilih folder Android memberi URI `content://`, bukan path |
| 2026-12-26 | Run di Android ditunda (pesan jelas, bukan error) | Butuh Pyodide/PRoot; lebih baik jujur daripada crash |
| 2026-12-26 | Cek pembaruan lewat GitHub Releases API + link download (tanpa auto-updater) | Tanpa server/kunci tanda tangan updater; plugin opener jauh lebih kecil |
| 2026-12-26 | Single-instance hanya untuk peluncuran biasa | Jendela Baru sengaja proses terpisah (scope/terminal per jendela) |
| 2026-12-27 | Runtime Android di dalam app (Pyodide/WebView), bukan Termux/bundel | Android 10+ melarang eksekusi biner unduhan; APK tetap ±10 MB |
| 2026-12-27 | Java di HP: ECJ + D8 dibundel, dijalankan `dalvikvm` sebagai proses anak | Java asli & offline; Stop/System.exit aman; tanpa plugin native besar |
| 2026-12-29 | `tauri-plugin-updater` (hanya desktop) untuk pembaruan di dalam app | Pembaruan bertanda tangan + nyala ulang; plugin kecil (minisign + unzip), tanpa server sendiri (feed di GitHub Releases). Android memakai pemasang sistem lewat plugin Kotlin yang sudah ada |
