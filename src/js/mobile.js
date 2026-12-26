// Touch & small-screen helpers: symbol bar above the soft keyboard, drawer-style
// sidebar on phones. Everything here is inert on desktop with a mouse.
import * as editor from './editor.js';

export const IS_ANDROID = /Android/i.test(navigator.userAgent);
// Android always counts as touch: with a hardware keyboard/mouse attached (tablets,
// Chromebooks, emulators) it reports pointer: fine, yet the symbol bar is still wanted.
export const IS_TOUCH = IS_ANDROID || matchMedia('(pointer: coarse)').matches;
const phoneQuery = matchMedia('(max-width: 760px)');
export const isPhoneLayout = () => phoneQuery.matches;

// Set before any module measures layout (tab indicator, terminal fit): touch sizes change widths.
document.documentElement.classList.toggle('is-touch', IS_TOUCH);
document.documentElement.classList.toggle('is-android', IS_ANDROID);

/** [label, action]: `text` (+ `back` caret steps) is typed, `cmd` runs an editor command. */
const KEYS = [
  ['Tab', { cmd: 'tab' }],
  ['{ }', { text: '{}', back: 1 }],
  ['( )', { text: '()', back: 1 }],
  ['[ ]', { text: '[]', back: 1 }],
  ['"', { text: '""', back: 1 }],
  ["'", { text: "''", back: 1 }],
  [';', { text: ';' }],
  [':', { text: ':' }],
  ['=', { text: '=' }],
  ['<', { text: '<' }],
  ['>', { text: '>' }],
  ['/', { text: '/' }],
  ['_', { text: '_' }],
  ['#', { text: '#' }],
  ['←', { cmd: 'left' }],
  ['→', { cmd: 'right' }],
  ['↑', { cmd: 'up' }],
  ['↓', { cmd: 'down' }],
  ['↶', { cmd: 'undo' }],
  ['↷', { cmd: 'redo' }],
];

function buildKeybar() {
  const bar = document.getElementById('keybar');
  const frag = document.createDocumentFragment();
  KEYS.forEach(([label, action], i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'keybar__key';
    b.textContent = label;
    b.dataset.index = String(i);
    b.setAttribute('aria-label', action.cmd ? `Perintah ${action.cmd}` : `Ketik ${action.text}`);
    frag.append(b);
  });
  bar.replaceChildren(frag);
  // pointerdown + preventDefault keeps focus (and the soft keyboard) in the editor.
  bar.addEventListener('pointerdown', (e) => {
    const key = e.target.closest('.keybar__key');
    if (!key) return;
    e.preventDefault();
    const action = KEYS[Number(key.dataset.index)][1];
    if (action.cmd) editor.runEditorCommand(action.cmd);
    else editor.insertAtCursor(action.text, action.back ?? 0);
  });
}

/** Show the symbol bar only while the editor has focus on a touch device. */
export function initMobile({ closeSidebar }) {
  if (IS_TOUCH) {
    buildKeybar();
    const host = document.getElementById('editor-host');
    const app = document.getElementById('app');
    const workbench = document.getElementById('workbench');
    // On phones the soft keyboard leaves little room: while typing, the editor gets
    // the space of the bottom nav, terminal and breadcrumb (they return on blur).
    host.addEventListener('focusin', () => {
      workbench.classList.add('keybar-open');
      app.classList.toggle('is-editing', isPhoneLayout());
    });
    host.addEventListener('focusout', () => {
      workbench.classList.remove('keybar-open');
      app.classList.remove('is-editing');
    });
  }
  // Phones: tapping a file in the drawer opens it and gets the drawer out of the way.
  document.getElementById('file-tree').addEventListener('click', (e) => {
    const row = e.target.closest('.file-tree__row');
    if (row && !row.dataset.dir && isPhoneLayout()) closeSidebar();
  });
  document.getElementById('search-results').addEventListener('click', (e) => {
    if (e.target.closest('.search-results__hit') && isPhoneLayout()) closeSidebar();
  });
  document.getElementById('sidebar-scrim').addEventListener('click', closeSidebar);
}
