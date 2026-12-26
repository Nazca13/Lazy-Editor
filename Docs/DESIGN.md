# Design System & UI/UX Specification — LazyEditor

**Arah Visual:** *Obsidian Monochrome Neo-Brutalism* + aksen pixel minimal yang tajam, bersih, dan **dirancang khusus agar tetap ringan dirender pada GPU lawas (nol blur, nol efek kaca berat)**.

Tujuannya dua:
1. Estetika tegas, khas, dan tidak membosankan (kontras tinggi hitam-putih dengan border tajam 1px–2px dan bayangan offset solid tanpa blur).
2. Tetap nyaman dipakai ngoding berjam-jam (area editor menggunakan tone charcoal lembut, bukan hitam pekat `#000` langsung dengan putih menyilaukan `#FFF`).

---

## 1. Palet Warna (CSS Custom Properties)

### Tema Default: `obsidian` (Dark Mode)
| Token CSS | Nilai | Penggunaan |
|---|---|---|
| `--bg-canvas` | `#0F0F10` | Latar belakang shell aplikasi, sidebar, status bar |
| `--bg-editor` | `#141416` | Area utama CodeMirror 6 (lebih lembut di mata) |
| `--bg-terminal` | `#0B0B0C` | Area `xterm.js` |
| `--bg-elevated` | `#1A1A1E` | Modal, command palette, kartu runtime, toast |
| `--bg-hover` | `#232329` | Hover baris file tree, tombol sekunder |
| `--bg-active` | `#2C2C34` | Item aktif terpilih |
| `--border-subtle` | `#26262C` | Garis pemisah internal tipis (1px) |
| `--border-strong` | `#EAEAEA` | Border Neo-Brutalist pada elemen fokus, modal, dan CTA utama |
| `--text-primary` | `#F2F2F2` | Teks utama, nama file aktif, judul |
| `--text-secondary` | `#A1A1AA` | Label sekunder, path relatif, metadata |
| `--text-muted` | `#6B6B73` | Line numbers pasif, hint shortcut |
| `--accent-solid` | `#FFFFFF` | Tombol primer **Run**, indikator tab aktif |
| `--accent-ink` | `#0F0F10` | Teks di atas tombol primer putih |
| `--status-ok` | `#4ADE80` | Indikator runtime terpasang, run sukses |
| `--status-warn` | `#FACC15` | File belum tersimpan (*dirty*), file besar |
| `--status-err` | `#F87171` | Error kompilasi, gagal verifikasi, tombol Stop |
| `--shadow-hard` | `3px 3px 0px #000000` | Bayangan solid tanpa blur (sangat murah di GPU) |
| `--scrim` | `rgba(8, 8, 10, 0.72)` | Backdrop modal (tanpa `backdrop-filter: blur()`) |

### Tema Alternatif: `paper` (Light Mode)
| Token CSS | Nilai | Penggunaan |
|---|---|---|
| `--bg-canvas` | `#F4F4F1` | Shell, sidebar, status bar |
| `--bg-editor` | `#FFFFFF` | Area CodeMirror 6 |
| `--bg-terminal` | `#F7F7F5` | Area `xterm.js` |
| `--bg-elevated` | `#FFFFFF` | Modal, kartu runtime |
| `--bg-hover` | `#E7E7E2` | Hover item |
| `--bg-active` | `#DCDCD6` | Item aktif |
| `--border-subtle` | `#D4D4CE` | Garis pemisah internal |
| `--border-strong` | `#121212` | Border tegas Neo-Brutalist |
| `--text-primary` | `#121212` | Teks utama |
| `--text-secondary` | `#52525B` | Teks sekunder |
| `--accent-solid` | `#121212` | Tombol primer & indikator tab |
| `--accent-ink` | `#FFFFFF` | Teks tombol primer |
| `--shadow-hard` | `3px 3px 0px #121212` | Bayangan offset solid |

---

## 2. Tipografi (Zero Heavy Webfont Bloat)

Untuk menjaga ukuran installer **< 20 MB** dan startup **instan**, gunakan system font stack cepat dan hanya opsionalkan subset font display kecil di rilis lanjutan jika benar-benar di bawah 50 KB.

| Peran | Font Stack | Ukuran |
|---|---|---|
| **UI Labels & Controls** | `-apple-system, BlinkMacSystemFont, "Segoe UI", "Inter", sans-serif` | `12px–13px` |
| **Code Editor & Terminal** | `"JetBrains Mono", "SF Mono", "Cascadia Code", Menlo, Consolas, monospace` | Default `14px` (editor), `13px` (terminal) |
| **Pixel Accent Badges (opsional mini)** | `"Silkscreen", "SF Mono", Consolas, monospace` (subset woff2 kecil atau fallback monospace uppercase `letter-spacing: 0.08em`) | `10px–11px` |
| **Display Heading (Welcome / Brand)** | `"Bebas Neue", system-ui, sans-serif` (`letter-spacing: 0.06em`) | `28px–36px` |

> **Aturan Ukuran Font:** Jangan bundle file `.ttf` besar ratusan KB ke dalam aplikasi. Jika ingin menambahkan `Silkscreen` / `Bebas Neue` lokal nanti, wajib subset karakter ASCII dasar (`.woff2` ≤ 15 KB per weight).

---

## 3. Tata Letak Shell (CSS Grid Presisi)

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Top Bar (40px): [≡] LAZYEDITOR   •main.py          [Runtimes] [▶ Run]  │
├────────────────┬────────────────────────────────────────────────────────┤
│                │ Tab Bar (34px): [main.py ×] [App.java •]  ──sliding──  │
│  Sidebar       ├────────────────────────────────────────────────────────┤
│  (240px)       │                                                        │
│                │                  CodeMirror 6 Editor                   │
│  Explorer      │                  (flex: 1, min-h: 0)                   │
│  / Search      │                                                        │
│                ├────────────── Splitter (6px drag hitzone) ─────────────┤
│                │ Terminal Tabs (30px): [zsh ×] [+ ]         [Stop] [×]  │
│                │ xterm.js Output Area (default 230px when open)         │
├────────────────┴────────────────────────────────────────────────────────┤
│ Status Bar (24px):  Python 3.12 ●   UTF-8   4 spc   Ln 12, Col 4  [OS]  │
└─────────────────────────────────────────────────────────────────────────┘
```

### Dimensi & Spacing Scale (Grid 4px)
- Spacing: `4px`, `8px`, `12px`, `16px`, `20px`, `24px`.
- Border radius: tegas minimal `2px–4px` (nuansa Neo-Brutalist tajam; `0px` pada panel grid utama, `4px` pada modal/kartu/tombol kecil).
- Sidebar default: `240px` (clamp `180px`–`420px`), bisa disembunyikan (`Cmd/Ctrl+B`).
- Terminal default: **tertutup saat startup** (agar fokus kode & hemat RAM), terbuka otomatis saat tombol **Run** ditekan atau `Cmd/Ctrl+J`. Tinggi default `230px` (clamp `120px`–`65% viewport`).
- Hit target tombol minimum: `28×28px` di desktop (`44×44px` nanti saat Fase 2 Android).

---

## 4. Desain Komponen Utama

### 4.1 Top Action Bar
- Kiri: Toggle Sidebar, brand mark `LAZYEDITOR` (dengan badge pixel kecil `v0.1`), breadcrumb singkat nama workspace/file aktif.
- Kanan:
  - Tombol **Runtimes** dengan dot indikator kecil (hijau jika runtime bahasa aktif siap, abu jika belum).
  - Tombol **▶ Run** (atau berubah menjadi **■ Stop** berwarna merah lembut saat proses eksekusi berlangsung) — tombol paling menonjol di layar: latar `--accent-solid`, teks `--accent-ink`, border tegas, bayangan `--shadow-hard`, efek tekan `translate3d(2px, 2px, 0)`.

### 4.2 Tab Bar dengan Sliding Indicator
- Setiap tab memiliki ikon file SVG ultra-ringan (`.py`, `.java`, generik), nama file, dot perubahan `•` jika *dirty*, dan tombol `×` saat hover/aktif.
- **Sliding Indicator:** 1 elemen `<div class="tab-indicator">` absolut di bawah tab bar yang berpindah menggunakan `transform: translate3d(x, 0, 0) scaleX(w / 100)` (`transform-origin: left center`). Berpindah mulus 140ms tanpa memicu reflow.

### 4.3 Welcome Screen (Saat Belum Ada Tab Terbuka)
- Minimalis, terpusat, tanpa ilustrasi SVG raksasa.
- Wordmark tegas `LAZYEDITOR` + tagline singkat: *"Buka folder. Pilih bahasa. Langsung jalan."*
- 2 tombol Neo-Brutalist: **Open Folder** (`Cmd/Ctrl+O`) & **New File** (`Cmd/Ctrl+N`).
- Ringkasan shortcut 4 baris + chip status runtime terpasang (`Python ✓` / `Java ○`).

### 4.4 Modal Runtime Manager
- Maksimal lebar `620px`, border `2px solid var(--border-strong)`, bayangan `6px 6px 0 #000`, scrim solid `rgba(8,8,10,0.72)` (NO BLUR).
- Daftar kartu bahasa (`Python`, `Java`, lalu 3 kartu kompak `Coming Soon`: `Node.js`, `C/C++`, `Go`).
- Setiap kartu menampilkan: ikon badge pixel/SVG, nama & versi, ukuran arsip (contoh `~54 MB`), status pill, serta 1 tombol aksi utama (`Pasang`, `Batal`, atau `Hapus`).
- Progress bar unduhan: track setinggi `6px` + bar pengisi menggunakan `transform: scaleX(p)` yang bergerak super halus 60fps tanpa pernah mengubah `width`.

### 4.5 Toast Notification
- Muncul di sudut kanan bawah di atas status bar.
- Maksimal 3 toast menumpuk. Masuk/keluar lewat `translate3d(0, 12px, 0)` + `opacity`.
- Auto-dismiss setelah `3.5s` (error penting tetap sampai diklik atau `6s`).

### 4.6 Ikonografi
- Gunakan **inline SVG monokrom** berukuran `14×14px`–`16×16px` (`stroke="currentColor"`, `stroke-width="1.75"`, `stroke-linecap="square"`) di dalam `src/assets/icons.js`.
- Total ukuran semua ikon SVG **< 8 KB** — nol library font icon, nol download eksternal.

---

## 5. Prinsip Responsif & Kesiapan Fase 2 (Android)
- Semua warna, font, dan ukuran dikontrol token CSS — memudahkan adaptasi layar sempit (`@media (max-width: 720px)`) saat Fase 2 Android.
- Pada layar sempit, sidebar otomatis menjadi overlay drawer `transform: translate3d(-100%, 0, 0)` dan terminal menjadi bottom sheet `translate3d(0, 100%, 0)`.
- Tidak ada fitur penting yang hanya bisa diakses lewat *hover* (selalu tersedia lewat klik/tap atau shortcut keyboard).
