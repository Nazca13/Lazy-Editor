// Output panel: a timestamped log of what LazyEditor did (runs, exit codes,
// runtime installs, workspace changes). Capped so it never grows unbounded.
const MAX_LINES = 500;
let viewEl;
let emptyEl;

const time = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/**
 * @param {string} channel short source label, e.g. "Run", "Runtime"
 * @param {string} text
 * @param {'info'|'ok'|'err'} [kind]
 */
export function log(channel, text, kind = 'info') {
  if (!viewEl) return;
  emptyEl?.remove();
  emptyEl = null;
  const line = document.createElement('div');
  line.className = `output-line output-line--${kind}`;
  const t = document.createElement('span');
  t.className = 'output-line__time';
  t.textContent = time();
  const c = document.createElement('span');
  c.className = 'output-line__channel';
  c.textContent = channel;
  const body = document.createElement('span');
  body.className = 'output-line__text';
  body.textContent = text;
  line.append(t, c, body);
  const stick = viewEl.scrollTop + viewEl.clientHeight >= viewEl.scrollHeight - 4;
  viewEl.append(line);
  while (viewEl.childElementCount > MAX_LINES) viewEl.firstElementChild.remove();
  if (stick) viewEl.scrollTop = viewEl.scrollHeight;
}

export function clearOutput() {
  viewEl.replaceChildren();
  showEmpty();
}

function showEmpty() {
  emptyEl = document.createElement('div');
  emptyEl.className = 'panel-empty';
  emptyEl.textContent = 'Belum ada aktivitas. Riwayat Run, exit code, dan pemasangan runtime tercatat di sini.';
  viewEl.append(emptyEl);
}

export function initOutput() {
  viewEl = document.getElementById('output-view');
  showEmpty();
}
