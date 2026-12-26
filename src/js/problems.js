// Problems panel: syntax errors of open files (from the Lezer parse tree) plus
// errors parsed from the last Run's output. Click an entry to jump to it.
import * as editor from './editor.js';
import * as tabs from './tabs.js';
import * as store from './store.js';
import { fileIconSvg } from '../assets/file-icons.js';

/** @typedef {import('./run-problems.js').Problem} Problem */

/** @type {Map<string, Problem[]>} syntax problems per open file */
const syntax = new Map();
/** @type {Problem[]} */
let fromRun = [];
let viewEl;
let badgeEl;
let statusEl;
const timers = new Map();

const baseName = (p) => p.split(/[\\/]/).pop();

function all() {
  const list = [...fromRun];
  for (const [path, items] of syntax) {
    if (editor.hasDocument(path)) list.push(...items);
    else syntax.delete(path); // tab was closed
  }
  return list;
}

function render() {
  const items = all();
  const errors = items.filter((p) => p.severity === 'error').length;
  const warnings = items.length - errors;

  badgeEl.textContent = items.length ? String(items.length) : '';
  badgeEl.classList.toggle('has-errors', errors > 0);
  statusEl.replaceChildren();
  for (const [count, cls] of [[errors, 'dot-err'], [warnings, 'dot-warn']]) {
    const wrap = document.createElement('span');
    wrap.className = 'problems-count';
    const dot = document.createElement('span');
    dot.className = cls;
    wrap.append(dot, String(count));
    statusEl.append(wrap);
  }

  const frag = document.createDocumentFragment();
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'panel-empty';
    empty.textContent = 'Tidak ada masalah. Error sintaks dan error saat Run muncul di sini.';
    frag.append(empty);
  }
  const byFile = new Map();
  for (const p of items) {
    if (!byFile.has(p.path)) byFile.set(p.path, []);
    byFile.get(p.path).push(p);
  }
  for (const [path, list] of byFile) {
    const head = document.createElement('div');
    head.className = 'problem-file';
    head.title = path;
    const icon = document.createElement('span');
    icon.className = 'file-tree__icon';
    icon.innerHTML = fileIconSvg(baseName(path)); // static SVG chosen by extension
    const count = document.createElement('span');
    count.className = 'problem-file__count';
    count.textContent = String(list.length);
    head.append(icon, baseName(path), count);
    frag.append(head);
    for (const p of list.sort((a, b) => a.line - b.line)) {
      const row = document.createElement('button');
      row.className = `problem problem--${p.severity}`;
      Object.assign(row.dataset, { path: p.path, line: String(p.line), col: String(p.col) });
      const ic = document.createElement('span');
      ic.className = 'problem__icon';
      const msg = document.createElement('span');
      msg.className = 'problem__message';
      msg.textContent = p.message;
      const where = document.createElement('span');
      where.className = 'problem__where';
      where.textContent = `${p.source} · Ln ${p.line}, Col ${p.col}`;
      row.append(ic, msg, where);
      frag.append(row);
    }
  }
  viewEl.replaceChildren(frag);
}

/** Re-parse one open file (debounced while typing). */
function scheduleSyntax(path) {
  clearTimeout(timers.get(path));
  timers.set(
    path,
    setTimeout(() => {
      timers.delete(path);
      if (!editor.hasDocument(path)) {
        syntax.delete(path);
      } else {
        const found = editor.syntaxErrors(path).map((e) => ({ path, ...e, severity: 'error', source: 'sintaks' }));
        if (found.length) syntax.set(path, found);
        else syntax.delete(path);
      }
      render();
    }, 500),
  );
}

/** @param {Problem[]} items problems found in the last Run's output */
export function setRunProblems(items) {
  fromRun = items;
  render();
}

export function clearRunProblems() {
  setRunProblems([]);
}

export const count = () => all().length;

export function initProblems() {
  viewEl = document.getElementById('problems-view');
  badgeEl = document.getElementById('problems-badge');
  statusEl = document.getElementById('status-problems');
  viewEl.addEventListener('click', (e) => {
    const row = e.target.closest('.problem');
    if (row) tabs.openFile(row.dataset.path, { line: Number(row.dataset.line), col: Number(row.dataset.col) });
  });
  document.addEventListener('lazy:doc:changed', (e) => scheduleSyntax(e.detail.path));
  store.subscribe('activePath', (path) => {
    if (!path) return render();
    scheduleSyntax(path);
    // Grammars load lazily, so re-check once the language is attached.
    setTimeout(() => scheduleSyntax(path), 900);
  });
  render();
}
