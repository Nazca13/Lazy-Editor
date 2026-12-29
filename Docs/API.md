# IPC API Contract — LazyEditor (Frontend ↔ Rust Backend)

Semua komunikasi antara Frontend (`src/js/ipc.js`) dan Backend Rust (`src-tauri/src/`) melewati **Tauri 2.0 Commands (`invoke`)**, **Events (`listen`)**, dan **Channels (`Channel`)**.

**Aturan Umum:**
- Semua command mengembalikan `Result<T, ApiError>`.
- Path selalu dikirim sebagai string absolut UTF-8 (`string`). Backend wajib memvalidasi melalui `path_guard.rs`.
- Tidak ada operasi blocking panjang yang berjalan langsung di main thread UI.

---

## 1. Format Error Standar (`ApiError`)

```json
{
  "code": "PATH_OUTSIDE_WORKSPACE",
  "message": "Akses ditolak: path berada di luar workspace aktif.",
  "detail": null
}
```

### Daftar Kode Error Baku
| Kode Error | Makna |
|---|---|
| `NO_WORKSPACE` | Belum ada folder workspace yang aktif. |
| `PATH_OUTSIDE_WORKSPACE` | Upaya akses file di luar workspace (path traversal ditolak). |
| `NOT_FOUND` | File, folder, runtime, atau sesi PTY tidak ditemukan. |
| `ALREADY_EXISTS` | File atau folder tujuan sudah ada saat create/rename. |
| `BINARY_FILE` | File terdeteksi sebagai biner (null byte / non-UTF8) sehingga tidak dapat diedit sebagai teks. |
| `FILE_TOO_LARGE` | Ukuran file melewati batas edit teks aman (`> 15 MB`). |
| `IO_ERROR` | Kegagalan baca/tulis/hapus sistem file OS. |
| `NETWORK_ERROR` | Gagal mengunduh manifest atau arsip runtime. |
| `CHECKSUM_MISMATCH` | SHA-256 arsip runtime tidak cocok dengan manifest. |
| `EXTRACT_ERROR` | Gagal mengekstrak arsip (`.tar.zst`/`.tar.gz`/`.zip`) atau terdeteksi entri tidak aman. |
| `DOWNLOAD_CANCELLED` | Unduhan dibatalkan oleh pengguna. |
| `RUNTIME_NOT_INSTALLED` | Bahasa target belum memiliki runtime terpasang. |
| `PTY_ERROR` | Gagal membuat, menulis, mengubah ukuran, atau menutup sesi PTY. |
| `UNSUPPORTED_LANGUAGE` | Ekstensi file belum didukung oleh one-click runner. |
| `INVALID_INPUT` | Parameter input tidak valid (nama file kosong, karakter terlarang, dll.). |

---

## 2. File System & Workspace Commands (`fs_ops.rs`)

### 2.1 `set_workspace`
Menetapkan folder workspace aktif yang telah dipilih pengguna dan mengembalikan daftar entri level pertama.
- **Args:** `{ "rootPath": "/Users/user/Projects/latihan" }`
- **Response:**
```json
{
  "rootPath": "/Users/user/Projects/latihan",
  "name": "latihan",
  "entries": [
    {
      "name": "src",
      "path": "/Users/user/Projects/latihan/src",
      "isDir": true,
      "size": 0,
      "modifiedMs": 1766500000000
    },
    {
      "name": "main.py",
      "path": "/Users/user/Projects/latihan/main.py",
      "isDir": false,
      "size": 412,
      "modifiedMs": 1766500010000
    }
  ]
}
```
- **Catatan Sorting:** Folder selalu di atas file, diurutkan *case-insensitive* alfabetis.

### 2.2 `list_dir`
Membaca satu level isi direktori (untuk *lazy expansion* di file tree).
- **Args:** `{ "dirPath": "/Users/user/Projects/latihan/src" }`
- **Response:** `Array<FileEntry>` (skema identik dengan `entries` di atas).

### 2.3 `list_all_files`
Mengembalikan daftar path relatif file (menghormati `.gitignore`, maksimal 5.000 entri) untuk *Quick Open (`Cmd/Ctrl+P`)*.
- **Args:** `{ "maxEntries": 5000 }`
- **Response:**
```json
{
  "truncated": false,
  "files": [
    { "relPath": "main.py", "absPath": "/Users/user/Projects/latihan/main.py" },
    { "relPath": "src/App.java", "absPath": "/Users/user/Projects/latihan/src/App.java" }
  ]
}
```

### 2.4 `read_file`
Membaca isi file teks UTF-8 dengan pengecekan biner & ukuran.
- **Args:** `{ "path": "/Users/user/Projects/latihan/main.py" }`
- **Response:**
```json
{
  "path": "/Users/user/Projects/latihan/main.py",
  "content": "print('Halo LazyEditor')\n",
  "size": 25,
  "lineEnding": "lf",
  "warning": null
}
```
- **Behavior:**
  - `5 MB < size <= 15 MB`: tetap dibaca, `warning: "LARGE_FILE"`.
  - `size > 15 MB`: return error `FILE_TOO_LARGE`.
  - Terdeteksi `\0` di 8 KB awal atau UTF-8 invalid: return error `BINARY_FILE`.

### 2.5 `write_file`
Menulis konten file secara **atomik** (tulis ke file sementara sibling → `fsync` → `rename`).
- **Args:**
```json
{
  "path": "/Users/user/Projects/latihan/main.py",
  "content": "print('Updated')\n"
}
```
- **Response:** `{ "path": "...", "bytesWritten": 17, "modifiedMs": 1766500099000 }`

### 2.6 `create_entry`
Membuat file baru (kosong) atau direktori baru.
- **Args:** `{ "parentDir": "...", "name": "utils.py", "isDir": false }`
- **Response:** `FileEntry`

### 2.7 `rename_entry`
Mengganti nama file atau folder.
- **Args:** `{ "oldPath": "...", "newName": "helper.py" }`
- **Response:** `FileEntry`

### 2.8 `delete_entry`
Menghapus file atau folder secara rekursif (wajib konfirmasi eksplisit di UI sebelum invoke).
- **Args:** `{ "path": "..." }`
- **Response:** `{ "deleted": true, "path": "..." }`

### 2.9 `register_single_file`
Mengizinkan **satu file di luar workspace** yang dipilih pengguna lewat dialog OS (Open File / Save As tanpa folder terbuka) atau di-*drag-and-drop* ke jendela. Path file dicatat di `allowed_single_files` (lihat `SECURITY.md` §3). Folder **tidak** dicatat; frontend membukanya lewat `set_workspace`.
- **Args:** `{ "path": "/Users/user/Desktop/hello.py" }` (file boleh belum ada; folder induknya wajib ada)
- **Response:** `{ "path": "<path kanonik>", "isDir": false }`

### 2.10 `sample_workspace`
Membuat (sekali) folder `<app_data_dir>/Projects/Contoh` berisi `hello.py`, `Hello.java`, `hello.js` yang langsung bisa di-Run, lalu mengembalikan path-nya. File yang sudah diedit pengguna tidak ditimpa. Dipakai **hanya** oleh tombol **Coba contoh** / perintah *Buka Proyek Contoh*.
- **Args:** `{}`
- **Response:** `{ "path": "<path kanonik>" }` → frontend memanggil `set_workspace` dengan path ini.

### 2.10b `projects_list` & `project_create`
Android **Buka Proyek…**: pemilih folder sistem Android hanya memberi URI `content://`, jadi proyek di HP tinggal di `<app_data_dir>/Projects/<nama>`. Tidak ada file contoh yang dibuat; proyek contoh hanya lewat `sample_workspace` (tombol *Coba contoh*).
- `projects_list` — **Args:** `{}` → `[{ "name": "tugas-1", "path": "/data/.../Projects/tugas-1" }]` (folder saja, tanpa folder tersembunyi, urut nama).
- `project_create` — **Args:** `{ "name": "tugas-1" }` → `{ "path": "..." }`, folder kosong. **Error:** `ALREADY_EXISTS`, `INVALID_INPUT` (nama tidak valid / `..`).

### 2.10c `storage_status` & `storage_request` (`storage.rs` + `StoragePlugin.kt`)
Lokasi proyek. Android dengan izin penyimpanan: `<penyimpanan internal>/LazyEditor` (terlihat di File Manager, bertahan saat uninstall); tanpa izin / desktop: `<app_data_dir>/Projects`. Saat folder bersama bisa ditulis, proyek di folder privat dipindahkan ke sana (nama yang sudah ada tidak ditimpa). `projects_list`, `project_create`, `sample_workspace` memakai lokasi ini.
- `storage_status` — **Args:** `{}` → `{ "shared": true, "canRequest": false, "root": "/storage/emulated/0/LazyEditor" }`
- `storage_request` — **Args:** `{}` → sama; di Android membuka layar sistem "Akses semua file" (Android 11+) atau dialog izin (7–10). App memeriksa lagi saat kembali aktif.

### 2.11 `close_workspace`
**File > Tutup Folder**: menghapus root workspace dari path guard (file di folder itu tidak lagi bisa ditulis). Frontend menutup tab-nya lebih dulu.
- **Args:** `{}` • **Response:** `null`

### 2.12 `open_new_window` & `startup_folder`
**File > Jendela Baru / Duplikat Workspace** menjalankan proses LazyEditor kedua (workspace, terminal, dan Run terpisah). Desktop saja; di HP mengembalikan `INVALID_INPUT`.
- `open_new_window` **Args:** `{ "folder": null | "<path>" }` • **Response:** `null`
- `startup_folder` **Response:** `null` = peluncuran normal (pulihkan sesi), `""` = jendela kosong, `"<path>"` = buka folder itu.

### 2.13 `menu_set_auto_save`
Menyinkronkan centang **File > Auto Save** di menu native macOS saat pengaturan berubah dari tempat lain. No-op di OS lain.
- **Args:** `{ "checked": true }` • **Response:** `null`

### 2.13b `runtime_versions`
**Tentang** di menu ☰: versi Python, Node.js, Java, dan (di desktop) Git yang terdeteksi (runtime LazyEditor dulu, lalu yang terpasang di komputer). Android: Python (Pyodide), Java (ECJ + D8), dan JavaScript (WebView) sebagai teks tetap.
- **Args:** `{}`
- **Response:** `[{ "id": "python", "name": "Python", "version": "3.12.1", "source": "sistem" }, …]` — di desktop mencakup `python`, `node`, `java`, `git`; `version: null` = belum terpasang; `source`: `LazyEditor` | `sistem` | `bawaan app`.

### 2.13c `app_install_update` / `app_apply_update` (pembaruan di dalam app)
Dipakai tombol **Perbarui** (dialog pembaruan, menu ☰, lencana versi, Tentang, Pengaturan). Progres lewat event `lazy://update-progress` `{ "downloaded": n, "total": n }`.
- **`app_install_update { url }` (Android):** `url` harus aset `.apk` di `https://github.com/Nazca13/Lazy-Editor/releases/download/…`. App mengunduhnya ke cache lalu membuka pemasang Android (`StoragePlugin.installApk`, FileProvider). Response `{ "started": true, "needsPermission": false }`; `needsPermission: true` = layar "pasang aplikasi tidak dikenal" dibuka, ketuk Perbarui lagi.
- **`app_apply_update {}` (desktop):** `tauri-plugin-updater` membaca `latest.json` (rilis terbaru), mengunduh installer platform ini, memverifikasi tanda tangan minisign (kunci publik di `tauri.conf.json`), memasang, lalu menyalakan ulang app. Response `false` = sudah terbaru. Error (belum ada `latest.json`, instalasi `.deb`/`.rpm`) → UI membuka halaman download.
- **Error:** `INVALID_INPUT` (alamat bukan aset rilis proyek), `NETWORK_ERROR`, `IO_ERROR`.

### 2.14 `app_check_update`
**Bantuan > Periksa Pembaruan** (juga diam-diam 8 detik setelah app dibuka, desktop & Android): membandingkan versi build (`CARGO_PKG_VERSION`) dengan rilis terbaru di GitHub. Hasil `newer: true` disimpan di store `update`: titik di tombol ☰, item menu "Update x tersedia", lencana versi, dan tombol **Perbarui ke \<versi\>** di Tentang.
- **Args:** `{}`
- **Response:** `{ "current": "0.1.0", "latest": "0.2.0", "newer": true, "url": "https://github.com/Nazca13/Lazy-Editor/releases/tag/v0.2.0", "downloadUrl": "https://github.com/Nazca13/Lazy-Editor/releases/download/v0.2.0/LazyEditor-macos-universal.dmg" }`. `downloadUrl` = installer/APK platform ini (fallback ke `url`); update diminta lewat dialog **"Perbarui sekarang"** (sejak `v0.2.7` memakai updater di dalam app: `app_apply_update` di desktop, `app_install_update` di Android).
- **Error:** `NETWORK_ERROR` (offline, belum ada rilis, atau GitHub menolak).

Link GitHub dibuka lewat `tauri-plugin-opener`; capability hanya mengizinkan `https://github.com/Nazca13/*`, `https://ko-fi.com/nazca13`, dan `https://saweria.co/Nazca13` (link dukungan di Tentang).

**Event `lazy://menu`** (macOS): payload = id aksi menu (`save-all`, `auto-save`, `close-folder`, `new-window`, `problems`, …), sama dengan id menu File di dalam app.

---

## 3. Search Commands (`search.rs`)

### 3.1 `search_in_workspace`
Pencarian teks lintas file berbasis `ignore::WalkBuilder`.
- **Args:**
```json
{
  "query": "Scanner",
  "caseSensitive": false,
  "useRegex": false,
  "maxResults": 200
}
```
- **Response:**
```json
{
  "totalMatches": 2,
  "truncated": false,
  "elapsedMs": 14,
  "results": [
    {
      "absPath": "/Users/user/Projects/latihan/Main.java",
      "relPath": "Main.java",
      "line": 1,
      "column": 18,
      "preview": "import java.util.Scanner;"
    }
  ]
}
```
- **Catatan:** `column` 1-based dalam satuan UTF-16 (langsung cocok dengan offset JS/CodeMirror). Satu hasil per baris yang cocok; `totalMatches` = jumlah baris cocok. File > 2 MB dan file biner dilewati. Regex tidak valid → `INVALID_INPUT`.

---

## 4. Terminal PTY Commands & Streaming (`pty.rs`)

### 4.1 `pty_spawn`
Membuka sesi pseudo-terminal native (Zsh/Bash di macOS, PowerShell di Windows) dengan `Channel` streaming ter-batch (16ms / 16 KB).
- **Args:**
```json
{
  "sessionId": "term-1",
  "cwd": "/Users/user/Projects/latihan",
  "cols": 96,
  "rows": 24,
  "onOutput": "<Tauri Channel>"
}
```
- **Channel Payload (`onOutput`):**
```json
{
  "sessionId": "term-1",
  "data": "user@host latihan % ",
  "eof": false,
  "exitCode": null
}
```
- **Catatan Environment:** Backend otomatis menambahkan `TERM=xterm-256color`, `COLORTERM=truecolor`, dan `PYTHONUNBUFFERED=1` (+ `LANG=en_US.UTF-8` di macOS bila kosong — app yang dibuka dari Finder tidak punya `LANG`).
- `cwd` opsional (`null` → home directory). `sessionId` hanya `[A-Za-z0-9_-]`, maks 64 karakter. Shell macOS dijalankan sebagai login shell (`-l`) agar `PATH` lengkap.
- Saat shell berakhir, Channel mengirim payload terakhir dengan `eof: true` dan `exitCode`.

### 4.2 `pty_write`
Mengirim input pengguna (ketikan atau tombol control seperti `\x03` untuk Ctrl+C) ke sesi PTY.
- **Args:** `{ "sessionId": "term-1", "data": "ls -la\r" }`
- **Response:** `{ "ok": true }`

### 4.3 `pty_resize`
Menyesuaikan dimensi kolom/baris PTY agar sinkron dengan `xterm.js`.
- **Args:** `{ "sessionId": "term-1", "cols": 120, "rows": 28 }`
- **Response:** `{ "ok": true }`

### 4.4 `pty_kill`
Menutup sesi PTY dan membersihkan proses anak.
- **Args:** `{ "sessionId": "term-1" }`
- **Response:** `{ "killed": true }`

---

## 5. Runtime Manager Commands & Events (`runtime_mgr.rs`)

### 5.1 `runtime_get_catalog`
Mengembalikan daftar runtime yang didukung beserta status lokal (`installed` / `not_installed` / `installing` / `builtin` / `coming_soon`) tanpa wajib terhubung internet (menggunakan manifest bawaan build resmi, atau cache/remote jika `LAZYEDITOR_MANIFEST_URL` disetel).
- **Args:** `{ "refreshRemote": false }`
- **Response:**
```json
{
  "platform": "darwin-x86_64",
  "manifestVersion": "builtin-2026.12",
  "fromCache": false,
  "remoteError": null,
  "runtimes": [
    {
      "id": "python",
      "name": "Python",
      "version": "3.12.16",
      "variant": "standalone",
      "status": "installed",
      "archiveSizeBytes": 22298272,
      "installedSizeBytes": 250000000,
      "installPath": "/Users/user/Library/Application Support/id.lazyeditor.app/runtimes/python/3.12.16/bin",
      "binaryPath": "/Users/user/Library/Application Support/id.lazyeditor.app/runtimes/python/3.12.16/bin/python3",
      "description": "CPython portable dari python-build-standalone. Tidak mengubah Python di komputer.",
      "available": true
    },
    {
      "id": "java",
      "name": "Java",
      "version": "21.0.13",
      "variant": "temurin",
      "status": "not_installed",
      "archiveSizeBytes": 193986883,
      "installedSizeBytes": 550000000,
      "installPath": null,
      "binaryPath": null,
      "description": "Eclipse Temurin JDK 21 LTS (javac + java).",
      "available": true
    },
    {
      "id": "node",
      "name": "JavaScript / Node.js",
      "version": "22.24.0",
      "variant": "official",
      "status": "not_installed",
      "archiveSizeBytes": 51311203,
      "installedSizeBytes": 300000000,
      "installPath": null,
      "binaryPath": null,
      "description": "Node.js 22 LTS resmi dari nodejs.org (node + npm).",
      "available": true
    }
  ]
}
```

- `remoteError`: berisi alasan (offline, HTTP error, manifest rusak) bila `refreshRemote: true` gagal dan data jatuh ke cache/bawaan. `manifestVersion: "builtin-2026.12"` = manifest bawaan berisi build resmi (python-build-standalone, Eclipse Temurin JDK 21, Node.js 22 LTS).
- `archiveSizeBytes`/`installedSizeBytes` = `0` bila manifest belum punya artefak untuk platform ini.
- Tanpa konfigurasi, Runtime Manager memakai manifest bawaan build resmi `.tar.gz`/`.zip` (SHA-256 tersemat) tanpa memanggil manifest eksternal. Env `LAZYEDITOR_MANIFEST_URL` (wajib HTTPS) opsional untuk override ke URL manifest kustom.

### 5.2 `runtime_install`
Memulai proses asinkron: Download (`<id>-<version>.part`) → Verify SHA-256 → Safe Extract (`.tar.zst`, `.tar.gz`, atau `.zip` sesuai ekstensi URL) → chmod `+x` (Unix) → Register status.
- **Args:** `{ "runtimeId": "java", "variant": "jlink" }` (`variant` opsional / `null`)
- **Response (segera dikembalikan setelah job dimulai):** `{ "started": true, "runtimeId": "java" }`
- **Progress Event:** `runtime://progress`

### 5.3 `runtime_cancel_install`
Membatalkan unduhan runtime yang sedang berlangsung dan menghapus file sementara `.part`.
- **Args:** `{ "runtimeId": "java" }`
- **Response:** `{ "cancelled": true }`

### 5.4 `runtime_uninstall`
Menghapus direktori runtime terpasang untuk menghemat penyimpanan.
- **Args:** `{ "runtimeId": "java" }`
- **Response:** `{ "removed": true, "freedBytes": 128000000 }`

### 5.5 Event `runtime://progress`
Dipancarkan maksimal setiap **80ms** atau kenaikan **+1%** selama download/verifikasi/ekstraksi.
```json
{
  "runtimeId": "java",
  "phase": "downloading",
  "downloadedBytes": 16200000,
  "totalBytes": 54000000,
  "percent": 30.0,
  "speedBytesPerSec": 3240000,
  "message": "Mengunduh OpenJDK 21 slim...",
  "errorCode": null
}
```
- `errorCode` terisi kode `ApiError` (mis. `CHECKSUM_MISMATCH`, `NETWORK_ERROR`, `EXTRACT_ERROR`) saat `phase: "error"`.
Nilai `phase`: `"connecting" | "downloading" | "verifying" | "extracting" | "completed" | "cancelled" | "error"`.

### 5.6 Runtime di dalam app untuk Android (`web_runtime.rs`)
Android 10+ melarang app menjalankan program hasil unduhan, jadi di HP (atau desktop dengan env `LAZYEDITOR_WEB_RUNTIMES=1` untuk pengembangan):
- **Katalog:** `python` = Pyodide (CPython 3.14 di WebAssembly), `status` `not_installed`/`installing`/`installed`, `variant: "wasm"`. `node` tampil sebagai **JavaScript** dengan `status: "builtin"` (tanpa unduhan, tanpa tombol). `java` = `status: "builtin"` (variant `ecj-art`, lihat §5.7).
- **`runtime_install("python")`:** mengunduh 5 file inti Pyodide 314.0.8 dari jsDelivr (±13,5 MB, masing-masing dikunci SHA-256) ke `runtimes/python/pyodide-314.0.8/` + marker. Event `runtime://progress` sama dengan instalasi native. `runtime_uninstall("python")` menghapusnya.
- **Skema `lazyrt`** (`lazyrt://localhost/…`, di Windows/Android `http://lazyrt.localhost/…`; frontend memakai `convertFileSrc('', 'lazyrt')`):
  - `GET /python/<file>`: hanya 5 file Pyodide yang dikunci (allowlist, tanpa traversal), `Access-Control-Allow-Origin: *`, MIME benar (`application/wasm`).
  - `GET /stdin/<runId>`: menahan permintaan sampai ada baris untuk `input()` → `200` (teks), `204` (EOF/Stop), atau `202` setelah 20 dtk tanpa jawaban (worker meminta ulang; wry di Android memutus respons yang ditahan > 30 dtk).
- **`webrun_stdin`** — **Args:** `{ "runId": "run-…", "line": "Budi" }` (`line: null` = EOF) → `null`. Baris yang datang sebelum worker meminta disimpan dulu.
- **`webrun_end`** — **Args:** `{ "runId": "run-…" }` → `null`. Melepas `input()` yang masih menunggu (dengan EOF) dan menghapus slot.

Frontend: `web-runner.js` + `workers/py-worker.js` / `workers/js-worker.js`, output di panel **Run** (`run-console.js`). File `.py` proyek disalin ke `/project` di worker agar `import` antar-file jalan; traceback hanya berisi frame pengguna.

### 5.7 Java di Android (`android_java.rs`)
ECJ 3.38 + D8 (R8 9.6.3) dibundel di APK (`assets/java`, ±7 MB; dibuat `scripts/build-java-android.sh`), disalin MainActivity ke `runtimes/java-android` (read-only), lalu dijalankan sebagai proses anak oleh `dalvikvm` milik ART: kompilasi (`-21 -Xemacs -sourcepath <root>`) → D8 (`--min-api 24`) → program. Katalog: `java` = `status: "builtin"`.
- **`java_run`** — **Args:** `{ "path": "/…/Hello.java", "onEvent": Channel }` → `"java-<id>"`. Event (tag `type`): `status {text}` · `started` · `stdout {text}` · `stderr {text}` · `exit {code}` (`code: null` = dihentikan). Error kompilasi berformat javac (`path:line: error: …`) → Problems. **Error:** `INVALID_INPUT` (bukan Android, toolchain belum tersalin, atau Java lain masih jalan), `PATH_OUTSIDE_WORKSPACE`.
- **`java_stdin`** — **Args:** `{ "runId": "java-…", "line": "Budi" }` (`null` = tutup stdin/EOF) → `null`.
- **`java_stop`** — **Args:** `{ "runId": "java-…" }` → `null`. Membunuh proses anak (loop tak berujung, `System.exit` tidak menyentuh app).

---

## 6. One-Click Code Runner Commands (`runner.rs`)

### 6.1 `runner_build_command`
Tidak mem-spawn proses tersembunyi — mengembalikan *command line string* aman (sudah di-quote sesuai OS shell) untuk dieksekusi di sesi PTY aktif agar input interaktif (`input()`, `Scanner`) berfungsi penuh dan warna ANSI tetap utuh!
- **Args:**
```json
{
  "filePath": "/Users/user/Projects/latihan/Main.java",
  "sessionId": "term-1",
  "task": null
}
```
  - `filePath`: opsional (`null`) jika menjalankan task proyek.
  - `task`: opsional (`null` = otomatis: pakai `defaultTask` dari `runner_detect_project` bila workspace adalah proyek, jika tidak jalankan file aktif; `"file"` = paksa jalankan file aktif; atau `id` task dari `runner_detect_project` seperti `"script:dev"`, `"cargo:run"`, `"go:run"`, `"gradle:run"`, `"django:runserver"`).
- **Response:**
```json
{
  "language": "java",
  "runtimeId": "java",
  "command": "\u0015'/path/to/javac' -encoding UTF-8 -proc:none -d '/path/to/java-build/a1b2c3' -sourcepath '/Users/user/Projects/latihan' '/Users/user/Projects/latihan/Main.java' && '/path/to/java' -cp '/path/to/java-build/a1b2c3' 'Main'; printf '\\033]7770;%s\\007' \"$?\"\r",
  "displayLabel": "Java 21.0.13 • Main.java"
}
```
- **Aturan Quoting:**
  - macOS (POSIX): single-quote escaping aman (`'...'`).
  - Windows (PowerShell): gunakan call operator `& 'C:\path\to\python.exe' 'C:\path\file.py'`.
- **Error Khusus:** Jika runtime belum terpasang, return `ApiError { code: "RUNTIME_NOT_INSTALLED", detail: "python" | "java" | "node" }` supaya frontend otomatis menampilkan dialog instalasi cepat. `sessionId` yang tidak ada → `NOT_FOUND`.
- **Penanda selesai:** command diakhiri sequence OSC privat `ESC ] 7770 ; <exitCode> BEL` (POSIX: `printf '\033]7770;%s\007' "$?"`, PowerShell: `Write-Host` dengan `[char]27`). `terminal.js` menangkapnya via `term.parser.registerOscHandler(7770)` (tidak tampil di layar) untuk mengembalikan tombol **Stop → Run**.
- **POSIX:** command diawali `\x15` (Ctrl+U) untuk membersihkan ketikan setengah jadi di prompt.
- **Java:** `javac` menerima `-proc:none` dan `-sourcepath <source_root>` (folder file dikurangi segmen `package`) agar kelas lain di proyek ikut terkompilasi.

### 6.2 `runner_detect_project`
Mendeteksi jenis proyek di workspace aktif beserta daftar task yang bisa dijalankan tombol **Run** (`src-tauri/src/project.rs`).
- **Args:** `{}`
- **Response:**
```json
{
  "kind": "node",
  "tasks": [
    { "id": "script:dev", "label": "npm run dev" },
    { "id": "script:build", "label": "npm run build" }
  ],
  "defaultTask": "script:dev"
}
```
- `kind`: `"node"` | `"rust"` | `"go"` | `"gradle"` | `"maven"` | `"django"` | `null` (folder biasa).
- `defaultTask`: task bawaan saat tombol Run ditekan tanpa pilihan (`null` = jalankan file aktif).

---

## 7. Settings & Session Commands (`settings.rs`)

### 7.1 `settings_get`
- **Args:** `{}`
- **Response:**
```json
{
  "theme": "onedark",
  "reducedMotion": false,
  "editorFontFamily": "default",
  "editorFontSize": 14,
  "editorLineHeight": 16,
  "tabSize": 4,
  "useSpaces": true,
  "wordWrap": false,
  "lineNumbers": true,
  "highlightActiveLine": true,
  "autoCloseBrackets": true,
  "autocomplete": true,
  "renderWhitespace": false,
  "autoSave": true,
  "autoSaveDelayMs": 1000,
  "trimTrailingWhitespace": false,
  "insertFinalNewline": false,
  "terminalFontSize": 13,
  "terminalCursorBlink": true,
  "autoSaveOnRun": true,
  "clearTerminalOnRun": false
}
```
- `theme`: salah satu `onedark` (default), `aurora`, `midnight`, `arctic`, `mocha`, `paper`, `sepia`. Nilai lain dikembalikan ke default.
- `editorFontFamily`: `default`, `jetbrains`, `fira`, `sf`, `cascadia`, `consolas`.
- `editorLineHeight`: tinggi baris ×10 (10–25, 16 = 1,6). `autoSaveDelayMs`: 200–10.000.
- `settings.json` lama tanpa kunci baru tetap terbaca; kunci yang hilang diisi default.

### 7.2 `settings_update`
Menyimpan pembaruan parsial atau penuh secara atomik ke `settings.json`.
- **Args:** `{ "settings": { ... } }`
- **Response:** objek settings final yang telah tersimpan.

### 7.3 `session_get` & `session_save`
Menyimpan state ringan aplikasi untuk *restore* instan pada boot berikutnya.
```json
{
  "lastWorkspace": "/Users/user/Projects/latihan",
  "openTabs": ["/Users/user/Projects/latihan/main.py"],
  "activeTab": "/Users/user/Projects/latihan/main.py",
  "sidebarOpen": true,
  "sidebarWidth": 240,
  "terminalOpen": false,
  "terminalHeight": 230,
  "recentFolders": ["/Users/user/Projects/latihan"],
  "recentFiles": []
}
```
- `recentFolders` & `recentFiles` (sejak v0.1.0): terbaru dulu, maks. 15; dipakai **File > Buka Terakhir**.

### 7.4 Hot-Exit Backup (`src/js/backup.js`, `localStorage`)
Cadangan teks yang belum disimpan (murni frontend, bukan IPC) agar ketikan selamat jika OS/HP menutup paksa aplikasi.
- **Kunci `localStorage`:** `lazyeditor.backup.v1` (hanya dimiliki peluncuran normal; *New Window / Duplicate Workspace* tidak menulis atau menghapus kunci ini).
- **Bentuk data:**
```json
{
  "v": 1,
  "entries": {
    "untitled:Untitled-1": { "content": "print('halo')", "base": null, "t": 1766500000000 },
    "/Users/user/Projects/latihan/main.py": { "content": "x = 2\n", "base": "6:a1b2c3d4", "t": 1766500005000 }
  }
}
```
- `base`: hash FNV-1a non-kriptografi (`"<len>:<hex>"`) dari isi disk berakhiran LF saat terakhir disimpan (`null` untuk tab `untitled:`). File asli hanya dicadangkan saat `autoSave` nonaktif dan dipulihkan hanya bila isi di disk belum berubah.
- **Batas ukuran:** `MAX_BACKUP_CHARS = 2 * 1024 * 1024` (2 juta karakter); entri tertua dibuang lebih dulu. Kunci dihapus saat tidak ada entri tersisa.
