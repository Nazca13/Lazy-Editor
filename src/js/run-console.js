// Run panel for in-app runs (Android): status header, streamed stdout/stderr and an
// input row that appears when the program calls input() / prompt(). DOM only via
// textContent; output is capped so long loops cannot grow it without bound.
const MAX_CHARS = 200_000;

let root;
let headEl;
let titleEl;
let metaEl;
let outEl;
let emptyEl;
let formEl;
let inputEl;
let chars = 0;
/** @type {((line: string) => void) | null} */
let onLine = null;
/** Java: the process never says when it reads, so the row stays open the whole run. */
let keepInput = false;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function scrollToEnd() {
  outEl.scrollTop = outEl.scrollHeight;
}

/** @param {'running'|'ok'|'err'|'idle'|'loading'} state */
function setState(state, meta) {
  headEl.dataset.state = state;
  metaEl.textContent = meta;
}

/** New run: clears the previous output. */
export function begin(title) {
  emptyEl.classList.add('is-hidden');
  headEl.classList.remove('is-hidden');
  outEl.replaceChildren();
  chars = 0;
  titleEl.textContent = title;
  setState('loading', 'Menyiapkan…');
  hideInput();
}

export const status = (text) => setState('loading', text);
export const running = () => setState('running', 'Berjalan…');

/** @param {'stdout'|'stderr'|'input'|'info'} kind */
export function write(text, kind = 'stdout') {
  if (!text) return;
  const last = outEl.lastElementChild;
  if (last && last.dataset.kind === kind) last.textContent += text;
  else {
    const span = el('span', `run-out run-out--${kind}`, text);
    span.dataset.kind = kind;
    outEl.append(span);
  }
  chars += text.length;
  while (chars > MAX_CHARS && outEl.firstElementChild) {
    chars -= outEl.firstElementChild.textContent.length;
    outEl.firstElementChild.remove();
  }
  scrollToEnd();
}

/**
 * The program waits for a line; `submit` receives it (without the newline).
 * @param {(line: string) => void} submit
 * @param {{keep?: boolean}} [opts] keep: leave the row open after each line
 */
export function requestInput(submit, { keep = false } = {}) {
  onLine = submit;
  keepInput = keep;
  if (!keep) setState('running', 'Menunggu input…');
  formEl.classList.remove('is-hidden');
  inputEl.value = '';
  inputEl.focus({ preventScroll: true });
  scrollToEnd();
}

function hideInput() {
  onLine = null;
  keepInput = false;
  formEl.classList.add('is-hidden');
}

/** @param {number|null} code null = stopped by the user */
export function end(code, seconds) {
  hideInput();
  const time = `${seconds.toLocaleString('id-ID', { maximumFractionDigits: seconds < 10 ? 1 : 0 })} dtk`;
  if (code === null) setState('idle', `Dihentikan · ${time}`);
  else if (code === 0) setState('ok', `Selesai · ${time}`);
  else setState('err', `Gagal (exit ${code}) · ${time}`);
}

export function clear() {
  outEl.replaceChildren();
  chars = 0;
  if (headEl.dataset.state !== 'running' && headEl.dataset.state !== 'loading') {
    headEl.classList.add('is-hidden');
    emptyEl.classList.remove('is-hidden');
  }
}

export function initRunConsole() {
  root = document.getElementById('run-view');
  headEl = el('div', 'run-head is-hidden');
  const dot = el('span', 'run-head__dot');
  titleEl = el('span', 'run-head__title');
  metaEl = el('span', 'run-head__meta');
  headEl.append(dot, titleEl, metaEl);
  outEl = el('pre', 'run-console__out');
  outEl.setAttribute('role', 'log');
  outEl.setAttribute('aria-live', 'polite');
  emptyEl = el('div', 'panel-empty run-console__empty', 'Tekan Run untuk menjalankan file .py atau .js. Output dan pertanyaan input() muncul di sini.');
  formEl = el('form', 'run-input is-hidden');
  const caret = el('span', 'run-input__caret', '›');
  inputEl = el('input', 'input run-input__field');
  inputEl.placeholder = 'Ketik jawaban, lalu Enter';
  inputEl.autocomplete = 'off';
  inputEl.spellcheck = false;
  inputEl.setAttribute('autocapitalize', 'off');
  inputEl.setAttribute('enterkeyhint', 'send');
  const send = el('button', 'btn btn--small btn--primary', 'Kirim');
  send.type = 'submit';
  formEl.append(caret, inputEl, send);
  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!onLine) return;
    const line = inputEl.value;
    const submit = onLine;
    if (keepInput) inputEl.value = '';
    else hideInput();
    write(`${line}\n`, 'input');
    setState('running', 'Berjalan…');
    submit(line);
  });
  root.append(headEl, outEl, emptyEl, formEl);
}
