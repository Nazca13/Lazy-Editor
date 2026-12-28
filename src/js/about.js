// About dialog + update check (GitHub Releases). The version comes from
// package.json at build time (vite `define`), so every surface shows the same one.
import { openUrl } from '@tauri-apps/plugin-opener';
import { ipc } from './ipc.js';
import * as store from './store.js';
import { openModal, confirmDialog } from './dialog.js';
import { showError, showToast } from './toast.js';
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
      message: `Kamu memakai versi ${info.current}. Download versi ${info.latest} sekarang, lalu buka filenya untuk memperbarui.`,
      confirmLabel: 'Download sekarang',
    });
    if (yes) openLink(info.downloadUrl || info.url);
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

  // Runtime versions load after the dialog is up (spawns `--version` for each).
  const runtimeValues = new Map();
  for (const name of ['Python', 'Node.js', 'Java']) {
    const dt = document.createElement('dt');
    dt.textContent = name;
    const dd = document.createElement('dd');
    dd.textContent = 'Memeriksa…';
    runtimeValues.set(name, dd);
    facts.append(dt, dd);
  }
  ipc
    .runtimeVersions()
    .then((list) => {
      for (const rt of list) {
        let dd = runtimeValues.get(rt.name);
        if (!dd) {
          const dt = document.createElement('dt');
          dt.textContent = rt.name;
          dd = document.createElement('dd');
          facts.append(dt, dd);
        }
        dd.textContent = rt.version ? `${rt.version}${rt.source ? ` (${rt.source})` : ''}` : 'Belum terpasang';
      }
      for (const [name, dd] of runtimeValues) {
        if (dd.textContent === 'Memeriksa…') dd.textContent = 'Tidak tersedia';
      }
    })
    .catch((err) => {
      for (const dd of runtimeValues.values()) dd.textContent = 'Tidak diketahui';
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
    notice.textContent = `Download versi ${available.latest}`;
    notice.addEventListener('click', () => openLink(available.downloadUrl || available.url));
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
