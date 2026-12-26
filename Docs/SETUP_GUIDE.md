# Setup & Build Guide — LazyEditor

Dari clone repo sampai installer desktop dan APK Android.

---

## 1. Prasyarat

### Semua platform
- **Node.js 20 LTS+** dan npm (`node -v`).
- **Rust stable** lewat [rustup](https://rustup.rs) (`rustc --version`). Shell baru belum kenal `cargo`? Jalankan `source "$HOME/.cargo/env"`.

### macOS 12+
```bash
xcode-select --install
```

### Windows 10/11
1. Visual Studio C++ Build Tools, centang **Desktop development with C++**.
2. WebView2 Runtime (bawaan Windows 11; installer LazyEditor memasangnya otomatis di Windows 10).
3. Tutup lalu buka ulang terminal.

### Linux (Ubuntu 22.04+)
```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf build-essential
```

### Android (opsional)
| Komponen | Versi | Catatan |
|---|---|---|
| Android SDK | platform terbaru (Gradle mengunduh yang kurang) | lewat Android Studio atau `cmdline-tools` |
| Android NDK | 27 (LTS) | `sdkmanager "ndk;27.2.12479018"` |
| JDK | 17–24 | Temurin direkomendasikan |
| Target Rust | `aarch64-linux-android` (+ `x86_64-linux-android` untuk emulator) | `rustup target add ...` |

```bash
export ANDROID_HOME="$HOME/Library/Android/sdk"          # sesuaikan lokasi SDK
export NDK_HOME="$ANDROID_HOME/ndk/27.2.12479018"
export JAVA_HOME="$(/usr/libexec/java_home)"             # macOS; Windows/Linux: path JDK
```

Disk sistem hampir penuh? NDK dan cache Gradle boleh di disk lain: arahkan `NDK_HOME` ke folder NDK tersebut dan set `GRADLE_USER_HOME=/path/lain/gradle-home`.

---

## 2. Install dependensi

```bash
git clone https://github.com/Nazca13/lazy-editor.git
cd lazy-editor
npm install
```

Crate Rust terunduh otomatis saat build pertama.

---

## 3. Mode development

```bash
npm run tauri dev             # desktop
npm run tauri android dev     # Android: emulator atau HP via USB (USB debugging aktif)
```

- Kompilasi Rust pertama butuh 3–10 menit di CPU lawas; berikutnya inkremental.
- Perubahan di `src/` langsung ter-reload; perubahan di `src-tauri/` memicu rebuild.
- DevTools desktop: klik kanan → **Inspect Element**. Android: `chrome://inspect` di Chrome desktop.
- Dev server terkunci di `127.0.0.1:1420`. Membukanya di browser biasa hanya menampilkan pesan "perlu dijalankan sebagai aplikasi".

---

## 4. Build rilis desktop

```bash
npm run tauri build
npm run tauri build -- --target universal-apple-darwin   # macOS Intel + Apple Silicon
```

Profil rilis (`src-tauri/Cargo.toml`): `opt-level = "s"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, `strip = true`.

| OS | Output |
|---|---|
| macOS | `src-tauri/target/release/bundle/dmg/*.dmg`, `bundle/macos/LazyEditor.app` |
| Windows | `src-tauri/target/release/bundle/nsis/*-setup.exe`, `bundle/msi/*.msi` |
| Linux | `src-tauri/target/release/bundle/appimage/`, `deb/`, `rpm/` |

Cek ukuran: `du -sh src-tauri/target/release/bundle/macos/LazyEditor.app` (target ≤ 20 MB).

---

## 5. Build Android

```bash
npm run tauri android build -- --apk --target aarch64            # APK rilis ARM64
npm run tauri android build -- --debug --apk --target aarch64    # APK debug (langsung bisa dipasang)
```

Output: `src-tauri/gen/android/app/build/outputs/apk/`. Pasang ke HP: `adb install -r <file>.apk`.

### Signing APK rilis

APK rilis tanpa tanda tangan tidak bisa dipasang. Buat keystore sekali dan **simpan di luar repo**:

```bash
keytool -genkey -v -keystore ~/lazyeditor-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
```

Lalu buat `src-tauri/gen/android/keystore.properties` (sudah di-ignore git):

```properties
storeFile=/Users/kamu/lazyeditor-upload.jks
keyAlias=upload
password=<password keystore>
```

Untuk GitHub Actions, isi secret `ANDROID_KEY_BASE64` (`base64 -i ~/lazyeditor-upload.jks`), `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Kehilangan keystore berarti pengguna harus uninstall dulu untuk update, jadi buat cadangannya.

---

## 6. Rilis lewat GitHub

```bash
git tag v0.1.0 && git push origin v0.1.0
```

`release.yml` membangun installer macOS (universal), Windows, Linux, dan APK Android, lalu menaruhnya di **draft Release**. Periksa, lalu klik **Publish**. Versi diambil dari `src-tauri/tauri.conf.json` dan `package.json`; naikkan keduanya sebelum membuat tag.

---

## 7. Ikon & logo

Sumber ada di `branding/`:

| File | Dipakai untuk |
|---|---|
| `logo_editor.png` | logo asli |
| `logo-transparent.png` | logo tanpa latar |
| `app-icon-1024.png` | ikon desktop (tile gelap membulat) |
| `app-icon-android-1024.png` | ikon Android (full-bleed, aman untuk mask launcher) |

```bash
npx tauri icon branding/app-icon-android-1024.png           # ikon Android (juga menimpa src-tauri/icons)
npx tauri icon branding/app-icon-1024.png -o /tmp/desktop-icons
cp /tmp/desktop-icons/{32x32.png,128x128.png,128x128@2x.png,icon.icns,icon.ico,icon.png} src-tauri/icons/
```

---

## 8. Audit kualitas

```bash
cd src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
cargo install cargo-bloat && cargo bloat --release --crates -n 15   # crate terbesar
```
