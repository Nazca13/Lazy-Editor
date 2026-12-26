# Negative Prompt & Hard Constraints — LazyEditor

> **Aturan Mutlak:** Sertakan seluruh daftar larangan ini bersama `MASTER_PROMPT.md` di setiap sesi pengembangan. Jika sebuah saran, library, atau potongan kode melanggar salah satu poin di bawah, **TOLAK dan ganti dengan pendekatan sesuai arsitektur LazyEditor.**

---

## 1. Larangan Arsitektur & Stack Teknologi
- **JANGAN** menggunakan **Electron**, NW.js, CEF, atau WebView Chromium yang di-bundle (installer langsung membengkak >100 MB).
- **JANGAN** mengganti frontend ke **React, Vue, Svelte, Angular, Next.js, atau SolidJS**. Tetap 100% **Vanilla JS (ES Modules)**.
- **JANGAN** menggunakan **TypeScript (`.ts`/`.tsx`)** atau build step type-checking tambahan. Tetap plain `.js` dengan JSDoc ringan.
- **JANGAN** menggunakan **Tailwind CSS, Bootstrap, Material UI, Sass/SCSS, atau CSS-in-JS**. Tetap 100% **Vanilla CSS**.
- **JANGAN** mengganti **CodeMirror 6** dengan **Monaco Editor** (boros RAM & berat di mobile) atau membangun text engine kanvas sendiri di Pure Rust (`egui`/`iced`/`GPUI`) untuk MVP.
- **JANGAN** membundel compiler Python, JDK, Node, Zig, atau Go ke dalam installer utama Tauri.
- **JANGAN** menulis kode khusus **iOS** atau integrasi **Claude Code** selama Fase 1 MVP.
- **JANGAN** menambahkan **OpenSSL (`native-tls`)** pada `reqwest` — wajib `rustls-tls` agar bebas konflik cross-compile.
- **JANGAN** menambahkan database lokal berat (SQLite/ORM), telemetry SDK, Google Analytics, akun/login, atau koneksi server backend milik sendiri.
- **JANGAN** menggunakan webfont `.ttf`/`.otf` besar (>50 KB) atau icon font library (FontAwesome, Lucide font penuh, Material Icons). Gunakan system font stack + inline SVG monokrom `< 8 KB`.

---

## 2. Larangan Animasi, Visual & Performa (Anti-Lag Rules)
- **JANGAN** pernah memakai `backdrop-filter: blur(...)` atau `filter: blur(...)` di modal, sidebar, header, tooltip, atau toast (penyebab utama frame drop di GPU Intel lawas!).
- **JANGAN** menganimasikan properti layout: `width`, `height`, `min-width`, `max-height`, `top`, `left`, `right`, `bottom`, `margin`, `padding`, `border-width`, atau `font-size`.
- **JANGAN** menganimasikan perubahan `box-shadow` spread/blur secara kontinu.
- **JANGAN** menganimasikan progress bar dengan mengubah `width: X%` — wajib `transform: scaleX(p)`.
- **JANGAN** memanggil `fitAddon.fit()` atau `pty_resize` di setiap event `pointermove` tanpa ghost guide / throttling — itu membuat editor dan terminal patah-patah.
- **JANGAN** memasang `will-change: transform` secara global atau di ratusan baris file tree sekaligus (boros VRAM GPU terintegrasi).
- **JANGAN** melakukan animasi UI yang lambat/lebay (`> 300ms` untuk klik/tab/modal, bounce berlebihan, atau parallax).
- **JANGAN** memaksa addon WebGL pada `xterm.js` sebagai default.
- **JANGAN** memanggil `term.write()` langsung per byte di setiap event IPC tanpa batching 16ms di Rust + `requestAnimationFrame` queue di frontend.
- **JANGAN** meng-instantiate `xterm.js` atau semua language pack CodeMirror secara sinkron saat app startup sebelum dibutuhkan.
- **JANGAN** membuat ratusan event listener terpisah pada tiap baris file tree/tab (wajib *event delegation*).
- **JANGAN** menggunakan `node.appendChild()` di dalam loop besar tanpa `DocumentFragment`.
- **JANGAN** mengabaikan `@media (prefers-reduced-motion: reduce)`.
- **JANGAN** melakukan network request otomatis di jalur critical startup (cold start harus 100% offline & instan).

---

## 3. Larangan Keamanan & Reliabilitas
- **JANGAN** mengeksekusi command shell bebas langsung dari frontend (dilarang wildcard permission shell di Tauri capabilities).
- **JANGAN** menyusun string perintah di `runner.rs` tanpa escaping/quoting aman (raw string interpolation rawan command injection & gagal pada path berspasi).
- **JANGAN** menulis file pengguna langsung dengan `fs::write` tanpa atomic swap (`.tmp` → `rename`).
- **JANGAN** membaca atau menulis path dari frontend tanpa verifikasi `path_guard.rs` (canonicalize + `starts_with(workspace_root)`).
- **JANGAN** mengekstrak arsip `.tar.zst` tanpa: (1) verifikasi HTTPS, (2) validasi SHA-256 wajib, dan (3) pencegahan Tar Slip (`..`, path absolut, symlink keluar).
- **JANGAN** memasukkan nama file, konten file, hasil pencarian, atau pesan error menggunakan `innerHTML` (cegah XSS).
- **JANGAN** menjalankan proses blocking berat (`std::fs` besar, `zstd::Decoder`, `sha2`, `ignore::WalkBuilder`, `portable-pty` reader) langsung di Tokio async worker thread.
- **JANGAN** mengubah `PATH` global sistem operasi, Registry Windows, atau `~/.zshrc`/`~/.bashrc` pengguna.

---

## 4. Larangan Kualitas Kode & Output AI
- **JANGAN** menggunakan `.unwrap()` atau `.expect()` di kode produksi Rust pada operasi I/O, network, PTY, parsing manifest, atau input user.
- **JANGAN** menelan error diam-diam (`catch {}` kosong di JS atau `let _ = ...` untuk error kritis di Rust).
- **JANGAN** mencampur konvensi penamaan `snake_case` dan `camelCase` pada payload JSON IPC (wajib `#[serde(rename_all = "camelCase")]`).
- **JANGAN** menghasilkan kode terpotong dengan komentar seperti `// ... existing code ...`, `// TODO: implement later`, atau stub palsu untuk fitur yang diminta implementasi penuh.
- **JANGAN** memasukkan bracketed placeholder seperti `[NAMA_FILE]` atau `[URL]` di kode/dokumen jadi tanpa konfigurasi jelas.
- **JANGAN** memaksa menambahkan dependency crate/npm baru jika fitur bisa dibuat bersih dalam <50 baris kode standar.
- **JANGAN** melakukan over-engineering (abstraksi berlapis, DI container, event bus kompleks, state manager library eksternal) untuk proyek Vanilla JS ramping.
