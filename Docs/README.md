# LazyEditor — Starter Pack & Engineering Blueprint

> Code editor ultra-ringan berbasis **Tauri 2.0 (Rust) + Vanilla JS + CodeMirror 6 + xterm.js** dengan sistem **on-demand runtime ("tinggal klik, langsung run")**, dirancang khusus untuk perangkat spesifikasi rendah (*low-spec*) dengan animasi dan transisi **super mulus 60fps**.

**Versi Dokumen:** `v1.0.0` (MVP Desktop Blueprint)  
**Target Rilis Awal:** `v0.1.0-alpha` (Fase 1 — macOS Monterey 12+ & Windows 10/11)  
**Pemilik Proyek:** Muhammad Diddar Al'Afzaal (`Nazca13`)  
**Status:** Siap Eksekusi (Setup selesai → masuk implementasi kode inti)

---

## Ringkasan Eksekutif

LazyEditor menyelesaikan satu masalah nyata: **mahasiswa, pemula, dan developer di perangkat spesifikasi rendah sering kehabisan waktu dan ruang disk hanya untuk memasang JDK, Python, dan IDE raksasa sebelum bisa menjalankan baris kode pertama.**

Keputusan arsitektur utama proyek ini:

1. **Installer awal mini (target 5–20 MB, jauh di bawah batas 200 MB)** — compiler tidak di-bundle ke dalam installer utama.
2. **On-Demand Runtime Manager** — user memilih bahasa yang ingin dipakai (**Python** & **Java** untuk Fase 1 MVP; **JavaScript/Node.js**, **C/C++**, **Go** pada ekspansi Fase 3), aplikasi mengunduh arsip `.tar.zst`, memverifikasi SHA-256, mengekstrak ke `app_data_dir`, lalu tombol **Run** langsung bisa dipakai.
3. **Core 100% Rust, UI 100% Vanilla JS + Vanilla CSS** — performa native pada I/O, pencarian file, dekompresi, dan terminal PTY, sementara urusan teks/IME/scroll diserahkan ke **CodeMirror 6** dan WebView bawaan OS.
4. **60fps Super-Smooth di Perangkat Kentang** — semua animasi dan transisi memakai properti *GPU-composited* (`transform`, `opacity`), bebas `backdrop-filter: blur()`, dengan batching IPC 16ms pada terminal dan editor.
5. **Ruang Lingkup Terfokus** — **iOS** dan integrasi **Claude Code** sengaja ditunda hingga fondasi desktop + Android stabil.

---

## Peta File dalam Starter Pack

### Dokumen Inti Proyek
| File | Fungsi |
|---|---|
| `README.md` | Gerbang utama starter pack, ringkasan, dan panduan navigasi dokumen. |
| `PRD.md` | *Product Requirements Document* lengkap: visi, persona, fitur, user stories, metrik sukses, dan non-goals. |
| `ARCHITECTURE.md` | Arsitektur sistem menyeluruh, diagram ASCII, alur data IPC, struktur folder final, dan keputusan teknis (ADR). |
| `API.md` | Kontrak lengkap Tauri Commands (`invoke`), Events (`listen`), Channels, skema JSON, dan kode error. |
| `PROGRESS.md` | Pelacak progres granular Fase 1–3, checklist harian/mingguan, dan *Definition of Done*. |

### Desain, Performa, Runtime & Keamanan
| File | Fungsi |
|---|---|
| `DESIGN.md` | Sistem desain UI/UX: palet *Obsidian Monochrome* + aksen pixel Neo-Brutalist tajam tanpa blur berat, tipografi, layout, dan komponen. |
| `MOTION_AND_PERFORMANCE.md` | Spesifikasi animasi/transisi 60fps *super smooth*, budget frame 16.6ms, FLIP transitions, IPC batching, dan audit performa perangkat lawas. |
| `RUNTIME_SPEC.md` | Spesifikasi teknis On-Demand Runtime Manager, manifest schema, pembuatan bundle Python (native & Pyodide WASM) dan Java `jlink`, verifikasi hash, dan rollback. |
| `SECURITY.md` | Tauri 2.0 Capabilities, pencegahan path traversal & Tar Slip, validasi checksum, keamanan PTY, dan isolasi proses. |

### Rekayasa, Kualitas & Roadmap
| File | Fungsi |
|---|---|
| `CODING_GUIDELINES.md` | Konvensi kode ketat: Vanilla JS (tanpa TypeScript), Vanilla CSS (tanpa Tailwind), Rust idioms, naming, dan workflow Git (`Nazca13`). |
| `TESTING_AND_QA.md` | Strategi pengujian unit/integrasi Rust & JS, matriks QA lintas OS (macOS Monterey Intel & Windows 10/11), serta uji FPS. |
| `ROADMAP.md` | Peta jalan jangka panjang: Fase 1 (Desktop MVP), Fase 2 (Android/PRoot), Fase 3 (3 bahasa tambahan, evaluasi ulang iOS & Claude Code). |
| `SETUP_GUIDE.md` | Panduan setup dari nol sampai `npm run tauri dev` dan build rilis teroptimasi di macOS & Windows. |
| `TROUBLESHOOTING.md` | Kumpulan masalah umum Cargo, Tauri 2.0, `rustls`, PTY, Vite, Monterey, Windows WebView2, dan solusinya. |
| `CHANGELOG.md` | Riwayat perubahan proyek dengan format *Keep a Changelog*. |

### AI Agent & Prompt Pack
| File | Fungsi |
|---|---|
| `AGENT_GUIDE.md` | Aturan operasional wajib untuk AI coding agent yang bekerja pada repo `lazy-editor`. |
| `MASTER_PROMPT.md` | Master prompt siap salin + rangkaian prompt berurutan fitur-demi-fitur dari bootstrap sampai rilis MVP. |
| `NEGATIVE_PROMPT.md` | Daftar larangan ketat, anti-pattern, library terlarang, dan jebakan performa yang wajib dihindari. |

### `starter-config/`
| File | Fungsi |
|---|---|
| `starter-config/runtime-manifest.example.json` | Contoh format `runtime-manifest.json` (juga dipakai unit test `runtime_mgr.rs`). |

Template scaffold lama (Cargo/tauri.conf/package.json/motion.css) sudah dihapus: konfigurasi asli ada di root repo dan `src-tauri/`.

---

## Quick Start Urutan Baca

1. **Developer (Kamu):** `PRD.md` → `ARCHITECTURE.md` → `MOTION_AND_PERFORMANCE.md` → `SETUP_GUIDE.md` → `PROGRESS.md`.
2. **Saat Memulai Sesi AI Coding:** Berikan `AGENT_GUIDE.md` + `MASTER_PROMPT.md` + `NEGATIVE_PROMPT.md`, lalu sebutkan 1 item spesifik dari `PROGRESS.md`.
3. **Sebelum Membuat Fitur Backend:** Baca `API.md` dan `SECURITY.md`.
4. **Sebelum Membuat UI & Transisi:** Baca `DESIGN.md`, `MOTION_AND_PERFORMANCE.md`, dan `src/styles/motion.css`.
