// Integrated terminal: xterm.js is only loaded when the panel is first opened.
import { ipc } from './ipc.js';
import * as store from './store.js';
import { toggleDrawer, attachGhostResize } from './motion.js';
import { showError } from './toast.js';
import { ICONS } from '../assets/icons.js';

/** Must match runner.rs DONE_OSC: printed by the shell after a Run finishes. */
const DONE_OSC = 7770;
const IS_MAC = navigator.userAgent.includes('Mac');
const UA = navigator.userAgent;
const SHELL_NAME = /Android/i.test(UA) ? 'sh' : IS_MAC ? 'zsh' : /Windows/i.test(UA) ? 'pwsh' : 'bash';


/**
 * @typedef {{id: string, term: any, fit: any, el: HTMLElement, alive: boolean, spawned: boolean, pending: string, raf: number,
 *            cols: number, rows: number}} Session
 */
/** @type {Map<string, Session>} */
const sessions = new Map();
let activeId = null;
let counter = 0;
let panelOpen = false;
/** Which panel tab is showing: 'problems' | 'output' | 'terminal'. */
let panelView = 'terminal';
/** @type {Set<(data: string) => void>} raw PTY output listeners (Run → Problems parser) */
const outputListeners = new Set();
/** @type {Promise<{Terminal: any, FitAddon: any}> | null} */
let xtermLoading = null;
let panel;
let splitter;
let host;
let tabsEl;
const runFinishedHandlers = new Set();

function loadXterm() {
  xtermLoading ??= Promise.all([
    import('@xterm/xterm'),
    import('@xterm/addon-fit'),
    import('@xterm/xterm/css/xterm.css'),
  ]).then(([x, f]) => ({ Terminal: x.Terminal, FitAddon: f.FitAddon }));
  return xtermLoading;
}

function xtermTheme() {
  const css = getComputedStyle(document.documentElement);
  const v = (name) => css.getPropertyValue(name).trim();
  // ANSI colours come from the active theme's syntax palette, so all 7 themes match.
  const ansi = {
    black: v('--border-strong'),
    red: v('--syn-tag'),
    green: v('--syn-string'),
    yellow: v('--status-warn'),
    blue: v('--syn-function'),
    magenta: v('--syn-keyword'),
    cyan: v('--syn-type'),
    white: v('--text-secondary'),
  };
  return {
    background: v('--bg-terminal'),
    foreground: v('--text-primary'),
    cursor: v('--accent'),
    cursorAccent: v('--bg-terminal'),
    selectionBackground: v('--selection'),
    ...ansi,
    brightBlack: v('--text-muted'),
    brightRed: ansi.red,
    brightGreen: ansi.green,
    brightYellow: ansi.yellow,
    brightBlue: ansi.blue,
    brightMagenta: ansi.magenta,
    brightCyan: ansi.cyan,
    brightWhite: v('--text-primary'),
  };
}

/** RAF write queue: at most one term.write per frame, however chatty the PTY is. */
function enqueue(s, data) {
  s.pending += data;
  if (s.raf) return;
  s.raf = requestAnimationFrame(() => {
    s.raf = 0;
    const chunk = s.pending;
    s.pending = '';
    if (chunk) s.term.write(chunk);
  });
}

function renderTabs() {
  const frag = document.createDocumentFragment();
  let n = 0;
  for (const s of sessions.values()) {
    const tab = document.createElement('div');
    tab.className = 'terminal-tab';
    tab.dataset.id = s.id;
    tab.classList.toggle('is-active', s.id === activeId);
    tab.classList.toggle('is-dead', !s.alive);
    const label = document.createElement('span');
    label.textContent = `${SHELL_NAME} ${++n}`;
    const close = document.createElement('button');
    close.className = 'terminal-tab__close';
    close.dataset.kill = '1';
    close.setAttribute('aria-label', 'Tutup terminal');
    close.innerHTML = ICONS.x;
    tab.append(label, close);
    frag.append(tab);
  }
  tabsEl.replaceChildren(frag);
}

/** Fit the active terminal to its box and tell the PTY only if the grid changed. */
function fitActive() {
  const s = activeId && sessions.get(activeId);
  // A hidden terminal (Problems/Output tab showing) measures 0×0: never fit then.
  if (!s || !panelOpen || panelView !== 'terminal') return;
  try {
    s.fit.fit();
  } catch (err) {
    console.error('[terminal] fit failed', err);
    return;
  }
  if (s.alive && s.spawned && (s.term.cols !== s.cols || s.term.rows !== s.rows)) {
    s.cols = s.term.cols;
    s.rows = s.term.rows;
    ipc.ptyResize(s.id, s.cols, s.rows).catch(showError);
  }
}

function activate(id) {
  activeId = id;
  for (const s of sessions.values()) s.el.classList.toggle('is-hidden', s.id !== id);
  renderTabs();
  const s = sessions.get(id);
  if (s) {
    fitActive();
    s.term.focus();
  }
}

function handleOutput(s, msg) {
  if (msg.data) {
    enqueue(s, msg.data);
    for (const fn of outputListeners) fn(msg.data);
  }
  if (msg.eof) {
    s.alive = false;
    enqueue(s, `\r\n\x1b[2m[proses selesai${msg.exitCode == null ? '' : ` • exit ${msg.exitCode}`}]\x1b[0m\r\n`);
    renderTabs();
    for (const fn of runFinishedHandlers) fn(null);
  }
}

async function createSession() {
  const { Terminal, FitAddon } = await loadXterm();
  const settings = store.get('settings');
  const id = `term-${++counter}`;
  const el = document.createElement('div');
  el.className = 'terminal-session';
  host.append(el);
  const term = new Terminal({
    scrollback: 2000,
    fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim(),
    fontSize: settings.terminalFontSize,
    cursorBlink: settings.terminalCursorBlink ?? true,
    allowProposedApi: false,
    macOptionIsMeta: true,
    theme: xtermTheme(),
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(el);
  /** @type {Session} */
  const s = { id, term, fit, el, alive: true, spawned: false, pending: '', raf: 0, cols: 0, rows: 0 };
  sessions.set(id, s);
  activate(id);

  term.parser.registerOscHandler(DONE_OSC, (data) => {
    const code = Number.parseInt(data, 10);
    for (const fn of runFinishedHandlers) fn(Number.isNaN(code) ? null : code);
    return true; // swallow: never rendered
  });
  term.onData((data) => {
    if (s.alive && s.spawned) ipc.ptyWrite(id, data).catch(showError);
  });
  if (!IS_MAC) {
    // Windows/Linux: Ctrl+C copies when text is selected, Ctrl+V pastes (otherwise ^C interrupts).
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown' || !e.ctrlKey || e.altKey) return true;
      const key = e.key.toLowerCase();
      if (key === 'c' && term.hasSelection()) {
        navigator.clipboard.writeText(term.getSelection()).catch(showError);
        term.clearSelection();
        return false;
      }
      return !(key === 'v'); // let the browser fire a paste event xterm handles
    });
  }

  s.cols = term.cols;
  s.rows = term.rows;
  try {
    await ipc.ptySpawn(id, store.get('workspace')?.rootPath ?? null, s.cols, s.rows, (msg) => handleOutput(s, msg));
  } catch (err) {
    s.alive = false;
    renderTabs();
    showError(err);
    return null;
  }
  // The panel may have been fitted while the spawn was in flight (slow devices):
  // the PTY only exists now, so send the final size once.
  s.spawned = true;
  if (term.cols !== s.cols || term.rows !== s.rows) {
    s.cols = term.cols;
    s.rows = term.rows;
    ipc.ptyResize(id, s.cols, s.rows).catch(showError);
  }
  return id;
}

function setPanelOpen(open) {
  if (open === panelOpen) return Promise.resolve();
  panelOpen = open;
  document.dispatchEvent(new CustomEvent('lazy:terminal:toggle', { detail: { open } }));
  return new Promise((resolve) => {
    toggleDrawer(panel, open, {
      applyLayout: (o) => {
        panel.classList.toggle('is-hidden', !o);
        splitter.classList.toggle('is-hidden', !o);
      },
      onDone: () => {
        if (open && panelView === 'terminal') {
          fitActive();
          sessions.get(activeId)?.term.focus();
        }
        resolve();
      },
    });
  });
}

export const isTerminalOpen = () => panelOpen;

function setPanelView(view) {
  panelView = view;
  panel.dataset.view = view;
  for (const tab of panel.querySelectorAll('[data-panel-view]')) tab.classList.toggle('is-active', tab.dataset.panelView === view);
  document.dispatchEvent(new CustomEvent('lazy:panel:view', { detail: { view } }));
}

export const getPanelView = () => panelView;

/** Open the bottom panel on a tab; the terminal tab spawns a shell on first use. */
export async function showPanelView(view) {
  setPanelView(view);
  const opening = setPanelOpen(true);
  if (view === 'terminal') {
    if (!sessions.size) await createSession();
    await opening;
    fitActive();
    sessions.get(activeId)?.term.focus();
  } else {
    await opening;
    document.getElementById(`${view}-view`)?.focus({ preventScroll: true });
  }
}

export const closePanel = () => setPanelOpen(false);

export const openTerminal = () => showPanelView('terminal');

export async function toggleTerminal() {
  if (panelOpen && panelView === 'terminal') await setPanelOpen(false);
  else await showPanelView('terminal');
}

export async function newTerminal() {
  setPanelView('terminal');
  await setPanelOpen(true);
  await createSession();
}

/** @param {(data: string) => void} fn raw output of every session */
export function onOutput(fn) {
  outputListeners.add(fn);
  return () => outputListeners.delete(fn);
}

/** Active live session id (opening the panel / spawning a shell if needed); null if spawning failed. */
export async function ensureSession() {
  setPanelView('terminal');
  const opening = setPanelOpen(true);
  let s = activeId && sessions.get(activeId);
  let id = s?.alive ? s.id : null;
  if (!id) {
    s = [...sessions.values()].find((x) => x.alive);
    if (s) {
      activate(s.id);
      id = s.id;
    } else {
      id = await createSession();
    }
  }
  await opening;
  return id;
}

/** Ctrl+C to the active program. */
export function interrupt() {
  const s = activeId && sessions.get(activeId);
  if (s?.alive) ipc.ptyWrite(s.id, '\x03').catch(showError);
}

export function clearTerminal() {
  const s = activeId && sessions.get(activeId);
  s?.term.clear();
}

async function killSession(id) {
  const s = sessions.get(id);
  if (!s) return;
  if (s.alive) {
    try {
      await ipc.ptyKill(id);
    } catch (err) {
      if (err.code !== 'NOT_FOUND') showError(err);
    }
  }
  if (s.raf) cancelAnimationFrame(s.raf);
  s.term.dispose();
  s.el.remove();
  sessions.delete(id);
  const next = [...sessions.keys()].pop();
  if (next) activate(next);
  else {
    activeId = null;
    renderTabs();
    setPanelOpen(false);
  }
}

/** @param {(exitCode: number|null) => void} fn */
export function onRunFinished(fn) {
  runFinishedHandlers.add(fn);
}

function applySettings(settings) {
  // Next frame: the theme's CSS variables are swapped by another settings subscriber.
  requestAnimationFrame(() => {
    for (const s of sessions.values()) {
      s.term.options.fontSize = settings.terminalFontSize;
      s.term.options.cursorBlink = settings.terminalCursorBlink ?? true;
      s.term.options.theme = xtermTheme();
    }
    fitActive();
  });
}

export function initTerminal() {
  panel = document.getElementById('terminal-panel');
  splitter = document.getElementById('terminal-splitter');
  host = document.getElementById('terminal-host');
  tabsEl = document.getElementById('terminal-tabs');
  panel.querySelector('.panel-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-panel-view]');
    if (tab) showPanelView(tab.dataset.panelView);
  });

  tabsEl.addEventListener('click', (e) => {
    const tab = e.target.closest('.terminal-tab');
    if (!tab) return;
    if (e.target.closest('[data-kill]')) killSession(tab.dataset.id);
    else activate(tab.dataset.id);
  });

  const workbench = document.getElementById('workbench');
  attachGhostResize(splitter, {
    axis: 'y',
    min: () => 120,
    max: () => Math.max(120, workbench.clientHeight * 0.65),
    toSize: (y) => workbench.getBoundingClientRect().bottom - y,
    onCommit: (h) => {
      document.documentElement.style.setProperty('--terminal-h', `${h}px`);
      fitActive();
      document.dispatchEvent(new CustomEvent('lazy:layout:changed'));
    },
  });

  let resizeTimer = 0;
  window.addEventListener(
    'resize',
    () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(fitActive, 120);
    },
    { passive: true },
  );
  store.subscribe('settings', applySettings);
  document.addEventListener('lazy:layout:sidebar', fitActive);
}
