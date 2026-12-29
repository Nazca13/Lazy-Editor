<p align="center">
  <img src="src/assets/logo.png" width="112" height="112" alt="Logo LazyEditor" />
</p>

<h1 align="center">LazyEditor</h1>

<p align="center">
  Code editor ringan untuk belajar dan ngoding, di laptop maupun HP.<br />
  Buka folder, tulis kode, tekan <b>Run</b>. Selesai.
</p>

<p align="center">
  <a href="https://github.com/Nazca13/Lazy-Editor/releases/latest"><img alt="Rilis terbaru" src="https://img.shields.io/github/v/release/Nazca13/Lazy-Editor?label=rilis&color=528bff"></a>
  <a href="https://github.com/Nazca13/Lazy-Editor/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/Nazca13/Lazy-Editor/ci.yml?label=CI"></a>
  <a href="LICENSE"><img alt="Lisensi MIT" src="https://img.shields.io/badge/lisensi-MIT-98c379"></a>
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-c678dd">
  <a href="https://ko-fi.com/nazca13"><img alt="Dukung di Ko-fi" src="https://img.shields.io/badge/Ko--fi-dukung-ff5e5b?logo=ko-fi&logoColor=white"></a>
  <a href="https://saweria.co/Nazca13"><img alt="Dukung di Saweria" src="https://img.shields.io/badge/Saweria-dukung-faae2b"></a>
</p>

---

## ⬇️ Download

Pilih perangkatmu, klik, pasang. Tidak perlu setup apa pun.

| Perangkat | Unduh | Pilihan lain |
|---|---|---|
| 🪟 **Windows** 10/11 (64-bit) | [**Installer (.exe)**](https://github.com/Nazca13/Lazy-Editor/releases/latest/download/LazyEditor-windows-x64-setup.exe) | [.msi](https://github.com/Nazca13/Lazy-Editor/releases/latest/download/LazyEditor-windows-x64.msi) · [offline (WebView2 sudah termasuk)](https://github.com/Nazca13/Lazy-Editor/releases/latest/download/LazyEditor-windows-x64-offline-setup.exe) |
| 🍎 **macOS** 12+ (Intel & Apple Silicon) | [**Disk image (.dmg)**](https://github.com/Nazca13/Lazy-Editor/releases/latest/download/LazyEditor-macos-universal.dmg) | — |
| 🐧 **Linux** (Ubuntu, Debian, Fedora, …) | [**.deb**](https://github.com/Nazca13/Lazy-Editor/releases/latest/download/LazyEditor-linux-amd64.deb) | [.AppImage](https://github.com/Nazca13/Lazy-Editor/releases/latest/download/LazyEditor-linux-x86_64.AppImage) · [.rpm](https://github.com/Nazca13/Lazy-Editor/releases/latest/download/LazyEditor-linux-x86_64.rpm) |
| 🤖 **Android** 7.0+ | [**APK (HP 64-bit)**](https://github.com/Nazca13/Lazy-Editor/releases/latest/download/LazyEditor-android.apk) | [HP lama 32-bit](https://github.com/Nazca13/Lazy-Editor/releases/latest/download/LazyEditor-android-armv7.apk) · [emulator x86_64](https://github.com/Nazca13/Lazy-Editor/releases/latest/download/LazyEditor-android-x86_64.apk) |
| 📱 **iPhone / iPad** | Belum tersedia | Lihat [FAQ](#-faq) |

Semua versi ada di halaman [Releases](https://github.com/Nazca13/Lazy-Editor/releases).

### Cara pasang

<details>
<summary><b>Windows</b></summary>

1. Jalankan `LazyEditor-windows-x64-setup.exe`.
2. Kalau muncul layar biru **"Windows protected your PC"**, klik **More info** → **Run anyway**. Peringatan ini muncul karena installer belum memakai sertifikat berbayar.
3. Ikuti installer. WebView2 (komponen bawaan Windows) dipasang otomatis kalau belum ada. Kalau langkah itu gagal atau PC tidak terhubung internet, pakai `LazyEditor-windows-x64-offline-setup.exe`.
</details>

<details>
<summary><b>macOS</b></summary>

1. Buka `LazyEditor-macos-universal.dmg`, seret **LazyEditor** ke folder **Applications**.
2. Saat pertama dibuka, macOS mungkin bilang app "tidak bisa diverifikasi". Klik kanan **LazyEditor** di Applications → **Open** → **Open**.
   Di macOS 15 Sequoia: buka **System Settings → Privacy & Security**, gulir ke bawah, klik **Open Anyway**.
3. Masih ditolak? Jalankan sekali di Terminal: `xattr -dr com.apple.quarantine /Applications/LazyEditor.app`
</details>

<details>
<summary><b>Linux</b></summary>

- `.deb` (Ubuntu, Debian, Mint, Pop!_OS): `sudo apt install ./LazyEditor-linux-amd64.deb`
- `.AppImage` (distro apa saja): `chmod +x LazyEditor-linux-x86_64.AppImage && ./LazyEditor-linux-x86_64.AppImage`
- `.rpm` (Fedora, openSUSE): `sudo dnf install ./LazyEditor-linux-x86_64.rpm`
</details>

<details>
<summary><b>Android</b></summary>

1. Download `LazyEditor-android.apk` dari HP.
2. Buka file-nya. Kalau diminta, izinkan **"Instal dari sumber ini"** untuk browser atau file manager-mu.
3. Pasang, lalu buka **LazyEditor** dari layar utama.

Di Android kamu bisa menulis kode, mengelola file, mencari, memakai terminal shell Android, semua tema, dan **menekan Run langsung di HP**: Python 3.14 (diunduh sekali, lalu offline), Java 21 dan JavaScript (bawaan, tanpa unduhan). `input()`/`Scanner` dijawab lewat kolom di panel Run.
</details>

---

## 🚀 Mulai dalam 1 menit

1. Buka LazyEditor → klik **Coba contoh**. Folder berisi `hello.py`, `Hello.java`, dan `hello.js` langsung terbuka.
2. Tekan **Run** (atau `F5`). Program berjalan di terminal bawah dan kamu bisa mengetik input.
3. Untuk proyekmu sendiri: **Buka folder** (`Ctrl/Cmd+O`) atau seret folder ke jendela.

### Tombol Run tahu harus menjalankan apa

Tidak perlu mengetik perintah. LazyEditor membaca folder proyekmu:

| Di folder proyek ada… | Tombol Run menjalankan |
|---|---|
| `package.json` dengan script `dev` / `start` / `serve` | `npm run dev` (atau `pnpm` / `yarn` / `bun` sesuai lockfile). Kalau `node_modules` belum ada, otomatis `install` dulu. |
| `Cargo.toml` | `cargo run` |
| `go.mod` | `go run .` |
| `gradlew` | `./gradlew run` |
| `manage.py` (Django) | `python manage.py runserver` |
| file `.py` | `python3 file.py` |
| file `.java` | `javac` lalu `java` otomatis (mendukung `package` dan `Scanner`) |
| file `.js` | `node file.js` |

Klik **▾** di samping Run untuk memilih script lain (`npm run build`, `npm test`, …) atau "Jalankan file aktif". Pilihanmu diingat per proyek.

### Python, Java, Node.js dari mana?

1. **Sudah terpasang di komputer?** Langsung dipakai. LazyEditor menemukan instalasi dari python.org, Homebrew, pyenv, nvm, Volta, SDKMAN, JDK Adoptium/Oracle/Microsoft, dan lainnya.
2. **Belum ada?** Buka **Runtime Manager** (ikon kotak di kiri) → **Pasang**. LazyEditor mengunduh build resmi: Python 3.12 ([python-build-standalone](https://github.com/astral-sh/python-build-standalone)), Java 21 ([Eclipse Temurin](https://adoptium.net)), dan Node.js 22 LTS ([nodejs.org](https://nodejs.org)). Setiap file diverifikasi SHA-256 sebelum dipasang, dan instalasi di sistemmu tidak diubah.

---

## ✨ Fitur

| | |
|---|---|
| **Editor** | Multi-tab, syntax highlighting berwarna (Python, Java, JavaScript/TypeScript, JSX/TSX, HTML, CSS, JSON, Markdown), autocomplete, multi-cursor, cari & ganti, pergi ke baris, lipat kode, toggle komentar, pindah baris, zoom. |
| **Auto Save** | Aktif sejak awal: file tersimpan otomatis setelah kamu berhenti mengetik, saat pindah tab, dan saat jendela tidak aktif. Bisa dimatikan lewat **File → Auto Save**. |
| **Menu File lengkap** | File Teks Baru, File Baru, Jendela Baru, Buka File/Folder, Buka Terakhir, Duplikat Workspace, Simpan, Simpan Sebagai, Simpan Semua, Kembalikan File, Tutup Editor/Folder/Jendela. |
| **Panel bawah** | **Problems** (error sintaks saat mengetik + error dari Run; klik untuk lompat ke baris), **Output** (riwayat Run, exit code, pemasangan runtime), **Terminal** (zsh/bash/PowerShell, banyak tab, input interaktif). |
| **File** | Explorer dengan ikon per bahasa, buat/ganti nama/hapus, drag-and-drop, simpan atomik (file aman walau listrik mati saat menyimpan). |
| **Cari** | Cari di seluruh proyek (regex, huruf besar/kecil, menghormati `.gitignore`) dan cari nama file (`Ctrl/Cmd+P`). |
| **Tampilan** | 7 tema dengan transisi halus: One Dark, Aurora, Midnight, Arctic, Mocha, Paper, Sepia. |
| **Pengaturan** | Font, ukuran, jarak baris, indentasi, word wrap, nomor baris, kurung otomatis, autocomplete, tampilkan spasi, Auto Save + jeda, rapikan spasi saat simpan, terminal, dan lainnya. Ada kotak pencarian. |
| **HP** | Navigasi bawah, sidebar laci, toolbar simbol kode di atas keyboard (`Tab { } ( ) [ ] " ' ; :` …), dan editor memakai layar penuh saat mengetik. |
| **Ringan** | Installer kecil, RAM proses utama ± 30 MB, animasi hanya memakai GPU (tanpa blur). |

## ⌨️ Pintasan keyboard

`Mod` = `Cmd` di macOS, `Ctrl` di Windows/Linux.

| Pintasan | Aksi | Pintasan | Aksi |
|---|---|---|---|
| `F5` / `Mod+Enter` | Run | `Shift+F5` | Stop |
| `Mod+P` | Cari file | `Mod+Shift+P` | Semua perintah |
| `Mod+N` | File teks baru | `Mod+Alt+N` | File baru di folder |
| `Mod+O` | Buka folder | `Mod+Shift+O` | Buka file |
| `Ctrl+R` | Buka terakhir | `Mod+Shift+N` | Jendela baru |
| `Mod+S` | Simpan | `Mod+Shift+S` | Simpan sebagai |
| `Mod+Alt+S` | Simpan semua | `Mod+W` | Tutup editor |
| `Mod+Shift+W` | Tutup jendela | `Ctrl+Tab` | Tab berikutnya |
| `Mod+Shift+T` | Buka lagi tab yang ditutup | | |
| `Mod+Shift+E` | Explorer | `Mod+Shift+F` | Cari di proyek |
| `Mod+Shift+M` | Problems | `Mod+Shift+U` | Output |
| `Mod+J` | Terminal | `Mod+B` | Sidebar |
| `Mod+F` / `Mod+Alt+F` | Cari / ganti | `Ctrl+G` | Pergi ke baris |
| `Mod+D` | Multi-cursor | `Mod+/` | Toggle komentar |
| `Alt+↑/↓` | Pindah baris | `Mod+= / - / 0` | Zoom |
| `Mod+,` | Pengaturan | | |

## ❓ FAQ

**Kenapa Windows/macOS memberi peringatan saat pertama dibuka?**
Installer belum ditandatangani sertifikat berbayar Microsoft/Apple. Langkah membukanya ada di [Cara pasang](#cara-pasang). Kode sumbernya terbuka di repo ini.

**Kenapa belum ada versi iPhone/iPad (`.ipa`)?**
Apple hanya mengizinkan app iOS terpasang lewat App Store/TestFlight dengan akun Apple Developer berbayar. File `.ipa` tanpa tanda tangan tidak bisa dipasang di iPhone biasa. Versi iOS ada di [Roadmap](Docs/ROADMAP.md).

**Apakah butuh internet?**
Tidak, kecuali untuk mengunduh runtime portable lewat Runtime Manager.

**Ada masalah?** Lihat [Troubleshooting](Docs/TROUBLESHOOTING.md) atau buka [Issue](https://github.com/Nazca13/Lazy-Editor/issues).

---

## 🛠️ Untuk developer

<details>
<summary><b>Prasyarat, menjalankan, build, rilis, test</b></summary>

**Prasyarat:** Node.js 20+, Rust stable ([rustup](https://rustup.rs)). macOS: `xcode-select --install`. Windows: Visual Studio C++ Build Tools. Linux: `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`. Android: SDK, NDK 27, JDK 17–24.

```bash
git clone https://github.com/Nazca13/Lazy-Editor.git && cd Lazy-Editor
npm install
npm run tauri dev            # desktop
npm run tauri android dev    # Android (emulator / HP via USB)
npm run tauri build          # installer untuk OS saat ini
```

**Rilis:** naikkan versi di `package.json` dan `src-tauri/tauri.conf.json`, lalu `git tag v0.1.1 && git push origin v0.1.1`. GitHub Actions membangun Windows, macOS (universal), Linux, dan Android, lalu mempublikasikan Release dengan nama file tetap, sehingga link download di atas otomatis menunjuk versi terbaru.

| Workflow | Isi |
|---|---|
| [`ci.yml`](.github/workflows/ci.yml) | `npm test`, build frontend, `cargo fmt`/`clippy`/`test` di macOS, Windows, Linux |
| [`release.yml`](.github/workflows/release.yml) | Installer semua platform + APK → GitHub Release |
| [`security.yml`](.github/workflows/security.yml) | Pentest AI berbasis diff dengan [Strix](https://strix.ai) di setiap pull request |

Secret opsional: `ANDROID_KEY_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` (APK rilis bertanda tangan; tanpa ini CI membuat APK debug yang tetap bisa dipasang), `STRIX_LLM` dan `LLM_API_KEY` (security scan).

**Test:**

```bash
npm test                                  # unit test JS
cd src-tauri && cargo test                # unit test Rust
cd src-tauri && cargo clippy --all-targets -- -D warnings && cargo fmt --check
npm run test:e2e                          # E2E UI desktop + HP (Playwright, butuh `npm run dev`)
LAZY_RT_ARCHIVES=<folder> cargo test official_archives -- --ignored   # uji runtime resmi asli
```

**Struktur:**

```
src/                    Frontend (Vanilla JS + CSS, tanpa framework)
src-tauri/src/          Backend Rust: path_guard, fs_ops, search, pty, runtime_mgr, runner, project, settings
src-tauri/gen/android/  Proyek Android (Gradle)
branding/               Logo sumber + ikon 1024 px
tests/                  Unit (JS) + E2E (Playwright)
Docs/                   PRD, arsitektur, API, desain, keamanan, roadmap, progres
```

Panduan lengkap: [`Docs/SETUP_GUIDE.md`](Docs/SETUP_GUIDE.md) · Kontribusi: [`Docs/CODING_GUIDELINES.md`](Docs/CODING_GUIDELINES.md) · Keamanan: [`Docs/SECURITY.md`](Docs/SECURITY.md)
</details>

## ☕ Dukung LazyEditor

LazyEditor gratis, tanpa iklan, dan tanpa pelacak. Kalau terasa membantu, kamu bisa mentraktir pengembangnya:

- [Ko-fi](https://ko-fi.com/nazca13) (internasional)
- [Saweria](https://saweria.co/Nazca13) (QRIS, e-wallet, transfer bank)

Link yang sama ada di app: menu ☰ → **Tentang**. Tidak ada popup yang meminta donasi.

## 📄 Lisensi

[MIT](LICENSE) © 2026 Nazca13
