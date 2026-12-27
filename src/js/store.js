// Tiny pub/sub store: modules react to shared state without importing each other.

/** @type {Record<string, any>} */
const state = {
  /** @type {{rootPath: string, name: string} | null} */
  workspace: null,
  /** Mirrors settings.rs defaults until settings_get answers. */
  settings: {
    theme: 'onedark',
    reducedMotion: false,
    editorFontFamily: 'default',
    editorFontSize: 14,
    editorLineHeight: 16,
    tabSize: 4,
    useSpaces: true,
    wordWrap: false,
    lineNumbers: true,
    highlightActiveLine: true,
    autoCloseBrackets: true,
    autocomplete: true,
    renderWhitespace: false,
    autoSave: true,
    autoSaveDelayMs: 1000,
    trimTrailingWhitespace: false,
    insertFinalNewline: false,
    terminalFontSize: 13,
    terminalCursorBlink: true,
    autoSaveOnRun: true,
    clearTerminalOnRun: false,
  },
  /** Ids of installed runtimes, e.g. ['python']. */
  installedRuntimes: [],
  activePath: null,
  running: false,
  /** Newer GitHub release ({current, latest, newer, url}) or null. */
  update: null,
};

/** @type {Map<string, Set<Function>>} */
const listeners = new Map();

export function get(key) {
  return state[key];
}

export function set(key, value) {
  state[key] = value;
  for (const fn of listeners.get(key) ?? []) fn(value);
}

/** @returns {() => void} unsubscribe */
export function subscribe(key, fn) {
  if (!listeners.has(key)) listeners.set(key, new Set());
  listeners.get(key).add(fn);
  return () => listeners.get(key).delete(fn);
}
