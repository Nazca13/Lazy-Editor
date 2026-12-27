# Troubleshooting Guide — LazyEditor

Kumpulan kendala teknis yang paling sering muncul saat mengembangkan aplikasi Tauri 2.0 di macOS Monterey (termasuk Mac Intel lawas) dan Windows 10/11, beserta solusi pastinya.

---

## 1. `cargo: command not found` / `'cargo' is not recognized`
- **Penyebab:** Rust belum terpasang atau PATH shell belum ter-refresh.
- **Solusi macOS:** Jalankan `source "$HOME/.cargo/env"`, atau tutup & buka ulang terminal. Pastikan baris `source "$HOME/.cargo/env"` ada di `~/.zshrc`.
- **Solusi Windows:** Tutup & buka ulang VS Code / Windows Terminal setelah memasang `rustup-init.exe`.

---

## 2. Error Kompilasi `openssl-sys` / OpenSSL tidak ditemukan
- **Penyebab:** `reqwest` terpasang dengan fitur default (`native-tls`).
- **Solusi:** Wajib gunakan `default-features = false, features = ["stream", "rustls-tls"]` di `src-tauri/Cargo.toml`.

---

## 3. Error `no method named next found for struct ...` pada `response.bytes_stream()`
- **Penyebab:** Crate `futures-util` belum di-import (`StreamExt`).
- **Solusi:** Pastikan `futures-util = "0.3"` ada di `Cargo.toml` dan tambahkan `use futures_util::StreamExt;` di `runtime_mgr.rs`.

---

## 4. `Failed to resolve module specifier "codemirror"` di WebView
- **Penyebab:** Bare npm import dimuat langsung tanpa bundler Vite.
- **Solusi:** Pastikan `vite` terpasang di `devDependencies`, `tauri.conf.json` mengarah ke `frontendDist: "../dist"`, dan `beforeDevCommand: "npm run dev"`.

---

## 5. Build macOS Monterey Menimbulkan Warning / Crash API Baru
- **Penyebab:** Dependency atau SDK macOS menggunakan API macOS 13+.
- **Solusi:** Set `"macOS": { "minimumSystemVersion": "12.0" }` di `src-tauri/tauri.conf.json` → `bundle`. Hindari memanggil fitur OS khusus Ventura+ tanpa `#[available]` / pengecekan versi.
- **Catatan perangkat lawas:** Compile pertama di CPU dual-core akan memanas sementara; jalankan build dengan `cargo build -j 2` bila perlu mengurangi beban panas/thermal throttling.

---

## 6. Windows: Aplikasi Langsung Blank Putih atau Gagal Dibuka
- **Penyebab:** WebView2 Runtime belum terpasang (umum di Windows 10 lama).
- **Solusi (pilih salah satu):**
  1. Pakai installer offline **`LazyEditor-windows-x64-offline-setup.exe`** dari halaman Release (sudah berisi WebView2, tidak butuh internet saat dipasang).
  2. Pasang *Microsoft Edge WebView2 Runtime* (Evergreen Standalone Installer x64) dari https://developer.microsoft.com/microsoft-edge/webview2/, lalu jalankan installer LazyEditor lagi.
- Sejak v0.2.1 installer biasa membawa bootstrapper WebView2 sendiri (`embedBootstrapper`); internet tetap diperlukan bila WebView2 belum ada.

---

## 7. `Permission denied` Saat Menjalankan Python / Java Hasil Ekstrak (macOS)
- **Penyebab:** Bit eksekusi hilang saat packing/unpacking atau atribut karantina.
- **Solusi:** Di `runtime_mgr.rs`, setelah mengekstrak arsip di Unix (`#[cfg(unix)]`), set permission `0o755` untuk semua file di dalam folder `bin/` runtime menggunakan `std::os::unix::fs::PermissionsExt`.

---

## 8. `javac: command not found` Setelah Ekstrak Java `jlink`
- **Penyebab:** Image `jlink` dibangun tanpa modul `jdk.compiler` (hanya JRE).
- **Solusi:** Bangun ulang image `jlink` dengan menyertakan `jdk.compiler` pada flag `--add-modules`.

---

## 9. Output `print()` di Python Tidak Muncul Sampai Program Selesai
- **Penyebab:** Python melakukan buffering stdout saat dijalankan lewat pipa/PTY tertentu.
- **Solusi:** Pastikan `PYTHONUNBUFFERED=1` selalu di-set pada environment `pty.rs` dan/atau command di `runner.rs`.

---

## 10. Transisi Terasa Patah-Patah / Lag Saat Menyeret Splitter
- **Penyebab:** Animasi masih menyentuh `width`/`height`, ada `backdrop-filter: blur()`, atau `fitAddon.fit()` dipanggil di setiap pixel `pointermove`.
- **Solusi:** Periksa ulang `MOTION_AND_PERFORMANCE.md`: aktifkan ghost guide line (`transform: translate3d`), panggil `fitAddon.fit()` hanya pada `pointerup`, dan hapus seluruh `backdrop-filter` / `filter: blur()`.

---

## 11. `cargo` Compile Sangat Lambat / Ruang Disk Membengkak (`target/` Puluhan GB)
- **Solusi:**
  - Bersihkan artefak build lama dengan `cargo clean` secara berkala.
  - Gunakan `cargo check` selama iterasi logika Rust (jauh lebih cepat daripada `cargo build`).
  - Hindari mengganti fitur crate di `Cargo.toml` berulang-ulang agar cache build tidak di-invalidasi total.

---

## Masalah umum pengguna (v0.1.0)

### `Cannot read properties of undefined (reading 'invoke')`
Frontend dibuka di browser biasa (`http://127.0.0.1:1420`). Sejak v0.1.0 halaman menampilkan pesan penjelasan. Jalankan lewat `npm run tauri dev` atau buka aplikasi hasil build.

### Run: "Python/Java/Node.js belum terpasang"
LazyEditor mencari runtime portable dulu, lalu runtime di komputer (PATH, Homebrew `/opt/homebrew/bin` & `/usr/local/bin`, pyenv, nvm, Volta, SDKMAN, `JAVA_HOME`, `/usr/libexec/java_home`, JDK di `Program Files`).
- Pasang dari python.org, adoptium.net (JDK 21), atau nodejs.org, lalu buka ulang LazyEditor.
- Java butuh **JDK** (ada `javac`), bukan JRE saja.
- Windows: alias Microsoft Store `python.exe` sengaja dilewati karena hanya membuka Store. Pasang Python dari python.org (centang *Add to PATH*).

### Runtime Manager: `NETWORK_ERROR` / manifest 404
Artefak runtime portable belum di-hosting. Pakai runtime yang terpasang di komputer (lihat di atas). Server manifest bisa diganti lewat env `LAZYEDITOR_MANIFEST_URL` (HTTPS saja).

### macOS: "LazyEditor can't be opened" / "is damaged"
Build belum ditandatangani Apple. Klik kanan → **Open**, atau `xattr -dr com.apple.quarantine /Applications/LazyEditor.app`.

### Android: APK tidak mau terpasang
- APK **rilis tanpa tanda tangan** memang ditolak Android. Pakai APK debug atau atur signing (lihat `SETUP_GUIDE.md` §5).
- Versi lama dengan tanda tangan berbeda terpasang: uninstall dulu.
- Butuh Android 7.0+ dan HP ARM64 (hampir semua HP sejak 2017).

### Android: tombol "Buka folder" langsung membuka `Projects/Contoh`
Disengaja. Pemilih folder Android memberi URI `content://` yang tidak bisa dibaca sebagai path biasa, jadi proyek di HP disimpan di folder aplikasi. Impor/ekspor ke penyimpanan HP ada di Roadmap Fase 2.

### `tauri android build` diam di "Blocking waiting for file lock on build directory"
Proses cargo lain (misalnya `tauri dev`) sedang memakai `src-tauri/target`. Tunggu selesai atau hentikan proses tersebut.
