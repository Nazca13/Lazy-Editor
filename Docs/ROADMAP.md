# Product & Technical Roadmap — LazyEditor

Peta jalan bertahap agar LazyEditor tetap fokus, cepat rilis, dan tidak terjebak *feature creep*.

---

## Fase 1 — Desktop MVP (`v0.1.0`) [SELESAI DI KODE, MENUNGGU QA RILIS]
**Target OS:** macOS 12+, Windows 10/11, Linux (Ubuntu 22.04+) • **Installer:** target ≤ 20 MB

- [x] Editor CodeMirror 6 multi-tab, explorer, pencarian, Quick Open, Command Palette, session restore.
- [x] Terminal PTY multi-sesi, Run 1-klik `.py` / `.java` / `.js` dengan input interaktif + Stop.
- [x] Runtime: portable (Runtime Manager) **atau** runtime yang sudah terpasang di komputer (PATH, Homebrew, pyenv, nvm, Volta, SDKMAN, JDK vendor umum).
- [x] Layout editor standar, 7 tema berwarna dengan transisi fade, ikon per jenis file, drag-and-drop, proyek contoh.
- [x] CI (test di 3 OS), workflow rilis (installer + APK ke GitHub Releases), security scan Strix.
- [x] Runtime portable dari build resmi (Python, Temurin JDK, Node.js) langsung di manifest bawaan.
- [x] Smart Run proyek (npm/pnpm/yarn/bun, cargo, go, gradle, Django), menu File lengkap, Auto Save, Problems/Output, Pengaturan lengkap.
- [ ] Code signing Apple Developer ID + notarization, Authenticode Windows.
- [ ] QA manual di perangkat fisik (macOS Intel/ARM, Windows 10/11) dan audit 60 fps.

---

## Fase 2 — Android (`v0.2.0` → `v0.3.0`) [AKTIF]
**Target OS:** Android 7.0+ (API 24), prioritas ARM64

### Sudah ada (`v0.1.0`–`v0.2.x`)
- [x] Proyek Tauri Android (`src-tauri/gen/android`), ikon adaptif, build APK lokal & di CI.
- [x] UI sentuh: navigasi bawah, sidebar laci + scrim (menutup sendiri saat file dibuka), target sentuh ≥ 32 px, `adjustResize` agar keyboard tidak menutupi editor.
- [x] Toolbar simbol kode di atas keyboard (`Tab { } ( ) [ ] " ' ; : = < > / _ #`, panah, undo/redo, serta aksi cepat outdent, komentar, cari, simpan, gandakan/hapus baris).
- [x] Workspace di folder `Penyimpanan internal › LazyEditor` (dengan izin akses semua file) atau fallback folder aplikasi (`Projects/Contoh`).
- [x] Terminal memakai shell sistem Android (`/system/bin/sh`).
- [x] **Run JavaScript** di Web Worker terisolasi (tanpa unduhan tambahan).
- [x] **Run Python** via Pyodide WASM (unduhan on-demand dari jsDelivr, terverifikasi SHA-256).
- [x] **Run Java 21** via ECJ 3.38 + D8 di mesin Java bawaan Android (ART `dalvikvm`, dibundel di APK tanpa unduhan).

### Berikutnya
- [ ] **Run Java/Python native** via userland PRoot (pendekatan mirip Termux), opsional.
- [ ] Impor/ekspor proyek lewat Storage Access Framework (salin dari/ke folder HP).
- [ ] Uji performa di HP RAM 3–4 GB dan Android 7–15.

---

## Fase 3 — 5 Bahasa Lengkap & Eksplorasi Lanjutan (`v0.4.0+`)
- Penambahan runtime portable ke `runtime-manifest.json` & `runner.rs` (Node.js sistem sudah didukung sejak `v0.1.0`):
  1. **JavaScript / Node.js** portable (`.tar.zst`)
  2. **C / C++** (`tcc` untuk C ultra-ringan / `zig cc` untuk C/C++ penuh)
  3. **Go** (toolchain minimal `.tar.zst`)
- Opsional **Tree-sitter** di Rust untuk outline simbol/fungsi ultra-cepat tanpa menjalankan LSP berat.
- [x] Auto-update ringan berbasis `tauri-plugin-updater` (signed release, desktop) dan pemasang APK di dalam app (Android), sejak `v0.2.7`.
- **Evaluasi ulang item yang ditunda:**
  - **iOS (`.ipa`):** butuh akun Apple Developer ($99/tahun) untuk TestFlight/App Store; `.ipa` tanpa tanda tangan tidak bisa dipasang. Jika demand tinggi, pertimbangkan build terpisah berfokus **WASM (Pyodide) + klien SSH bawaan** ke VPS/laptop pengguna (mengingat batasan App Store & biaya Apple Developer $99/tahun).
  - **Claude Code / AI CLI Integration:** Evaluasi integrasi setelah core editor matang (dengan catatan resmi kompatibilitas minimal macOS 13.0 Ventura untuk installer native Claude Code).
  - **Code Signing & Notarization:** Sertifikat Apple Developer / Windows Authenticode agar bebas peringatan Gatekeeper/SmartScreen saat distribusi luas.
