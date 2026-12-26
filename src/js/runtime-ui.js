// Runtime Manager modal: catalog cards, install/cancel/uninstall, 60fps progress.
import { ipc } from './ipc.js';
import * as store from './store.js';
import { openModal, confirmDialog } from './dialog.js';
import { showError, showToast } from './toast.js';
import { fileIconSvg } from '../assets/file-icons.js';
import * as output from './output.js';
import { IS_ANDROID } from './mobile.js';

const BADGE_FILE = { python: 'x.py', java: 'x.java', node: 'x.js', cpp: 'x.cpp', go: 'x.go', rust: 'x.rs', swift: 'x.swift' };
const ACTIVE_PHASES = new Set(['connecting', 'downloading', 'verifying', 'extracting']);
const PHASE_LABEL = { connecting: 'Menghubungkan', verifying: 'Memverifikasi', extracting: 'Mengekstrak' };

/** @type {any} last catalog from runtime_get_catalog */
let catalog = null;
/** Latest progress payload per runtime id. */
const progress = new Map();
/** Promises waiting for an install to finish: id -> {resolve, reject}[] */
const waiters = new Map();
/** Live card elements while the modal is open: id -> refs */
const cards = new Map();
let listEl = null;
let noteEl = null;

export const formatBytes = (n) => {
  if (!n) return '—';
  const mb = n / 1_000_000;
  return mb >= 1 ? `${mb.toFixed(mb >= 100 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`;
};

const isBusy = (id) => ACTIVE_PHASES.has(progress.get(id)?.phase) || catalog?.runtimes.find((r) => r.id === id)?.status === 'installing';

export async function refreshCatalog(refreshRemote = false) {
  catalog = await ipc.runtimeGetCatalog(refreshRemote);
  store.set('installedRuntimes', catalog.runtimes.filter((r) => r.status === 'installed').map((r) => r.id));
  renderList();
  return catalog;
}

export const runtimeName = (id) => catalog?.runtimes.find((r) => r.id === id)?.name ?? id;
export const runtimeInfo = (id) => catalog?.runtimes.find((r) => r.id === id) ?? null;

function settle(id, error) {
  for (const w of waiters.get(id) ?? []) (error ? w.reject(error) : w.resolve());
  waiters.delete(id);
}

async function onProgress(p) {
  progress.set(p.runtimeId, p);
  paintProgress(p.runtimeId);
  if (p.phase === 'completed') {
    output.log('Runtime', p.message, 'ok');
    showToast(p.message, { type: 'ok' });
    await refreshCatalog(false).catch(showError);
    settle(p.runtimeId);
  } else if (p.phase === 'cancelled' || p.phase === 'error') {
    output.log('Runtime', `${runtimeName(p.runtimeId)}: ${p.message}`, p.phase === 'error' ? 'err' : 'info');
    if (p.phase === 'error') showToast(`${runtimeName(p.runtimeId)}: ${p.message}`, { type: 'err' });
    else showToast(p.message, { type: 'warn' });
    await refreshCatalog(false).catch(showError);
    const err = new Error(p.message);
    err.code = p.errorCode ?? (p.phase === 'cancelled' ? 'DOWNLOAD_CANCELLED' : 'UNKNOWN');
    settle(p.runtimeId, err);
  }
}

/** Start an install and resolve when it completes (rejects on error/cancel). */
export async function installRuntime(id) {
  const done = new Promise((resolve, reject) => {
    if (!waiters.has(id)) waiters.set(id, []);
    waiters.get(id).push({ resolve, reject });
  });
  if (!isBusy(id)) {
    progress.set(id, { runtimeId: id, phase: 'connecting', percent: 0, downloadedBytes: 0, totalBytes: 0, speedBytesPerSec: 0, message: 'Menyiapkan…' });
    paintProgress(id);
    try {
      await ipc.runtimeInstall(id);
    } catch (err) {
      // Single place that reports start failures; callers only react to the rejection.
      showError(err);
      progress.delete(id);
      paintProgress(id);
      settle(id, err);
    }
  }
  return done;
}

async function cancelInstall(id) {
  try {
    await ipc.runtimeCancelInstall(id);
  } catch (err) {
    showError(err);
  }
}

async function uninstall(rt) {
  const ok = await confirmDialog({
    title: `Hapus ${rt.name}`,
    message: `Hapus ${rt.name} ${rt.version} dari LazyEditor? File proyekmu tidak tersentuh; runtime bisa dipasang lagi kapan saja.`,
    confirmLabel: 'Hapus',
    danger: true,
  });
  if (!ok) return;
  try {
    const res = await ipc.runtimeUninstall(rt.id);
    progress.delete(rt.id);
    showToast(`${rt.name} dihapus • ${formatBytes(res.freedBytes)} dibebaskan.`, { type: 'ok' });
    await refreshCatalog(false);
  } catch (err) {
    showError(err);
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function statusPill(rt) {
  const p = progress.get(rt.id);
  if (rt.status === 'coming_soon') return el('span', 'pill pill--muted', 'Segera hadir');
  if (rt.status === 'builtin') return el('span', 'pill pill--ok', 'Bawaan');
  if (isBusy(rt.id)) return el('span', 'pill pill--warn', p?.phase === 'downloading' ? `${Math.floor(p.percent)}%` : PHASE_LABEL[p?.phase] ?? 'Memasang');
  if (rt.status === 'installed') return el('span', 'pill pill--ok', 'Terpasang');
  if (p?.phase === 'error') return el('span', 'pill pill--err', 'Gagal');
  return el('span', 'pill pill--muted', 'Belum dipasang');
}

function buildCard(rt) {
  const soon = rt.status === 'coming_soon';
  const card = el('div', `runtime-card${soon ? ' runtime-card--soon' : ''}`);
  const badge = el('div', 'runtime-card__badge');
  badge.innerHTML = fileIconSvg(BADGE_FILE[rt.id] ?? ''); // static SVG from a fixed map
  const info = el('div');
  const title = el('div', 'runtime-card__name', `${rt.name} `);
  const version = el('span', 'runtime-card__meta', soon || rt.status === 'builtin' ? '' : rt.version);
  const pillSlot = el('span');
  pillSlot.append(statusPill(rt));
  title.append(version, pillSlot);
  const size = rt.status === 'installed' || soon ? '' : rt.archiveSizeBytes ? ` · unduhan ±${formatBytes(rt.archiveSizeBytes)}` : '';
  const meta = el('div', 'runtime-card__meta', `${rt.description}${size}`);
  info.append(title, meta);
  card.append(badge, info);

  const action = el('div');
  card.append(action);
  const progressBox = el('div', 'runtime-card__progress is-hidden');
  const track = el('div', 'progress-track');
  const fill = el('div', 'progress-fill');
  track.append(fill);
  const text = el('div', 'runtime-card__progress-text');
  progressBox.append(track, text);
  if (!soon) card.append(progressBox);

  const refs = { rt, card, action, pillSlot, progressBox, track, fill, text };
  cards.set(rt.id, refs);
  renderAction(refs);
  paintProgress(rt.id);
  return card;
}

function renderAction(refs) {
  const { rt, action } = refs;
  action.replaceChildren();
  if (rt.status === 'coming_soon' || rt.status === 'builtin') return;
  let btn;
  if (isBusy(rt.id)) {
    btn = el('button', 'btn btn--small btn--ghost', 'Batal');
    btn.addEventListener('click', () => cancelInstall(rt.id));
  } else if (rt.status === 'installed') {
    btn = el('button', 'btn btn--small btn--danger', 'Hapus');
    btn.addEventListener('click', () => uninstall(rt));
  } else {
    btn = el('button', 'btn btn--small btn--primary btn-motion', 'Pasang');
    btn.addEventListener('click', () => installRuntime(rt.id).catch(() => {
      // Outcome already shown by onProgress/settle toasts.
    }));
  }
  action.append(btn);
}

function paintProgress(id) {
  const refs = cards.get(id);
  if (!refs) return;
  const p = progress.get(id);
  refs.pillSlot.replaceChildren(statusPill(refs.rt));
  renderAction(refs);
  const active = p && ACTIVE_PHASES.has(p.phase);
  refs.progressBox.classList.toggle('is-hidden', !active && p?.phase !== 'error');
  if (!p) return;
  const indeterminate = p.phase !== 'downloading';
  refs.track.classList.toggle('is-indeterminate', active && indeterminate);
  if (!indeterminate) refs.fill.style.transform = `scaleX(${Math.max(0, Math.min(1, p.percent / 100))})`;
  if (p.phase === 'downloading') {
    const eta = p.speedBytesPerSec ? Math.max(0, Math.round((p.totalBytes - p.downloadedBytes) / p.speedBytesPerSec)) : null;
    refs.text.textContent = `${formatBytes(p.downloadedBytes)} / ${formatBytes(p.totalBytes)} • ${formatBytes(p.speedBytesPerSec)}/s${eta === null ? '' : ` • ETA ${eta} dtk`}`;
  } else {
    refs.text.textContent = p.message;
  }
}

function renderList() {
  if (!listEl || !catalog) return;
  cards.clear();
  const frag = document.createDocumentFragment();
  for (const rt of catalog.runtimes) frag.append(buildCard(rt));
  listEl.replaceChildren(frag);
  if (IS_ANDROID) {
    noteEl.textContent = 'Di HP, bahasa berjalan langsung di dalam app (WebAssembly), jadi tidak perlu Termux atau root.';
    return;
  }
  noteEl.textContent = catalog.remoteError
    ? `Offline / server tidak terjangkau — menampilkan data ${catalog.manifestVersion === 'builtin' ? 'bawaan' : 'cache'}. (${catalog.remoteError})`
    : `Platform: ${catalog.platform} • manifest ${catalog.manifestVersion}${catalog.fromCache ? ' (cache)' : ''}`;
}

export function openRuntimeManager() {
  const body = el('div', 'modal__body');
  const intro = el(
    'p',
    'modal__text',
    IS_ANDROID
      ? 'Pasang bahasa yang kamu butuhkan. Cukup unduh sekali, setelah itu Run bisa dipakai offline.'
      : 'Pasang bahasa yang kamu butuhkan saja. Runtime disimpan terpisah di folder data aplikasi — tanpa mengubah PATH sistem.',
  );
  listEl = el('div', 'runtime-list');
  noteEl = el('p', 'modal__note');
  body.append(intro, listEl, noteEl);
  const footer = el('div', 'modal__footer');
  const closeBtn = el('button', 'btn btn--outline btn-motion', 'Tutup');
  footer.append(closeBtn);
  const modal = openModal({
    title: 'Runtime Manager',
    body,
    footer,
    onClose: () => {
      listEl = null;
      cards.clear();
    },
  });
  closeBtn.addEventListener('click', modal.close);
  renderList();
  // Offline-first: render the local view instantly, then try the remote manifest.
  refreshCatalog(false)
    .then(() => refreshCatalog(true))
    .catch(showError);
  return modal;
}

/** Startup: listen for progress and learn what is installed (local only, no network). */
export async function initRuntimeUi() {
  await ipc.onRuntimeProgress((p) => {
    onProgress(p).catch(showError);
  });
  await refreshCatalog(false);
}
