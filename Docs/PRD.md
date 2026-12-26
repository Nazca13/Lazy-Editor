# Product Requirements Document (PRD) — LazyEditor

**Produk:** LazyEditor  
**Versi PRD:** `1.0.0`  
**Target Rilis MVP:** `v0.1.0` (Fase 1 — Desktop)  
**Platform Aktif MVP:** macOS 12.0+ (Monterey ke atas, Intel & Apple Silicon) & Windows 10/11 (x64)  
**Platform Fase Lanjutan:** Android 9+ (Fase 2)  
**Ditunda Secara Sadar:** iOS & integrasi Claude Code (Fase 3 / pasca-MVP)

---

## 1. Latar Belakang & Pernyataan Masalah

Pengembang pemula, mahasiswa informatika, dan developer yang bekerja di laptop lawas (*low-spec*, RAM 4–8 GB, CPU dual-core, GPU terintegrasi tua) menghadapi tiga hambatan saat mulai ngoding:

1. **Friksi Instalasi Environment:** Untuk menjalankan program Python atau Java sederhana, pengguna harus mencari installer, mengatur `PATH`, memverifikasi versi JDK/Python, lalu mengatasi konflik environment.
2. **Editor Modern Terlalu Berat:** Editor berbasis Electron (seperti VS Code dengan banyak ekstensi) mudah memakan 600 MB–1.5 GB RAM, lambat dibuka pada SSD/HDD lama, dan menimbulkan lag pada transisi UI.
3. **Bloat Ukuran Aplikasi:** Bundling semua SDK/JDK secara langsung ke installer mendorong ukuran aplikasi menjadi >500 MB–1 GB, padahal pengguna sering hanya butuh 1–2 bahasa.

**Solusi LazyEditor:** Code editor desktop & mobile yang sangat ringan (installer awal **5–20 MB**), responsif dengan animasi **60fps**, dan memiliki **On-Demand Runtime Manager** terintegrasi sehingga pengguna cukup memilih bahasa → klik **Aktifkan** → klik **Run**.

---

## 2. Visi, Nilai Inti & Metrik Keberhasilan

### Visi Produk
> *"Buka aplikasi dalam hitungan kurang dari satu detik, pilih bahasa yang dibutuhkan, tulis kode, dan jalankan — tanpa instalasi manual dan tanpa membuat laptop kentang panas."*

### Key Performance Indicators (KPI) & Target Teknis MVP

| Metrik | Target Wajib MVP | Cara Ukur |
|---|---|---|
| Ukuran installer awal (`.dmg` / `.msi` / `.exe`) | **≤ 20 MB** (ideal 8–16 MB) | Build rilis ter-strip & LTO |
| Cold start hingga editor siap diketik | **< 1.2 detik** (SSD lawas) | Stopwatch / timestamp `DOMContentLoaded` → CM6 mount |
| Penggunaan RAM saat idle (1 file terbuka) | **≤ 120 MB** (total proses app + WebView) | Activity Monitor / Task Manager |
| Penggunaan CPU saat idle | **< 1% CPU** | Activity Monitor / Task Manager |
| Frame rate transisi UI (tab, drawer, modal, progress) | **60fps konsisten** (frame time ≤ 16.6ms) | Chrome/WebKit DevTools Performance Timeline |
| Kecepatan klik Run → output pertama (Python) | **< 400 ms** setelah runtime terpasang | Pengukuran `run_code` → output pertama di PTY |
| Kecepatan pencarian teks workspace (1.000 file) | **< 150 ms** | Benchmark command `search_in_workspace` |
| Waktu dekompresi runtime Python `.tar.zst` | **< 5 detik** | Log `runtime_mgr` |
| Ukuran paket Python (ringan / WASM) | **~7 MB** terkompresi | Ukuran arsip `.tar.zst` |
| Ukuran paket Java (OpenJDK slim `jlink`) | **~40–70 MB** terkompresi | Ukuran arsip `.tar.zst` |

---

## 3. Persona Pengguna

### Persona Utama — Raka (Mahasiswa Informatika, Perangkat Lawas)
- **Perangkat:** Laptop dual-core lama (Intel i5 lama / Celeron / Ryzen 3), macOS Monterey atau Windows 10, RAM 4–8 GB.
- **Kebutuhan:** Cepat mengerjakan tugas praktikum Python dan Java tanpa pusing setting `JAVA_HOME`, `javac`, atau virtual environment yang bentrok.
- **Frustrasi:** Laptop terasa lemot saat membuka IDE berat (IntelliJ / VS Code + ekstensi), kipas cepat kencang, UI patah-patah.

### Persona Sekunder — Dito (Freelancer / Pelajar Multi-Perangkat)
- **Perangkat:** Laptop kerja + HP Android untuk cek/edit cepat skrip.
- **Kebutuhan:** Editor cepat untuk membuka folder kecil, mencari potongan kode, tes skrip di terminal terintegrasi, dan pindah antar file tanpa lag.

---

## 4. Ruang Lingkup Fitur (MoSCoW)

### 4.1 MUST HAVE — Fase 1 (MVP Desktop)

#### F1. Core Code Editor (CodeMirror 6)
- Syntax highlighting untuk **Python** dan **Java** (serta plain text, JSON, Markdown dasar).
- Auto-indent, bracket matching, auto-close brackets, line numbers, active line highlight, word wrap toggle, dan indentation config (2/4 spasi atau tab).
- Multi-tab editor dengan indikator perubahan (*dirty dot* `•`), tutup tab (dengan peringatan jika belum disimpan), navigasi keyboard (`Cmd/Ctrl+S`, `Cmd/Ctrl+W`, `Cmd/Ctrl+Tab`, `Cmd/Ctrl+F`, `Cmd/Ctrl+Shift+P`).
- State CodeMirror (`EditorState` + riwayat undo/redo + posisi kursor + scroll) dipertahankan utuh saat berpindah tab.
- Tema gelap *Obsidian Monochrome* nyaman di mata (opsional toggle mode terang *Paper Monochrome* tanpa reload).
- Guard file biner & file raksasa (peringatan ramah di atas 5 MB, tolak edit teks mentah di atas 15 MB).

#### F2. File Explorer & Workspace Operations
- Pilih folder proyek via native dialog (`tauri-plugin-dialog`).
- Daftar file & folder **lazy-loaded** (isi subfolder hanya dibaca saat folder diperluas).
- Operasi file dasar: buat file baru, buat folder baru, rename, hapus (dengan konfirmasi), refresh.
- Penyimpanan atomik (`write tmp` → `rename`) agar file pengguna tidak korup saat aplikasi/baterai mati mendadak.
- Pencarian teks cepat lintas workspace menggunakan Rust `ignore` (menghormati `.gitignore`, melewati `node_modules`, `.git`, `target`, `dist`).
- Quick Open file finder (`Cmd/Ctrl+P`) dengan fuzzy match ringan di JS/Rust.

#### F3. On-Demand Runtime Manager
- Panel/modal **Runtime Manager** menampilkan status setiap bahasa: `Not Installed`, `Downloading (XX%)`, `Verifying`, `Extracting`, `Installed (vX.Y.Z)`, atau `Error`.
- **Fase 1 menyediakan 2 runtime aktif:**
  1. **Python** (mode **Portable CPython** default desktop; opsi **Pyodide WASM** ~7 MB tercatat di manifest untuk mode super hemat ruang & fondasi Fase 2/3).
  2. **Java** (OpenJDK slim hasil `jlink` mencakup `jdk.compiler` untuk `javac` + `java`).
- **3 slot roadmap tampil non-intrusif (`Coming Soon`):** JavaScript/Node.js, C/C++ (`tcc`/`zig cc`), dan Go.
- Unduhan *streaming* dengan **progress bar 60fps** (`scaleX`), kecepatan MB/s, ETA, serta tombol **Cancel**.
- Verifikasi integritas **SHA-256** wajib sebelum ekstraksi; gagal verifikasi → file sementara langsung dihapus.
- Ekstraksi `.tar.zst` di thread blocking (`spawn_blocking`) agar UI tidak pernah freeze.
- Fitur **Uninstall Runtime** (hapus folder versi terkait dan kembalikan ruang disk) & **Verify / Reinstall**.

#### F4. One-Click Run System
- Tombol **Run** (`F5` atau `Cmd/Ctrl+Enter`) otomatis mendeteksi bahasa dari ekstensi file aktif (`.py` → Python, `.java` → Java).
- Jika runtime bahasa tersebut belum terpasang, tampilkan prompt inline satu klik untuk langsung membuka Runtime Manager dan memasang runtime yang dibutuhkan.
- **Python Run:** Menjalankan file aktif menggunakan binary runtime lokal dengan `PYTHONUNBUFFERED=1` di terminal terintegrasi.
- **Java Run:** Mendukung kompilasi + eksekusi (`javac -d <build_dir> <file>` lalu `java -cp <build_dir> <MainClass>`) termasuk deteksi `package` dan class utama; tombol **Stop** (`Ctrl+C`) menghentikan proses seketika.
- Menyimpan file otomatis (opsional toggle, default `ON`) sebelum eksekusi.

#### F5. Integrated Universal Terminal (Desktop PTY)
- Terminal native asli OS via `portable-pty`: Zsh/Bash di macOS, PowerShell/CMD di Windows.
- UI terminal menggunakan `@xterm/xterm` + `@xterm/addon-fit`.
- Mendukung banyak sesi tab terminal (minimal 1 default, bisa tambah & tutup tab terminal).
- Input interaktif penuh (`input()` di Python, `Scanner(System.in)` di Java), warna ANSI, clear screen, copy/paste, dan resize sinkron.
- Output streaming di-batch **16ms / 16 KB** di sisi Rust dan di-flush via `requestAnimationFrame` di frontend agar command cepat seperti `ls -R` tidak membuat UI macet.
- Tombol **Stop** mengirim sinyal interrupt (`\x03` / SIGINT) ke PTY aktif.

#### F6. Experience "Super Duper Smooth" (Non-Negotiable UX Requirement)
- Semua transisi (buka/tutup sidebar, slide panel terminal, pindah tab, sliding indicator aktif, modal, command palette, toast, progress bar) berjalan pada **60fps GPU-composited**.
- Tidak ada lonjakan layout (*CLS / layout thrashing*) saat panel dibuka atau jendela di-resize.
- Micro-interaction responsif: feedback tekan tombol instan (80ms), fade-slide tab (140ms), modal scale-in (180ms), drawer slide (200ms).
- Menghormati pengaturan sistem `prefers-reduced-motion: reduce`.

### 4.2 SHOULD HAVE — Penyempurnaan Akhir Fase 1 (`v0.2.0`)
- Session restore (mengingat folder terakhir, tab terbuka, ukuran panel, dan tema).
- Status bar interaktif: posisi `Ln/Col`, encoding UTF-8, indentation, bahasa aktif, status runtime aktif, tombol toggle terminal/sidebar.
- Command Palette (`Cmd/Ctrl+Shift+P`) untuk navigasi cepat semua aksi tanpa mouse.
- Pengaturan ringan (`settings.json` lokal di `app_data_dir`): font size editor, font size terminal, tab size, auto-save on run, tema.
- Drag-and-drop file/folder ke dalam jendela aplikasi.

### 4.3 COULD HAVE — Fase 2 & Fase 3
- **Fase 2:** Build Android via Tauri 2.0 Mobile + integrasi userland/PRoot (pendekatan mirip Termux) untuk menjalankan Python/Java secara lokal di HP Android.
- **Fase 3:** Penambahan 3 runtime tersisa (**JavaScript/Node.js**, **C/C++ dengan `tcc`/`zig cc`**, **Go**), highlight inkremental Tree-sitter opsional untuk file besar, auto-updater aplikasi.

### 4.4 WON'T HAVE (Non-Goals MVP — Sengaja Di-skip)
- **Dukungan iOS di MVP:** Ditunda karena larangan eksekusi binary pihak ketiga oleh sandbox/App Store dan biaya Apple Developer ($99/tahun).
- **Integrasi Claude Code:** Ditunda sampai core editor stabil (juga mengingat syarat resmi minimal macOS 13.0 Ventura untuk installer native Claude Code).
- **Plugin/Extension Marketplace bebas:** Tidak diperlukan di MVP; menjaga aplikasi tetap ramping dan aman.
- **Git GUI penuh, Debugger (DAP) kompleks, LSP berat (Java `jdtls` / `pyright` bawaan):** Tidak dibundel agar RAM tidak meledak di perangkat kentang.
- **Sinkronisasi cloud / akun / login / telemetri:** LazyEditor berjalan 100% *local-first* tanpa kewajiban akun.

---

## 5. User Flows Utama

### Flow A — Pengguna Baru Pertama Kali Menjalankan Python
1. Buka LazyEditor → muncul *Welcome Screen* ultra-bersih (<1 detik) dengan 2 tombol: **Open Folder** & **New File** + badge kecil **Runtimes**.
2. User membuat `hello.py`, mengetik `name = input("Nama: "); print(f"Halo {name}")`, lalu menekan **Run (`F5`)**.
3. Sistem mendeteksi runtime Python belum terpasang → menampilkan dialog ringan: *"Python Portable belum aktif (~X MB). Pasang sekarang?"*.
4. User klik **Pasang & Jalankan** → download stream dengan progress bar 60fps (`scaleX`) → verifikasi SHA-256 → ekstrak `.tar.zst` → status berubah menjadi `Installed`.
5. Sistem otomatis membuka panel terminal (slide mulus 200ms) dan menjalankan file `hello.py`.
6. User mengetik namanya langsung di terminal → output tampil instan.

### Flow B — Menjalankan File Java
1. User membuka folder praktikum berisi `Main.java` (atau membuat file baru).
2. Klik **Run (`F5`)** → runtime Java (`jlink` OpenJDK) otomatis dipanggil.
3. Rust menyusun perintah `javac` ke folder cache sementara (agar workspace pengguna tetap bersih dari file `.class` jika diinginkan, atau opsi lokal) lalu menjalankan `java`.
4. Jika ada compile error, pesan error tampil jelas di terminal lengkap dengan nomor baris.

### Flow C — Mengganti Ukuran Panel & Berpindah Tab
1. User menyeret pemisah sidebar/terminal → garis panduan bergerak mulus 60fps via `transform` tanpa membuat CodeMirror/xterm patah-patah.
2. Saat `pointerup`, ukuran final diterapkan dan `fitAddon.fit()` dipanggil satu kali.
3. Klik antar tab file → indikator aktif meluncur mulus (`translateX` + `scaleX`), teks berganti instan tanpa re-parse syntax.

---

## 6. Kriteria Penerimaan (Acceptance Criteria) MVP

MVP **v0.1.0** dinyatakan siap rilis internal ketika:
- [ ] Build rilis macOS & Windows berukuran **≤ 20 MB**.
- [ ] Aplikasi bisa membuka folder, membaca/menyimpan/membuat/rename/hapus file secara atomik dan aman dari path traversal.
- [ ] Pencarian teks lintas workspace berjalan cepat tanpa membekukan UI.
- [ ] Runtime Manager bisa mengunduh, memverifikasi SHA-256, mengekstrak `.tar.zst`, membatalkan unduhan, dan menghapus runtime **Python** dan **Java**.
- [ ] Tombol **Run** mengeksekusi `.py` dan `.java` (termasuk input interaktif `input()` / `Scanner`) langsung di terminal PTY.
- [ ] Audit DevTools mengonfirmasi animasi utama (tab, sidebar, terminal drawer, modal, progress bar) tetap di **60fps** tanpa layout thrashing berat.
- [ ] Tidak ada error console tak tertangani, tidak ada panic Rust saat folder/file/runtime gagal diakses, dan seluruh teks antarmuka jelas serta responsif.

---

## 7. Risiko & Strategi Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Ukuran binary Rust membengkak karena dependensi | Melebihi target 20 MB | Aktifkan `lto = true`, `opt-level = "s"`, `strip = true`, `codegen-units = 1`, `panic = "abort"`, dan audit crate dengan `cargo bloat`. |
| Gatekeeper macOS memblokir binary hasil download | Python/Java gagal dijalankan | Hapus atribut `com.apple.quarantine` (opsional/panduan), set izin `0o755`, dan gunakan code signing saat rilis publik. |
| Antivirus Windows menandai binary portable | False positive | Gunakan binary resmi dari build pipeline transparan + checksum SHA-256 di manifest + tanda tangan rilis di tahap publik. |
| WebView lawas melambat saat animasi | Transisi terasa patah | Strict GPU-composited animations (`transform` & `opacity`), larangan `backdrop-filter: blur()`, batching IPC 16ms. |
| `javac` tidak ada di runtime Java `jlink` | Kode Java gagal compile | Wajib sertakan modul `jdk.compiler` saat membangun image `jlink` (bukan JRE murni). |
| Link unduhan runtime mati / corrupt | User gagal aktivasi bahasa | Manifest mendukung mirror fallback & validasi SHA-256 ketat + pembersihan otomatis file temp. |
