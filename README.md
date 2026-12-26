<p align="center">
  <img src="src/assets/logo.png" width="96" height="96" alt="Logo LazyEditor" />
</p>

<h1 align="center">LazyEditor</h1>

<p align="center">
  Code editor ringan untuk belajar dan ngoding di laptop maupun HP.<br />
  Buka folder, tulis kode, tekan <b>Run</b>.
</p>

<p align="center">
  <a href="https://github.com/Nazca13/lazy-editor/releases/latest"><b>Download</b></a> ·
  <a href="#mulai-dalam-1-menit">Mulai</a> ·
  <a href="#pintasan-keyboard">Pintasan</a> ·
  <a href="#untuk-developer">Developer</a> ·
  <a href="Docs/README.md">Dokumentasi</a>
</p>

---

LazyEditor dibangun dengan **Tauri 2 (Rust)**, UI **Vanilla JS/CSS**, editor **CodeMirror 6**, dan terminal **xterm.js**. Installer desktop kecil (target ≤ 20 MB) karena compiler tidak ikut dibundel: LazyEditor memakai Python/Java/Node.js yang sudah ada di komputer, atau mengunduh versi portable saat kamu membutuhkannya.

> **Status:** `v0.1.0` (pra-rilis). Desktop sudah bisa dipakai penuh; Android sudah bisa menulis kode, mengelola file, dan memakai terminal shell. Lihat [Roadmap](Docs/ROADMAP.md).

## Download

Ambil file sesuai perangkatmu di halaman **[Releases](https://github.com/Nazca13/lazy-editor/releases/latest)**:

| Perangkat | File | Cara pasang |
|---|---|---|
| macOS 12+ (Intel & Apple Silicon) | `LazyEditor_<versi>_universal.dmg` | Buka `.dmg`, seret **LazyEditor** ke **Applications**. |
| Windows 10/11 (64-bit) | `LazyEditor_<versi>_x64-setup.exe` atau `.msi` | Jalankan installer. WebView2 dipasang otomatis bila belum ada. |
| Linux (Ubuntu 22.04+ dan sejenisnya) | `.AppImage` / `.deb` / `.rpm` | AppImage: `chmod +x` lalu jalankan. `.deb`: `sudo apt install ./LazyEditor_*.deb`. |
| Android 7.0+ (ARM64) | `LazyEditor_<versi>_android.apk` | Buka file APK di HP, izinkan "instal dari sumber ini", lalu pasang. |

**Peringatan keamanan saat pertama dibuka.** Rilis awal belum ditandatangani sertifikat Apple/Microsoft:

- **macOS:** klik kanan aplikasi → **Open** → **Open**. Atau jalankan `xattr -dr com.apple.quarantine /Applications/LazyEditor.app`.
- **Windows:** di layar SmartScreen pilih **More info** → **Run anyway**.

## Mulai dalam 1 menit

1. Buka LazyEditor, lalu klik **Coba contoh**. Folder `Contoh` berisi `hello.py`, `Hello.java`, dan `hello.js` langsung terbuka.
2. Pilih salah satu file, tekan **Run** (atau `F5`). Program berjalan di terminal bawah dan kamu bisa mengetik input.
3. Untuk proyekmu sendiri: **Buka folder** (`Ctrl/Cmd+O`) atau seret folder ke jendela LazyEditor.

### Dari mana Python, Java, dan Node.js?

Saat kamu menekan Run, LazyEditor mencari runtime dengan urutan berikut:

1. **Runtime portable LazyEditor** yang dipasang lewat Runtime Manager (ikon kotak di sidebar kiri).
2. **Runtime yang sudah terpasang di komputer**: Python dari python.org, Homebrew, atau pyenv; JDK dari Adoptium, Oracle, Microsoft, Homebrew, atau SDKMAN; Node.js dari nodejs.org, Homebrew, nvm, atau Volta.
3. Kalau tidak ada keduanya, LazyEditor menawarkan pemasangan dan menunjukkan tempat mengunduhnya.

| File | Dijalankan dengan |
|---|---|
| `.py` | `python3` (Windows: `python` / `py`), output tanpa buffer agar `input()` langsung tampil |
| `.java` | `javac` lalu `java`. Mendukung `package`, kelas lain di folder yang sama, dan `Scanner(System.in)`. File `.class` disimpan di folder data aplikasi, bukan di proyekmu. |
| `.js`, `.mjs`, `.cjs` | `node` |

File yang belum disimpan otomatis disimpan sebelum Run (bisa dimatikan di Pengaturan). Tombol **Stop** menghentikan program.

## Fitur

| Area | Yang bisa kamu lakukan |
|---|---|
| Editor | Multi-tab, syntax highlighting berwarna (Python, Java, JavaScript/TypeScript termasuk JSX/TSX, HTML, CSS, JSON, Markdown), autocomplete kata, multi-cursor, cari & ganti, pergi ke baris, lipat kode, toggle komentar, pindah baris, zoom font. |
| File | Explorer dengan ikon per jenis file, buat/ganti nama/hapus, navigasi keyboard, drag-and-drop folder atau file, simpan atomik (file tidak rusak walau listrik mati saat menyimpan). |
| Cari | Cari teks di seluruh proyek (huruf besar/kecil, regex, menghormati `.gitignore`) dan Quick Open nama file. |
| Terminal | Terminal asli sistem (zsh/bash/PowerShell; Android: shell sistem), banyak tab, input interaktif penuh. |
| Tampilan | 7 tema dengan transisi halus: One Dark, Aurora, Midnight, Arctic, Mocha, Paper, Sepia. Ganti lewat Pengaturan atau Command Palette (pratinjau langsung). |
| HP & layar kecil | Navigasi bawah, sidebar laci yang menutup sendiri saat file dibuka, toolbar simbol kode di atas keyboard (`Tab { } ( ) [ ] " ' ; : =` dan panah), target sentuh lebih besar. |
| Lainnya | Command Palette untuk semua perintah, sesi dipulihkan saat dibuka lagi, peringatan perubahan belum disimpan saat menutup tab atau keluar. |

## Pintasan keyboard

`Mod` = `Cmd` di macOS, `Ctrl` di Windows/Linux.

| Pintasan | Aksi |
|---|---|
| `F5` atau `Mod+Enter` | Run file aktif |
| `Mod+P` | Cari file |
| `Mod+Shift+P` | Semua perintah (Command Palette) |
| `Mod+O` | Buka folder |
| `Mod+N` | File baru |
| `Mod+S` | Simpan |
| `Mod+W` | Tutup tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Tab berikutnya / sebelumnya |
| `Mod+Shift+E` | Explorer |
| `Mod+Shift+F` | Cari di seluruh proyek |
| `Mod+F` / `Mod+Alt+F` | Cari / ganti di file |
| `Ctrl+G` | Pergi ke baris |
| `Mod+D` | Pilih kemunculan berikutnya (multi-cursor) |
| `Mod+/` | Toggle komentar |
| `Alt+↑` / `Alt+↓` | Pindahkan baris |
| `Mod+=` / `Mod+-` / `Mod+0` | Perbesar / perkecil / reset font |
| `Mod+B` | Tampilkan/sembunyikan sidebar |
| `Mod+J` | Tampilkan/sembunyikan terminal |
| `Mod+,` | Pengaturan |

## Untuk developer

### Prasyarat

| Tool | Versi |
|---|---|
| Node.js + npm | 20 LTS atau lebih baru |
| Rust | stable terbaru ([rustup](https://rustup.rs)) |
| macOS | Xcode Command Line Tools (`xcode-select --install`) |
| Windows | Visual Studio C++ Build Tools (*Desktop development with C++*) |
| Linux | `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf` |
| Android (opsional) | Android SDK, NDK 27, JDK 17–24, target Rust `aarch64-linux-android` |

### Menjalankan

```bash
npm install
npm run tauri dev          # desktop, hot reload frontend
npm run tauri android dev  # Android (emulator atau HP via USB)
```

Membuka `http://127.0.0.1:1420` di browser biasa hanya menampilkan pesan bahwa LazyEditor harus berjalan sebagai aplikasi: akses file dan terminal butuh backend Tauri.

### Build installer

```bash
npm run tauri build                                   # installer untuk OS yang sedang dipakai
npm run tauri build -- --target universal-apple-darwin  # macOS Intel + Apple Silicon
npm run tauri android build -- --apk                  # APK Android
```

Hasil build ada di `src-tauri/target/release/bundle/` (desktop) dan `src-tauri/gen/android/app/build/outputs/apk/` (Android). Panduan lengkap, termasuk signing APK: [`Docs/SETUP_GUIDE.md`](Docs/SETUP_GUIDE.md).

### Rilis lewat GitHub

Push tag versi dan GitHub Actions membangun semua installer ke draft Release:

```bash
git tag v0.1.0 && git push origin v0.1.0
```

| Workflow | Isi |
|---|---|
| [`ci.yml`](.github/workflows/ci.yml) | `npm test`, build frontend, `cargo fmt`/`clippy`/`test` di macOS, Windows, Linux |
| [`release.yml`](.github/workflows/release.yml) | Installer macOS (universal), Windows, Linux + APK Android ke draft Release |
| [`security.yml`](.github/workflows/security.yml) | Pentest AI berbasis diff dengan [Strix](https://strix.ai) di setiap pull request |

Secret yang perlu diisi di repo: `STRIX_LLM` dan `LLM_API_KEY` (security scan); `ANDROID_KEY_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` (APK rilis bertanda tangan; tanpa ini APK rilis tidak bisa dipasang).

### Pengujian

```bash
npm test                                   # unit test JS (node:test)
npm run build                              # build frontend
cd src-tauri && cargo test                 # unit test Rust
cd src-tauri && cargo clippy --all-targets -- -D warnings && cargo fmt --check
npm run test:e2e                           # E2E UI desktop + HP (Playwright, IPC di-mock)
```

E2E butuh `npm run dev` berjalan, Google Chrome, dan env `PLAYWRIGHT_MODULE` yang menunjuk ke modul Playwright. Strategi lengkap: [`Docs/TESTING_AND_QA.md`](Docs/TESTING_AND_QA.md).

### Struktur proyek

```
lazy-editor/
├── src/                 Frontend (Vanilla JS + CSS, tanpa framework)
│   ├── js/              main, editor, tabs, file-tree, terminal, runner-ui, mobile, ...
│   ├── styles/          tokens (7 tema), motion, base, layout, components
│   └── assets/          ikon UI, ikon jenis file, logo
├── src-tauri/           Backend Rust (Tauri 2)
│   ├── src/             path_guard, fs_ops, search, pty, runtime_mgr, runner, settings
│   ├── icons/           ikon aplikasi desktop
│   └── gen/android/     proyek Android (Gradle)
├── branding/            logo sumber + ikon 1024 px (desktop & Android)
├── tests/               js/ (unit), e2e/ (Playwright)
├── scripts/             pack-runtime.sh (kemas runtime portable + entri manifest)
└── Docs/                spesifikasi: PRD, arsitektur, API, desain, keamanan, progres
```

Ganti logo: timpa `branding/logo_editor.png`, buat ulang `branding/app-icon-1024.png`, lalu jalankan `npx tauri icon branding/app-icon-1024.png -o src-tauri/icons`.

### Keamanan

- Semua path dari UI divalidasi `path_guard` (canonicalize, batas workspace, proteksi symlink).
- Runtime portable diverifikasi SHA-256 dan diekstrak dengan proteksi Tar Slip, symlink, dan batas ukuran.
- Jaringan hanya HTTPS (`rustls`), CSP ketat, capability Tauri seminimal mungkin.

Detail: [`Docs/SECURITY.md`](Docs/SECURITY.md).

### Kontribusi

Baca [`Docs/CODING_GUIDELINES.md`](Docs/CODING_GUIDELINES.md) dan [`Docs/NEGATIVE_PROMPT.md`](Docs/NEGATIVE_PROMPT.md). Aturan utama: tanpa TypeScript/framework/Tailwind, animasi hanya `transform`/`opacity`, tanpa `innerHTML` untuk data dinamis, dan perubahan command IPC harus memperbarui `src-tauri/src/*`, `src/js/ipc.js`, dan `Docs/API.md` bersamaan.

---

Dibuat oleh **Muhammad Diddar Al'Afzaal** ([`Nazca13`](https://github.com/Nazca13)).
# Lazy-Editor
