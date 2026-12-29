// Tab bar + document lifecycle (open, save, save-as, close with confirmation).
import { save as saveDialog } from '@tauri-apps/plugin-dialog';
import { ipc } from './ipc.js';
import * as editor from './editor.js';
import * as store from './store.js';
import { choose, promptDialog } from './dialog.js';
import { IS_ANDROID, isPhoneLayout } from './mobile.js';
import { showError, showToast } from './toast.js';
import { moveTabIndicator, pulseEnter } from './motion.js';
import { ICONS } from '../assets/icons.js';
import * as backup from './backup.js';
import { fileIconSvg } from '../assets/file-icons.js';
import { pushClosed, dropClosed, moveIndex, othersOf, rightOf, dropIndex, clampIndex } from './tab-order.js';
import { openContextMenu } from './context-menu.js';

/** Phones: focusing pops the soft keyboard and hides the nav, so only a user tap focuses. */
const focusEditor = () => {
  if (!isPhoneLayout()) editor.focusEditor();
};

/** @type {{path: string, title: string}[]} in display order */
const tabs = [];
let untitledCounter = 0;
let list;
let indicator;
let stage;
/** Real files closed this session with their tab index, most recent first (Reopen closed tab). */
let closed = [];

const isUntitled = (path) => path.startsWith('untitled:');
const baseName = (path) => (isUntitled(path) ? path.slice('untitled:'.length) : path.split(/[\\/]/).pop());

export const getActivePath = () => store.get('activePath');
export const getOpenPaths = () => tabs.map((t) => t.path).filter((p) => !isUntitled(p));
export const hasDirty = () => tabs.some((t) => editor.isDirty(t.path));

function render() {
  // Rebuild in one fragment: tab counts are tiny and this keeps state in one place.
  const frag = document.createDocumentFragment();
  const active = getActivePath();
  for (const tab of tabs) {
    const el = document.createElement('div');
    el.className = 'tab';
    el.dataset.path = tab.path;
    el.setAttribute('role', 'tab');
    el.title = isUntitled(tab.path) ? tab.title : tab.path;
    el.classList.toggle('is-active', tab.path === active);
    el.classList.toggle('is-dirty', editor.isDirty(tab.path));
    const icon = document.createElement('span');
    icon.className = 'tab__icon';
    icon.innerHTML = fileIconSvg(tab.title); // static SVG chosen by extension
    const name = document.createElement('span');
    name.className = 'tab__name';
    name.textContent = tab.title;
    const end = document.createElement('span');
    end.className = 'tab__end';
    const dirty = document.createElement('span');
    dirty.className = 'tab__dirty';
    dirty.setAttribute('aria-label', 'Belum disimpan');
    const close = document.createElement('button');
    close.className = 'tab__close';
    close.dataset.close = '1';
    close.title = 'Tutup (Ctrl/Cmd+W)';
    close.setAttribute('aria-label', `Tutup ${tab.title}`);
    close.innerHTML = ICONS.x;
    end.append(dirty, close);
    el.append(icon, name, end);
    frag.append(el);
  }
  for (const old of list.querySelectorAll('.tab')) old.remove();
  list.append(frag);
  updateIndicator();
  document.getElementById('welcome').classList.toggle('is-hidden', tabs.length > 0);
  document.getElementById('workbench').classList.toggle('no-tabs', tabs.length === 0);
}

function updateIndicator() {
  const activeEl = list.querySelector('.tab.is-active');
  moveTabIndicator(indicator, activeEl);
  activeEl?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function setActive(path) {
  const prev = getActivePath();
  if (prev === path) return;
  // Auto save also fires on focus change, like VS Code's "afterDelay" + "onFocusChange".
  if (prev && store.get('settings').autoSave && !isUntitled(prev) && editor.isDirty(prev)) saveTab(prev, { auto: true });
  editor.activate(path);
  store.set('activePath', path);
  for (const el of list.querySelectorAll('.tab')) el.classList.toggle('is-active', el.dataset.path === path);
  updateIndicator();
  document.getElementById('welcome').classList.toggle('is-hidden', tabs.length > 0);
  if (path) pulseEnter(stage);
}

/**
 * Open (or focus) a file tab; optionally jump to a position.
 * `quiet` skips error toasts (session restore of files deleted since last run).
 */
export async function openFile(path, position, { quiet = false } = {}) {
  if (!editor.hasDocument(path)) {
    let file;
    try {
      file = await ipc.readFile(path);
    } catch (err) {
      if (!quiet) showError(err);
      return false;
    }
    if (file.warning === 'LARGE_FILE') {
      showToast(`File besar (${(file.size / 1048576).toFixed(1)} MB): fitur editor mungkin lebih lambat.`, { type: 'warn' });
    }
    editor.openDocument(file.path, file.content, file.lineEnding);
    path = file.path;
    if (!tabs.some((t) => t.path === path)) tabs.push({ path, title: baseName(path) });
    render();
  }
  setActive(path);
  if (position) editor.gotoPosition(position.line, position.col, { focus: !isPhoneLayout() });
  else focusEditor();
  return true;
}

// ---------- Hot-exit backup (unsaved text survives the OS killing the app) ----------

/** @type {Map<string, number>} last edit time per tab, so the size cap drops the oldest first */
const touched = new Map();
let backupTimer = 0;
let suppressBackup = false;
/** Only the primary window (normal launch) owns the backup key; New Window / Duplicate Workspace processes share localStorage and must not touch it. */
let backupOwner = false;

function backupStorage() {
  if (!backupOwner) return null;
  try {
    return window.localStorage;
  } catch {
    return null; // storage blocked (private mode): backups are best effort, non-fatal
  }
}

/** Untitled buffers always; real files only when Auto Save is off (otherwise they reach the disk). */
function collectBackups() {
  const autoSave = store.get('settings').autoSave;
  const out = {};
  for (const tab of tabs) {
    if (!editor.isDirty(tab.path)) continue;
    const untitled = isUntitled(tab.path);
    if (!untitled && autoSave) continue;
    const content = editor.getContent(tab.path);
    if (untitled && !content) continue;
    out[tab.path] = {
      content,
      base: untitled ? null : backup.hashText(editor.getSavedContent(tab.path)),
      t: touched.get(tab.path) ?? Date.now(),
    };
  }
  return out;
}

/** Snapshot of all unsaved tabs; saved/closed/discarded tabs simply drop out of it. */
export function writeBackupNow() {
  clearTimeout(backupTimer);
  const storage = backupStorage();
  if (suppressBackup || !storage) return;
  backup.saveBackups(storage, collectBackups());
}

function scheduleBackup() {
  clearTimeout(backupTimer);
  backupTimer = setTimeout(writeBackupNow, 1500);
}

/** The user chose "Jangan Simpan" on quit: forget every backup and stop writing new ones. */
function discardBackups() {
  clearTimeout(backupTimer);
  suppressBackup = true;
  const storage = backupStorage();
  if (storage) backup.saveBackups(storage, {});
}

/** Recreate unsaved tabs from the last backup. Call once, after the session restore. */
export async function restoreBackups() {
  backupOwner = true;
  const storage = backupStorage();
  if (!storage) return;
  const entries = backup.loadBackups(storage);
  const keys = Object.keys(entries).sort((a, b) => entries[a].t - entries[b].t);
  if (!keys.length) return;
  const before = getActivePath();
  let restored = 0;
  let skipped = 0;
  for (const key of keys) {
    const entry = entries[key];
    touched.set(key, entry.t);
    if (isUntitled(key)) {
      if (editor.hasDocument(key)) continue;
      untitledCounter = Math.max(untitledCounter, Number(/(\d+)$/.exec(key)?.[1]) || 0);
      editor.openDocument(key, '');
      tabs.push({ path: key, title: baseName(key) });
      render();
      setActive(key);
      editor.replaceContent(key, entry.content);
      restored++;
    } else if (!(await openFile(key, undefined, { quiet: true })) || editor.isDirty(key)) {
      skipped++;
    } else if (backup.diskUnchanged(entry, editor.getSavedContent(key))) {
      editor.replaceContent(key, entry.content);
      restored++;
    } else {
      skipped++; // the file changed on disk since the backup: never overwrite it silently
    }
  }
  if (before && editor.hasDocument(before)) await openFile(before);
  writeBackupNow();
  if (restored) showToast(`${restored} file yang belum disimpan dipulihkan.`);
  if (skipped) showToast(`${skipped} file tidak dipulihkan karena isinya di disk sudah berubah.`, { type: 'warn' });
}

export function newUntitled() {
  const path = `untitled:Untitled-${++untitledCounter}`;
  editor.openDocument(path, '');
  tabs.push({ path, title: baseName(path) });
  render();
  setActive(path);
  focusEditor();
}

/** @returns {Promise<boolean>} true when the content is safely on disk */
/**
 * @param {string} path
 * @param {{auto?: boolean}} [opts] auto saves skip untitled tabs and the
 *   trim/final-newline clean-ups (they would move the caret while typing).
 * @returns {Promise<boolean>} true when the content is safely on disk
 */
export async function saveTab(path, { auto = false } = {}) {
  if (!path) return false;
  clearTimeout(autoSaveTimers.get(path));
  autoSaveTimers.delete(path);
  if (isUntitled(path)) return auto ? false : saveAs(path);
  if (!auto) {
    const s = store.get('settings');
    editor.prepareForSave(path, { trimTrailingWhitespace: s.trimTrailingWhitespace, insertFinalNewline: s.insertFinalNewline });
  }
  try {
    await ipc.writeFile(path, editor.getContent(path));
    editor.markSaved(path);
    scheduleBackup();
    return true;
  } catch (err) {
    showError(err);
    return false;
  }
}

// ---------- Auto save ----------

/** @type {Map<string, number>} pending auto-save timers per path */
const autoSaveTimers = new Map();

function scheduleAutoSave(path) {
  const s = store.get('settings');
  if (!s.autoSave || isUntitled(path)) return;
  clearTimeout(autoSaveTimers.get(path));
  autoSaveTimers.set(
    path,
    setTimeout(() => {
      autoSaveTimers.delete(path);
      if (editor.isDirty(path)) saveTab(path, { auto: true });
    }, s.autoSaveDelayMs ?? 1000),
  );
}

/** Save every dirty file now (window blur, tab switch with auto save on). */
function flushAutoSave() {
  if (!store.get('settings').autoSave) return;
  for (const tab of tabs) if (!isUntitled(tab.path) && editor.isDirty(tab.path)) saveTab(tab.path, { auto: true });
}

export const getDirtyCount = () => tabs.filter((t) => editor.isDirty(t.path)).length;

/** File > Save All. @returns {Promise<boolean>} true if everything was saved */
export async function saveAll() {
  let ok = true;
  for (const tab of [...tabs]) if (editor.isDirty(tab.path)) ok = (await saveTab(tab.path)) && ok;
  return ok;
}

/** File > Save As… for any tab (untitled or not). */
export const saveAsActive = () => getActivePath() && saveAs(getActivePath());

/** File > Revert File: drop unsaved changes and reload from disk. */
export async function revertActive() {
  const path = getActivePath();
  if (!path) return;
  if (isUntitled(path)) {
    showToast('File baru belum pernah disimpan, tidak ada yang bisa dikembalikan.', { type: 'warn' });
    return;
  }
  if (editor.isDirty(path)) {
    const choice = await choose({
      title: 'Kembalikan file?',
      message: `Perubahan yang belum disimpan pada "${baseName(path)}" akan hilang.`,
      buttons: [
        { label: 'Batal', value: 'cancel' },
        { label: 'Kembalikan', value: 'revert', variant: 'btn--danger' },
      ],
    });
    if (choice !== 'revert') return;
  }
  try {
    const file = await ipc.readFile(path);
    editor.reloadDocument(path, file.content, file.lineEnding);
  } catch (err) {
    showError(err);
  }
}

/** Android: the system save dialog returns content:// URIs, so ask for a name inside the project folder. */
async function androidTarget(path) {
  const name = await promptDialog({ title: 'Simpan file', label: 'Nama file (contoh: main.py)', value: baseName(path), confirmLabel: 'Simpan' });
  if (!name) return null;
  const dir = store.get('workspace')?.rootPath ?? (await ipc.sampleWorkspace()).path;
  return `${dir}/${name.trim()}`;
}

async function saveAs(path) {
  // Save As on a real file writes a copy and switches the tab to it (like VS Code).
  const ws = store.get('workspace');
  let target;
  try {
    target = IS_ANDROID
      ? await androidTarget(path)
      : await saveDialog({ defaultPath: !isUntitled(path) ? path : ws ? `${ws.rootPath}/${baseName(path)}` : baseName(path) });
  } catch (err) {
    showError(err);
    return false;
  }
  if (!target) return false;
  try {
    // The OS dialog pick is the user's consent to write there, even outside the workspace.
    target = (await ipc.registerSingleFile(target)).path;
    // Overwriting another open file: its tab would otherwise share a key with this one.
    if (target !== path && tabs.some((t) => t.path === target)) await closeTab(target, { force: true, remember: false });
    const res = await ipc.writeFile(target, editor.getContent(path));
    editor.renameDocument(path, res.path);
    const tab = tabs.find((t) => t.path === path);
    if (tab) Object.assign(tab, { path: res.path, title: baseName(res.path) });
    if (getActivePath() === path) store.set('activePath', res.path);
    editor.markSaved(res.path);
    touched.delete(path);
    scheduleBackup();
    render();
    document.dispatchEvent(new CustomEvent('lazy:fs:changed', { detail: { path: res.path } }));
    return true;
  } catch (err) {
    showError(err);
    return false;
  }
}

export const saveActive = () => saveTab(getActivePath());

/** @param {string} path @param {{force?: boolean, remember?: boolean}} [opts] remember=false for tabs that vanish (deleted, replaced) */
export async function closeTab(path, { force = false, remember = true } = {}) {
  const index = tabs.findIndex((t) => t.path === path);
  if (index < 0) return true;
  if (!force && editor.isDirty(path)) {
    const choice = await choose({
      title: 'Perubahan belum disimpan',
      message: `Simpan perubahan pada "${tabs[index].title}" sebelum menutup?`,
      buttons: [
        { label: 'Batal', value: 'cancel' },
        { label: "Jangan Simpan", value: 'discard', variant: 'btn--danger' },
        { label: 'Simpan', value: 'save', primary: true },
      ],
    });
    if (choice === null || choice === 'cancel') return false;
    if (choice === 'save' && !(await saveTab(path))) return false;
  }
  const current = tabs.findIndex((t) => t.path === path);
  if (current < 0) return true;
  path = tabs[current].path;
  tabs.splice(current, 1);
  if (remember) closed = pushClosed(closed, path, current);
  if (getActivePath() === path) {
    const neighbour = tabs[Math.min(current, tabs.length - 1)];
    setActive(neighbour ? neighbour.path : null);
  }
  editor.closeDocument(path);
  touched.delete(path);
  scheduleBackup();
  render();
  return true;
}

export const closeActive = () => getActivePath() && closeTab(getActivePath());

/** Cycle tabs: +1 next, -1 previous. */
export function cycle(dir) {
  if (tabs.length < 2) return;
  const i = tabs.findIndex((t) => t.path === getActivePath());
  setActive(tabs[(i + dir + tabs.length) % tabs.length].path);
  focusEditor();
}

/** Ask once for all dirty tabs (app exit). @returns {Promise<boolean>} true = ok to quit */
export async function confirmDiscardAll() {
  const dirty = tabs.filter((t) => editor.isDirty(t.path));
  if (!dirty.length) return true;
  const choice = await choose({
    title: 'Keluar dari LazyEditor?',
    message: `${dirty.length} file memiliki perubahan yang belum disimpan.`,
    buttons: [
      { label: 'Batal', value: 'cancel' },
      { label: 'Jangan Simpan', value: 'discard', variant: 'btn--danger' },
      { label: 'Simpan Semua', value: 'save', primary: true },
    ],
  });
  if (choice === 'discard') {
    discardBackups();
    return true;
  }
  if (choice !== 'save') return false;
  for (const tab of dirty) if (!(await saveTab(tab.path))) return false;
  return true;
}

/** Close every tab after one confirmation (switching workspace). @returns {Promise<boolean>} */
export async function closeAll() {
  if (!(await confirmDiscardAll())) return false;
  for (const tab of [...tabs]) await closeTab(tab.path, { force: true });
  suppressBackup = false; // tabs are gone: backups resume for whatever is opened next
  scheduleBackup();
  return true;
}

/** Close tabs one by one; each dirty tab asks, and Cancel stops the rest. @returns {Promise<boolean>} */
async function closeMany(paths) {
  for (const path of paths) if (!(await closeTab(path))) return false;
  return true;
}

/** Close every tab except `keep` (default: the active one). */
export const closeOthers = (keep = getActivePath()) => closeMany(othersOf(tabs.map((t) => t.path), keep));

/** Close every tab to the right of `path`. */
export const closeRight = (path) => closeMany(rightOf(tabs.map((t) => t.path), path));

export const canReopen = () => closed.length > 0;

/** Reopen the most recently closed file that still opens; unreadable ones are dropped. */
export async function reopenClosed() {
  while (closed.length) {
    const { path, index } = closed[0];
    closed = dropClosed(closed, path);
    if (editor.hasDocument(path)) continue;
    if (await openFile(path, undefined, { quiet: true })) {
      // openFile may canonicalize symlink paths via ipc.readFile: look up the opened tab path first.
      const opened = getActivePath() ?? path;
      const at = tabs.findIndex((t) => t.path === opened);
      const to = clampIndex(index, tabs.length - 1);
      if (at >= 0 && at !== to) {
        tabs.splice(0, tabs.length, ...moveIndex(tabs, at, to));
        render();
        document.dispatchEvent(new CustomEvent('lazy:tabs:reordered'));
      }
      return true;
    }
  }
  showToast('Tidak ada tab yang bisa dibuka lagi.', { type: 'warn' });
  return false;
}

async function copyPath(path) {
  try {
    await navigator.clipboard.writeText(path);
    showToast('Path disalin.');
  } catch {
    showToast('Path tidak bisa disalin.', { type: 'warn' }); // clipboard permission denied: reported to the user here
  }
}

function openTabMenu(x, y, path) {
  const paths = tabs.map((t) => t.path);
  openContextMenu(x, y, [
    ['Tutup', () => closeTab(path)],
    ['Tutup yang lain', () => closeOthers(path), undefined, paths.length < 2],
    ['Tutup di kanan', () => closeRight(path), undefined, !rightOf(paths, path).length],
    ['Tutup semua', () => closeMany(paths)],
    null,
    ...(isUntitled(path) ? [] : [['Salin path', () => copyPath(path)]]),
    ['Buka lagi tab yang ditutup', reopenClosed, undefined, !canReopen()],
  ]);
}

// ---------- Drag to reorder (pointer events; transform only) ----------

const DRAG_PX = 6;
const ARM_MS = 300; // touch: press this long before a horizontal move drags instead of scrolling
const LONG_PRESS_MS = 500; // touch: context menu
const SWALLOW_CLICK_MS = 500;
const SUPPRESS_CONTEXT_MS = 800;
let gesture = null;
/** Timestamp until which the next click on the tab strip is swallowed (drag, Esc, or long-press). */
let swallowClickUntil = 0;
/** Timestamp until which a duplicate browser contextmenu right after touch long-press is ignored. */
let suppressContextUntil = 0;

function clearDragVisuals(g) {
  if (!g.els) return;
  for (const el of g.els) el.style.transform = '';
  g.el.classList.remove('is-dragging');
  list.classList.remove('is-reordering');
}

function endGesture() {
  if (!gesture) return;
  const g = gesture;
  gesture = null;
  clearTimeout(g.armTimer);
  clearTimeout(g.pressTimer);
  if (g.dragging) clearDragVisuals(g);
}

function startDrag() {
  const els = [...list.querySelectorAll('.tab')];
  gesture.els = els;
  gesture.from = els.indexOf(gesture.el);
  gesture.to = gesture.from;
  gesture.rects = els.map((el) => ({ left: el.offsetLeft, width: el.offsetWidth }));
  gesture.scroll0 = list.scrollLeft;
  gesture.dragging = true;
  gesture.el.classList.add('is-dragging');
  list.classList.add('is-reordering');
  clearTimeout(gesture.pressTimer);
}

function moveDrag(e) {
  const g = gesture;
  const box = list.getBoundingClientRect();
  if (e.clientX < box.left + 24) list.scrollLeft -= 12;
  else if (e.clientX > box.right - 24) list.scrollLeft += 12;
  const dx = e.clientX - g.x0 + (list.scrollLeft - g.scroll0);
  g.el.style.transform = `translate3d(${dx}px, 0, 0)`;
  const w = g.rects[g.from].width;
  g.to = dropIndex(g.rects, g.from, g.rects[g.from].left + w / 2 + dx);
  g.els.forEach((el, i) => {
    if (i === g.from) return;
    const shift = g.from < g.to && i > g.from && i <= g.to ? -w : g.from > g.to && i >= g.to && i < g.from ? w : 0;
    el.style.transform = shift ? `translate3d(${shift}px, 0, 0)` : '';
  });
}

/** Esc during a drag: snap back, no reorder. The release that follows still must not click the tab. */
function onDragKey(e) {
  if (e.key !== 'Escape' || !gesture?.dragging) return;
  e.preventDefault();
  finishDrag(false, true);
}

function finishDrag(commit, held = false) {
  const g = gesture;
  swallowClickUntil = performance.now() + SWALLOW_CLICK_MS;
  clearDragVisuals(g);
  if (held) {
    // Button is still held after Esc: keep the gesture until pointerup/pointercancel re-arms the guard.
    g.dragging = false;
    g.swallowOnRelease = true;
    return;
  }
  if (!commit || g.to === g.from) return;
  const order = moveIndex(tabs, g.from, g.to);
  tabs.splice(0, tabs.length, ...order);
  render();
  setActive(g.el.dataset.path);
  document.dispatchEvent(new CustomEvent('lazy:tabs:reordered'));
}

function onPointerDown(e) {
  const el = e.target.closest('.tab');
  if (!el || e.target.closest('[data-close]') || (e.pointerType === 'mouse' && e.button !== 0)) return;
  endGesture();
  const touch = e.pointerType !== 'mouse';
  gesture = { el, id: e.pointerId, x0: e.clientX, y0: e.clientY, touch, armed: !touch, dragging: false, swallowOnRelease: false };
  if (touch) {
    gesture.armTimer = setTimeout(() => gesture && (gesture.armed = true), ARM_MS);
    gesture.pressTimer = setTimeout(() => {
      const g = gesture;
      if (!g || g.dragging || g.swallowOnRelease) return;
      swallowClickUntil = performance.now() + SWALLOW_CLICK_MS;
      suppressContextUntil = performance.now() + SUPPRESS_CONTEXT_MS;
      clearTimeout(g.armTimer);
      g.pressTimer = 0;
      g.swallowOnRelease = true;
      openTabMenu(g.x0, g.y0, g.el.dataset.path);
    }, LONG_PRESS_MS);
  }
}

function onPointerMove(e) {
  const g = gesture;
  if (!g || e.pointerId !== g.id || g.swallowOnRelease) return;
  if (g.dragging) {
    moveDrag(e);
    return;
  }
  const dx = Math.abs(e.clientX - g.x0);
  const far = dx > DRAG_PX || Math.abs(e.clientY - g.y0) > DRAG_PX;
  if (!far) return;
  if (!g.armed) {
    endGesture(); // moved before the press delay: the strip scrolls instead
    return;
  }
  if (dx <= DRAG_PX) return;
  startDrag();
  moveDrag(e);
}

function onPointerEnd(e) {
  const g = gesture;
  if (!g || e.pointerId !== g.id) return;
  if (g.dragging) finishDrag(e.type === 'pointerup');
  else if (g.swallowOnRelease) swallowClickUntil = performance.now() + SWALLOW_CLICK_MS;
  endGesture();
}

/** Keep tabs in sync after a rename in the file tree (file or whole folder). */
export function handleRename(oldPath, newPath) {
  for (const tab of tabs) {
    if (tab.path === oldPath || tab.path.startsWith(oldPath + '/') || tab.path.startsWith(oldPath + '\\')) {
      const next = newPath + tab.path.slice(oldPath.length);
      editor.renameDocument(tab.path, next);
      if (getActivePath() === tab.path) store.set('activePath', next);
      Object.assign(tab, { path: next, title: baseName(next) });
    }
  }
  render();
}

/** Close tabs whose file was deleted (no save prompt: the file is gone). */
export function handleDelete(path) {
  const gone = tabs.filter((t) => t.path === path || t.path.startsWith(path + '/') || t.path.startsWith(path + '\\'));
  for (const tab of gone) closeTab(tab.path, { force: true, remember: false });
}

export function initTabs() {
  list = document.getElementById('tab-list');
  indicator = document.getElementById('tab-indicator');
  stage = document.getElementById('editor-host');
  editor.initEditor(stage, {
    onDirty: (path, dirty) => {
      scheduleBackup();
      list.querySelector(`.tab[data-path="${CSS.escape(path)}"]`)?.classList.toggle('is-dirty', dirty);
      document.dispatchEvent(new CustomEvent('lazy:tab:dirty', { detail: { path, dirty } }));
    },
    onChange: (path) => {
      touched.set(path, Date.now());
      scheduleBackup();
      if (editor.isDirty(path)) scheduleAutoSave(path);
      document.dispatchEvent(new CustomEvent('lazy:doc:changed', { detail: { path } }));
    },
    onCursor: (info) => document.dispatchEvent(new CustomEvent('lazy:editor:cursor', { detail: info })),
  });
  // One delegated listener for every tab (no per-tab handlers).
  list.addEventListener('click', (e) => {
    if (performance.now() < swallowClickUntil) {
      swallowClickUntil = 0;
      return;
    }
    const tabEl = e.target.closest('.tab');
    if (!tabEl) return;
    if (e.target.closest('[data-close]')) closeTab(tabEl.dataset.path);
    else {
      setActive(tabEl.dataset.path);
      focusEditor();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!gesture || e.pointerId !== gesture.id) swallowClickUntil = 0; // a new press starts clean
  }, true);
  list.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerEnd);
  window.addEventListener('pointercancel', onPointerEnd);
  document.addEventListener('keydown', onDragKey, true);
  // After the touch press delay a horizontal move drags the tab; before it the strip scrolls normally.
  list.addEventListener('touchmove', (e) => gesture?.armed && gesture.touch && e.cancelable && e.preventDefault(), { passive: false });
  list.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (performance.now() < suppressContextUntil) {
      suppressContextUntil = 0;
      return;
    }
    const tabEl = e.target.closest('.tab');
    if (tabEl && !gesture?.dragging && !gesture?.swallowOnRelease) openTabMenu(e.clientX, e.clientY, tabEl.dataset.path);
  });
  list.addEventListener('auxclick', (e) => {
    const tabEl = e.target.closest('.tab');
    if (tabEl && e.button === 1) closeTab(tabEl.dataset.path);
  });
  window.addEventListener('resize', () => requestAnimationFrame(updateIndicator), { passive: true });
  window.addEventListener('blur', () => {
    endGesture();
    flushAutoSave();
  });
  // Android may kill the app right after it is backgrounded: write now, don't wait for the debounce.
  const onHide = () => {
    flushAutoSave();
    writeBackupNow();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') onHide();
  });
  window.addEventListener('pagehide', onHide);
  render();
}
