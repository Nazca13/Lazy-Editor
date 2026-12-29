// Touch & small-screen helpers: symbol bar above the soft keyboard, drawer-style
// sidebar on phones. Everything here is inert on desktop with a mouse.
import * as editor from './editor.js';
import { showToast } from './toast.js';

export const IS_ANDROID = /Android/i.test(navigator.userAgent);
// Android always counts as touch: with a hardware keyboard/mouse attached (tablets,
// Chromebooks, emulators) it reports pointer: fine, yet the symbol bar is still wanted.
export const IS_TOUCH = IS_ANDROID || matchMedia('(pointer: coarse)').matches;
const phoneQuery = matchMedia('(max-width: 760px)');
export const isPhoneLayout = () => phoneQuery.matches;

// Set before any module measures layout (tab indicator, terminal fit): touch sizes change widths.
document.documentElement.classList.toggle('is-touch', IS_TOUCH);
document.documentElement.classList.toggle('is-android', IS_ANDROID);

/** [label, action, aria]: `text` (+ `back` caret steps) is typed, `cmd` runs an editor command (`save` is handled by main.js). */
const KEYS = [
  ['Tab', { cmd: 'tab' }, 'Tab / indentasi'],
  ['Tempel', { cmd: 'paste' }, 'Tempel dari clipboard'],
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
  ['←', { cmd: 'left' }, 'Kursor ke kiri'],
  ['→', { cmd: 'right' }, 'Kursor ke kanan'],
  ['↑', { cmd: 'up' }, 'Kursor ke atas'],
  ['↓', { cmd: 'down' }, 'Kursor ke bawah'],
  ['↶', { cmd: 'undo' }, 'Urungkan'],
  ['↷', { cmd: 'redo' }, 'Ulangi'],
  ['⇤', { cmd: 'outdent' }, 'Geser kiri / outdent'],
  ['//', { cmd: 'comment' }, 'Beri/hapus komentar'],
  ['Cari', { cmd: 'find' }, 'Cari di file'],
  ['Simpan', { cmd: 'save' }, 'Simpan file'],
  ['Gandakan', { cmd: 'duplicate' }, 'Gandakan baris'],
  ['Hapus baris', { cmd: 'deleteLine' }, 'Hapus baris'],
];

async function pasteKey() {
  try {
    await editor.pasteFromClipboard();
  } catch {
    // Clipboard read denied: tell the user the manual way (long-press) instead of failing silently.
    showToast('Izin clipboard ditolak. Tahan lama di editor, lalu pilih Tempel.', { type: 'error' });
  }
}

function buildKeybar() {
  const bar = document.getElementById('keybar');
  const frag = document.createDocumentFragment();
  KEYS.forEach(([label, action, aria], i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'keybar__key';
    b.textContent = label;
    b.dataset.index = String(i);
    b.setAttribute('aria-label', aria ?? `Ketik ${action.text}`);
    frag.append(b);
  });
  bar.replaceChildren(frag);
  // pointerdown + preventDefault keeps focus (and the soft keyboard) in the editor.
  bar.addEventListener('pointerdown', (e) => {
    const key = e.target.closest('.keybar__key');
    if (!key) return;
    e.preventDefault();
    const action = KEYS[Number(key.dataset.index)][1];
    if (action.cmd === 'paste') pasteKey();
    else if (action.cmd === 'save') document.dispatchEvent(new CustomEvent('lazy:save'));
    else if (action.cmd) editor.runEditorCommand(action.cmd);
    else editor.insertAtCursor(action.text, action.back ?? 0);
  });
}

/**
 * Calls `onHidden` when the soft keyboard goes away. The visual viewport shrinks while
 * the keyboard is up; a rotation changes the width, which resets the baseline height.
 */
function watchSoftKeyboard(onHidden) {
  const vv = window.visualViewport;
  if (!vv) return;
  let baseline = vv.height;
  let width = vv.width;
  let open = false;
  vv.addEventListener('resize', () => {
    if (vv.width !== width) {
      width = vv.width;
      baseline = vv.height;
      open = false;
      return;
    }
    baseline = Math.max(baseline, vv.height);
    const nowOpen = baseline - vv.height > 120;
    if (open && !nowOpen) onHidden();
    open = nowOpen;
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
    watchSoftKeyboard(() => {
      // Back gesture / "hide keyboard" leaves the editor focused: blur it so the symbol bar
      // goes away and the bottom nav, terminal and Run controls are reachable again.
      if (host.contains(document.activeElement)) document.activeElement.blur();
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
