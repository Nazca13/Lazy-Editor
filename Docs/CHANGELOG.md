# Changelog — LazyEditor

Semua perubahan penting pada proyek **LazyEditor** dicatat di sini mengikuti format [Keep a Changelog](https://keepachangelog.com/id-ID/1.1.0/) dan [Semantic Versioning](https://semver.org/).

## [0.2.8] — 2026-12-29

### Added
- **Tab seperti editor sungguhan.** `Mod+Shift+T` (juga di palet perintah dan menu File, termasuk menu ☰ di HP) membuka lagi tab yang baru ditutup (10 terakhir). Klik kanan atau tekan lama pada tab: Tutup, Tutup yang lain, Tutup di kanan, Tutup semua, Salin path. Tab bisa diurutkan dengan drag (sentuh: tekan sebentar lalu geser), urutannya tersimpan di sesi.
- **Tombol aksi cepat di bilah simbol HP** (baris yang sama, digeser ke samping): geser kiri/outdent (⇤), beri/hapus komentar (//), Cari, Simpan, Gandakan baris, dan Hapus baris. Semua tombol kini punya label aksesibilitas berbahasa Indonesia.
- **Ketikan tidak hilang di HP.** Saat app masuk latar belakang, file yang belum disimpan langsung disimpan (bila Auto Save aktif) dan salinan cadangan ditulis. Buffer Untitled (dan file yang belum tersimpan saat Auto Save mati) dipulihkan otomatis saat app dibuka lagi, dengan toast pemberitahuan; cadangan dibatasi 2 MB dan dihapus saat file disimpan atau ditutup.

## [0.2.7] — 2026-12-29

### Added
- **Pembaruan di dalam app, tanpa download ulang manual.** Android: tombol Perbarui mengunduh APK dan membuka pemasang Android (`app_install_update`, izin `REQUEST_INSTALL_PACKAGES`, FileProvider). Desktop: pembaruan bertanda tangan lewat `tauri-plugin-updater` (`app_apply_update`): unduh, verifikasi, pasang, nyala ulang; bila tidak memungkinkan (.deb/.rpm, belum ada feed) membuka halaman download. Rilis membuat `latest.json` dan butuh secret `TAURI_SIGNING_PRIVATE_KEY(+_PASSWORD)`.
- Dialog pembaruan, menu ☰, lencana versi, Tentang, dan Pengaturan semuanya memakai alur yang sama (**Perbarui sekarang**), dengan bilah progres.

## [0.2.6] — 2026-12-29

### Fixed
- **Android: proyek/file terakhir dibuka tidak bisa dibuka** setelah akses penyimpanan diberikan. Proyek lama dipindah dari folder privat ke `Penyimpanan internal › LazyEditor`, tetapi sesi dan daftar "terakhir dibuka" masih menyimpan path lama. Path itu kini dipetakan ke folder baru saat app dibuka, dan kalau proyek terakhir tetap tidak bisa dibuka muncul pesan (bukan diam saja).
- **Android: Java tidak lagi memuntahkan teks panjang merah** (`org.eclipse.jdt.internal.compiler.batch.Main`, `IllegalAccess…`) sebelum program jalan. Keluaran ECJ/D8 ditahan; hanya baris `file:baris: error` yang ditampilkan, dan hanya bila kompilasi gagal.
- **Tentang:** daftar runtime sekarang dari backend: Python, Node.js, Java, dan **Git** (desktop); di HP Python (Pyodide), Java (ECJ + D8), dan JavaScript (WebView). Tidak ada lagi baris "Tidak tersedia" yang membingungkan.
- Perkiraan ukuran ("±13,5 MB", "~17 MB") dihapus dari README dan dialog; tabel download README dirapikan.

## [0.2.5] — 2026-12-29

> v0.2.4 tidak pernah dipublikasikan (runner macOS arm64 GitHub kehabisan kapasitas); semua isinya ada di sini.

### Changed
- **Logo baru** (kurung kurawal gradasi biru–ungu) menggantikan logo lama sepenuhnya: ikon macOS/Windows/Linux, ikon Android (adaptive, latar putih), logo di Tentang dan README, serta sumber di `branding/`. Ikon memakai tile putih membulat karena bagian biru tua logo tidak terbaca di latar gelap.
- Build macOS di CI dan Release memakai runner `macos-15-intel` (antrean terpisah dari arm64 yang penuh); hasilnya tetap universal (Intel + Apple Silicon).

## [0.2.4] — 2026-12-29

### Added
- **Izin akses saat drag & drop** (seperti "trust this folder" di VS Code): folder/file dari luar workspace memunculkan dialog *Beri akses ke folder ini?* — **Izinkan folder** (jadi workspace, akses penuh), **Hanya file ini**, atau **Batal**. Mengakhiri "Akses ditolak: path berada di luar workspace aktif" untuk file tetangga/import/Save.
- **Versi runtime di Tentang:** Python, Node.js, dan Java yang dipakai Run (`runtime_versions`; Android: teks tetap Pyodide / ECJ + D8 / WebView).
- **Tab menerima saran autocomplete** ("pri" + Tab → `print`); Tab hanya menjorok bila tidak ada saran. Java kini punya saran (kata kunci, kelas umum, `main`, `sout`, `fori`, `scanner`).
- **Tombol Tempel** di bar simbol HP (beberapa keyboard Android tidak mengirim event paste).
- **Link dukungan** Ko-fi dan Saweria di Tentang dan README (tanpa popup).

### Fixed
- **Paste dari luar dibersihkan:** spasi di depan baris (penyebab Python `IndentationError: unexpected indent`), indentasi bersama satu blok, spasi non-breaking, karakter zero-width, CRLF, dan tanda kutip lengkung (pada file kode).
- **Keyboard Android turun → bar simbol ikut hilang**, editor kehilangan fokus, navigasi bawah dan tombol terminal bisa ditekan lagi.
- **Java:** `public class HelloWorld` di `test.java` tidak lagi gagal ("should be declared in a file named…"): dikompilasi dari salinan bernama sesuai kelas (desktop dan Android).
- macOS: menu Window ditandai sebagai menu jendela sistem (Zoom, Bring All to Front, daftar jendela).

## [0.2.3] — 2026-12-27

### Added
- **Update langsung:** saat ada versi baru (cek otomatis 8 dtk setelah app dibuka, atau manual) muncul dialog "Pembaruan x tersedia" → *Download sekarang* membuka file installer/APK yang cocok untuk platform ini (`downloadUrl`: APK arm64/armv7/x86_64, DMG, setup.exe, AppImage). Dialog startup tidak memotong dialog lain dan hanya muncul sekali per versi per sesi.

### Changed
- **Mobile:** dialog (Pengaturan, Runtime Manager, About, konfirmasi) jadi *bottom sheet* penuh lebar di HP; kartu runtime menumpuk (tombol Pasang selebar kartu); baris pengaturan membungkus; tombol footer ≥ 40 px; menu File/konteks dibatasi tinggi layar dan bisa di-scroll (tidak lagi keluar layar).

## [0.2.2] — 2026-12-27

### Added
- **Folder proyek di HP: Penyimpanan internal › LazyEditor.** Setiap proyek = sub-folder di sana, terlihat di File Manager dan tetap ada walau app di-uninstall. Buka Proyek menawarkan izin "akses semua file" sekali; proyek lama di folder privat app dipindahkan otomatis (tanpa menimpa). Command `storage_status`, `storage_request`.
- **Pengaturan › Tentang & Pembaruan:** versi, platform, tombol Periksa pembaruan (hasil langsung tampil + Download).
- Explorer: folder kosong menampilkan "Folder ini masih kosong" + tombol File baru / Folder baru; setelah Proyek baru di HP, explorer langsung terbuka.

### Fixed
- **Windows: pemasangan WebView2 gagal/lama.** Installer kini membawa bootstrapper WebView2 sendiri, dan ada **`LazyEditor-windows-x64-offline-setup.exe`** yang sudah berisi WebView2 (tanpa internet).
- Tampilan dari HP 320 px sampai iPad 13": tombol Run tidak lagi menimpa kotak pencarian di tablet, pintasan keyboard & petunjuk Ctrl+P disembunyikan di layar sentuh, label "proyek" di sidebar Android, aksi explorer tersembunyi saat belum ada folder. Audit otomatis `tests/e2e/responsive.cjs` (8 ukuran, cek luberan).
- Sentuhan di Android: tanpa kilatan abu-abu saat tap, efek hover tidak lagi "nyangkut" setelah disentuh (hover hanya untuk mouse, layar sentuh pakai umpan balik saat ditekan), tanpa pantulan scroll seluruh app.
- **Android: APK hilang dari v0.2.1** (langkah tanda tangan gagal karena isi secret `ANDROID_KEY_BASE64` tidak valid). Langkah itu kini membersihkan spasi/baris baru, memvalidasi keystore + password + alias, dan menyebut secret mana yang salah.

## [0.2.1] — 2026-12-27

> Rilis desktop saja: APK Android gagal ditandatangani (lihat 0.2.2).

### Changed
- **APK Android per jenis CPU:** `LazyEditor-android.apk` kini khusus arm64 (hampir semua HP sejak 2017), ±17 MB, bukan APK universal 43 MB. HP lama 32-bit: `LazyEditor-android-armv7.apk`; emulator: `-x86_64.apk`.
- APK rilis ditandatangani kunci tetap (secret `ANDROID_KEY_*`), jadi versi berikutnya bisa dipasang menimpa (Update) tanpa uninstall.
- **Notifikasi pembaruan:** cek otomatis kini juga jalan di Android, dan versi baru tetap ditandai (titik di tombol ☰, item "Update x tersedia" di menu, lencana versi, tombol Download di Tentang) sampai kamu update. Sebelumnya hanya toast 12 detik di desktop.

## [0.2.0] — 2026-12-27

### Added
- **Java 21 di HP** (bawaan, tanpa unduhan): ECJ mengompilasi, D8 mengubah ke DEX, lalu mesin Java Android (ART) menjalankannya sebagai proses terpisah (Stop membunuhnya; `System.exit` aman). `Scanner` lewat kolom input panel Run, error kompilasi masuk Problems, record/var/lambda/stream/switch expression didukung. APK bertambah ±7 MB.
- **Run Python & JavaScript langsung di HP.** Python 3.14 lewat Pyodide (WebAssembly): tombol Pasang mengunduh ±13,5 MB sekali (SHA-256), setelah itu offline. JavaScript bawaan tanpa unduhan (termasuk `prompt()` dan `require("readline")` untuk contoh). `input()` ditanyakan lewat kolom di panel **Run** baru (status, durasi, exit code, warna stderr); traceback hanya baris pengguna dan masuk ke Problems; `import` antar-file proyek jalan; Python dipanaskan di latar saat file `.py` dibuka.
- Welcome HP: tombol besar untuk jari, **Terakhir dibuka**, label "Buka proyek…". Runtime Manager berbahasa Indonesia (Terpasang, Bawaan, Segera hadir).
- Editor: garis indentasi (membantu membaca blok Python).

### Fixed
- Tombol Stop di panel hanya tampil saat program berjalan.
- Unduhan runtime: DNS IPv4 didahulukan (jaringan dengan IPv6 rusak tidak lagi macet) dan batas koneksi 45 dtk (DNS seluler lambat); pesan error menyertakan penyebab lengkap.
- Android: **Buka Proyek** tidak lagi diam-diam membuat proyek contoh + `hello.py`; kini menampilkan daftar proyek dan **Proyek baru…** (folder kosong). Command `projects_list`, `project_create`.

## [0.1.0] — 2026-12-26

### Added (rilis publik)
- **Runtime Manager memakai build resmi** (tanpa repo manifest terpisah): Python 3.12.16 (python-build-standalone), Temurin JDK 21.0.13, Node.js 22.24.0 LTS untuk macOS Intel/ARM, Windows, Linux x64/ARM64, terkunci SHA-256. Ekstraksi `.tar.gz` dan `.zip` (Zip Slip, symlink, dan zip-bomb diblokir). Error "Manifest HTTP 404" hilang. Diverifikasi dengan arsip asli (`official_archives_install_and_run`).
- **Smart Run**: tombol Run mengenali `package.json` (npm/pnpm/yarn/bun, install otomatis bila `node_modules` belum ada), `Cargo.toml`, `go.mod`, `gradlew`, `manage.py`; menu ▾ untuk memilih script atau file aktif (diingat per proyek). Command `runner_detect_project`; `runner_build_command` menerima `task`.
- **Menu File lengkap** (native macOS + menu dalam app): File Teks Baru, File Baru, Jendela Baru, Buka File/Folder, Buka Terakhir, Duplikat Workspace, Simpan, Simpan Sebagai, Simpan Semua, Auto Save, Kembalikan File, Tutup Editor/Folder/Jendela. Menu View dan Run di macOS.
- **Auto Save** (aktif bawaan): setelah jeda mengetik, saat pindah tab, dan saat jendela tidak aktif.
- **Panel Problems & Output**: error sintaks real-time (pohon Lezer) + error dari Run (Python traceback, javac, Node), klik untuk lompat; log Run/exit code/runtime.
- **Pengaturan lengkap** berkategori dengan pencarian: font, jarak baris, nomor baris, sorot baris aktif, kurung otomatis, autocomplete, tampilkan spasi, jeda Auto Save, rapikan spasi & baris akhir saat simpan, kursor terminal, bersihkan terminal sebelum Run, reset ke bawaan.
- Runtime "Segera hadir": C/C++, Go, Rust, Swift. Ikon file Swift.
- **Versi terlihat di mana-mana**: dialog *Tentang LazyEditor* (versi, platform, lisensi, link GitHub), lencana versi di layar welcome dan status bar, About native macOS berisi versi/copyright/website, **Periksa Pembaruan** (manual + diam-diam saat app dibuka, toast bisa diklik ke halaman download). `npm run version:set <versi>` mengubah `package.json`, `tauri.conf.json`, dan `Cargo.toml` sekaligus.
- LICENSE MIT (Nazca13), metadata bundle (publisher, kategori, deskripsi), tanda tangan ad-hoc macOS.
- Rilis GitHub dengan nama file tetap (`LazyEditor-windows-x64-setup.exe`, `LazyEditor-macos-universal.dmg`, `LazyEditor-linux-amd64.deb`, `LazyEditor-android.apk`, …) dan publikasi otomatis setelah semua build sukses.

### Fixed (rilis publik)
- App bisa terbuka dobel: membuka LazyEditor lagi (Dock, Start menu, klik ganda) kini memfokuskan jendela yang sudah ada, bukan membuat kembaran yang memulihkan sesi yang sama (`tauri-plugin-single-instance`, desktop saja; Jendela Baru tetap proses terpisah).
- Workflow Release: draft dibuat sekali lalu semua job mengunggah lewat ID rilis (job paralel tidak lagi membuat draft ganda); Android memakai SDK bawaan runner, bukan `setup-android`; tanpa secret penandatanganan, APK dibangun sebagai rilis bertanda tangan kunci sekali pakai (10 MB, bukan APK debug 159 MB).
- Overflow `budget + 1` saat ekstraksi zip tanpa batas (di build rilis membuat file terekstrak kosong).
- Context menu berkedip di pojok kiri atas saat muncul (animasi `transform` menimpa posisi).
- `showToast` belum di-import di `main.js` (ditemukan E2E).

## [Unreleased → 0.1.0] — Fase 1 MVP
### Added (2026-12-26 — implementasi awal seluruh Sprint 1–5)
- **Backend Rust:** `error.rs` (15 kode `ApiError`), `state.rs`, `path_guard.rs` (canonicalize + `starts_with`, proteksi symlink & root), `fs_ops.rs` (atomic write `.tmp → fsync → rename`, guard biner/15 MB, CRUD, Quick Open list), `search.rs` (`ignore` + regex, kolom UTF-16), `pty.rs` (reader thread + batcher 16ms/16KB via `Channel`, aman untuk UTF-8 terpotong), `runtime_mgr.rs` (manifest cache/built-in, download HTTPS streaming + cancel + batas +10%, SHA-256 constant-time, ekstraksi anti Tar Slip, swap atomik + rollback, marker), `runner.rs` (quoting POSIX/PowerShell, deteksi `package`/main class Java, `-sourcepath`), `settings.rs` (settings/session atomik + fallback default).
- **Frontend Vanilla JS/CSS:** app shell Obsidian/Paper, CodeMirror 6 multi-tab dengan cache `EditorState`, lazy grammar Python/Java/JSON/Markdown, sliding tab indicator GPU, file tree lazy + context menu, workspace search, Quick Open, terminal xterm.js lazy + RAF write queue + multi-tab, ghost splitter, Runtime Manager (`scaleX` progress + shimmer), Run/Stop 1-klik + prompt install, Settings, Command Palette, toast, session restore, konfirmasi perubahan belum disimpan saat tutup tab/keluar.
- Menu macOS kustom: Cmd+W tidak lagi menutup jendela, Cmd+Q melewati cek perubahan belum disimpan.
- `register_single_file` command (file di luar workspace via dialog OS), field `remoteError` (katalog), `errorCode` (progress), status `installing`, penanda selesai OSC 7770 pada command Run.
- Test: 37 unit test Rust (`cargo test`), 4 test JS (`npm test`, `node:test` tanpa dependensi).

### Added (2026-12-26 — siap rilis: Android, runtime sistem, CI)
- **Run memakai runtime yang sudah terpasang di komputer** bila runtime portable belum ada: PATH + Homebrew, python.org, pyenv, nvm, Volta, asdf, SDKMAN, `JAVA_HOME`, `/usr/libexec/java_home`, JDK di `Program Files` (Adoptium/Oracle/Microsoft/Zulu/Corretto). Stub `/usr/bin/java` macOS dan alias Microsoft Store dilewati.
- **Run `.js` / `.mjs` / `.cjs` dengan Node.js.**
- `sample_workspace`: tombol **Coba contoh** membuat `Projects/Contoh` berisi `hello.py`, `Hello.java`, `hello.js` (interaktif). Workspace default di Android.
- **Android**: proyek `src-tauri/gen/android`, ikon adaptif, `adjustResize`, shell `/system/bin/sh`, navigasi bawah, sidebar laci + scrim, toolbar simbol di atas keyboard, target sentuh lebih besar, pesan Run khusus Android.
- Logo baru (`branding/`), ikon desktop & Android dibuat ulang; logo di README.
- GitHub Actions: `ci.yml` (3 OS), `release.yml` (installer + APK ke draft Release), `security.yml` (Strix).
- Signing APK rilis opsional lewat `keystore.properties`.
- Test: Rust 45 (pencarian runtime sistem, Java butuh `javac`+`java`, quoting Node, contoh proyek), JS 8 (ikon file), E2E 24 langkah termasuk skenario HP.

### Removed (2026-12-26)
- Ikon Tauri bawaan, ikon iOS/Windows Store, template `Docs/starter-config/*` kecuali contoh manifest, ikon & helper JS yang tidak dipakai, dependensi `@codemirror/theme-one-dark`, chip status runtime di layar welcome (menyesatkan setelah runtime sistem didukung).

### Fixed (2026-12-26)
- **Race terminal**: `pty_resize`/`pty_write` bisa terkirim sebelum `pty_spawn` selesai (toast "Tidak ditemukan: term-1" di perangkat lambat). Kini ditahan sampai PTY ada, lalu ukuran final dikirim sekali. Ditemukan di emulator, dikunci dengan test E2E spawn lambat (terbukti gagal tanpa perbaikan).
- **Toolbar simbol tidak muncul** di Android yang melaporkan keyboard/mouse fisik (`pointer: fine`). Android kini selalu dianggap perangkat sentuh; E2E HP berjalan tanpa `hasTouch` (terbukti gagal tanpa perbaikan).
- **Android edge-to-edge**: status bar menimpa title bar dan keyboard menutupi editor. `MainActivity` kini memberi padding sesuai inset status/navigation bar, notch, dan keyboard.
- **Ruang editor saat keyboard HP terbuka**: navigasi bawah, terminal, dan breadcrumb disembunyikan selama mengetik di editor (kembali saat editor tidak fokus); membuka file di HP tidak lagi memfokuskan editor otomatis (keyboard tidak muncul tiba-tiba, navigasi tetap terlihat).
- Save As file baru di Android (dialog sistem memberi `content://`): kini meminta nama file dan menyimpan di folder proyek.
- Label tab terminal (`sh` di Android, `bash` di Linux), strip hitam sisa baris terminal, indikator tab lebih lebar dari tab di perangkat sentuh, baris panjang di HP kini di-wrap otomatis, separator path Windows untuk proyek contoh.
- Test `install_archive_swaps_and_writes_marker` gagal sejak batas dekompresi ditambahkan (ukuran terpasang di test terlalu kecil).
- Lint clippy baru (`type_complexity`, `cloned_ref_to_slice_refs`).
- Lebar sidebar tersimpan bisa melebihi layar HP.

### Changed (2026-12-26 — redesign UI)
- UI dirombak ke layout editor standar: title bar overlay macOS (traffic lights di dalam bar), activity bar (Explorer/Cari/Runtime/Settings), sidebar, tab dengan ikon file + slot dirty/close, breadcrumb, panel terminal, status bar. Grid jarak 4px, ukuran baris/tab/bar konsisten.
- 7 tema (`onedark` default, `aurora`, `midnight`, `arctic`, `mocha`, `paper`, `sepia`) dengan syntax highlighting berwarna + palet ANSI terminal yang ikut tema; ganti tema memakai *fade* opacity-only. `obsidian` dihapus (settings lama otomatis kembali ke default).
- Ikon per jenis file (`src/assets/file-icons.js`) di explorer, tab, breadcrumb, Quick Open, hasil pencarian, dan Runtime Manager.
- `register_single_file` kini mengembalikan `isDir` dan tidak memasukkan folder ke allow-list.

### Added (2026-12-26 — redesign UI)
- Drag-and-drop folder/file ke jendela (overlay "Lepas untuk membuka").
- Highlight JavaScript/TypeScript/JSX/TSX/HTML/CSS, autocomplete kata dari dokumen, Go to Line (`Ctrl+G`, klik posisi di status bar), zoom font (`Mod+=/-/0`), `Mod+Shift+E`, Tutup Tab Lain / Semua Tab, Tutup Semua Folder, navigasi panah di file tree, Command Palette "Pilih Tema" dengan pratinjau langsung, galeri tema di Settings.
- Halaman penjelasan saat frontend dibuka di browser biasa (sebelumnya crash `Cannot read properties of undefined (reading 'invoke')`).

### Changed
- `README.md` ditulis ulang: fitur, platform, prasyarat, dev, build installer (lokasi output, Gatekeeper/SmartScreen, universal macOS), pintasan keyboard, pengujian, struktur, status.
- Scaffold `create-tauri-app` (Vanilla **TypeScript**) dikonversi ke Vanilla JS sesuai aturan proyek; `tsconfig.json`, `main.ts`, plugin `opener` dihapus.
- `reqwest` 0.13 (default TLS) → 0.12 `default-features = false, features = ["stream", "rustls-tls"]` (ADR-005). Edition 2024 → 2021. Release profile `opt-level = "s"`. Identifier `id.lazyeditor.app`, CSP ketat.
- Capabilities hanya `core:default`, `core:window:allow-destroy`, `dialog:allow-open`, `dialog:allow-save` (konfirmasi memakai modal in-app, bukan `dialog:ask/confirm`).

### Planned
- Core Tauri 2.0 + Rust backend (`lib.rs` mobile-ready) + Vanilla JS/CSS + CodeMirror 6.
- Tema *Obsidian Monochrome* & *Paper Monochrome* dengan sistem transisi GPU-only 60fps.
- File Explorer lazy-loaded, atomic save, proteksi path traversal, pencarian cepat (`ignore`), dan Quick Open.
- Terminal PTY multi-session (`portable-pty` + 16ms batching + `xterm.js` RAF queue).
- On-Demand Runtime Manager (`.tar.zst`, SHA-256 verify, cancel, safe extract, uninstall) untuk **Python** & **Java**.
- One-Click Run interaktif (`F5` / `Cmd+Ctrl+Enter`) & tombol Stop (`\x03`).
- Settings lokal, session restore, Command Palette, dan toast notification.

## [0.0.1-plan] — 2026-12-23
### Added
- Penetapan nama proyek **LazyEditor**, ruang lingkup MVP Desktop (macOS 12+ & Windows 10/11), serta penundaan sadar iOS & Claude Code.
- Penyusunan Starter Pack dokumentasi lengkap: `PRD.md`, `ARCHITECTURE.md`, `API.md`, `PROGRESS.md`, `DESIGN.md`, `MOTION_AND_PERFORMANCE.md`, `RUNTIME_SPEC.md`, `SECURITY.md`, `CODING_GUIDELINES.md`, `TESTING_AND_QA.md`, `ROADMAP.md`, `AGENT_GUIDE.md`, `MASTER_PROMPT.md`, `NEGATIVE_PROMPT.md`, `SETUP_GUIDE.md`, `TROUBLESHOOTING.md`, dan folder `starter-config/`.
