# AI Agent Operating Guide — LazyEditor

Dokumen ini adalah panduan wajib bagi AI coding agent (Antigravity IDE, Claude Code, Cursor, atau model lainnya) yang bekerja di dalam repositori `lazy-editor`.

---

## 1. Hierarki Dokumen (Source of Truth)
Sebelum menulis atau mengubah kode, selalu rujuk dokumen dengan prioritas berikut:
1. Instruksi langsung pengguna pada prompt aktif.
2. `NEGATIVE_PROMPT.md` (batas merah yang tidak boleh dilanggar).
3. `API.md` (kontrak JSON & nama command IPC).
4. `ARCHITECTURE.md` & `SECURITY.md` (batas modul & keamanan).
5. `MOTION_AND_PERFORMANCE.md` & `DESIGN.md` (aturan 60fps & estetika *Obsidian Monochrome*).
6. `PROGRESS.md` (posisi sprint saat ini).

---

## 2. Protokol Kerja Agen (Step-by-Step)
1. **Baca dulu sebelum mengedit:** Periksa file terkait dan pastikan tidak merusak fungsi yang sudah berjalan.
2. **Kerjakan 1 modul / 1 fitur terfokus per sesi:** Jangan refactor seluruh proyek ketika hanya diminta menambah 1 command Rust atau 1 panel UI.
3. **Zero Silent Breaking Changes:** Jika harus mengubah nama field atau command di `src-tauri/src/`, wajib perbarui `src/js/ipc.js` dan `API.md` secara sinkron.
4. **Cek keamanan path & quoting:** Setiap command file system wajib memanggil `path_guard.rs`; setiap command eksekusi shell wajib melalui quoting helper di `runner.rs`.
5. **Cek performa animasi:** Sebelum menyelesaikan perubahan UI, pastikan animasi hanya memakai `transform` dan `opacity`, tidak ada `backdrop-filter: blur()`, tidak ada animasi `width`/`height`/`left`/`top`, dan `DocumentFragment` + event delegation dipakai pada list.
6. **Kode penuh, bukan potongan malas:** Jangan pernah meninggalkan komentar `// ... sisa kode tetap sama` atau stub kosong untuk fitur yang diminta implementasi penuh.
7. **Verifikasi sebelum melapor selesai:**
   - Untuk perubahan Rust: jalankan `cargo check` (atau `cargo test` bila menyentuh logika inti) dan pastikan bebas error.
   - Untuk perubahan frontend: jalankan `npm run build` dan pastikan Vite sukses membundel `dist/` tanpa error modul.
   - Perbarui centang relevan di `PROGRESS.md` hanya setelah verifikasi lulus.

---

## 3. Aturan Komunikasi Ringkas Agen
- Jelaskan perubahan secara konkret: file mana yang diubah, fungsi apa yang ditambah, dan bagaimana cara mengujinya.
- Jika menemukan ambiguitas kecil (misal pilihan warna aksen minor), pilih default sesuai `DESIGN.md` dan laporkan asumsi tersebut dalam 1 baris.
- Jika menemukan konflik arsitektur (misal diminta menambah TypeScript, Electron, Tailwind, atau `backdrop-filter: blur()`), hentikan dan ingatkan aturan proyek sebelum melanjutkan.
- Jangan menambah dependensi npm atau crate Rust baru tanpa menjelaskan alasan ukuran biner dan dampaknya pada RAM/startup.
