# Coding Guidelines & Repository Conventions — LazyEditor

Aturan penulisan kode wajib untuk menjaga basis kode **ringan, bersih, bebas bloat, dan mudah dirawat** oleh developer maupun AI coding agent.

---

## 1. Pilihan Teknologi Baku (Jangan Menyimpang!)
- **Frontend:** 100% **Vanilla JavaScript (ES Modules, `.js`)** — **TANPA TypeScript (`.ts`)**, **TANPA React/Vue/Svelte**.
- **Styling:** 100% **Vanilla CSS (`.css`)** — **TANPA Tailwind CSS**, **TANPA Sass/SCSS/CSS-in-JS**.
- **Editor:** **CodeMirror 6**.
- **Terminal:** **`@xterm/xterm` + `@xterm/addon-fit`**.
- **Backend:** **Rust (2021 edition)** di atas **Tauri 2.0**.
- **Dev Bundler:** **Vite** hanya untuk bundling `src/` → `dist/` (nol runtime overhead).

---

## 2. Konvensi JavaScript (`src/js/`)
- Gunakan `'use strict'` (otomatis aktif di ES Modules) dan `const` / `let` (dilarang `var`).
- **Naming:**
  - File: `kebab-case.js` (`file-tree.js`, `runtime-ui.js`)
  - Fungsi & variabel: `camelCase` (`openTab`, `activeSessionId`)
  - Konstanta: `UPPER_SNAKE_CASE` (`MAX_TOAST_COUNT`, `RESIZE_DEBOUNCE_MS`)
  - Event DOM custom: `lazy:<scope>:<event>` (contoh: `lazy:tab:change`)
- **JSDoc untuk fungsi publik & IPC wrapper:** Karena tanpa TypeScript, tuliskan JSDoc ringkas pada `src/js/ipc.js` dan `src/js/store.js` agar autocomplete IDE tetap tajam.
- **Manipulasi DOM:**
  - Gunakan `textContent` dan `DocumentFragment` untuk render list.
  - Gunakan *event delegation* untuk list berulang (file tree, hasil search, daftar tab).
  - Jangan pernah memanggil `innerHTML` dengan data dinamis.
- **Error Handling:** Setiap pemanggilan `ipc.*` wajib ditangani dengan `try/catch` dan menampilkan pesan ramah melalui `toast.showError(err.message)`. Tidak boleh ada *silent swallow* (`catch {}` kosong).
- **Komentar:** Jelaskan **mengapa** (alasan performa/edge case), bukan mengulang **apa** yang sudah jelas di kode.

---

## 3. Konvensi CSS (`src/styles/`)
- Gunakan **CSS Custom Properties** dari `tokens.css` (jangan hardcode warna hex di luar `tokens.css` kecuali fallback kecil).
- Naming class: BEM sederhana (`file-tree__row`, `file-tree__row--active`, `tab-bar__item`).
- Semua animasi/transisi wajib merujuk token durasi & easing dari `motion.css` dan mematuhi **GPU-Only Rule** (`transform` & `opacity` saja).
- Jangan gunakan `!important` kecuali untuk utilitas `prefers-reduced-motion` atau state hidden `.is-hidden`.

---

## 4. Konvensi Rust (`src-tauri/src/`)
- Jalankan `cargo fmt` dan `cargo clippy -- -D warnings` sebelum menandai sprint selesai.
- **Naming:** `snake_case` untuk file/fungsi/variabel, `PascalCase` untuk struct/enum/trait.
- **No Unwrap in Production Paths:** Hindari `.unwrap()` / `.expect()` pada I/O file, network, PTY, atau input pengguna. Gunakan `Result<T, LazyError>` dan operator `?`.
- **Serde Naming:** Gunakan `#[serde(rename_all = "camelCase")]` pada seluruh struct IPC agar field JSON konsisten dengan konvensi JavaScript (`rootPath`, `isDir`, `modifiedMs`).
- **Async Discipline:**
  - Jangan menjalankan I/O blocking berat (`std::fs` besar, `zstd::Decoder`, `sha2`, `ignore::WalkBuilder`) langsung di thread async Tokio → bungkus dalam `tokio::task::spawn_blocking`.
  - `portable-pty` reader selalu berjalan di dedicated `std::thread::spawn`.
- **Minimal Crate Footprint:** Sebelum menambah crate baru ke `Cargo.toml`, cek dulu apakah `std`, crate yang sudah terpasang, atau API bawaan Tauri 2.0 sudah mencukupi.

---

## 5. Konvensi Git (`Nazca13/lazy-editor`)
- **Branch utama:** `main` (selalu dalam kondisi bisa di-build).
- **Branch fitur:** `feat/<nama-fitur>`, `fix/<bug>`, `perf/<optimasi>`, `docs/<bagian>`.
- **Commit Message (Conventional Commits):**
  - `feat(runtime): add sha256 verification and tar.zst extraction`
  - `perf(motion): replace sidebar width transition with transform`
  - `fix(runner): quote posix paths with spaces and single quotes`
  - `docs: update API contract for pty batch channel`
- **Jangan pernah commit:** `target/`, `node_modules/`, `dist/`, `.tar.zst`, file runtime hasil download, atau log lokal.
