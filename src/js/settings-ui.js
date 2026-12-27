// Settings modal + theme gallery. Every change is persisted immediately via settings_update.
import { ipc } from './ipc.js';
import * as store from './store.js';
import { openModal } from './dialog.js';
import { APP_VERSION, checkForUpdates, openAbout, openLink, platformName } from './about.js';
import { showError } from './toast.js';

/** Must match settings.rs THEMES and the [data-theme] blocks in tokens.css. */
export const THEMES = [
  { id: 'onedark', label: 'One Dark', bg: '#16191d', chrome: '#16191d', fg: ['#c678dd', '#61afef', '#98c379', '#e5c07b'] },
  { id: 'aurora', label: 'Aurora', bg: '#111214', chrome: 'linear-gradient(160deg,#3d6a96,#8a6a3c)', fg: ['#e37ef2', '#6cb6ff', '#7ee07e', '#f0c060'] },
  { id: 'midnight', label: 'Midnight', bg: '#1a1b26', chrome: '#16161e', fg: ['#bb9af7', '#7aa2f7', '#9ece6a', '#ff9e64'] },
  { id: 'arctic', label: 'Arctic', bg: '#2e3440', chrome: '#2a2f3a', fg: ['#81a1c1', '#88c0d0', '#a3be8c', '#b48ead'] },
  { id: 'mocha', label: 'Mocha', bg: '#1e1e2e', chrome: '#181825', fg: ['#cba6f7', '#89b4fa', '#a6e3a1', '#fab387'] },
  { id: 'paper', label: 'Paper', bg: '#ffffff', chrome: '#f3f4f6', fg: ['#8b3fd9', '#1d63d8', '#2f7d32', '#c2410c'] },
  { id: 'sepia', label: 'Sepia', bg: '#fbf5e6', chrome: '#efe6d2', fg: ['#859900', '#268bd2', '#2aa198', '#d33682'] },
];

/** Defaults mirror settings.rs (used by "Reset to defaults"). */
const DEFAULTS = {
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
};

/**
 * @typedef {{key: string, label: string, help?: string, type: 'checkbox'|'number'|'select',
 *            min?: number, max?: number, options?: [string|number, string][]}} Field
 * @type {{title: string, fields: Field[]}[]}
 */
const SECTIONS = [
  {
    title: 'Editor',
    fields: [
      {
        key: 'editorFontFamily',
        label: 'Font editor',
        type: 'select',
        options: [
          ['default', 'Bawaan (JetBrains Mono / SF Mono / Consolas)'],
          ['jetbrains', 'JetBrains Mono'],
          ['fira', 'Fira Code'],
          ['sf', 'SF Mono'],
          ['cascadia', 'Cascadia Code'],
          ['consolas', 'Consolas'],
        ],
        help: 'Font yang belum terpasang di komputer otomatis diganti font monospace lain.',
      },
      { key: 'editorFontSize', label: 'Ukuran font', type: 'number', min: 10, max: 28, help: 'Juga bisa dengan Ctrl/Cmd + dan Ctrl/Cmd -.' },
      {
        key: 'editorLineHeight',
        label: 'Jarak antarbaris',
        type: 'select',
        options: [[12, '1.2 (rapat)'], [14, '1.4'], [16, '1.6 (bawaan)'], [18, '1.8'], [20, '2.0 (lega)']],
      },
      { key: 'tabSize', label: 'Lebar indentasi', type: 'number', min: 1, max: 8 },
      { key: 'useSpaces', label: 'Indentasi pakai spasi', type: 'checkbox', help: 'Matikan untuk memakai karakter Tab.' },
      { key: 'wordWrap', label: 'Bungkus baris panjang (word wrap)', type: 'checkbox', help: 'Di HP selalu aktif.' },
      { key: 'lineNumbers', label: 'Nomor baris', type: 'checkbox' },
      { key: 'highlightActiveLine', label: 'Sorot baris aktif', type: 'checkbox' },
      { key: 'autoCloseBrackets', label: 'Tutup kurung & kutip otomatis', type: 'checkbox' },
      { key: 'autocomplete', label: 'Saran otomatis (autocomplete)', type: 'checkbox' },
      { key: 'renderWhitespace', label: 'Tampilkan spasi & tab', type: 'checkbox' },
    ],
  },
  {
    title: 'File',
    fields: [
      { key: 'autoSave', label: 'Auto Save', type: 'checkbox', help: 'Simpan otomatis setelah berhenti mengetik, saat pindah tab, dan saat jendela tidak aktif.' },
      {
        key: 'autoSaveDelayMs',
        label: 'Jeda Auto Save',
        type: 'select',
        options: [[500, '0,5 detik'], [1000, '1 detik'], [2000, '2 detik'], [5000, '5 detik']],
      },
      { key: 'trimTrailingWhitespace', label: 'Hapus spasi di akhir baris saat menyimpan', type: 'checkbox', help: 'Hanya saat simpan manual (Ctrl/Cmd+S).' },
      { key: 'insertFinalNewline', label: 'Tambah baris kosong di akhir file saat menyimpan', type: 'checkbox' },
    ],
  },
  {
    title: 'Terminal & Run',
    fields: [
      { key: 'terminalFontSize', label: 'Ukuran font terminal', type: 'number', min: 10, max: 28 },
      { key: 'terminalCursorBlink', label: 'Kursor terminal berkedip', type: 'checkbox' },
      { key: 'autoSaveOnRun', label: 'Simpan file sebelum Run', type: 'checkbox' },
      { key: 'clearTerminalOnRun', label: 'Bersihkan terminal sebelum Run', type: 'checkbox' },
    ],
  },
  {
    title: 'Tampilan',
    fields: [{ key: 'reducedMotion', label: 'Kurangi animasi', type: 'checkbox', help: 'Untuk perangkat lambat atau jika animasi mengganggu.' }],
  },
];

/**
 * Swap `data-theme` behind a fading overlay painted in the old editor colour.
 * Only opacity animates, so it stays smooth on old GPUs.
 */
export function setTheme(id, { animate = true } = {}) {
  const root = document.documentElement;
  if (root.dataset.theme === id) return;
  const reduced = root.dataset.reducedMotion === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!animate || reduced || !root.dataset.theme) {
    root.dataset.theme = id;
    return;
  }
  const veil = document.createElement('div');
  veil.className = 'theme-fade';
  veil.style.backgroundColor = getComputedStyle(root).getPropertyValue('--bg-editor').trim() || '#000';
  document.body.append(veil);
  root.dataset.theme = id;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => veil.classList.add('is-leaving'));
  });
  const remove = () => veil.remove();
  veil.addEventListener('transitionend', remove, { once: true });
  setTimeout(remove, 600);
}

/** Apply settings that live on the document (theme, motion); others subscribe to the store. */
export function applyDocumentSettings(settings) {
  const root = document.documentElement;
  root.dataset.reducedMotion = String(settings.reducedMotion);
  setTheme(settings.theme, { animate: Boolean(root.dataset.themeReady) });
  root.dataset.themeReady = '1';
}

export async function updateSettings(patch) {
  try {
    store.set('settings', await ipc.settingsUpdate(patch));
  } catch (err) {
    showError(err);
  }
}

/** Mini preview card: chrome strip + four coloured "code" bars. */
function themeCard(theme, selected) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'theme-card';
  card.dataset.theme = theme.id;
  card.setAttribute('aria-pressed', String(selected));
  const preview = document.createElement('span');
  preview.className = 'theme-card__preview';
  preview.style.background = theme.bg;
  const strip = document.createElement('span');
  strip.className = 'theme-card__strip';
  strip.style.background = theme.chrome;
  preview.append(strip);
  const lines = document.createElement('span');
  lines.className = 'theme-card__lines';
  theme.fg.forEach((color, i) => {
    const bar = document.createElement('span');
    bar.style.backgroundColor = color;
    bar.style.width = `${[46, 70, 34, 58][i]}%`;
    lines.append(bar);
  });
  preview.append(lines);
  const name = document.createElement('span');
  name.className = 'theme-card__name';
  name.textContent = theme.label;
  card.append(preview, name);
  return card;
}

function fieldRow(f, settings) {
  const row = document.createElement('div');
  row.className = 'setting-row';
  row.dataset.search = `${f.label} ${f.help ?? ''}`.toLowerCase();
  const id = `setting-${f.key}`;
  const text = document.createElement('div');
  text.className = 'setting-row__text';
  const label = document.createElement('label');
  label.htmlFor = id;
  label.className = 'setting-row__label';
  label.textContent = f.label;
  text.append(label);
  if (f.help) {
    const help = document.createElement('p');
    help.className = 'setting-row__help';
    help.textContent = f.help;
    text.append(help);
  }
  let input;
  if (f.type === 'select') {
    input = document.createElement('select');
    for (const [value, name] of f.options) input.append(new Option(name, String(value), false, String(settings[f.key]) === String(value)));
  } else {
    input = document.createElement('input');
    input.type = f.type;
    if (f.type === 'checkbox') input.checked = Boolean(settings[f.key]);
    else Object.assign(input, { min: f.min, max: f.max, value: settings[f.key] });
  }
  input.id = id;
  input.dataset.key = f.key;
  input.addEventListener('change', () => {
    let value;
    if (f.type === 'checkbox') value = input.checked;
    else if (f.type === 'number') value = Number(input.value);
    else value = typeof f.options[0][0] === 'number' ? Number(input.value) : input.value;
    if (typeof value === 'number' && !Number.isFinite(value)) return;
    updateSettings({ [f.key]: value });
  });
  row.append(text, input);
  return row;
}

/** Version, platform and a manual update check (with its result inline). */
function aboutSection() {
  const el = document.createElement('section');
  el.className = 'settings__section settings__about';
  el.dataset.search = 'tentang about versi version pembaruan update periksa cek lisensi';
  const h = document.createElement('h3');
  h.className = 'settings__heading';
  h.textContent = 'Tentang & Pembaruan';
  const row = document.createElement('div');
  row.className = 'setting-row';
  row.dataset.search = el.dataset.search;
  const text = document.createElement('div');
  text.className = 'setting-row__text';
  const label = document.createElement('p');
  label.className = 'setting-row__label';
  label.textContent = `LazyEditor ${APP_VERSION}`;
  const help = document.createElement('p');
  help.className = 'setting-row__help';
  help.textContent = `${platformName()} · Lisensi MIT`;
  const status = document.createElement('p');
  status.className = 'setting-row__help settings__update-status';
  text.append(label, help, status);
  const actions = document.createElement('div');
  actions.className = 'settings__about-actions';
  const check = document.createElement('button');
  check.className = 'btn btn--small btn--outline btn-motion';
  check.textContent = 'Periksa pembaruan';
  const about = document.createElement('button');
  about.className = 'btn btn--small btn--ghost btn-motion';
  about.textContent = 'Tentang';
  about.addEventListener('click', openAbout);
  const show = (info) => {
    status.replaceChildren();
    if (!info) return;
    if (!info.newer) {
      status.textContent = `Sudah versi terbaru (${info.current}).`;
      return;
    }
    status.textContent = `Versi ${info.latest} tersedia. `;
    const dl = document.createElement('button');
    dl.className = 'link-btn';
    dl.textContent = 'Download';
    dl.addEventListener('click', () => openLink(info.downloadUrl || info.url));
    status.append(dl);
  };
  show(store.get('update'));
  check.addEventListener('click', async () => {
    check.disabled = true;
    check.textContent = 'Memeriksa…';
    const info = await checkForUpdates({ quiet: true });
    check.disabled = false;
    check.textContent = 'Periksa pembaruan';
    if (info) show(info);
    else status.textContent = 'Tidak bisa memeriksa sekarang (offline?). Coba lagi nanti.';
  });
  actions.append(check, about);
  row.append(text, actions);
  el.append(h, row);
  return el;
}

export function openSettings() {
  const settings = store.get('settings');
  const body = document.createElement('div');
  body.className = 'modal__body settings';

  const search = document.createElement('input');
  search.className = 'input settings__search';
  search.type = 'search';
  search.placeholder = 'Cari pengaturan';
  search.setAttribute('aria-label', 'Cari pengaturan');

  const themeSection = document.createElement('section');
  themeSection.className = 'settings__section';
  themeSection.dataset.search = 'tema theme warna color one dark aurora midnight arctic mocha paper sepia';
  const themeTitle = document.createElement('h3');
  themeTitle.className = 'settings__heading';
  themeTitle.textContent = 'Tema';
  const gallery = document.createElement('div');
  gallery.className = 'theme-gallery';
  for (const theme of THEMES) gallery.append(themeCard(theme, settings.theme === theme.id));
  gallery.addEventListener('click', (e) => {
    const card = e.target.closest('.theme-card');
    if (!card) return;
    for (const c of gallery.children) c.setAttribute('aria-pressed', String(c === card));
    updateSettings({ theme: card.dataset.theme });
  });
  themeSection.append(themeTitle, gallery);
  body.append(search, themeSection);

  for (const section of SECTIONS) {
    const el = document.createElement('section');
    el.className = 'settings__section';
    const h = document.createElement('h3');
    h.className = 'settings__heading';
    h.textContent = section.title;
    el.append(h);
    for (const f of section.fields) el.append(fieldRow(f, settings));
    body.append(el);
  }
  body.append(aboutSection());
  const empty = document.createElement('p');
  empty.className = 'panel-empty is-hidden';
  empty.textContent = 'Tidak ada pengaturan yang cocok.';
  body.append(empty);

  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    let any = false;
    for (const section of body.querySelectorAll('.settings__section')) {
      const rows = [...section.querySelectorAll('.setting-row')];
      let visible = 0;
      if (rows.length) {
        for (const row of rows) {
          const show = !q || row.dataset.search.includes(q);
          row.classList.toggle('is-hidden', !show);
          visible += show ? 1 : 0;
        }
      } else {
        visible = !q || section.dataset.search.includes(q) ? 1 : 0;
      }
      section.classList.toggle('is-hidden', visible === 0);
      any ||= visible > 0;
    }
    empty.classList.toggle('is-hidden', any);
  });

  const footer = document.createElement('div');
  footer.className = 'modal__footer modal__footer--split';
  const reset = document.createElement('button');
  reset.className = 'btn btn--ghost btn-motion';
  reset.textContent = 'Kembalikan ke bawaan';
  const close = document.createElement('button');
  close.className = 'btn btn--primary btn-motion';
  close.textContent = 'Selesai';
  close.setAttribute('autofocus', ''); // focus the button, not the first input (keeps the gallery in view)
  footer.append(reset, close);
  const modal = openModal({ title: 'Pengaturan', body, footer, className: 'modal-dialog--settings' });
  close.addEventListener('click', modal.close);
  reset.addEventListener('click', async () => {
    await updateSettings({ ...DEFAULTS });
    modal.close();
    openSettings();
  });
}
