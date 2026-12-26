// Workspace search (sidebar) and Quick Open (Cmd/Ctrl+P).
import { ipc } from './ipc.js';
import * as store from './store.js';
import * as tabs from './tabs.js';
import { fuzzyFilter } from './fuzzy.js';
import { openModal } from './dialog.js';
import { showError, showToast } from './toast.js';
import { fileIconSvg } from '../assets/file-icons.js';

const SEARCH_DEBOUNCE_MS = 250;
const PICKER_LIMIT = 60;

let input;
let caseBtn;
let regexBtn;
let resultsEl;
let summaryEl;
let timer = 0;
let searchSeq = 0;

const pressed = (btn) => btn.getAttribute('aria-pressed') === 'true';

async function runSearch() {
  const query = input.value;
  const seq = ++searchSeq;
  if (!query) {
    resultsEl.replaceChildren();
    summaryEl.textContent = '';
    return;
  }
  if (!store.get('workspace')) {
    summaryEl.textContent = 'Buka folder untuk mencari.';
    return;
  }
  summaryEl.textContent = 'Mencari…';
  let res;
  try {
    res = await ipc.searchInWorkspace(query, pressed(caseBtn), pressed(regexBtn));
  } catch (err) {
    if (seq !== searchSeq) return;
    summaryEl.textContent = err.code === 'INVALID_INPUT' ? err.message : '';
    if (err.code !== 'INVALID_INPUT') showError(err);
    return;
  }
  // Drop stale responses from earlier keystrokes.
  if (seq !== searchSeq) return;
  const files = new Set(res.results.map((r) => r.absPath)).size;
  summaryEl.textContent = `${res.totalMatches}${res.truncated ? '+' : ''} hasil di ${files} file • ${res.elapsedMs} ms`;

  const frag = document.createDocumentFragment();
  let lastFile = null;
  for (const hit of res.results) {
    if (hit.absPath !== lastFile) {
      lastFile = hit.absPath;
      const head = document.createElement('div');
      head.className = 'search-results__file';
      const icon = document.createElement('span');
      icon.className = 'file-tree__icon';
      icon.innerHTML = fileIconSvg(hit.relPath.split(/[\\/]/).pop()); // static SVG
      const name = document.createElement('span');
      name.className = 'file-tree__name';
      name.textContent = hit.relPath;
      head.append(icon, name);
      head.title = hit.absPath;
      frag.append(head);
    }
    const row = document.createElement('div');
    row.className = 'search-results__hit';
    row.dataset.path = hit.absPath;
    row.dataset.line = String(hit.line);
    row.dataset.col = String(hit.column);
    const line = document.createElement('span');
    line.className = 'search-results__line';
    line.textContent = String(hit.line);
    const preview = document.createElement('span');
    preview.className = 'search-results__preview';
    preview.textContent = hit.preview;
    row.append(line, preview);
    frag.append(row);
  }
  resultsEl.replaceChildren(frag);
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(runSearch, SEARCH_DEBOUNCE_MS);
}

export function focusSearch() {
  input.focus();
  input.select();
}

export function initSearchPanel() {
  input = document.getElementById('search-input');
  caseBtn = document.getElementById('search-case');
  regexBtn = document.getElementById('search-regex');
  resultsEl = document.getElementById('search-results');
  summaryEl = document.getElementById('search-summary');
  input.addEventListener('input', schedule);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      clearTimeout(timer);
      runSearch();
    }
  });
  for (const btn of [caseBtn, regexBtn]) {
    btn.addEventListener('click', () => {
      btn.setAttribute('aria-pressed', String(!pressed(btn)));
      schedule();
    });
  }
  resultsEl.addEventListener('click', (e) => {
    const row = e.target.closest('.search-results__hit');
    if (row) tabs.openFile(row.dataset.path, { line: Number(row.dataset.line), col: Number(row.dataset.col) });
  });
  store.subscribe('workspace', () => {
    input.value = '';
    runSearch();
  });
}

/**
 * Generic keyboard-driven picker used by Quick Open and the Command Palette.
 * @template T
 * `label` is what the fuzzy filter matches; `title` (default: label) is what is shown.
 * `onActive` fires as the highlighted row changes (live preview); `onCancel` when
 * the picker closes without a pick.
 * @param {{placeholder: string, items: () => Promise<T[]> | T[], label: (item: T) => string,
 *          title?: (item: T) => string, hint?: (item: T) => string, icon?: (item: T) => string,
 *          onPick: (item: T) => void, onActive?: (item: T) => void, onCancel?: () => void, empty?: string}} opts
 */
export function openPicker({ placeholder, items, label, title = label, hint, icon, onPick, onActive, onCancel, empty = 'Tidak ada hasil.' }) {
  const body = document.createElement('div');
  body.className = 'picker';
  const field = document.createElement('input');
  field.className = 'input picker__input';
  field.placeholder = placeholder;
  field.spellcheck = false;
  field.autocomplete = 'off';
  const listEl = document.createElement('div');
  listEl.className = 'picker__list';
  listEl.setAttribute('role', 'listbox');
  body.append(field, listEl);
  let picked = false;
  const modal = openModal({
    body,
    header: false,
    className: 'modal-dialog--picker',
    onClose: () => {
      if (!picked) onCancel?.();
    },
  });

  /** @type {T[]} */
  let all = [];
  /** @type {T[]} */
  let shown = [];
  let active = 0;

  const highlight = () => {
    for (const [i, el] of [...listEl.children].entries()) el.classList.toggle('is-active', i === active);
    listEl.children[active]?.scrollIntoView({ block: 'nearest' });
    if (shown[active] !== undefined) onActive?.(shown[active]);
  };
  const render = () => {
    shown = fuzzyFilter(field.value.trim(), all, label, PICKER_LIMIT);
    active = 0;
    const frag = document.createDocumentFragment();
    if (!shown.length) {
      const none = document.createElement('div');
      none.className = 'picker__empty';
      none.textContent = empty;
      frag.append(none);
    }
    shown.forEach((item, i) => {
      const row = document.createElement('div');
      row.className = 'picker__item';
      row.dataset.index = String(i);
      row.setAttribute('role', 'option');
      if (icon) {
        const ic = document.createElement('span');
        ic.className = 'picker__icon';
        ic.innerHTML = icon(item); // static SVG from a fixed map, never user text
        row.append(ic);
      }
      const l = document.createElement('span');
      l.className = 'picker__label';
      l.textContent = title(item);
      row.append(l);
      const h = hint?.(item);
      if (h) {
        const hs = document.createElement('span');
        hs.className = 'picker__hint';
        hs.textContent = h;
        row.append(hs);
      }
      frag.append(row);
    });
    listEl.replaceChildren(frag);
    highlight();
  };
  const pick = (i) => {
    const item = shown[i];
    if (item === undefined) return;
    picked = true;
    modal.close();
    onPick(item);
  };

  field.addEventListener('input', render);
  field.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!shown.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      highlight();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(active);
    }
  });
  listEl.addEventListener('click', (e) => {
    const row = e.target.closest('.picker__item');
    if (row) pick(Number(row.dataset.index));
  });

  Promise.resolve(items()).then(
    (loaded) => {
      all = loaded;
      render();
    },
    (err) => {
      modal.close();
      showError(err);
    },
  );
}

export function openQuickOpen() {
  if (!store.get('workspace')) {
    showToast('Buka folder terlebih dahulu (Ctrl/Cmd+O).', { type: 'warn' });
    return;
  }
  openPicker({
    placeholder: 'Cari file berdasarkan nama…',
    items: async () => {
      const res = await ipc.listAllFiles(5000);
      if (res.truncated) showToast('Workspace besar: hanya 5.000 file pertama yang diindeks.', { type: 'warn' });
      return res.files;
    },
    label: (f) => f.relPath,
    title: (f) => f.relPath.split(/[\\/]/).pop(),
    hint: (f) => f.relPath.split(/[\\/]/).slice(0, -1).join('/'),
    icon: (f) => fileIconSvg(f.relPath.split(/[\\/]/).pop()),
    onPick: (f) => tabs.openFile(f.absPath),
    empty: 'Tidak ada file yang cocok.',
  });
}
