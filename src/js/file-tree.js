// Lazy file explorer: a folder's children are read only when it is expanded.
import { ipc } from './ipc.js';
import * as store from './store.js';
import * as tabs from './tabs.js';
import { confirmDialog, promptDialog } from './dialog.js';
import { showError, showToast } from './toast.js';
import { ICONS } from '../assets/icons.js';
import { fileIconSvg } from '../assets/file-icons.js';

const STAGGER_LIMIT = 25;
let treeEl;
/** Expanded folder paths (survive refresh). */
const expanded = new Set();
let selectedPath = null;
let menuEl = null;

const parentOf = (path) => path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')));
const rowFor = (path) => treeEl.querySelector(`.file-tree__row[data-path="${CSS.escape(path)}"]`);

/** @param {import('./ipc.js').FileEntry[]} entries */
/** Shown instead of nothing in an empty folder (a new project starts empty). */
function emptyRow(dirPath, depth) {
  const row = document.createElement('div');
  row.className = 'file-tree__empty';
  row.style.setProperty('--depth', String(depth));
  const text = document.createElement('span');
  text.textContent = depth ? 'Folder kosong' : 'Folder ini masih kosong.';
  row.append(text);
  for (const [label, isDir] of [['File baru', false], ['Folder baru', true]]) {
    const b = document.createElement('button');
    b.className = 'link-btn file-tree__empty-action';
    b.textContent = label;
    b.dataset.emptyNew = isDir ? 'dir' : 'file';
    b.dataset.dir = dirPath;
    row.append(b);
  }
  return row;
}

function buildRows(entries, depth, dirPath = null) {
  const frag = document.createDocumentFragment();
  if (!entries.length && dirPath) {
    frag.append(emptyRow(dirPath, depth));
    return frag;
  }
  const animate = entries.length <= STAGGER_LIMIT;
  const active = store.get('activePath');
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'file-tree__row';
    row.setAttribute('role', 'treeitem');
    row.dataset.path = entry.path;
    row.dataset.dir = entry.isDir ? '1' : '';
    row.style.setProperty('--depth', String(depth));
    row.title = entry.path;
    if (animate) row.classList.add('file-tree__row--entering');
    if (entry.path === selectedPath) row.classList.add('is-selected');
    if (entry.path === active) row.classList.add('is-active');

    const chevron = document.createElement('span');
    chevron.className = 'file-tree__chevron';
    if (entry.isDir) chevron.innerHTML = ICONS.chevron;
    const icon = document.createElement('span');
    icon.className = 'file-tree__icon';
    icon.innerHTML = fileIconSvg(entry.name, { isDir: entry.isDir }); // static SVG chosen by extension
    const name = document.createElement('span');
    name.className = 'file-tree__name';
    name.textContent = entry.name;
    row.append(chevron, icon, name);
    frag.append(row);

    if (entry.isDir) {
      const children = document.createElement('div');
      children.className = 'file-tree__children';
      children.dataset.for = entry.path;
      frag.append(children);
    }
  }
  return frag;
}

function childrenBox(dirPath) {
  return treeEl.querySelector(`.file-tree__children[data-for="${CSS.escape(dirPath)}"]`);
}

async function expand(row) {
  const path = row.dataset.path;
  const box = childrenBox(path);
  if (!box) return;
  let entries;
  try {
    entries = await ipc.listDir(path);
  } catch (err) {
    showError(err);
    return;
  }
  const depth = Number(row.style.getPropertyValue('--depth')) + 1;
  box.replaceChildren(buildRows(entries, depth, path));
  row.classList.add('is-open');
  setFolderIcon(row, true);
  expanded.add(path);
  // Re-open nested folders that were open before a refresh.
  await Promise.all([...box.querySelectorAll(':scope > .file-tree__row[data-dir="1"]')]
    .filter((r) => expanded.has(r.dataset.path))
    .map((r) => expand(r)));
}

function collapse(row) {
  childrenBox(row.dataset.path)?.replaceChildren();
  row.classList.remove('is-open');
  setFolderIcon(row, false);
  expanded.delete(row.dataset.path);
}

function setFolderIcon(row, open) {
  const icon = row.querySelector('.file-tree__icon');
  if (icon) icon.innerHTML = fileIconSvg('', { isDir: true, open });
}

/** Collapse every folder (explorer header button). */
export function collapseAll() {
  for (const row of treeEl.querySelectorAll('.file-tree__row.is-open')) collapse(row);
}

const visibleRows = () => [...treeEl.querySelectorAll('.file-tree__row')];

function select(row) {
  treeEl.querySelector('.file-tree__row.is-selected')?.classList.remove('is-selected');
  row?.classList.add('is-selected');
  selectedPath = row?.dataset.path ?? null;
}

/** Re-read the root (and every expanded folder) after external changes. */
export async function refresh() {
  const ws = store.get('workspace');
  if (!ws) return;
  let entries;
  try {
    entries = await ipc.listDir(ws.rootPath);
  } catch (err) {
    showError(err);
    return;
  }
  renderRoot(entries);
  // Root changed (new package.json, Cargo.toml…): let the Run button re-detect the project.
  document.dispatchEvent(new CustomEvent('lazy:tree:refreshed'));
}

function renderRoot(entries) {
  treeEl.replaceChildren(buildRows(entries, 0, store.get('workspace')?.rootPath ?? null));
  return Promise.all([...treeEl.querySelectorAll(':scope > .file-tree__row[data-dir="1"]')]
    .filter((r) => expanded.has(r.dataset.path))
    .map((r) => expand(r)));
}

/** Reload one folder's children (root if it is the workspace). */
async function reloadDir(dirPath) {
  const ws = store.get('workspace');
  if (!ws || dirPath === ws.rootPath) return refresh();
  const row = rowFor(dirPath);
  if (row) await expand(row);
  else await refresh();
}

/** Folder new entries go into: the selected folder, a selected file's folder, or root. */
function targetDir() {
  const ws = store.get('workspace');
  if (!ws) return null;
  const row = selectedPath && rowFor(selectedPath);
  if (!row) return ws.rootPath;
  return row.dataset.dir ? row.dataset.path : parentOf(row.dataset.path);
}

export async function createEntry(isDir, dir = targetDir()) {
  if (!dir) {
    // No folder open: a new file becomes an untitled buffer (saved via dialog).
    if (!isDir) tabs.newUntitled();
    else showToast('Buka folder terlebih dahulu.', { type: 'warn' });
    return;
  }
  const name = await promptDialog({
    title: isDir ? 'Folder Baru' : 'File Baru',
    label: isDir ? 'Nama folder:' : 'Nama file (contoh: main.py, Main.java):',
    confirmLabel: 'Buat',
  });
  if (!name) return;
  try {
    const entry = await ipc.createEntry(dir, name, isDir);
    expanded.add(dir);
    await reloadDir(dir);
    select(rowFor(entry.path));
    if (!isDir) await tabs.openFile(entry.path);
  } catch (err) {
    showError(err);
  }
}

async function renameEntry(path) {
  const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
  const dot = name.lastIndexOf('.');
  const newName = await promptDialog({
    title: 'Ganti Nama',
    label: `Nama baru untuk "${name}":`,
    value: name,
    confirmLabel: 'Ganti',
    selectUntil: dot > 0 ? dot : name.length,
  });
  if (!newName || newName === name) return;
  try {
    const entry = await ipc.renameEntry(path, newName);
    if (expanded.delete(path)) expanded.add(entry.path);
    tabs.handleRename(path, entry.path);
    await reloadDir(parentOf(path));
    select(rowFor(entry.path));
  } catch (err) {
    showError(err);
  }
}

async function deleteEntry(path, isDir) {
  const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
  const ok = await confirmDialog({
    title: 'Hapus',
    message: isDir ? `Hapus folder "${name}" beserta seluruh isinya? Tindakan ini tidak dapat dibatalkan.` : `Hapus file "${name}"? Tindakan ini tidak dapat dibatalkan.`,
    confirmLabel: 'Hapus',
    danger: true,
  });
  if (!ok) return;
  try {
    await ipc.deleteEntry(path);
    expanded.delete(path);
    tabs.handleDelete(path);
    if (selectedPath === path) selectedPath = null;
    await reloadDir(parentOf(path));
  } catch (err) {
    showError(err);
  }
}

function closeMenu() {
  menuEl?.remove();
  menuEl = null;
}

function openMenu(x, y, row) {
  closeMenu();
  const isDir = Boolean(row?.dataset.dir);
  const path = row?.dataset.path;
  const items = [
    ['Buat File', () => createEntry(false, row ? (isDir ? path : parentOf(path)) : targetDir())],
    ['Buat Folder', () => createEntry(true, row ? (isDir ? path : parentOf(path)) : targetDir())],
  ];
  if (row) {
    items.push(null, ['Ganti Nama', () => renameEntry(path)], ['Hapus', () => deleteEntry(path, isDir), 'danger']);
  }
  menuEl = document.createElement('div');
  menuEl.className = 'context-menu';
  menuEl.setAttribute('role', 'menu');
  for (const item of items) {
    if (!item) {
      const s = document.createElement('div');
      s.className = 'context-menu__sep';
      menuEl.append(s);
      continue;
    }
    const [label, run, kind] = item;
    const b = document.createElement('button');
    b.className = `context-menu__item${kind === 'danger' ? ' context-menu__item--danger' : ''}`;
    b.textContent = label;
    b.addEventListener('click', () => {
      closeMenu();
      run();
    });
    menuEl.append(b);
  }
  document.body.append(menuEl);
  const { width, height } = menuEl.getBoundingClientRect();
  const left = Math.min(x, window.innerWidth - width - 4);
  const top = Math.max(4, Math.min(y, window.innerHeight - height - 4));
  menuEl.style.transform = `translate3d(${left}px, ${top}px, 0)`;
}

/** File > Close Folder: back to the empty explorer. */
export function clearWorkspace() {
  expanded.clear();
  selectedPath = null;
  treeEl.replaceChildren();
  document.getElementById('tree-empty').classList.remove('is-hidden');
}

/** Called when a workspace is opened. */
export function showWorkspace(entries) {
  expanded.clear();
  selectedPath = null;
  document.getElementById('tree-empty').classList.add('is-hidden');
  renderRoot(entries);
}

export function initFileTree() {
  treeEl = document.getElementById('file-tree');
  // Single delegated listener set for every row (no per-row handlers).
  treeEl.addEventListener('click', (e) => {
    const make = e.target.closest('[data-empty-new]');
    if (make) {
      createEntry(make.dataset.emptyNew === 'dir', make.dataset.dir);
      return;
    }
    const row = e.target.closest('.file-tree__row');
    if (!row) return;
    select(row);
    if (row.dataset.dir) {
      if (row.classList.contains('is-open')) collapse(row);
      else expand(row);
    } else {
      tabs.openFile(row.dataset.path);
    }
  });
  treeEl.addEventListener('contextmenu', (e) => {
    if (!store.get('workspace')) return;
    e.preventDefault();
    const row = e.target.closest('.file-tree__row');
    if (row) select(row);
    openMenu(e.clientX, e.clientY, row);
  });
  treeEl.addEventListener('keydown', (e) => {
    const row = selectedPath && rowFor(selectedPath);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const rows = visibleRows();
      const i = row ? rows.indexOf(row) : -1;
      const next = rows[Math.min(rows.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) {
        select(next);
        next.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (!row) return;
    if (e.key === 'ArrowRight' && row.dataset.dir && !row.classList.contains('is-open')) expand(row);
    else if (e.key === 'ArrowLeft' && row.classList.contains('is-open')) collapse(row);
    else if (e.key === 'Enter') row.click();
    else if (e.key === 'F2') renameEntry(row.dataset.path);
    else if (e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey)) deleteEntry(row.dataset.path, Boolean(row.dataset.dir));
  });
  document.addEventListener('pointerdown', (e) => {
    if (menuEl && !menuEl.contains(e.target)) closeMenu();
  });
  window.addEventListener('blur', closeMenu);
  store.subscribe('activePath', (path) => {
    treeEl.querySelector('.file-tree__row.is-active')?.classList.remove('is-active');
    if (path) rowFor(path)?.classList.add('is-active');
  });
  // Save-as into the workspace should show up in the tree.
  document.addEventListener('lazy:fs:changed', () => refresh());
}
