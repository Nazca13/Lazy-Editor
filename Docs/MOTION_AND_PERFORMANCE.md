# Motion & Performance Specification (60fps Super-Smooth Standard)

> **Prinsip Utama:** Di perangkat kentang, *"smooth"* bukan datang dari efek mewah yang berat—melainkan dari **animasi yang murni dijalankan compositor GPU**, **durasi singkat yang *snappy***, dan **main thread JavaScript yang selalu lega**.

---

## 1. Budget Performa Wajib

| Metrik | Target Keras | Batas Bahaya |
|---|---|---|
| Frame Time | **≤ 16.6 ms** (60fps) | > 20 ms terasa patah |
| Durasi JS handler per frame animasi | **≤ 4–6 ms** | > 10 ms memicu dropped frame |
| Forced Synchronous Reflow saat transisi | **0 kali** | ≥ 1 kali saat drag/slide |
| Properti CSS ber-blur (`backdrop-filter`) | **0 elemen** | ≥ 1 elemen melumpuhkan GPU lawas |
| Ukuran DOM file tree aktif | Hanya node terlihat / folder terbuka | Merender 5.000 node tersembunyi |
| IPC Terminal Streaming rate | Maks **60 event/detik** (batch 16ms) | > 200 event/detik |
| Progress Event Runtime Download | Maks **12.5 event/detik** (throttle 80ms) | 100+ event/detik |

---

## 2. Aturan Emas CSS GPU-Only

### ✅ BOLEH Dianimasikan (Compositor Layer Only)
- `transform`: `translate3d(x, y, 0)`, `scale(x, y)`, `scaleX(p)`, `scaleY(p)`, `rotate(deg)`
- `opacity`
- `clip-path` (hanya untuk reveal sederhana sesekali pada elemen kecil)

### ❌ DILARANG Dianimasikan (Memicu Layout / Paint Storm)
- `width`, `height`, `min-width`, `max-height`
- `top`, `left`, `right`, `bottom`
- `margin`, `padding`, `gap`
- `border-width`, `font-size`, `line-height`
- `box-shadow` (untuk perubahan elevasi saat hover/press, gunakan pseudo-element `::after` yang dianimasikan `opacity`-nya atau swap instan saat `:active`!)
- `filter: blur(...)` dan `backdrop-filter: blur(...)`

---

## 3. Skala Durasi & Kurva Easing (Snappy & Tactile)

Animasi editor kode tidak boleh terasa lambat/malas. Semua gerak masuk pakai *deceleration* tegas (cepat di awal, mendarat lembut), gerak keluar pakai *acceleration* singkat.

| Token | Nilai | Penggunaan |
|---|---|---|
| `--dur-instant` | `80ms` | Press tombol (`:active`), toggle state kecil, hover tint |
| `--dur-fast` | `140ms` | Sliding tab indicator, fade-slide switch tab, toast exit |
| `--dur-normal` | `190ms` | Modal enter (Command Palette, Runtime Manager), dropdown, tooltip |
| `--dur-panel` | `220ms` | Slide buka/tutup Sidebar & Terminal Drawer |
| `--ease-out-quint` | `cubic-bezier(0.22, 1, 0.36, 1)` | Gerak masuk utama (mulus, responsif, tanpa pantulan lebay) |
| `--ease-in-quad` | `cubic-bezier(0.4, 0, 1, 1)` | Gerak keluar / dismiss |
| `--ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | Perpindahan posisi (sliding tab indicator, caret pill) |
| `--ease-press` | `cubic-bezier(0.3, 0, 0.2, 1)` | Efek tekan tombol Neo-Brutalist |

---

## 4. Katalog Transisi Spesifik LazyEditor

### 4.1 Sliding Active Tab Indicator (GPU Transform)
Alih-alih mengganti border-bottom di tiap tab secara kaku:
1. Ukur `offsetLeft` dan `offsetWidth` tab aktif (1 kali saat klik, bukan di setiap frame!).
2. Terapkan ke `<div class="tab-indicator">`:
   ```js
   indicator.style.transform = `translate3d(${left}px, 0, 0) scaleX(${width})`;
   ```
   *(dengan basis `width: 1px; transform-origin: left center; transition: transform 140ms var(--ease-standard)`).*
3. Hasil: indikator meluncur seperti mentega 60fps tanpa pernah menyentuh layout!

### 4.2 Tab Switch Content Cross-Slide
- Jangan merender ulang instance `EditorView` CodeMirror 6!
- Simpan `Map<filePath, EditorState>` di memori, panggil `view.setState(savedState)` untuk swap teks/cursor/scroll instan (<2ms), lalu jalankan transisi kecil pada wrapper editor (120ms): `opacity: 0.92 → 1` dan `transform: translate3d(0, 3px, 0) → translate3d(0, 0, 0)`. Terasa hidup dan super cepat!

### 4.3 Buka/Tutup Sidebar & Terminal Drawer Tanpa Jank
**Kesalahan umum:** Menganimasikan `grid-template-columns: 240px → 0px` atau `height: 230px → 0px`. Ini memaksa CodeMirror 6 dan xterm.js menghitung ulang ukuran teks di setiap frame 60 kali per detik — pasti patah-patah di laptop lawas!

**Solusi Benar (LazyEditor Pattern):**
- **Mode Drawer Smooth (Transform + Clip):** Saat menutup/membuka:
  1. Animasikan panel sidebar/terminal dengan `transform: translate3d(...)` + `opacity` selama `200ms` (0 reflow di dalam editor!).
  2. Terapkan perubahan layout final grid **setelah** animasi selesai (`transitionend`) atau untuk pembukaan, ubah grid dulu lalu slide panel dari offset awal ke `0` — panggil `fitAddon.fit()` cukup **1 kali** di akhir transisi!
- **Drag Resizer / Splitter:**
  1. Saat `pointerdown` pada splitter, munculkan garis panduan tipis `1px` (`div.resize-ghost`) dengan `position: fixed`.
  2. Selama `pointermove` (dibatasi `requestAnimationFrame`), geser **hanya** `resize-ghost` memakai `transform: translate3d(x, 0, 0)` (nol reflow di CM6 & xterm!).
  3. Saat `pointerup`, terapkan ukuran akhir ke CSS variable `--sidebar-w` / `--terminal-h`, sembunyikan ghost, lalu panggil `fitAddon.fit()` + `pty_resize` **tepat 1 kali**.
  *(Opsional di laptop cepat: toggle mode `liveResize`, default `ghostResize` agar 100% bebas lag di semua hardware.)*

### 4.4 Modal & Command Palette (Scale-In + Solid Scrim)
- **Open:** Scrim fade `opacity: 0 → 1` (`160ms`). Dialog `opacity: 0 → 1` + `transform: translate3d(0, 10px, 0) scale(0.97) → translate3d(0, 0, 0) scale(1)` (`190ms`, `--ease-out-quint`).
- **Close:** Scrim & Dialog keluar lebih cepat (`120ms`, `--ease-in-quad`) agar aplikasi tidak terasa menahan user.
- Tidak menggunakan `display: none` selama animasi keluar; sembunyikan lewat class/event `transitionend` + `visibility: hidden` + `pointer-events: none`.

### 4.5 Tombol Neo-Brutalist Tactile Press
- Idle: `transform: translate3d(0, 0, 0)` + `box-shadow: 3px 3px 0 #000`.
- Hover: `transform: translate3d(-1px, -1px, 0)` (sangat ringan).
- Active (press): `transform: translate3d(2px, 2px, 0)` + bayangan dikecilkan ke `1px 1px 0 #000` dengan durasi `60ms` — terasa klik mekanis yang memuaskan!

### 4.6 Progress Bar Runtime Download (60fps `scaleX`)
- Track: `overflow: hidden; height: 6px;`
- Fill: `width: 100%; transform-origin: left center; transform: scaleX(0); transition: transform 120ms linear;`
- Update dari Rust event `runtime://progress`:
  ```js
  fillEl.style.transform = `scaleX(${Math.max(0, Math.min(1, percent / 100))})`;
  ```
- Fase `verifying` / `extracting`: jalankan animasi *indeterminate shimmer* murni memakai `transform: translate3d(-100% → 100%, 0, 0)` pada pseudo-element.

### 4.7 File Tree Expand/Collapse & Stagger
- Folder baru diekspansi hanya saat diklik (*lazy load*).
- Saat memasukkan anak folder ke DOM, selalu gunakan `DocumentFragment` (1 kali append DOM, bukan 100 kali!).
- Terapkan **1 event listener delegasi** (`click`, `dblclick`, `contextmenu`) di kontainer `<div id="file-tree">`, bukan per baris file.
- Animasi kemunculan list kecil (`<= 25 item`): `opacity: 0 → 1` + `translate3d(-4px, 0, 0) → translate3d(0, 0, 0)` (`140ms`). Jika folder berisi `> 25 item`, tampilkan langsung tanpa stagger supaya tidak terasa lambat.

### 4.8 Terminal `xterm.js` Anti-Lag Queue
Jangan panggil `term.write(chunk)` langsung di setiap IPC callback! Gunakan **RAF Write Batcher**:
```js
let pending = "";
let rafScheduled = false;

export function enqueueTerminalOutput(term, chunk) {
  pending += chunk;
  if (rafScheduled) return;
  rafScheduled = true;
  requestAnimationFrame(() => {
    const data = pending;
    pending = "";
    rafScheduled = false;
    if (data) term.write(data);
  });
}
```
Dikombinasikan dengan batching Rust (16ms / 16 KB), bahkan `for i in range(100000): print(i)` tidak akan membuat antarmuka LazyEditor macet.

---

## 5. Optimasi Rendering & Memori Tambahan

1. **CSS Containment:** Pasang `contain: layout style paint` pada `.panel-sidebar`, `.panel-terminal`, `.modal-dialog`, dan `contain: strict` hanya pada kontainer ukuran tetap seperti `.toast-stack` bila aman.
2. **Hemat `will-change`:** Jangan taruh `will-change: transform` di ratusan baris file tree (bisa menghabiskan VRAM GPU terintegrasi!). Pasang `will-change` **hanya** pada: `.tab-indicator`, `.drawer-animating`, `.modal-dialog`, `.progress-fill`, `.resize-ghost`.
3. **Passive Event Listeners:** Selalu pakai `{ passive: true }` pada `scroll`, `wheel`, dan `touchmove` yang tidak memanggil `preventDefault()`.
4. **CodeMirror 6 Viewport Hygiene:** Jangan menyematkan plugin dekorasi berat di seluruh dokumen; aktifkan highlight standar CM6 yang hanya mem-parse teks di viewport aktif.
5. **xterm.js Renderer:** Gunakan default renderer canvas/DOM yang stabil dan set `scrollback: 2000`. Jangan memaksakan WebGL addon secara default karena driver Intel lawas di macOS Monterey / Windows 10 kerap mengalami glitch atau konsumsi memori berlebih.
6. **Respect `prefers-reduced-motion`:** Sertakan blok `@media (prefers-reduced-motion: reduce)` di `motion.css` dan dukungan toggle `reducedMotion` di `settings.json` agar pengguna atau perangkat sangat tua bisa memangkas semua animasi ke ~0ms instan.

---

## 6. Prosedur Audit 60fps Sebelum Rilis
1. Buka DevTools di mode dev (`Cmd+Opt+I` / `Ctrl+Shift+I`).
2. Masuk ke tab **Performance** → rekam 5–8 detik sambil melakukan:
   - Buka/tutup Sidebar 3x
   - Buka/tutup Terminal 3x
   - Pindah antar 5 tab cepat
   - Drag splitter sidebar & terminal
   - Buka/tutup Runtime Manager & Command Palette
   - Jalankan loop print Python 50.000 baris di terminal
3. Pastikan:
   - Tidak ada *Long Task* merah > 50ms di luar operasi disk nyata.
   - Track **FPS** stabil di kisaran hijau (~60fps).
   - Tidak ada blok **Layout** ungu besar berulang saat animasi berjalan.
