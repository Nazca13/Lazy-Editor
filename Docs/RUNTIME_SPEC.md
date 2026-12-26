# On-Demand Runtime Manager Specification — LazyEditor

> **Status v0.1.0 (berlaku):** LazyEditor tidak lagi bergantung pada repo `lazy-editor-runtimes`. Manifest bawaan (`builtin_manifest()` di `runtime_mgr.rs`) menunjuk langsung ke build resmi, dikunci SHA-256 dari checksum yang dipublikasikan tiap proyek:
>
> | Runtime | Versi | Sumber | Format |
> |---|---|---|---|
> | Python | 3.12.16 | [python-build-standalone](https://github.com/astral-sh/python-build-standalone) (`install_only_stripped`) | `.tar.gz` (semua OS) |
> | Java | Temurin JDK 21.0.13 | [Adoptium](https://adoptium.net) | `.tar.gz` (macOS/Linux), `.zip` (Windows) |
> | Node.js | 22.24.0 LTS | [nodejs.org](https://nodejs.org/dist/v22.24.0/) | `.tar.gz` (macOS/Linux), `.zip` (Windows) |
>
> Platform: `darwin-x86_64`, `darwin-aarch64`, `windows-x86_64`, `linux-x86_64`, `linux-aarch64`. Android belum punya build (tampil "Segera hadir"). C/C++, Go, Rust, Swift: "Segera hadir".
> Format arsip mengikuti ekstensi URL (`.tar.zst`, `.tar.gz`/`.tgz`, `.zip`); ketiganya melewati proteksi Tar/Zip Slip, symlink, dan batas ukuran yang sama. `LAZYEDITOR_MANIFEST_URL` (HTTPS) tetap bisa dipakai untuk manifest sendiri; tanpa itu tidak ada manifest yang diunduh.
> Memperbarui versi: ganti URL + SHA-256 + ukuran di `builtin_manifest()`, lalu jalankan `LAZY_RT_ARCHIVES=<folder arsip> cargo test official_archives -- --ignored`.


Dokumen ini mendefinisikan secara lengkap bagaimana LazyEditor mencapai tujuan **"tinggal klik, langsung run"** sambil menjaga installer utama tetap di **5–20 MB**.

---

## 1. Filosofi Sistem Runtime
1. **Zero Bundled Compilers:** Installer utama tidak membawa CPython, OpenJDK, Node, Zig, atau Go.
2. **One-Click Install & Atomic Swap:** File diunduh sebagai `.tar.zst.part`, diverifikasi SHA-256, diekstrak ke folder staging sementara, baru di-`rename` ke folder versi final. Tidak pernah ada instalasi "setengah matang" yang merusak sistem.
3. **Self-Contained di `app_data_dir`:** LazyEditor tidak pernah mengubah `PATH` global OS, Registry Windows, atau `~/.zshrc` pengguna.
4. **Offline-First Setelah Terpasang:** Begitu runtime terunduh, seluruh proses kompilasi & eksekusi berjalan 100% offline.

---

## 2. Hosting & Sumber Manifest

Konvensi repositori rilis artefak runtime (di luar repo source app utama):
- **GitHub Releases:** `https://github.com/Nazca13/lazy-editor-runtimes/releases/download/<tag>/<file>`
- **Manifest URL:** `https://raw.githubusercontent.com/Nazca13/lazy-editor-runtimes/main/runtime-manifest.json`
- Aplikasi juga menyimpan fallback metadata built-in minimal dan `manifest-cache.json` agar tab Runtime Manager tetap terbuka mulus saat offline.

---

## 3. Target Platform Triplets (Fase 1)
| OS + Arsitektur | Triplet Manifest | Format Arsip |
|---|---|---|
| macOS Intel (Monterey 12+) | `darwin-x86_64` | `.tar.zst` |
| macOS Apple Silicon (12+) | `darwin-aarch64` | `.tar.zst` |
| Windows 10/11 (64-bit) | `windows-x86_64` | `.tar.zst` |

*(Fase 2 menambahkan `android-aarch64` / `wasm32` untuk Pyodide.)*

---

## 4. Skema `runtime-manifest.json`

```json
{
  "manifestVersion": "2026.12.1",
  "updatedAt": "2026-12-23T00:00:00Z",
  "runtimes": [
    {
      "id": "python",
      "name": "Python",
      "version": "3.12.8",
      "variant": "native",
      "description": "Portable CPython 3.12 lengkap dengan standard library.",
      "available": true,
      "artifacts": {
        "darwin-x86_64": {
          "url": "https://github.com/Nazca13/lazy-editor-runtimes/releases/download/v2026.12.1/python-3.12.8-darwin-x86_64.tar.zst",
          "sha256": "REPLACE_WITH_REAL_64_CHAR_HEX_SHA256",
          "archiveSizeBytes": 18500000,
          "installedSizeBytes": 49000000,
          "entryBinary": "bin/python3"
        }
      }
    },
    {
      "id": "java",
      "name": "Java",
      "version": "21.0.5-slim",
      "variant": "jlink",
      "description": "OpenJDK 21 slim (mencakup javac + java).",
      "available": true,
      "artifacts": {
        "darwin-x86_64": {
          "url": "https://github.com/Nazca13/lazy-editor-runtimes/releases/download/v2026.12.1/java-21.0.5-slim-darwin-x86_64.tar.zst",
          "sha256": "REPLACE_WITH_REAL_64_CHAR_HEX_SHA256",
          "archiveSizeBytes": 54000000,
          "installedSizeBytes": 128000000,
          "entryBinary": "bin/java",
          "compilerBinary": "bin/javac"
        }
      }
    }
  ]
}
```

> **Catatan Wajib:** Sebelum merilis manifest ke produksi, **wajib** ganti nilai `sha256` dengan hash nyata hasil `shasum -a 256 <file>.tar.zst` (macOS) atau `certutil -hashfile <file>.tar.zst SHA256` (Windows). `runtime_mgr.rs` menolak arsip jika panjang/nilai hash tidak cocok!

---

## 5. Cara Membangun Artefak Runtime yang Ramping

### 5.1 Python Portable (`.tar.zst`)
- **Sumber direkomendasikan:** build `python-build-standalone` (strip test suites, `__pycache__`, `ensurepip` dokumentasi jika ingin lebih kecil) → bungkus ulang ke `.tar.zst` (`zstd -15`).
- **Estimasi:** ~15–22 MB terkompresi (native full standard library).
- **Mode Ringan / Masa Depan (Pyodide WASM):** ~7 MB terkompresi (`~22 MB` uncompressed) untuk mode hemat disk atau Android/iOS tanpa binary native (keterbatasan: tanpa socket mentah, thread OS, atau subprocess native).
- **Opsi tambahan:** `PYTHONUNBUFFERED=1` selalu di-inject saat eksekusi agar output `print()` muncul real-time di terminal.

### 5.2 Java Slim dengan `jlink` (`.tar.zst`)
**PENTING:** Jangan hanya mengambil JRE murni, karena JRE tidak memiliki `javac`! Untuk mendukung kompilasi kode mahasiswa/developer, sertakan modul `jdk.compiler` dan modul standar penting:

```bash
# Jalankan dari JDK 21 yang sudah terpasang di mesin build rilis
jlink \
  --add-modules java.base,java.logging,java.xml,java.sql,java.net.http,jdk.compiler,jdk.zipfs,java.management \
  --strip-debug \
  --no-man-pages \
  --no-header-files \
  --compress=zip-6 \
  --output java-21.0.5-slim
```

*(Opsional: tambahkan `java.desktop` bila ingin mendukung latihan GUI Swing/AWT; ukuran akan naik ~15–20 MB terkompresi.)*

Kompres ke `.tar.zst`:
```bash
tar -cf - java-21.0.5-slim | zstd -T0 -15 -o java-21.0.5-slim-darwin-x86_64.tar.zst
shasum -a 256 java-21.0.5-slim-darwin-x86_64.tar.zst
```

### 5.3 Rencana 3 Runtime Fase 3
| Bahasa | Rekomendasi Distribusi Ringan | Estimasi `.tar.zst` |
|---|---|---|
| **JavaScript / Node.js** | Node.js LTS stripped (hapus docs/include) | ~20–30 MB |
| **C / C++** | `tcc` (Tiny C Compiler, <2 MB!) untuk C cepat atau `zig cc` untuk C/C++ modern lengkap | ~2 MB (`tcc`) / ~45 MB (`zig`) |
| **Go** | Official Go minimal toolchain (hapus docs/test) | ~45–65 MB |

---

## 6. State Machine Instalasi Runtime (`runtime_mgr.rs`)

```text
  [not_installed]
         │ klik "Pasang"
         ▼
   [connecting] ─── network fail ───► [error] (cleanup .part)
         │ HTTP 200 stream
         ▼
   [downloading] ── cancel clicked ─► [cancelled] (cleanup .part)
         │ EOF
         ▼
    [verifying]  ── SHA-256 fail ───► [error] (delete .part)
         │ hash match
         ▼
   [extracting]  ── unsafe/corrupt ─► [error] (delete staging dir)
         │ atomic rename + chmod +x
         ▼
    [installed]  ── klik "Hapus" ───► [not_installed]
```

### Aturan Keamanan & Reliabilitas Ekstraksi
1. Setiap entri arsip divalidasi: tolak path absolut (`/etc/...`), tolak `..` (`Component::ParentDir`), tolak symlink keluar dari direktori target.
2. Pada macOS/Linux, tetapkan izin eksekusi `0o755` untuk file di `bin/` (jika metadata tar hilang) dan hapus atribut `com.apple.quarantine` bila ada.
3. Simpan marker file `.lazyeditor-installed.json` berisi `{ id, version, variant, sha256, installedAt, binaryPath }` setelah `rename` final sukses. Saat app startup, status runtime dicek cukup dari file marker + keberadaan binary (super cepat, <1ms!).

---

## 7. Mekanisme Eksekusi (`runner.rs`)

### Python (`.py`)
- macOS: `PYTHONUNBUFFERED=1 '<python3>' '<file.py>'`
- Windows (PowerShell): `$env:PYTHONUNBUFFERED='1'; & '<python.exe>' '<file.py>'`

### Java (`.java`)
1. Baca isi file secara ringan untuk mendeteksi:
   - `package com.example;` (regex `^\s*package\s+([a-zA-Z0-9_.]+)\s*;`)
   - Nama class publik atau class dengan `main` (fallback ke nama file tanpa `.java`).
2. Siapkan folder build terisolasi: `<app_data_dir>/tmp/java-build/<hash_folder_workspace>/` (supaya folder tugas pengguna tidak penuh file `.class` berantakan!).
3. Susun command (implementasi `runner.rs`; `<src_root>` = folder file dikurangi segmen `package`):
   - macOS: `'<javac>' -encoding UTF-8 -d '<build_dir>' -sourcepath '<src_root>' '<file.java>' && '<java>' -cp '<build_dir>' '<fqcn>'`
   - Windows (PowerShell): `& '<javac.exe>' -encoding UTF-8 -d '<build_dir>' -sourcepath '<src_root>' '<file.java>'; if ($LASTEXITCODE -eq 0) { & '<java.exe>' -cp '<build_dir>' '<fqcn>' }`
4. Kirim string perintah ke sesi PTY aktif via `pty_write`. Setiap command (Python & Java) diakhiri penanda selesai OSC `7770` (lihat `API.md` §6.1) dan, di POSIX, diawali `Ctrl+U`.

### Catatan Implementasi Ekstraksi
- Arsip boleh dibungkus satu folder induk (`java-21.0.5-slim/bin/java`); `runtime_mgr.rs` mencari folder yang berisi `entryBinary` (maks 3 level, file `._*` AppleDouble diabaikan).
- Satu versi per runtime: setelah instalasi sukses, folder versi lama di `runtimes/<id>/` dihapus.
- Atribut `com.apple.quarantine` tidak perlu dihapus: `tar` crate tidak menyalin xattr dan LazyEditor tidak mengaktifkan `LSFileQuarantineEnabled`, sehingga file hasil ekstrak tidak pernah dikarantina.
