# Testing & QA Plan — LazyEditor

Rencana pengujian menyeluruh untuk menjamin LazyEditor **stabil, aman, mini, dan super mulus 60fps** di macOS Monterey+ dan Windows 10/11.

---

## 1. Unit Tests (Rust — `cargo test`)
Modul backend berikut wajib punya unit test minimal sebelum rilis `v0.1.0`:

| Modul | Skenario Uji Wajib |
|---|---|
| `path_guard.rs` | Mengizinkan file valid di dalam workspace; menolak `../../etc/passwd`; menolak nama file berisi `/`, `\`, `\0`, `..`. |
| `fs_ops.rs` | Atomic write (isi utuh & tidak meninggalkan `.tmp`); deteksi file biner (`\0` byte); tolak file `> 15 MB`; sorting folder-first case-insensitive. |
| `search.rs` | Pencarian case-insensitive/sensitive; mengabaikan `.gitignore` / `node_modules`; membatasi `maxResults` sesuai kontrak. |
| `runtime_mgr.rs` | Validasi SHA-256 cocok & gagal; menolak entri tar berbahaya (`../evil`, path absolut); parsing manifest JSON & seleksi platform triplet. |
| `runner.rs` | POSIX & PowerShell quoting untuk path berisi spasi, tanda petik `'`, dan karakter `$()`; deteksi `package` & class Java dengan benar. |
| `settings.rs` | Default fallback jika `settings.json` hilang atau corrupt; merge update parsial dengan benar. |

### 1.1 Test Otomatis yang Sudah Ada
| Perintah | Cakupan |
|---|---|
| `cd src-tauri && cargo test` | 37 unit test Rust (semua modul di tabel atas + `error.rs`, `pty.rs` UTF-8 split). |
| `npm test` | `node:test` untuk modul JS murni (`src/js/fuzzy.js`). |
| `npm run test:e2e` | Smoke test UI di Chrome headless dengan IPC Tauri di-mock (`tests/e2e/smoke.cjs`): welcome, open folder, lazy tree, multi-tab + highlight Java, dirty dot + save, undo antar tab, dialog unsaved, Run → prompt install → command ke PTY, OSC 7770, search, Quick Open, Command Palette + tema Paper, Runtime Manager, toggle sidebar, nol blur. Butuh `npm run dev` berjalan, `PLAYWRIGHT_MODULE` (path modul Playwright), dan Google Chrome. |

---

## 2. Integration & Manual QA Checklist (Per Fitur)

### A. Editor & Tabs
- [ ] Buka file `.py` → syntax highlighting Python aktif otomatis.
- [ ] Buka file `.java` → syntax highlighting Java aktif otomatis.
- [ ] Edit file → indikator *dirty dot* `•` muncul; tekan `Cmd/Ctrl+S` → tersimpan & dot hilang.
- [ ] Pindah antar 5 tab → posisi kursor, seleksi teks, riwayat `Undo/Redo`, dan posisi scroll tetap terjaga utuh.
- [ ] Coba tutup tab yang *dirty* → muncul konfirmasi *Save / Don't Save / Cancel*.
- [ ] Coba buka file biner (misal `.png` atau `.exe`) → ditolak ramah dengan toast `BINARY_FILE`, editor tidak crash.
- [ ] Coba buka file teks berukuran ~8 MB → muncul peringatan `LARGE_FILE`, scrolling tetap responsif.

### B. File Explorer & Search
- [ ] Buka folder proyek besar (>1.000 file) → loading awal cepat (hanya level root).
- [ ] Buat file baru, buat folder baru, rename, dan hapus → tree langsung sinkron tanpa flicker.
- [ ] Cari kata di `search-panel` → hasil tampil dalam `< 150ms` dan klik hasil langsung melompat ke baris yang tepat di editor.
- [ ] Quick Open (`Cmd/Ctrl+P`) menemukan file dalam subfolder dengan fuzzy match cepat.

### C. Runtime Manager
- [ ] Buka Runtime Manager saat offline → tidak freeze, menampilkan katalog cache/fallback dan status runtime lokal dengan benar.
- [ ] Install **Python** → progress bar bergerak mulus (`scaleX`), kecepatan tampil normal, fase berpindah `downloading → verifying → extracting → installed`.
- [ ] Coba **Cancel** saat download berlangsung di ~30% → berhenti seketika, file `.part` di `tmp/downloads/` terhapus bersih.
- [ ] Uji korup hash (ubah 1 karakter SHA-256 pada manifest uji) → ditolak `CHECKSUM_MISMATCH`, tidak ada file rusak terpasang.
- [ ] Install **Java** (`jlink` slim) → `javac` dan `java` keduanya tersedia dan eksekusi berhasil.
- [ ] Uninstall runtime → folder dihapus, status kembali `not_installed`, ruang disk berkurang nyata.

### D. One-Click Run & Terminal PTY
- [ ] Jalankan file Python berisi `print("Halo")` → output tampil di bawah 400ms.
- [ ] Jalankan file Python berisi `input("Nama: ")` → bisa mengetik input interaktif langsung di terminal.
- [ ] Jalankan file Python dengan path folder berisi spasi (contoh: `Tugas Akhir/tes app.py`) → tetap sukses jalan.
- [ ] Jalankan `Main.java` tanpa package dan `src/com/demo/App.java` dengan `package com.demo;` → keduanya compile & run bersih.
- [ ] Jalankan infinite loop (`while True: print("x")`) → UI editor **tidak macet**, tombol **Stop** (`\x03`) langsung menghentikan proses.
- [ ] Resize panel terminal & jendela utama → garis teks ANSI tetap rapi menyesuaikan kolom baru.

---

## 3. Matriks Perangkat & OS
| Environment | Spesifikasi Uji | Kriteria Lulus |
|---|---|---|
| **macOS 12 Monterey (Intel x64)** | Laptop dual-core lawas (contoh MBP 2012/2017) | Startup < 1.2s, idle RAM ≤ 120 MB, 60fps tanpa glitch WKWebView |
| **macOS Terbaru (Apple Silicon)** | arm64 (jika tersedia) | Installer & runtime `darwin-aarch64` lancar |
| **Windows 10/11 (x64)** | PC/laptop RAM 4–8 GB, WebView2 | Installer ≤ 20 MB, PowerShell PTY & Python/Java portable sukses |

---

## 4. Audit Performa & Ukuran Rilis (Gate Sebelum Tag Versi)
1. Build rilis: `npm run tauri build`.
2. Cek ukuran `.dmg` / `.app` (macOS) dan `.msi` / `.exe` (Windows) → wajib **≤ 20 MB**.
3. Cek penggunaan RAM saat idle setelah membuka 1 file Python → wajib **≤ 120 MB**.
4. Cek DevTools Performance Timeline saat toggle sidebar, toggle terminal, sliding tab, drag splitter, dan modal Runtime Manager → frame drop minimal, **0 blur filter**, **0 layout thrashing** pada animasi.
5. Jalankan `cargo test` dan `cargo clippy -- -D warnings` → wajib hijau 100%.

---

## Matriks test otomatis (v0.1.0)

### White-box (unit, tahu isi kode)
| Area | File | Yang diuji |
|---|---|---|
| Path guard | `path_guard.rs` | traversal `..`, symlink keluar workspace, root, nama terlarang |
| File I/O | `fs_ops.rs` | atomic write + izin, deteksi biner/CRLF/15 MB, sorting, Quick Open limit, `resolve_single` (folder vs file baru), proyek contoh tidak menimpa editan |
| Search | `search.rs` | case/regex, `.gitignore`, kolom UTF-16 |
| PTY | `pty.rs` | UTF-8 terpotong antar-read |
| Runtime | `runtime_mgr.rs` | SHA-256, 7 varian Tar Slip, rantai symlink, swap install + marker, batas dekompresi, parsing manifest |
| Runner | `runner.rs` | quoting POSIX/PowerShell (Python, Java, Node), karakter kontrol ditolak, `package`/main class/source root, pencarian runtime sistem (urutan folder, bit executable, folder `WindowsApps` dilewati, Java butuh `javac`+`java`) |
| Settings | `settings.rs` | fallback default, merge parsial, 7 id tema valid, id tidak dikenal → default |
| JS murni | `tests/js/*.test.js` | fuzzy matcher, pemetaan ikon jenis file |

### Black-box (E2E, lewat UI seperti pengguna)
`tests/e2e/smoke.cjs` menjalankan frontend asli di Chrome dengan IPC tiruan:

| Skenario desktop (1160×740) | Skenario HP (390×844, sentuh, UA Android) |
|---|---|
| welcome → buka folder → expand lazy | navigasi bawah, laci tertutup saat mulai |
| ikon Python di `.py`, highlight Java | **Coba contoh** membuka `hello.py` |
| edit → titik dirty → `Cmd+S` | buka laci → tap file → laci menutup |
| undo bertahan antar-tab, indikator tab | toolbar simbol muncul saat mengetik, `( )` menaruh kursor di dalam |
| tutup tab dirty → dialog → Batal | Run menjelaskan status Android |
| F5 → tawaran pasang → Run → Stop/Run via OSC 7770 | |
| cari workspace, Quick Open, Command Palette | |
| pilih tema (pratinjau + simpan), galeri tema | |
| drag-and-drop file → tab | |
| Runtime Manager, toggle sidebar, nol `blur` | |

Gagal jika ada error konsol/halaman. Jalankan 2× sebelum rilis untuk memastikan tidak flaky.

### Uji di emulator/HP Android (semi-otomatis)
```bash
adb install -r app-universal-debug.apk && adb shell am start -n id.lazyeditor.app/.MainActivity
adb forward tcp:9333 localabstract:webview_devtools_remote_$(adb shell pidof id.lazyeditor.app)
# lalu kirim Runtime.evaluate lewat WebSocket CDP (http://127.0.0.1:9333/json) untuk membaca state UI
```
Hitung koordinat tap dari `getBoundingClientRect()` saat itu juga: keyboard HP mengubah layout, koordinat lama bisa mengenai tombol lain.

### Masih manual
- Aplikasi asli di macOS Intel & Apple Silicon, Windows 10/11, Linux: posisi traffic lights, drag jendela lewat title bar, drop dari Finder/Explorer, Run dengan Python/JDK/Node sistem.
- APK di HP fisik (Android 7, 10, 14): keyboard + toolbar simbol, terminal shell, rotasi layar.
- Audit 60 fps (DevTools Performance) dan ukuran installer ≤ 20 MB.
