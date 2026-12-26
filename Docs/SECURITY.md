# Security Policy & Threat Model — LazyEditor

Meskipun LazyEditor adalah aplikasi *local-first* tanpa server akun, sebuah code editor memiliki akses kuat ke file system dan eksekusi shell OS. Berikut kontrol keamanan wajib sejak Fase 1.

---

## 1. Tauri 2.0 Least-Privilege Capabilities
- File: `src-tauri/capabilities/default.json`
- Hanya izinkan permission yang benar-benar dipakai:
  - `core:default`
  - `dialog:allow-open` (dialog pilih folder/file native)
  - `dialog:allow-save` (dialog simpan file baru)
  - `dialog:allow-ask` / `dialog:allow-confirm` (jika diperlukan konfirmasi native)
- **Dilarang** mengaktifkan wildcard plugin shell bebas (`shell:allow-execute` dengan command bebas dari frontend). Semua eksekusi shell/PTY hanya melewati Rust backend (`pty.rs` & `runner.rs`).

---

## 2. Content Security Policy (CSP)
Pada `src-tauri/tauri.conf.json`, aktifkan CSP ketat yang tidak mengizinkan script eksternal acak:
```json
"csp": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src ipc: http://ipc.localhost"
```
*(Frontend tidak melakukan `fetch()` langsung ke internet — seluruh unduhan manifest/runtime dilakukan oleh Rust `reqwest` agar TLS, batas ukuran, dan SHA-256 terkontrol penuh.)*

---

## 3. Proteksi Path Traversal (`path_guard.rs`)
- Saat pengguna memilih workspace melalui native dialog (`set_workspace`), backend menyimpan canonical path (`std::fs::canonicalize`) di `AppState`.
- Setiap perintah `list_dir`, `read_file`, `write_file`, `create_entry`, `rename_entry`, `delete_entry` wajib melalui:
  1. Validasi nama file (`newName` / `name`): tolak string kosong, `/`, `\`, `\0`, `.`, `..`.
  2. Canonicalize target (atau parent directory untuk file yang belum dibuat).
  3. Verifikasi `resolved_path.starts_with(&workspace_root)` (kecuali file tunggal yang secara eksplisit dibuka via dialog OS & dicatat di `allowed_single_files`).
- Jika gagal → tolak dengan `ApiError::PATH_OUTSIDE_WORKSPACE`.

---

## 4. Proteksi Rantai Pasok Runtime (Supply Chain Integrity)
1. **Wajib HTTPS (`rustls-tls`)** — tolak URL `http://` di `runtime_mgr.rs`.
2. **Wajib Verifikasi SHA-256** — hash arsip `.tar.zst` hasil unduhan harus identik persis dengan `sha256` di manifest (perbandingan konstan / case-insensitive hex validation 64 char).
3. **Proteksi Tar Slip (Zip Slip):** Saat mengekstrak `.tar.zst`, periksa setiap `entry.path()`:
   - Tolak jika mengandung `Component::ParentDir` (`..`), `Component::RootDir`, atau `Component::Prefix`.
   - Tolak symlink/hardlink yang mengarah ke luar folder staging instalasi.
4. **Batas Ukuran Unduhan:** Hentikan unduhan jika byte yang masuk jauh melampaui `archiveSizeBytes` di manifest (+ toleransi 10%) untuk mencegah serangan disk exhaustion.
5. **Rantai Symlink (diimplementasikan 2026-12-26):** target symlink hanya boleh memakai `..` di awal (`../lib/x`, bukan `l/..`), symlink tidak boleh dibuat di bawah folder yang sudah berupa symlink, dan setelah ekstraksi setiap symlink wajib ter-resolve di dalam folder staging. `make_executable`/pencarian root instalasi tidak pernah mengikuti symlink.
6. **Batas Dekompresi:** total ukuran isi arsip maks `2 × installedSizeBytes` (4 GiB bila tidak diisi) dan maks 500.000 entri (anti zstd bomb). Manifest di-stream dengan batas 1 MB.
7. **Risiko Desain Tersisa:** manifest + SHA-256 berasal dari satu branch GitHub tanpa tanda tangan. Jika repo runtime dibobol, pengguna menerima arsip berbahaya yang lolos verifikasi. Rencana: tanda tangan manifest (mis. minisign/ed25519) dengan public key ter-embed di aplikasi sebelum rilis publik.

---

## 5. Keamanan Command Injection di `runner.rs`
Nama file atau folder pengguna bisa mengandung spasi, tanda petik, atau karakter khusus shell (misal: `latihan 1 $(whoami).py` atau `O'Brien.java`).
- **DILARANG** menyusun perintah shell dengan string interpolation mentah seperti `format!("{} {}", python, file)`.
- **WAJIB** menggunakan fungsi quoting ketat:
  - **POSIX (Zsh/Bash):** bungkus dengan single quote `'...'` dan escape setiap `'` menjadi `'\''`.
  - **Windows PowerShell:** bungkus dengan single quote `'...'` dan escape setiap `'` menjadi `''`, lalu jalankan dengan call operator `&`.
- **Karakter kontrol ditolak:** command diketik ke line editor interaktif (zsh ZLE / readline / PSReadLine) yang memperlakukan `^U`, `^C`, ESC, DEL sebagai tombol edit — quoting tidak berlaku untuk byte tersebut. `runner.rs` menolak path/kelas yang mengandung `char::is_control()` dengan `INVALID_INPUT`.
- **Java:** `javac -proc:none` agar annotation processor di folder workspace tak tepercaya tidak ikut dieksekusi saat kompilasi (JDK 21 masih menjalankannya secara implisit).
- Lebih baik lagi di masa depan (opsional mode non-PTY runner): gunakan `Command::arg()` tanpa shell sama sekali.

---

## 6. Pencegahan XSS di Frontend Vanilla JS
- **DILARANG** memasukkan nama file, konten file, hasil pencarian, atau pesan error menggunakan `innerHTML`.
- **WAJIB** gunakan `textContent`, `document.createElement()`, atau helper DOM aman.
- Satu-satunya penggunaan `innerHTML` yang diperbolehkan adalah ikon SVG statis dari `src/assets/icons.js` (tidak pernah menerima input dinamis pengguna/file).

---

## 7. Privasi & Data Lokal
- **Nol telemetri**, nol tracking, nol login wajib.
- Seluruh konfigurasi, log debug lokal, dan runtime hanya berada di `app_data_dir`.
- Tidak pernah menyimpan token/kredensial sensitif secara plaintext.
