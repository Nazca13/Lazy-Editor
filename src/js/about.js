// About dialog + update check (GitHub Releases). The version comes from
// package.json at build time (vite `define`), so every surface shows the same one.
import { openUrl } from '@tauri-apps/plugin-opener';
import { ipc } from './ipc.js';
import * as store from './store.js';
import { openModal, confirmDialog } from './dialog.js';
import { showError, showToast } from './toast.js';
import { IS_ANDROID } from './mobile.js';
import logoUrl from '../assets/logo.png';

/* global __APP_VERSION__ */
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0';
const REPO = 'https://github.com/Nazca13/Lazy-Editor';
// Support links live in About and the README only: no popups, never in the way of coding.
const KOFI = 'https://ko-fi.com/nazca13';
const SAWERIA = 'https://saweria.co/Nazca13';

export function platformName() {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android';
  if (/Mac/i.test(ua)) return 'macOS';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Tidak diketahui';
}

export async function openLink(url) {
  try {
    await openUrl(url);
  } catch (err) {
    showError(err);
  }
}

let sessionDismissed = '';

let beforeRestart = async () => true;
/** main.js: ask about unsaved files and save the session before the app restarts. */
export function setBeforeRestart(fn) {
  beforeRestart = fn;
}

/**
 * Update now, inside the app. Android: download the APK and open the system installer.
 * Desktop: signed download, install and restart; when that is not possible (a .deb/.rpm
 * install, or no signed feed for this release) the download page opens instead.
 */
export async function startUpdate(info) {
  if (!IS_ANDROID && !(await beforeRestart())) return;
  const body = document.createElement('div');
  body.className = 'modal__body';
  const text = document.createElement('p');
  text.className = 'modal__text';
  text.textContent = 'Menghubungkan ke GitHub…';
  const track = document.createElement('div');
  track.className = 'progress-track is-indeterminate';
  const fill = document.createElement('div');
  fill.className = 'progress-fill';
  track.append(fill);
  body.append(text, track);
  const modal = openModal({ title: `Memperbarui ke ${info.latest}`, body, className: 'modal-dialog--narrow' });
  let stop = () => {};
  try {
    stop = await ipc.onUpdateProgress(({ downloaded, total }) => {
      if (!total) return;
      track.classList.remove('is-indeterminate');
      fill.style.transform = `scaleX(${Math.min(1, downloaded / total)})`;
      text.textContent = `Mengunduh… ${Math.round((downloaded / total) * 100)}%`;
    });
    if (IS_ANDROID) {
      const outcome = await ipc.appInstallUpdate(info.downloadUrl);
      if (outcome.needsPermission) {
        showToast('Izinkan LazyEditor memasang aplikasi di layar yang terbuka, lalu ketuk Perbarui lagi.', { type: 'warn', duration: 12000 });
      } else {
        showToast('Ketuk Pasang di layar Android untuk menyelesaikan pembaruan.', { type: 'ok', duration: 10000 });
      }
    } else if (!(await ipc.appApplyUpdate())) {
      showToast(`LazyEditor ${info.current} sudah versi terbaru.`, { type: 'ok' });
    } // on success the app restarts itself
  } catch (err) {
    if (IS_ANDROID) {
      showError(err);
    } else {
      console.warn('[update] in-app update failed', err);
      showToast('Pembaruan otomatis tidak bisa dipakai di sini. Membuka halaman download.', { type: 'warn', duration: 8000 });
      openLink(info.downloadUrl || info.url);
    }
  } finally {
    stop();
    modal.close();
  }
}

/**
 * Compare with the latest GitHub release.
 * @param {{quiet?: boolean}} [opts] quiet: only speak up when a newer version exists (startup check)
 */
export async function checkForUpdates({ quiet = false } = {}) {
  let info;
  try {
    info = await ipc.appCheckUpdate();
  } catch (err) {
    if (!quiet) showError(err);
    return null;
  }
  // Kept in the store: the menu button dot, menu entry and version badges show it
  // until the user updates (a toast alone is easy to miss).
  store.set('update', info.newer ? info : null);
  if (info.newer) {
    // A startup check asks once per version; a manual check always asks.
    // Never interrupt something the user is already doing in a dialog or picker.
    if (quiet && (sessionDismissed === info.latest || document.querySelector('.modal-scrim.is-open'))) return info;
    const yes = await confirmDialog({
      title: `Pembaruan ${info.latest} tersedia`,
      message: IS_ANDROID
        ? `Kamu memakai versi ${info.current}. LazyEditor akan mengunduh versi ${info.latest} dan membuka pemasang Android; file proyekmu tetap aman.`
        : `Kamu memakai versi ${info.current}. LazyEditor akan mengunduh versi ${info.latest}, memasangnya, lalu menyala ulang. File yang belum disimpan ditanyakan dulu.`,
      confirmLabel: 'Perbarui sekarang',
    });
    if (yes) startUpdate(info);
    else sessionDismissed = info.latest;
  } else if (!quiet) {
    showToast(`LazyEditor ${info.current} sudah versi terbaru.`, { type: 'ok' });
  }
  return info;
}

export function openAbout() {
  const body = document.createElement('div');
  body.className = 'modal__body about';
  const logo = document.createElement('img');
  logo.className = 'about__logo';
  logo.src = logoUrl;
  logo.alt = '';
  const name = document.createElement('h2');
  name.className = 'about__name';
  name.textContent = 'LazyEditor';
  const version = document.createElement('p');
  version.className = 'about__version';
  version.textContent = `Versi ${APP_VERSION}`;
  const tagline = document.createElement('p');
  tagline.className = 'about__tagline';
  tagline.textContent = 'Code editor ringan untuk belajar dan ngoding, di laptop maupun HP.';

  const facts = document.createElement('dl');
  facts.className = 'about__facts';
  for (const [k, v] of [
    ['Versi', APP_VERSION],
    ['Platform', platformName()],
    ['Lisensi', 'MIT © 2026 Nazca13'],
    ['Dibangun dengan', 'Tauri 2 · Rust · CodeMirror 6 · xterm.js'],
  ]) {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    facts.append(dt, dd);
  }

  // Runtime versions load after the dialog is up (the backend runs `--version` for each).
  const loadingDt = document.createElement('dt');
  loadingDt.textContent = 'Runtime';
  const loadingDd = document.createElement('dd');
  loadingDd.textContent = 'Memeriksa…';
  facts.append(loadingDt, loadingDd);
  ipc
    .runtimeVersions()
    .then((list) => {
      const rows = list.flatMap((rt) => {
        const dt = document.createElement('dt');
        dt.textContent = rt.name;
        const dd = document.createElement('dd');
        dd.textContent = rt.version ? `${rt.version}${rt.source ? ` (${rt.source})` : ''}` : 'Belum terpasang';
        return [dt, dd];
      });
      loadingDt.remove();
      loadingDd.replaceWith(...rows);
    })
    .catch((err) => {
      loadingDd.textContent = 'Tidak diketahui';
      showError(err);
    });

  const links = document.createElement('div');
  links.className = 'about__links';
  for (const [label, url] of [
    ['GitHub', REPO],
    ['Catatan rilis', `${REPO}/releases`],
    ['Laporkan masalah', `${REPO}/issues`],
    ['Dukung di Ko-fi', KOFI],
    ['Dukung di Saweria', SAWERIA],
  ]) {
    const a = document.createElement('button');
    a.className = 'link-btn';
    a.textContent = label;
    a.addEventListener('click', () => openLink(url));
    links.append(a);
  }
  body.append(logo, name, version, tagline);
  const available = store.get('update');
  if (available) {
    const notice = document.createElement('button');
    notice.className = 'btn btn--primary btn--block btn-motion about__update';
    notice.textContent = `Perbarui ke ${available.latest}`;
    notice.addEventListener('click', () => startUpdate(available));
    body.append(notice);
  }
  body.append(facts, links);

  const footer = document.createElement('div');
  footer.className = 'modal__footer';
  const update = document.createElement('button');
  update.className = 'btn btn--outline btn-motion';
  update.textContent = 'Periksa pembaruan';
  update.addEventListener('click', async () => {
    update.disabled = true;
    update.textContent = 'Memeriksa…';
    await checkForUpdates();
    update.disabled = false;
    update.textContent = 'Periksa pembaruan';
  });
  const close = document.createElement('button');
  close.className = 'btn btn--primary btn-motion';
  close.textContent = 'Tutup';
  close.setAttribute('autofocus', '');
  footer.append(update, close);
  const modal = openModal({ title: 'Tentang LazyEditor', body, footer, className: 'modal-dialog--narrow' });
  close.addEventListener('click', modal.close);
}
