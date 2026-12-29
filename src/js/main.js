// Entrypoint: paint the static shell instantly, then hydrate settings/session
// after the first frame so cold start never waits on Rust or the disk.
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { listen } from '@tauri-apps/api/event';
import { ipc } from './ipc.js';
import * as store from './store.js';
import * as tabs from './tabs.js';
import * as editor from './editor.js';
import * as tree from './file-tree.js';
import * as terminal from './terminal.js';
import * as search from './search-panel.js';
import * as runner from './runner-ui.js';
import { initRuntimeUi, openRuntimeManager } from './runtime-ui.js';
import { openSettings, applyDocumentSettings, updateSettings, setTheme, THEMES } from './settings-ui.js';
import { registerCommands, openCommandPalette } from './command-palette.js';
import { openPicker } from './search-panel.js';
import { promptDialog, choose } from './dialog.js';
import { remapProjectPath } from './remap.js';
import { toggleDrawer, attachGhostResize } from './motion.js';
import { showError, showToast } from './toast.js';
import { hydrateIcons, ICONS } from '../assets/icons.js';
import { fileIconSvg } from '../assets/file-icons.js';
import { initMobile, IS_ANDROID, isPhoneLayout } from './mobile.js';
import { openAppMenu } from './menu.js';
import { APP_VERSION, openAbout, checkForUpdates, startUpdate, setBeforeRestart } from './about.js';
import { initProblems, clearRunProblems } from './problems.js';
import * as output from './output.js';
import * as runConsole from './run-console.js';

const IS_MAC = navigator.userAgent.includes('Mac');
const MOD = IS_MAC ? '⌘' : 'Ctrl+';
const SIDEBAR_MIN = 180;
const SIDEBAR_MAX = 420;
const $ = (id) => document.getElementById(id);

const layout = { sidebarOpen: true, sidebarWidth: 248, terminalHeight: 240 };
let sidebarView = 'explorer';

// ---------- Workspace ----------

async function openFolder(path, { restoring = false } = {}) {
  // Android's folder picker yields content:// URIs, so phones pick from the app's own Projects folder.
  if (!path && IS_ANDROID) return openProjectPicker();
  if (!path) {
    try {
      path = await openDialog({ directory: true, multiple: false, title: 'Pilih folder proyek' });
    } catch (err) {
      showError(err);
      return false;
    }
    if (!path) return false;
  }
  // Tabs from the previous folder would fall outside the new path guard scope.
  if (!restoring && store.get('workspace') && !(await tabs.closeAll())) return false;
  try {
    const ws = await ipc.setWorkspace(path);
    store.set('workspace', { rootPath: ws.rootPath, name: ws.name });
    tree.showWorkspace(ws.entries);
    $('workspace-name').textContent = ws.name;
    $('command-center-label').textContent = `Cari file di ${ws.name}`;
    pushRecent('folders', ws.rootPath);
    output.log('Workspace', `Membuka ${ws.rootPath}`);
    updateBreadcrumb();
    scheduleSessionSave();
    return true;
  } catch (err) {
    if (!restoring) showError(err);
    return false;
  }
}

/** Android "Open Folder": existing projects + "New project…"; never creates sample files. */
async function openProjectPicker() {
  let projects;
  let storage;
  try {
    // storageStatus first: with storage access it moves old private projects into LazyEditor/.
    storage = await ipc.storageStatus();
    projects = await ipc.projectsList();
  } catch (err) {
    showError(err);
    return false;
  }
  const current = store.get('workspace')?.rootPath;
  const where = storage.shared ? 'Penyimpanan internal › LazyEditor' : 'Tersimpan di dalam app';
  const items = [
    ...(storage.canRequest ? [{ kind: 'grant', name: '', path: '' }] : []),
    { kind: 'new', name: '', path: '' },
    ...projects.map((p) => ({ kind: 'project', ...p })),
  ];
  return new Promise((resolve) => {
    openPicker({
      placeholder: projects.length ? `Pilih proyek · ${where}` : `Belum ada proyek · ${where}`,
      items: () => items,
      label: (i) => (i.kind === 'grant' ? 'Tampilkan di File Manager' : i.kind === 'new' ? 'Proyek baru' : i.name),
      title: (i) => (i.kind === 'grant' ? 'Tampilkan proyek di File Manager…' : i.kind === 'new' ? 'Proyek baru…' : i.name),
      hint: (i) => {
        if (i.kind === 'grant') return 'Izinkan akses penyimpanan';
        if (i.kind === 'new') return storage.shared ? 'Folder baru di LazyEditor' : 'Folder kosong';
        return i.path === current ? 'Sedang dibuka' : '';
      },
      icon: (i) => (i.kind === 'project' ? ICONS.folder : i.kind === 'new' ? ICONS.folderPlus : ICONS.files),
      onPick: async (i) => {
        if (i.kind === 'grant') resolve(await requestStorage());
        else resolve(i.kind === 'new' ? await createProject() : await openFolder(i.path));
      },
      onCancel: () => resolve(false),
    });
  });
}

/** Opens Android's "All files access" screen; back in the app, the picker reopens. */
async function requestStorage() {
  try {
    const s = await ipc.storageRequest();
    if (!s.canRequest) return openProjectPicker();
  } catch (err) {
    showError(err);
    return false;
  }
  showToast('Aktifkan "Izinkan akses untuk mengelola semua file", lalu kembali ke LazyEditor.', { duration: 8000 });
  const onReturn = () => {
    if (document.visibilityState !== 'visible') return;
    document.removeEventListener('visibilitychange', onReturn);
    openProjectPicker();
  };
  document.addEventListener('visibilitychange', onReturn);
  return false;
}

async function createProject() {
  const name = await promptDialog({ title: 'Proyek baru', label: 'Nama proyek', value: 'proyek-baru', confirmLabel: 'Buat' });
  if (!name) return false;
  let path;
  try {
    path = (await ipc.projectCreate(name)).path;
  } catch (err) {
    showError(err);
    return false;
  }
  const opened = await openFolder(path);
  // A new project is empty: show it (with its "File baru / Folder baru" hint) right away.
  if (opened && isPhoneLayout()) showSidebarView('explorer');
  return opened;
}

/** Ready-made workspace with hello.py / Hello.java / hello.js for first-time users. */
async function openSample() {
  let path;
  try {
    path = (await ipc.sampleWorkspace()).path;
  } catch (err) {
    showError(err);
    return false;
  }
  const opened = await openFolder(path);
  const sep = path.includes('\\') ? '\\' : '/';
  if (opened && !store.get('activePath')) await tabs.openFile(`${path}${sep}hello.py`, undefined, { quiet: true });
  return opened;
}

async function openSingleFile() {
  let path;
  try {
    path = await openDialog({ directory: false, multiple: false, title: 'Buka file' });
    if (!path) return;
    path = (await ipc.registerSingleFile(path)).path;
  } catch (err) {
    showError(err);
    return;
  }
  if (await tabs.openFile(path)) pushRecent('files', path);
}

// ---------- Recent, close folder, windows ----------

const recent = { folders: [], files: [] };
const RECENT_LIMIT = 15;

function pushRecent(kind, path) {
  recent[kind] = [path, ...recent[kind].filter((p) => p !== path)].slice(0, RECENT_LIMIT);
  scheduleSessionSave();
  if (kind === 'folders') renderWelcomeRecent();
}

/** Welcome screen: the last few folders/projects, one tap to reopen. */
function renderWelcomeRecent() {
  const list = $('welcome-recent-list');
  const frag = document.createDocumentFragment();
  for (const path of recent.folders.slice(0, 5)) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.className = 'link-btn welcome__recent-item';
    b.title = path;
    b.dataset.recentPath = path;
    const icon = document.createElement('span');
    icon.innerHTML = ICONS.folder; // static SVG
    const name = document.createElement('span');
    name.className = 'welcome__recent-name';
    name.textContent = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
    const where = document.createElement('span');
    where.className = 'welcome__recent-path';
    where.textContent = IS_ANDROID ? 'Proyek' : path;
    b.append(icon, name, where);
    li.append(b);
    frag.append(li);
  }
  list.replaceChildren(frag);
  $('welcome-recent').classList.toggle('is-hidden', !recent.folders.length);
}

/** File > Open Recent: folders first, then files; missing entries are dropped on use. */
function openRecent() {
  const items = [
    ...recent.folders.map((path) => ({ kind: 'folders', path })),
    ...recent.files.map((path) => ({ kind: 'files', path })),
  ];
  if (!items.length) {
    showToast('Belum ada folder atau file yang baru dibuka.', { type: 'warn' });
    return;
  }
  openPicker({
    placeholder: 'Buka yang terakhir dipakai',
    items: () => [...items, { kind: 'clear', path: '' }],
    label: (i) => (i.kind === 'clear' ? 'Hapus daftar terakhir dibuka' : i.path),
    title: (i) => (i.kind === 'clear' ? 'Hapus daftar terakhir dibuka' : i.path.split(/[\\/]/).pop()),
    hint: (i) => (i.kind === 'clear' ? '' : i.path),
    icon: (i) => (i.kind === 'clear' ? ICONS.clear : fileIconSvg(i.path.split(/[\\/]/).pop(), { isDir: i.kind === 'folders' })),
    onPick: async (i) => {
      if (i.kind === 'clear') {
        recent.folders = [];
        recent.files = [];
        scheduleSessionSave();
        return;
      }
      let ok = false;
      if (i.kind === 'folders') ok = await openFolder(i.path);
      else {
        try {
          ok = await tabs.openFile((await ipc.registerSingleFile(i.path)).path);
        } catch (err) {
          showError(err);
        }
      }
      if (!ok) {
        recent[i.kind] = recent[i.kind].filter((p) => p !== i.path);
        scheduleSessionSave();
      }
    },
  });
}

/** File > Close Folder: close its tabs (asking about unsaved work) and drop the workspace. */
async function closeFolder() {
  if (!store.get('workspace')) return;
  if (!(await tabs.closeAll())) return;
  try {
    await ipc.closeWorkspace();
  } catch (err) {
    showError(err);
    return;
  }
  store.set('workspace', null);
  tree.clearWorkspace();
  $('workspace-name').textContent = IS_ANDROID ? 'Tidak ada proyek' : 'Tidak ada folder';
  $('command-center-label').textContent = 'Cari file';
  updateBreadcrumb();
  scheduleSessionSave();
}

async function newWindow(folder = null) {
  try {
    await ipc.openNewWindow(folder);
  } catch (err) {
    showError(err);
  }
}

const duplicateWorkspace = () => {
  const ws = store.get('workspace');
  if (ws) newWindow(ws.rootPath);
  else showToast('Buka folder dulu untuk diduplikasi ke jendela baru.', { type: 'warn' });
};

/** File > Close Window: same unsaved-changes check as quitting. */
async function closeWindow() {
  if (await prepareQuit()) await getCurrentWindow().destroy();
}

function toggleAutoSave() {
  const on = !store.get('settings').autoSave;
  updateSettings({ autoSave: on });
  showToast(on ? 'Auto Save aktif: perubahan disimpan otomatis.' : 'Auto Save nonaktif: simpan dengan Ctrl/Cmd+S.', { type: 'ok' });
}

function showAppMenu() {
  const s = store.get('settings');
  const sh = IS_MAC ? '⇧⌘' : 'Ctrl+Shift+';
  const alt = IS_MAC ? '⌥⌘' : 'Ctrl+Alt+';
  const desktop = !IS_ANDROID;
  const hasWs = Boolean(store.get('workspace'));
  const hasTab = Boolean(store.get('activePath'));
  const update = store.get('update');
  /** @type {any[]} */
  const items = [
    update && { id: 'open-update', label: `Update ${update.latest} tersedia: download` },
    update && 'sep',
    { id: 'new-untitled', label: 'File Teks Baru', keys: `${MOD}N` },
    { id: 'new-file', label: 'File Baru di Folder…', keys: `${alt}N`, disabled: !hasWs },
    desktop && { id: 'new-window', label: 'Jendela Baru', keys: `${sh}N` },
    'sep',
    desktop && { id: 'open-file', label: 'Buka File…', keys: `${sh}O` },
    { id: 'open-folder', label: IS_ANDROID ? 'Buka Proyek…' : 'Buka Folder…', keys: `${MOD}O` },
    { id: 'open-recent', label: 'Buka Terakhir…', keys: 'Ctrl+R' },
    { id: 'open-sample', label: 'Buka Proyek Contoh' },
    desktop && 'sep',
    desktop && { id: 'duplicate-workspace', label: 'Duplikat Workspace', disabled: !hasWs },
    'sep',
    { id: 'save', label: 'Simpan', keys: `${MOD}S`, disabled: !hasTab },
    { id: 'save-as', label: 'Simpan Sebagai…', keys: `${sh}S`, disabled: !hasTab },
    { id: 'save-all', label: 'Simpan Semua', keys: `${alt}S`, disabled: !tabs.getDirtyCount() },
    'sep',
    { id: 'auto-save', label: 'Auto Save', checked: Boolean(s.autoSave) },
    'sep',
    { id: 'revert-file', label: 'Kembalikan File', disabled: !hasTab },
    { id: 'close-tab', label: 'Tutup Editor', keys: `${MOD}W`, disabled: !hasTab },
    { id: 'reopen-tab', label: 'Buka Lagi Tab yang Ditutup', keys: `${sh}T`, disabled: !tabs.canReopen() },
    { id: 'close-folder', label: 'Tutup Folder', disabled: !hasWs },
    desktop && { id: 'close-window', label: 'Tutup Jendela', keys: `${sh}W` },
    'sep',
    { id: 'command-palette', label: 'Semua Perintah…', keys: `${sh}P` },
    { id: 'settings', label: 'Pengaturan', keys: `${MOD},` },
    'sep',
    { id: 'check-update', label: 'Periksa Pembaruan…' },
    { id: 'about', label: `Tentang LazyEditor (v${APP_VERSION})` },
  ].filter(Boolean);
  openAppMenu($('app-menu-btn'), items, runMenuAction);
}

/** One id space for the in-app menu, the native macOS menu and the palette. */
function runMenuAction(id) {
  const fn = menuActions[id] ?? actions[id];
  if (fn) fn();
  else console.warn('[menu] unknown action', id);
}

// ---------- Layout: sidebar ----------

function applySidebarLayout(open) {
  $('app').classList.toggle('sidebar-collapsed', !open);
}

function setSidebar(open) {
  if (open === layout.sidebarOpen) return;
  layout.sidebarOpen = open;
  toggleDrawer($('sidebar'), open, {
    applyLayout: applySidebarLayout,
    onDone: () => {
      document.dispatchEvent(new CustomEvent('lazy:layout:sidebar'));
      scheduleSessionSave();
    },
  });
}

const toggleSidebar = () => setSidebar(!layout.sidebarOpen);

function setSidebarWidth(width) {
  layout.sidebarWidth = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, width));
  document.documentElement.style.setProperty('--sidebar-w', `${layout.sidebarWidth}px`);
}

function showSidebarView(view) {
  if (!layout.sidebarOpen) setSidebar(true);
  sidebarView = view;
  for (const b of document.querySelectorAll('[data-sidebar-view]')) b.classList.toggle('is-active', b.dataset.sidebarView === view);
  for (const v of document.querySelectorAll('.sidebar__view')) v.classList.toggle('is-active', v.dataset.view === view);
  if (view === 'search') search.focusSearch();
}

/** Activity bar: clicking the view that is already showing hides the sidebar (like VS Code). */
function onActivityClick(view) {
  if (layout.sidebarOpen && sidebarView === view) setSidebar(false);
  else showSidebarView(view);
}

// ---------- Status bar, breadcrumb, welcome ----------

function relativePath(path, ws) {
  if (path.startsWith('untitled:')) return path.slice('untitled:'.length);
  if (ws && path.startsWith(ws.rootPath)) return path.slice(ws.rootPath.length + 1);
  return path.split(/[\\/]/).pop();
}

function updateBreadcrumb() {
  const crumb = $('breadcrumb');
  const ws = store.get('workspace');
  const path = store.get('activePath');
  const frag = document.createDocumentFragment();
  if (path) {
    const parts = relativePath(path, ws).split(/[\\/]/);
    parts.forEach((part, i) => {
      if (i) {
        const sep = document.createElement('span');
        sep.className = 'breadcrumb__sep';
        sep.innerHTML = ICONS.chevron; // static SVG
        frag.append(sep);
      }
      const el = document.createElement('span');
      el.className = 'breadcrumb__part';
      if (i === parts.length - 1) {
        const icon = document.createElement('span');
        icon.className = 'tab__icon';
        icon.innerHTML = fileIconSvg(part); // static SVG chosen by extension
        el.append(icon);
      }
      el.append(part);
      frag.append(el);
    });
  }
  crumb.replaceChildren(frag);
  const name = path ? relativePath(path, ws).split(/[\\/]/).pop() : '';
  const dirty = path && editor.isDirty(path) ? '● ' : '';
  const title = [name && `${dirty}${name}`, ws?.name].filter(Boolean).join(' — ');
  $('window-title').textContent = title || 'LazyEditor';
  document.title = title ? `${title} — LazyEditor` : 'LazyEditor';
}

const RUNTIME_BY_EXT = { py: 'python', pyw: 'python', java: 'java', js: 'node', mjs: 'node', cjs: 'node' };
const runtimeFor = (path) => RUNTIME_BY_EXT[/\.([a-z]+)$/i.exec(path ?? '')?.[1]?.toLowerCase()] ?? null;

function updateRuntimeIndicators() {
  const installed = store.get('installedRuntimes');
  const id = runtimeFor(store.get('activePath'));
  const dot = $('runtime-dot');
  const ready = Boolean(id && installed.includes(id));
  dot.classList.toggle('is-ok', ready);
  dot.parentElement.title = ready ? `Runtime Manager (${id} portable terpasang)` : 'Runtime Manager';
}

function renderWelcomeKeys() {
  const keys = [
    [`${MOD}P`, 'Cari file'],
    [`${IS_MAC ? '⇧⌘' : 'Ctrl+Shift+'}P`, 'Semua perintah'],
    [`${MOD}O`, 'Buka folder'],
    ['F5', 'Jalankan file'],
    [`${MOD}J`, 'Terminal'],
  ];
  const frag = document.createDocumentFragment();
  for (const [k, label] of keys) {
    const dt = document.createElement('dt');
    const kbd = document.createElement('kbd');
    kbd.textContent = k;
    dt.append(kbd);
    const dd = document.createElement('dd');
    dd.textContent = label;
    frag.append(dt, dd);
  }
  $('welcome-keys').replaceChildren(frag);
}

function clearCursorStatus() {
  for (const id of ['status-cursor', 'status-indent', 'status-eol', 'status-encoding', 'status-language']) $(id).textContent = '';
}

// ---------- Zoom, theme picker, drag & drop ----------

function zoomEditor(delta) {
  const s = store.get('settings');
  const size = delta === 0 ? 14 : Math.min(28, Math.max(10, s.editorFontSize + delta));
  if (size !== s.editorFontSize) updateSettings({ editorFontSize: size });
}

function openThemePicker() {
  const original = store.get('settings').theme;
  openPicker({
    placeholder: 'Pilih tema (panah atas/bawah untuk pratinjau)',
    items: () => [...THEMES].sort((a, b) => (a.id === original ? -1 : b.id === original ? 1 : 0)),
    label: (t) => t.label,
    hint: (t) => (t.id === original ? 'aktif' : ''),
    onActive: (t) => setTheme(t.id, { animate: false }),
    onPick: (t) => updateSettings({ theme: t.id }),
    onCancel: () => setTheme(original, { animate: false }),
  });
}

const slashes = (p) => p.replace(/\\/g, '/').replace(/\/$/, '');

function inWorkspace(path) {
  const root = store.get('workspace')?.rootPath;
  return Boolean(root) && (slashes(path) === slashes(root) || slashes(path).startsWith(`${slashes(root)}/`));
}

/**
 * Dropped item outside the workspace: ask first, like VS Code's "trust this folder".
 * Yes → the folder becomes the workspace (full read/write/run access to it).
 */
async function openDropped(paths) {
  for (const raw of paths) {
    let entry;
    try {
      entry = await ipc.registerSingleFile(raw);
    } catch (err) {
      showError(err);
      continue;
    }
    if (inWorkspace(entry.path)) {
      if (!entry.isDir) await tabs.openFile(entry.path);
      continue;
    }
    const folder = entry.isDir ? entry.path : entry.path.replace(/[\\/][^\\/]*$/, '');
    const name = folder.split(/[\\/]/).filter(Boolean).pop() ?? folder;
    const answer = await choose({
      title: 'Beri akses ke folder ini?',
      message: entry.isDir
        ? `"${name}" ada di luar workspace. Kalau diizinkan, LazyEditor bisa membaca, mengubah, dan menjalankan file di dalamnya. Izinkan hanya untuk folder yang kamu percaya.`
        : `File ini ada di luar workspace. Izinkan seluruh folder "${name}" supaya file lain di sana (import, simpan, jalankan) juga bisa diakses, atau buka file ini saja.`,
      buttons: [
        { label: 'Batal', value: 'cancel' },
        ...(entry.isDir ? [] : [{ label: 'Hanya file ini', value: 'file' }]),
        { label: 'Izinkan folder', value: 'folder', primary: true },
      ],
    });
    if (answer === 'file') {
      await tabs.openFile(entry.path);
    } else if (answer === 'folder') {
      if (await openFolder(folder) && !entry.isDir) await tabs.openFile(entry.path);
      return; // one workspace at a time
    }
  }
}

function initDragDrop() {
  const overlay = $('drop-overlay');
  getCurrentWebview()
    .onDragDropEvent(({ payload }) => {
      overlay.classList.toggle('is-active', payload.type === 'enter' || payload.type === 'over');
      if (payload.type === 'drop' && payload.paths?.length) openDropped(payload.paths);
    })
    .catch((err) => console.error('[dnd] listener failed', err)); // drop simply stays disabled
}

// ---------- Session ----------

let sessionTimer = 0;
let hydrated = false;

function collectSession() {
  const active = store.get('activePath');
  return {
    lastWorkspace: store.get('workspace')?.rootPath ?? null,
    openTabs: tabs.getOpenPaths(),
    activeTab: active && !active.startsWith('untitled:') ? active : null,
    sidebarOpen: layout.sidebarOpen,
    sidebarWidth: layout.sidebarWidth,
    terminalOpen: terminal.isTerminalOpen(),
    terminalHeight: layout.terminalHeight,
    recentFolders: recent.folders,
    recentFiles: recent.files,
  };
}

async function saveSessionNow() {
  clearTimeout(sessionTimer);
  if (!hydrated) return; // never overwrite the stored session with the empty boot state
  try {
    await ipc.sessionSave(collectSession());
  } catch (err) {
    console.error('[session] save failed', err);
  }
}

function scheduleSessionSave() {
  clearTimeout(sessionTimer);
  sessionTimer = setTimeout(saveSessionNow, 600);
}

/** With storage access, old private projects were moved: point the saved paths at the new place. */
async function remapOldProjects(session) {
  try {
    const storage = await ipc.storageStatus(); // also performs the move
    if (!storage.shared) return session;
    const map = (p) => (typeof p === 'string' ? remapProjectPath(p, storage.root) : p);
    return {
      ...session,
      lastWorkspace: map(session.lastWorkspace),
      activeTab: map(session.activeTab),
      openTabs: (session.openTabs ?? []).map(map),
      recentFolders: (session.recentFolders ?? []).map(map),
      recentFiles: (session.recentFiles ?? []).map(map),
    };
  } catch (err) {
    showError(err);
    return session;
  }
}

async function hydrate() {
  try {
    store.set('settings', await ipc.settingsGet());
  } catch (err) {
    showError(err);
  }
  let session = null;
  try {
    session = await ipc.sessionGet();
  } catch (err) {
    showError(err);
  }
  // New Window / Duplicate Workspace start a second process with a startup mode.
  let startup = null;
  try {
    startup = await ipc.startupFolder();
  } catch (err) {
    console.error('[startup] mode unavailable', err); // normal launch then
  }
  if (session && IS_ANDROID) session = await remapOldProjects(session);
  if (session) {
    recent.folders = session.recentFolders ?? [];
    recent.files = session.recentFiles ?? [];
    renderWelcomeRecent();
  }
  if (startup !== null && startup !== undefined) {
    if (startup) await openFolder(startup, { restoring: true });
  } else if (session) {
    setSidebarWidth(session.sidebarWidth);
    layout.terminalHeight = Math.max(120, session.terminalHeight);
    document.documentElement.style.setProperty('--terminal-h', `${layout.terminalHeight}px`);
    if (!session.sidebarOpen && layout.sidebarOpen) {
      layout.sidebarOpen = false;
      $('sidebar').classList.add('is-closed');
      applySidebarLayout(false);
    }
    if (session.lastWorkspace && (await openFolder(session.lastWorkspace, { restoring: true }))) {
      for (const path of session.openTabs) await tabs.openFile(path, undefined, { quiet: true });
      if (session.activeTab) await tabs.openFile(session.activeTab, undefined, { quiet: true });
    } else if (session.lastWorkspace) {
      const name = session.lastWorkspace.split(/[\\/]/).filter(Boolean).pop();
      showToast(`Proyek terakhir "${name}" tidak bisa dibuka (dipindah atau dihapus). Pilih lewat Buka Proyek.`, { type: 'warn' });
    }
    if (session.terminalOpen) terminal.openTerminal();
  }
  try {
    // Only a normal launch owns the hot-exit backup; New Window / Duplicate Workspace share its localStorage.
    if (startup === null || startup === undefined) await tabs.restoreBackups(); // hot exit: unsaved untitled buffers and edits come back
  } catch (err) {
    showError(err);
  }
  hydrated = true;
  initRuntimeUi().catch(showError);
  // Quiet startup check: a toast only when a newer release exists.
  setTimeout(() => checkForUpdates({ quiet: true }), 8000);
}

// ---------- Quit / close ----------

let quitting = false;

/** @returns {Promise<boolean>} true when it is safe to close the window */
async function prepareQuit() {
  if (quitting) return false;
  quitting = true;
  try {
    if (!(await tabs.confirmDiscardAll())) return false;
    await saveSessionNow();
    return true;
  } finally {
    quitting = false;
  }
}

// ---------- Actions & shortcuts ----------

const actions = {
  'toggle-sidebar': toggleSidebar,
  'open-runtimes': () => openRuntimeManager(),
  'open-folder': () => openFolder(),
  'open-file': openSingleFile,
  'open-sample': () => openSample(),
  'app-menu': showAppMenu,
  about: openAbout,
  'check-update': () => checkForUpdates(),
  'open-update': () => {
    const update = store.get('update');
    if (update) startUpdate(update);
  },
  'toggle-autosave': () => toggleAutoSave(),
  'show-problems': () => terminal.showPanelView('problems'),
  'clear-output': () => output.clearOutput(),
  'clear-run': () => runConsole.clear(),
  'clear-problems': () => clearRunProblems(),
  'close-panel': () => terminal.closePanel(),
  'quick-open': () => search.openQuickOpen(),
  'new-untitled': () => tabs.newUntitled(),
  'new-file': () => tree.createEntry(false),
  'new-folder': () => tree.createEntry(true),
  'refresh-tree': () => tree.refresh(),
  'collapse-tree': () => tree.collapseAll(),
  'goto-line': () => editor.promptGotoLine(),
  'new-terminal': () => terminal.newTerminal(),
  stop: () => runner.stop(),
  'clear-terminal': () => terminal.clearTerminal(),
  'toggle-terminal': () => terminal.toggleTerminal(),
  'open-settings': openSettings,
};

/** Actions reachable from the File/View/Run menus (native and in-app). */
const menuActions = {
  'new-untitled': () => tabs.newUntitled(),
  'new-file': () => tree.createEntry(false),
  'new-window': () => newWindow(),
  'open-folder': () => openFolder(),
  'open-recent': openRecent,
  'duplicate-workspace': duplicateWorkspace,
  save: () => tabs.saveActive(),
  'save-as': () => tabs.saveAsActive(),
  'save-all': () => tabs.saveAll(),
  'auto-save': toggleAutoSave,
  'revert-file': () => tabs.revertActive(),
  'close-tab': () => tabs.closeActive(),
  'reopen-tab': () => tabs.reopenClosed(),
  'close-folder': closeFolder,
  'close-window': closeWindow,
  settings: openSettings,
  'command-palette': () => openCommandPalette(),
  'quick-open': () => search.openQuickOpen(),
  explorer: () => showSidebarView('explorer'),
  search: () => showSidebarView('search'),
  problems: () => terminal.showPanelView('problems'),
  output: () => terminal.showPanelView('output'),
  theme: () => openThemePicker(),
  run: () => runner.run(),
  stop: () => runner.stop(),
};

const isMod = (e) => (IS_MAC ? e.metaKey : e.ctrlKey);

function onKeydown(e) {
  if (e.key === 'F5') {
    e.preventDefault();
    if (e.shiftKey) runner.stop();
    else runner.run();
    return;
  }
  // Ctrl+R = Open Recent on every platform (VS Code); not a WebView reload.
  if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'r') {
    e.preventDefault();
    openRecent();
    return;
  }
  if (e.ctrlKey && e.key === 'Tab') {
    e.preventDefault();
    tabs.cycle(e.shiftKey ? -1 : 1);
    return;
  }
  // Ctrl+G outside the editor (inside it CodeMirror's own keymap handles it).
  if (e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'g' && !e.target.closest?.('.cm-editor')) {
    e.preventDefault();
    editor.promptGotoLine();
    return;
  }
  if (!isMod(e)) return;
  const key = e.key.toLowerCase();
  // e.code: Alt/Option changes e.key on macOS (⌥S = ß).
  if (e.altKey) {
    const altCombos = { KeyN: menuActions['new-file'], KeyS: menuActions['save-all'] };
    if (altCombos[e.code] && !e.shiftKey) {
      e.preventDefault();
      altCombos[e.code]();
    }
    return;
  }
  if (e.shiftKey) {
    const shiftCombos = {
      s: menuActions['save-as'],
      t: menuActions['reopen-tab'],
      n: menuActions['new-window'],
      o: openSingleFile,
      w: menuActions['close-window'],
      m: menuActions.problems,
      u: menuActions.output,
    };
    if (shiftCombos[key] && !(IS_ANDROID && ['n', 'o', 'w'].includes(key))) {
      e.preventDefault();
      e.stopPropagation();
      shiftCombos[key]();
      return;
    }
  }
  if (e.shiftKey && key === 'e') {
    e.preventDefault();
    showSidebarView('explorer');
    return;
  }
  if (key === '=' || key === '+' || key === '-' || key === '0') {
    e.preventDefault();
    zoomEditor(key === '0' ? 0 : key === '-' ? -1 : 1);
    return;
  }
  const handlers = {
    s: () => tabs.saveActive(),
    o: () => openFolder(),
    n: () => tabs.newUntitled(),
    w: () => tabs.closeActive(),
    b: toggleSidebar,
    j: () => terminal.toggleTerminal(),
    p: () => (e.shiftKey ? openCommandPalette() : search.openQuickOpen()),
    enter: () => runner.run(),
    ',': openSettings,
  };
  if (e.shiftKey && key === 'f') {
    e.preventDefault();
    showSidebarView('search');
    return;
  }
  const handler = handlers[key];
  if (!handler || (e.shiftKey && key !== 'p')) return;
  e.preventDefault();
  e.stopPropagation();
  handler();
}

function registerPaletteCommands() {
  const sh = IS_MAC ? '⇧⌘' : 'Ctrl+Shift+';
  registerCommands([
    { id: 'run', title: 'Run: Jalankan file aktif', keys: 'F5', run: () => runner.run() },
    { id: 'stop', title: 'Run: Stop', keys: 'Shift+F5', run: () => runner.stop() },
    { id: 'run-choose', title: 'Run: Pilih Apa yang Dijalankan…', run: () => runner.openRunMenu() },
    { id: 'open-folder', title: 'File: Buka Folder…', keys: `${MOD}O`, run: () => openFolder() },
    { id: 'open-file', title: 'File: Buka File…', run: openSingleFile },
    { id: 'open-sample', title: 'File: Buka Proyek Contoh', run: () => openSample() },
    { id: 'new-untitled', title: 'File: File Teks Baru', keys: `${MOD}N`, run: () => tabs.newUntitled() },
    { id: 'new-window', title: 'File: Jendela Baru', keys: `${sh}N`, run: () => newWindow() },
    { id: 'open-recent', title: 'File: Buka Terakhir…', keys: 'Ctrl+R', run: openRecent },
    { id: 'duplicate-workspace', title: 'File: Duplikat Workspace', run: duplicateWorkspace },
    { id: 'save-as', title: 'File: Simpan Sebagai…', keys: `${sh}S`, run: () => tabs.saveAsActive() },
    { id: 'save-all', title: 'File: Simpan Semua', keys: `${IS_MAC ? '⌥⌘' : 'Ctrl+Alt+'}S`, run: () => tabs.saveAll() },
    { id: 'auto-save', title: 'File: Toggle Auto Save', run: toggleAutoSave },
    { id: 'revert-file', title: 'File: Kembalikan File', run: () => tabs.revertActive() },
    { id: 'close-folder', title: 'File: Tutup Folder', run: closeFolder },
    { id: 'close-window', title: 'File: Tutup Jendela', keys: `${sh}W`, run: closeWindow },
    { id: 'problems', title: 'View: Problems', keys: `${sh}M`, run: () => terminal.showPanelView('problems') },
    { id: 'output', title: 'View: Output', keys: `${sh}U`, run: () => terminal.showPanelView('output') },
    { id: 'new-file', title: 'File: File Baru di Explorer', run: () => tree.createEntry(false) },
    { id: 'new-folder', title: 'File: Folder Baru', run: () => tree.createEntry(true) },
    { id: 'save', title: 'File: Simpan', keys: `${MOD}S`, run: () => tabs.saveActive() },
    { id: 'close-tab', title: 'File: Tutup Tab', keys: `${MOD}W`, run: () => tabs.closeActive() },
    { id: 'reopen-tab', title: 'Tab: Buka lagi tab yang ditutup', keys: `${sh}T`, run: () => tabs.reopenClosed() },
    { id: 'close-others', title: 'File: Tutup Tab Lain', run: () => tabs.closeOthers() },
    { id: 'close-right', title: 'File: Tutup Tab di Kanan', run: () => tabs.closeRight(tabs.getActivePath()) },
    { id: 'close-all', title: 'File: Tutup Semua Tab', run: () => tabs.closeAll() },
    { id: 'quick-open', title: 'Go: Cari File', keys: `${MOD}P`, run: () => search.openQuickOpen() },
    { id: 'goto-line', title: 'Go: Pergi ke Baris', keys: 'Ctrl+G', run: () => editor.promptGotoLine() },
    { id: 'next-tab', title: 'Go: Tab Berikutnya', keys: 'Ctrl+Tab', run: () => tabs.cycle(1) },
    { id: 'prev-tab', title: 'Go: Tab Sebelumnya', keys: 'Ctrl+Shift+Tab', run: () => tabs.cycle(-1) },
    { id: 'search', title: 'Search: Cari di Workspace', keys: `${sh}F`, run: () => showSidebarView('search') },
    { id: 'explorer', title: 'View: Explorer', keys: `${sh}E`, run: () => showSidebarView('explorer') },
    { id: 'collapse', title: 'Explorer: Tutup Semua Folder', run: () => tree.collapseAll() },
    { id: 'zoom-in', title: 'View: Perbesar Font Editor', keys: `${MOD}=`, run: () => zoomEditor(1) },
    { id: 'zoom-out', title: 'View: Perkecil Font Editor', keys: `${MOD}-`, run: () => zoomEditor(-1) },
    { id: 'zoom-reset', title: 'View: Reset Ukuran Font', keys: `${MOD}0`, run: () => zoomEditor(0) },
    { id: 'sidebar', title: 'View: Toggle Sidebar', keys: `${MOD}B`, run: toggleSidebar },
    { id: 'terminal', title: 'View: Toggle Terminal', keys: `${MOD}J`, run: () => terminal.toggleTerminal() },
    { id: 'new-terminal', title: 'Terminal: Terminal Baru', run: () => terminal.newTerminal() },
    { id: 'clear-terminal', title: 'Terminal: Clear', run: () => terminal.clearTerminal() },
    { id: 'runtimes', title: 'Runtime: Buka Runtime Manager', run: () => openRuntimeManager() },
    { id: 'settings', title: 'Preferences: Pengaturan', keys: `${MOD},`, run: openSettings },
    { id: 'theme', title: 'Preferences: Pilih Tema', run: openThemePicker },
    { id: 'about', title: `Help: Tentang LazyEditor (v${APP_VERSION})`, run: openAbout },
    { id: 'check-update', title: 'Help: Periksa Pembaruan', run: () => checkForUpdates() },
    { id: 'wrap', title: 'Preferences: Toggle Word Wrap', run: () => updateSettings({ wordWrap: !store.get('settings').wordWrap }) },
    { id: 'refresh', title: 'Explorer: Refresh', run: () => tree.refresh() },
  ]);
}

function init() {
  hydrateIcons();
  $('command-center-kbd').textContent = `${MOD}P`;
  $('welcome-version').textContent = `v${APP_VERSION}`;
  if (IS_ANDROID) {
    $('welcome-open-label').textContent = 'Buka proyek…';
    $('tree-empty-text').textContent = 'Belum ada proyek yang dibuka.';
    $('workspace-name').textContent = 'Tidak ada proyek';
    $('tree-empty-open').textContent = 'Buka proyek';
    $('welcome-tagline').textContent = 'Tulis Python, Java & JavaScript, tekan Run, langsung di HP.';
  }
  $('welcome-recent-list').addEventListener('click', (e) => {
    const item = e.target.closest('[data-recent-path]');
    if (item) openFolder(item.dataset.recentPath);
  });
  $('status-version').textContent = `v${APP_VERSION}`;
  store.subscribe('workspace', (ws) => $('app').classList.toggle('has-workspace', Boolean(ws)));
  store.subscribe('update', (info) => {
    const label = info ? `v${APP_VERSION} → ${info.latest}` : `v${APP_VERSION}`;
    for (const id of ['status-version', 'welcome-version']) {
      $(id).textContent = label;
      $(id).classList.toggle('has-update', Boolean(info));
    }
    $('app-menu-btn').classList.toggle('has-update', Boolean(info));
  });
  renderWelcomeKeys();
  tabs.initTabs();
  tree.initFileTree();
  search.initSearchPanel();
  terminal.initTerminal();
  runner.initRunner();
  registerPaletteCommands();
  updateRuntimeIndicators();

  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (target && actions[target.dataset.action]) actions[target.dataset.action]();
    const viewBtn = e.target.closest('[data-sidebar-view]');
    if (viewBtn) onActivityClick(viewBtn.dataset.sidebarView);
  });
  window.addEventListener('keydown', onKeydown, true);

  attachGhostResize($('sidebar-splitter'), {
    axis: 'x',
    min: () => SIDEBAR_MIN,
    max: () => SIDEBAR_MAX,
    toSize: (x) => x - $('sidebar').getBoundingClientRect().left,
    onCommit: (w) => {
      setSidebarWidth(w);
      document.dispatchEvent(new CustomEvent('lazy:layout:sidebar'));
      scheduleSessionSave();
    },
  });

  let lastAutoSave = null;
  store.subscribe('settings', (s) => {
    $('status-autosave').textContent = s.autoSave ? 'Auto Save' : '';
    if (s.autoSave !== lastAutoSave) {
      lastAutoSave = s.autoSave;
      ipc.menuSetAutoSave(Boolean(s.autoSave)).catch((err) => console.error('[menu] sync', err)); // cosmetic only
    }
    applyDocumentSettings(s);
    // Phones are too narrow for horizontal scrolling: always wrap there.
    editor.applyEditorSettings({ ...s, wordWrap: s.wordWrap || isPhoneLayout() });
  });
  store.subscribe('activePath', (path) => {
    updateBreadcrumb();
    updateRuntimeIndicators();
    if (!path) clearCursorStatus();
    scheduleSessionSave();
  });
  store.subscribe('installedRuntimes', updateRuntimeIndicators);
  document.addEventListener('lazy:tab:dirty', updateBreadcrumb);
  document.addEventListener('lazy:terminal:toggle', scheduleSessionSave);
  document.addEventListener('lazy:tabs:reordered', scheduleSessionSave);
  document.addEventListener('lazy:layout:changed', () => {
    layout.terminalHeight = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--terminal-h'), 10) || 230;
    scheduleSessionSave();
  });
  document.addEventListener('lazy:editor:cursor', (e) => {
    const info = e.detail;
    $('status-cursor').textContent = `Ln ${info.line}, Col ${info.col}${info.selected ? ` (${info.selected} dipilih)` : ''}`;
    $('status-language').textContent = info.language;
    $('status-indent').textContent = info.indent;
    $('status-eol').textContent = info.lineEnding.toUpperCase();
    $('status-encoding').textContent = 'UTF-8';
  });

  const win = getCurrentWindow();
  win.onCloseRequested(async (event) => {
    if (!(await prepareQuit())) event.preventDefault();
  });
  // macOS app menu "Quit" (Cmd+Q) goes through the same unsaved-changes check.
  listen('lazy://quit-requested', async () => {
    if (await prepareQuit()) await win.destroy();
  });

  initDragDrop();
  setBeforeRestart(prepareQuit);
  output.initOutput();
  initProblems();
  // Native macOS menu items arrive here with the same ids as the in-app menu.
  listen('lazy://menu', (e) => runMenuAction(String(e.payload))).catch((err) => console.error('[menu]', err));
  initMobile({ closeSidebar: () => setSidebar(false) });
  // Symbol-bar Save key (mobile.js cannot import tabs.js without a cycle).
  document.addEventListener('lazy:save', () => runMenuAction('save'));
  // Phones: the sidebar is an overlay drawer, so start with the editor visible.
  if (isPhoneLayout()) {
    layout.sidebarOpen = false;
    $('sidebar').classList.add('is-closed');
    applySidebarLayout(false);
  }

  // Deferred hydration keeps the first paint free of IPC and disk work.
  requestAnimationFrame(() => setTimeout(hydrate, 0));
}

/** Opened in a plain browser (e.g. the Vite URL): no Tauri bridge, so explain instead of crashing. */
function showBrowserNotice() {
  const box = document.createElement('div');
  box.className = 'browser-notice';
  const h = document.createElement('h1');
  h.textContent = 'LazyEditor perlu dijalankan sebagai aplikasi';
  const p = document.createElement('p');
  p.textContent = 'Halaman ini dibuka di browser biasa, jadi akses file, terminal, dan runtime tidak tersedia. Jalankan dari terminal:';
  const code = document.createElement('code');
  code.textContent = 'npm run tauri dev';
  box.append(h, p, code);
  document.getElementById('app').replaceChildren(box);
}

document.documentElement.classList.toggle('is-mac', IS_MAC);
if (window.__TAURI_INTERNALS__) init();
else showBrowserNotice();
