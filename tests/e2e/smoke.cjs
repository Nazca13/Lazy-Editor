// E2E smoke test of the LazyEditor frontend in Chrome with a mocked Tauri IPC layer.
// Needs Playwright (not a project dependency) + Google Chrome, and `npm run dev` running:
//   PLAYWRIGHT_MODULE=/path/to/node_modules/playwright npm run test:e2e
// PYODIDE_DIR=<folder with the pinned Pyodide files> also runs real Python in the phone steps.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const path = require('path');
const http = require('http');
const fs = require('fs');

// Stand-in for the lazyrt:// scheme: runtime files + blocking stdin per run.
const RT_PORT = 8702;
const PYODIDE_DIR = process.env.PYODIDE_DIR;
function startRuntimeServer() {
  const waiting = new Map();
  const queued = new Map();
  const cors = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
  const mime = { '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.zip': 'application/zip' };
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    const [, kind, id] = url.split('/');
    if (kind === 'stdin') {
      const q = queued.get(id);
      if (q?.length) { res.writeHead(200, cors); res.end(q.shift()); return; }
      waiting.set(id, res);
      // Like Rust on Android: release an unanswered read with 202 so the worker re-polls.
      setTimeout(() => { if (waiting.get(id) === res) { waiting.delete(id); res.writeHead(202, cors); res.end(); } }, 1500);
      return;
    }
    if (kind === 'input') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const w = waiting.get(id);
        if (w) { waiting.delete(id); w.writeHead(200, cors); w.end(body); } else queued.set(id, [...(queued.get(id) ?? []), body]);
        res.writeHead(200, cors);
        res.end();
      });
      return;
    }
    const file = kind === 'python' && PYODIDE_DIR ? path.join(PYODIDE_DIR, path.basename(id ?? '')) : '';
    if (file && fs.existsSync(file)) { res.writeHead(200, { ...cors, 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream' }); fs.createReadStream(file).pipe(res); }
    else { res.writeHead(404, cors); res.end(); }
  });
  return new Promise((resolve) => server.listen(RT_PORT, '127.0.0.1', () => resolve(server)));
}

const URL = process.env.URL || 'http://127.0.0.1:1420/';
const OUT = process.env.OUT || require('os').tmpdir();

const mock = () => {
  const calls = [];
  window.__calls = calls;
  const files = {
    '/ws/main.py': 'name = input("Nama: ")\nprint(f"Halo {name}")\n',
    '/ws/src/App.java': 'package com.demo;\n\npublic class App {\n  public static void main(String[] a) {\n    System.out.println("hi");\n  }\n}\n',
    '/ws/notes.md': '# Catatan\n\n- **tebal** dan `kode`\n',
  };
  const entry = (p, isDir) => ({ name: p.split('/').pop(), path: p, isDir, size: isDir ? 0 : 10, modifiedMs: 0 });
  const tree = {
    '/ws': [entry('/ws/src', true), entry('/ws/main.py', false), entry('/ws/notes.md', false)],
    '/ws/src': [entry('/ws/src/App.java', false)],
  };
  let channel = null;
  const send = (data, extra = {}) => {
    if (!channel) return;
    window['_' + channel.id]({ index: channel.n++, message: { sessionId: 'term-1', data, eof: false, exitCode: null, ...extra } });
  };
  window.__ptySend = send;
  let installed = false;
  const android = /Android/.test(navigator.userAgent);
  const androidCatalog = () => ({
    platform: 'android-aarch64', manifestVersion: 'builtin-2026.12', fromCache: false, remoteError: null,
    runtimes: [
      { id: 'python', name: 'Python', version: '3.14', variant: 'wasm', status: installed ? 'installed' : 'not_installed', archiveSizeBytes: 13530536, installedSizeBytes: 13530536, installPath: null, binaryPath: null, description: 'Jalan langsung di HP (WebAssembly). Unduh sekali, lalu bisa dipakai offline.', available: true },
      { id: 'java', name: 'Java', version: '21', variant: 'ecj-art', status: 'builtin', archiveSizeBytes: 0, installedSizeBytes: 0, installPath: null, binaryPath: null, description: 'Java 21 (ECJ) jalan di mesin Java bawaan Android, tanpa unduhan.', available: true },
      { id: 'node', name: 'JavaScript', version: 'bawaan', variant: 'webview', status: 'builtin', archiveSizeBytes: 0, installedSizeBytes: 0, installPath: null, binaryPath: null, description: 'Jalan langsung di dalam app, tanpa unduhan.', available: true },
    ],
  });
  const catalog = () => (android ? androidCatalog() : {
    platform: 'darwin-x86_64', manifestVersion: 'builtin-2026.12', fromCache: false, remoteError: null,
    runtimes: [
      { id: 'python', name: 'Python', version: '3.12.8', variant: 'native', status: installed ? 'installed' : 'not_installed', archiveSizeBytes: 18500000, installedSizeBytes: 0, installPath: null, binaryPath: null, description: 'Portable CPython 3.12 siap pakai tanpa setup PATH.', available: true },
      { id: 'java', name: 'Java', version: '21.0.5-slim', variant: 'jlink', status: 'not_installed', archiveSizeBytes: 54000000, installedSizeBytes: 0, installPath: null, binaryPath: null, description: 'OpenJDK 21 slim (termasuk javac & java).', available: true },
      { id: 'node', name: 'JavaScript / Node.js', version: '22.24.0', variant: 'official', status: 'not_installed', archiveSizeBytes: 51311203, installedSizeBytes: 300000000, installPath: null, binaryPath: null, description: 'Node.js 22 LTS resmi dari nodejs.org (node + npm).', available: true },
      ...['cpp', 'go', 'rust', 'swift'].map((id) => ({ id, name: id, version: 'planned', variant: 'official', status: 'coming_soon', archiveSizeBytes: 0, installedSizeBytes: 0, installPath: null, binaryPath: null, description: 'Segera hadir.', available: false })),
    ],
  });
  const listeners = {};
  window.__listeners = listeners;
  const currentSettings = {
    theme: 'onedark', reducedMotion: false, editorFontFamily: 'default', editorFontSize: 14, editorLineHeight: 16,
    tabSize: 4, useSpaces: true, wordWrap: false, lineNumbers: true, highlightActiveLine: true, autoCloseBrackets: true,
    autocomplete: true, renderWhitespace: false, autoSave: false, autoSaveDelayMs: 500, trimTrailingWhitespace: false,
    insertFinalNewline: false, terminalFontSize: 13, terminalCursorBlink: true, autoSaveOnRun: true, clearTerminalOnRun: false,
  };
  const handlers = {
    'plugin:event|listen': ({ event, handler }) => { listeners[event] = handler; return 1; },
    'plugin:event|unlisten': () => null,
    'plugin:dialog|open': () => '/ws',
    'plugin:dialog|save': () => '/ws/untitled.py',
    // autoSave starts off here so the older steps can observe dirty tabs; a later step turns it on.
    settings_get: () => ({ ...currentSettings }),
    settings_update: ({ settings }) => { Object.assign(currentSettings, settings); return { ...currentSettings }; },
    close_workspace: () => null,
    open_new_window: ({ folder }) => { window.__newWindows = [...(window.__newWindows ?? []), folder]; return null; },
    startup_folder: () => null,
    menu_set_auto_save: () => null,
    webrun_stdin: ({ runId, line }) => fetch(`http://127.0.0.1:8702/input/${runId}`, { method: 'POST', body: line ?? '' }).then(() => null),
    webrun_end: () => null,
    // Java on Android: compile → started → program output; stdin answers the prompt.
    java_run: ({ path, onEvent }) => {
      let n = 0;
      const emit = (message) => window['_' + onEvent.id]({ index: n++, message });
      window.__javaEmit = emit;
      window.__javaRunPath = path;
      setTimeout(() => emit({ type: 'status', text: 'Mengompilasi Java…' }), 50);
      setTimeout(() => { emit({ type: 'started' }); emit({ type: 'stdout', text: 'Siapa namamu? ' }); }, 200);
      return 'java-1';
    },
    java_stdin: ({ runId, line }) => {
      if (runId !== 'java-1') throw { code: 'NOT_FOUND', message: runId, detail: null };
      window.__javaEmit({ type: 'stdout', text: `Halo, ${line}!\n` });
      setTimeout(() => window.__javaEmit({ type: 'exit', code: 0 }), 30);
      return null;
    },
    java_stop: () => null,
    app_check_update: () => ({ current: '0.1.0', latest: '0.2.0', newer: true, url: 'https://github.com/Nazca13/Lazy-Editor/releases/tag/v0.2.0' }),
    'plugin:opener|open_url': ({ url }) => { window.__opened = url; return null; },
    session_get: () => ({ lastWorkspace: null, openTabs: [], activeTab: null, sidebarOpen: true, sidebarWidth: 240, terminalOpen: false, terminalHeight: 230 }),
    session_save: ({ session }) => session,
    runtime_get_catalog: () => catalog(),
    runtime_install: ({ runtimeId }) => {
      const emit = (p) => window['_' + listeners['runtime://progress']]({ event: 'runtime://progress', id: 1, payload: p });
      const base = { runtimeId, downloadedBytes: 0, totalBytes: 18500000, percent: 0, speedBytesPerSec: 0, message: '', errorCode: null };
      setTimeout(() => emit({ ...base, phase: 'downloading', downloadedBytes: 9250000, percent: 50, speedBytesPerSec: 3000000, message: 'Mengunduh' }), 100);
      setTimeout(() => emit({ ...base, phase: 'extracting', percent: 100, message: 'Mengekstrak runtime...' }), 300);
      setTimeout(() => { installed = true; emit({ ...base, phase: 'completed', percent: 100, message: 'Python 3.12.8 siap dipakai.' }); }, 500);
      return { started: true, runtimeId };
    },
    set_workspace: () => ({ rootPath: '/ws', name: 'ws', entries: tree['/ws'] }),
    list_dir: ({ dirPath }) => tree[dirPath] ?? [],
    read_file: ({ path }) => ({ path, content: files[path] ?? '', size: 10, lineEnding: 'lf', warning: null }),
    write_file: ({ path, content }) => { files[path] = content; return { path, bytesWritten: content.length, modifiedMs: 1 }; },
    sample_workspace: () => { window.__samples = (window.__samples ?? 0) + 1; return { path: '/ws' }; },
    projects_list: () => [{ name: 'Contoh', path: '/ws' }],
    project_create: ({ name }) => { window.__created = name; return { path: '/ws' }; },
    register_single_file: ({ path }) => ({ path, isDir: !/\.[a-z]+$/i.test(path) }),
    list_all_files: () => ({ truncated: false, files: Object.keys(files).map((p) => ({ relPath: p.slice(4), absPath: p })) }),
    search_in_workspace: ({ query }) => ({ totalMatches: 1, truncated: false, elapsedMs: 3, results: [{ absPath: '/ws/src/App.java', relPath: 'src/App.java', line: 5, column: 5, preview: `System.out.println("${query}");` }] }),
    // Slow spawn (like a low-end phone); write/resize before it finishes must not happen.
    pty_spawn: ({ onOutput }) => new Promise((resolve) => setTimeout(() => {
      channel = { id: onOutput.id, n: 0 };
      setTimeout(() => send('user@mac ws % '), 50);
      resolve({ ok: true });
    }, 300)),
    pty_write: ({ data }) => {
      if (!channel) throw { code: 'NOT_FOUND', message: 'Tidak ditemukan: term-1 (write before spawn)', detail: null };
      if (data !== '\x03') send(data.replace(/\r$/, '\r\n'));
      return { ok: true };
    },
    pty_resize: () => {
      if (!channel) throw { code: 'NOT_FOUND', message: 'Tidak ditemukan: term-1 (resize before spawn)', detail: null };
      return { ok: true };
    },
    pty_kill: () => ({ killed: true }),
    runner_detect_project: () => (window.__projectMode
      ? { kind: 'node', defaultTask: 'script:dev', tasks: [{ id: 'script:dev', label: 'npm run dev' }, { id: 'script:build', label: 'npm run build' }] }
      : { kind: null, defaultTask: null, tasks: [] }),
    runner_build_command: ({ filePath, task }) => {
      if (task && task !== 'file') {
        const label = task === 'script:dev' ? 'npm run dev' : 'npm run build';
        return { language: 'project', runtimeId: 'node', command: `cd '/ws' && '/usr/local/bin/npm' 'run' '${task.slice(7)}'\r`, displayLabel: `${label} • ws` };
      }
      if (!installed) throw { code: 'RUNTIME_NOT_INSTALLED', message: 'Runtime python belum terpasang.', detail: 'python' };
      return { language: 'python', runtimeId: 'python', command: `PYTHONUNBUFFERED=1 '/rt/python3' '${filePath}'\r`, displayLabel: 'Python 3.12.8 • main.py' };
    },
  };
  let cbId = 1;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
    transformCallback: (cb) => { const id = cbId++; window['_' + id] = cb; return id; },
    unregisterCallback: (id) => { delete window['_' + id]; },
    convertFileSrc: (p, protocol) => (protocol === 'lazyrt' ? `http://127.0.0.1:8702/${p}` : p),
    invoke: async (cmd, args) => {
      calls.push([cmd, args]);
      const h = handlers[cmd];
      if (!h) throw { code: 'MOCK_MISSING', message: `no mock for ${cmd}`, detail: null };
      return h(args ?? {});
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
};

(async () => {
  const rtServer = await startRuntimeServer();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1160, height: 740 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`http ${r.status()} ${r.url()}`); });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.addInitScript(mock);
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const step = (msg) => console.log(`✓ ${msg}`);
  const calls = (cmd) => page.evaluate((c) => window.__calls.filter(([n]) => n === c).map(([, a]) => a), cmd);

  await page.goto(URL);
  await page.waitForSelector('#welcome:not(.is-hidden)');
  await page.waitForTimeout(400);
  await shot('01-welcome');
  step('welcome screen rendered');

  await page.click('#welcome [data-action="open-folder"]');
  await page.waitForSelector('.file-tree__row[data-path="/ws/main.py"]');
  step('open folder → tree root rendered');

  await page.click('.file-tree__row[data-path="/ws/src"]');
  await page.waitForSelector('.file-tree__row[data-path="/ws/src/App.java"]');
  step('lazy folder expansion');
  const pyIcon = await page.$eval('.file-tree__row[data-path="/ws/main.py"] .file-tree__icon', (el) => el.innerHTML);
  if (!pyIcon.includes('#3776AB')) throw new Error('.py row lacks the Python icon');
  step('file-type icons (Python logo on .py)');

  await page.click('.file-tree__row[data-path="/ws/main.py"]');
  await page.waitForSelector('.tab.is-active[data-path="/ws/main.py"]');
  await page.waitForSelector('.cm-content:has-text("Halo")');
  await page.click('.file-tree__row[data-path="/ws/src/App.java"]');
  await page.waitForSelector('.tab.is-active[data-path="/ws/src/App.java"]');
  await page.waitForTimeout(300);
  const javaHighlighted = await page.evaluate(() => document.querySelectorAll('.cm-content span[class^="ͼ"]').length);
  if (!javaHighlighted) throw new Error('Java syntax highlighting not applied');
  step(`two tabs open, Java highlighted (${javaHighlighted} spans)`);

  // Edit → dirty dot → save
  await page.click('.cm-content');
  await page.keyboard.press('Meta+End');
  await page.keyboard.type('// edit\n');
  await page.waitForSelector('.tab.is-dirty[data-path="/ws/src/App.java"]');
  await page.keyboard.press('Meta+s');
  await page.waitForSelector('.tab[data-path="/ws/src/App.java"]:not(.is-dirty)');
  const writes = await calls('write_file');
  if (!writes.at(-1).content.includes('// edit')) throw new Error('saved content missing edit');
  step('edit → dirty dot → Cmd+S saves & clears dot');

  // Tab switch keeps undo history per tab
  await page.click('.tab[data-path="/ws/main.py"]');
  await page.click('.tab[data-path="/ws/src/App.java"]');
  await page.click('.cm-content');
  await page.keyboard.press('Meta+z');
  await page.waitForSelector('.tab.is-dirty[data-path="/ws/src/App.java"]');
  step('undo history survives tab switch');
  const indicator = await page.$eval('#tab-indicator', (el) => el.style.transform);
  if (!indicator.includes('scaleX')) throw new Error('tab indicator not positioned');
  step(`tab indicator ${indicator}`);
  await shot('02-editor');
  if (process.env.THEME_SHOTS) {
    for (const t of ['onedark', 'aurora', 'midnight', 'arctic', 'mocha', 'paper', 'sepia']) {
      await page.evaluate((id) => { document.documentElement.dataset.theme = id; }, t);
      await page.waitForTimeout(120);
      await shot(`theme-${t}`);
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = 'onedark'; });
  }

  // Close dirty tab → Save/Don't Save/Cancel dialog
  await page.keyboard.press('Meta+w');
  await page.waitForSelector('.modal-scrim.is-open .modal__title:has-text("Perubahan belum disimpan")');
  await shot('03-unsaved-dialog');
  await page.click('.modal-scrim.is-open button:has-text("Batal")');
  await page.waitForTimeout(300);
  if (!(await page.$('.tab[data-path="/ws/src/App.java"]'))) throw new Error('tab closed despite cancel');
  step('dirty close prompts and Cancel keeps the tab');

  // Run python: runtime missing → install prompt → install → run
  await page.click('.tab[data-path="/ws/main.py"]');
  await page.keyboard.press('F5');
  await page.waitForSelector('.modal-scrim.is-open .modal__title:has-text("Python belum aktif")');
  await shot('04-install-prompt');
  await page.click('.modal-scrim.is-open button:has-text("Pasang & Jalankan")');
  await page.waitForSelector('.runtime-card');
  await page.waitForSelector('#run-btn.is-running', { timeout: 5000 });
  const ptyWrites = await calls('pty_write');
  if (!ptyWrites.some((a) => a.data.includes("/rt/python3"))) throw new Error('run command not sent to PTY');
  await page.waitForTimeout(300);
  await shot('05-running');
  step('F5 → install prompt → install → command typed into PTY, button = Stop');

  await page.evaluate(() => window.__ptySend('Nama: \x1b]7770;0\x07'));
  await page.waitForSelector('#run-btn:not(.is-running)');
  const visibleOsc = await page.evaluate(() => document.querySelector('.xterm-rows')?.textContent.includes('7770'));
  if (visibleOsc) throw new Error('OSC marker leaked into terminal output');
  step('OSC 7770 swallowed → button back to Run');

  // Run that crashes → Problems (badge, status bar, jump) + Output log
  await page.keyboard.press('F5');
  await page.waitForSelector('#run-btn.is-running');
  await page.evaluate(() => window.__ptySend('Traceback (most recent call last):\r\n  File "/ws/main.py", line 2, in <module>\r\nNameError: name \'nme\' is not defined\r\n\x1b]7770;1\x07'));
  await page.waitForSelector('#run-btn:not(.is-running)');
  await page.waitForFunction(() => document.getElementById('problems-badge').textContent === '1');
  await page.click('[data-panel-view="problems"]');
  await page.waitForSelector('.problem:has-text("NameError")');
  await shot('09-problems');
  await page.click('.problem');
  await page.waitForSelector('.tab.is-active[data-path="/ws/main.py"]');
  await page.click('[data-panel-view="output"]');
  await page.waitForSelector('.output-line--err:has-text("Gagal")');
  await shot('10-output');
  await page.click('[data-panel-view="terminal"]');
  step('Run error → Problems (badge, click jumps to line) + Output log (exit 1)');

  // Smart Run: a Node project runs its dev script without typing anything
  await page.evaluate(() => { window.__projectMode = true; document.dispatchEvent(new CustomEvent('lazy:tree:refreshed')); });
  await page.waitForFunction(() => document.getElementById('run-btn').title.includes('npm run dev'));
  await page.keyboard.press('F5');
  await page.waitForFunction(() => window.__calls.some(([c, a]) => c === 'pty_write' && a.data.includes("'run' 'dev'")));
  await page.waitForSelector('#run-btn.is-running');
  await page.evaluate(() => window.__ptySend('\x1b]7770;0\x07'));
  await page.waitForSelector('#run-btn:not(.is-running)');
  step('Smart Run: Node project detected → F5 runs "npm run dev" (no typing)');
  await page.click('#run-menu-btn');
  await page.waitForSelector('.app-menu__item:has-text("npm run build")');
  await shot('12-run-menu');
  await page.click('.app-menu__item:has-text("Jalankan file aktif")');
  await page.waitForFunction(() => window.__calls.filter(([c]) => c === 'runner_build_command').at(-1)[1].task === 'file');
  await page.waitForSelector('#run-btn.is-running');
  await page.evaluate(() => window.__ptySend('\x1b]7770;0\x07'));
  await page.waitForSelector('#run-btn:not(.is-running)');
  const remembered = await page.evaluate(() => JSON.parse(localStorage.getItem('lazy.runChoice'))['/ws']);
  if (remembered !== 'file') throw new Error('run choice not remembered');
  await page.evaluate(() => { localStorage.removeItem('lazy.runChoice'); window.__projectMode = false; document.dispatchEvent(new CustomEvent('lazy:tree:refreshed')); });
  step('Run ▾ menu lists project scripts; choosing "file" runs the active file and is remembered');

  // Search panel
  await page.keyboard.press('Meta+Shift+f');
  await page.fill('#search-input', 'hi');
  await page.waitForSelector('.search-results__hit');
  await page.click('.search-results__hit');
  await page.waitForTimeout(200);
  step('workspace search → result opens file');

  // Quick open
  await page.keyboard.press('Meta+p');
  await page.waitForSelector('.picker__item');
  await page.keyboard.type('notes');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.tab.is-active[data-path="/ws/notes.md"]');
  step('Quick Open fuzzy → Enter opens file');

  // Command palette → theme switch
  await page.keyboard.press('Meta+Shift+p');
  await page.waitForSelector('.picker__item');
  await page.keyboard.type('tema');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.picker__item:has-text("Paper")');
  await page.keyboard.type('paper');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'paper'); // live preview
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const saved = (await calls('settings_update')).at(-1);
  if (saved?.settings?.theme !== 'paper') throw new Error('theme pick not persisted');
  await shot('06-paper-theme');
  step('Command Palette → theme picker previews + saves paper');

  // Drag & drop a file onto the window
  await page.evaluate(() => window['_' + window.__listeners['tauri://drag-drop']]({ event: 'tauri://drag-drop', id: 1, payload: { paths: ['/ws/src/App.java'], position: { x: 10, y: 10 } } }));
  await page.waitForSelector('.tab.is-active[data-path="/ws/src/App.java"]');
  step('drag & drop file → opens in a tab');

  // Settings modal with theme gallery
  await page.click('.activitybar [data-action="open-settings"]');
  await page.waitForSelector('.modal-scrim.is-open .theme-card[data-theme="mocha"]');
  await page.click('.theme-card[data-theme="mocha"]');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'mocha');
  await page.waitForTimeout(500);
  await shot('08-settings');
  await page.keyboard.press('Escape');
  step('Settings → theme gallery switches to Mocha with fade');

  // Runtime manager
  await page.click('[data-action="open-runtimes"]');
  await page.waitForSelector('.modal-scrim.is-open .runtime-card');
  await page.waitForTimeout(400);
  await shot('07-runtime-manager');
  await page.keyboard.press('Escape');
  const cards = await page.$$eval('.runtime-card', (els) => els.map((e) => e.textContent));
  if (!cards.some((t) => t.includes('Node.js') && t.includes('Pasang'))) throw new Error('Node.js should be installable');
  if (!['cpp', 'go', 'rust', 'swift'].every((id) => cards.some((t) => t.startsWith(id) || t.includes(id)))) throw new Error('coming-soon runtimes missing');
  step('Runtime Manager opens & closes with Escape; Node.js installable, C/C++/Go/Rust/Swift coming soon');

  // Native menu events (macOS menu bar) → Save All, Auto Save, Close Folder
  const menu = (id) => page.evaluate((x) => window['_' + window.__listeners['lazy://menu']]({ event: 'lazy://menu', id: 1, payload: x }), id);
  await page.click('.tab[data-path="/ws/main.py"]');
  await page.click('.cm-content');
  await page.keyboard.press('Meta+End');
  await page.keyboard.type('# menu');
  await page.waitForSelector('.tab.is-dirty');
  await menu('save-all');
  await page.waitForFunction(() => !document.querySelector('.tab.is-dirty'));
  step('menu: Save All saves every dirty tab');
  await menu('auto-save');
  await page.waitForFunction(() => document.getElementById('status-autosave').textContent === 'Auto Save');
  const before = (await calls('write_file')).length;
  await page.click('.cm-content');
  await page.keyboard.type('x');
  await page.waitForFunction((n) => window.__calls.filter(([c]) => c === 'write_file').length > n, before, { timeout: 5000 });
  if (await page.$('.tab.is-dirty')) throw new Error('auto save left the tab dirty');
  step('Auto Save on: typing saves by itself after the delay');
  await menu('new-window');
  await page.waitForFunction(() => window.__newWindows?.length === 1);
  await menu('duplicate-workspace');
  await page.waitForFunction(() => window.__newWindows?.[1] === '/ws');
  step('menu: New Window / Duplicate Workspace start a new window (empty / same folder)');

  // Settings: search + live toggle
  await page.keyboard.press('Meta+,');
  await page.waitForSelector('.modal-scrim.is-open .setting-row');
  await page.fill('.settings__search', 'nomor');
  const visibleRows = await page.$$eval('.setting-row:not(.is-hidden)', (els) => els.length);
  if (visibleRows !== 1) throw new Error(`settings search should show 1 row, got ${visibleRows}`);
  await page.click('#setting-lineNumbers');
  await page.waitForFunction(() => !document.querySelector('.cm-lineNumbers'));
  await page.fill('.settings__search', '');
  await shot('11-settings');
  await page.keyboard.press('Escape');
  step('Settings: search filters rows; turning off line numbers applies live');

  // Version is visible and About / Check for Updates work
  const statusVersion = await page.textContent('#status-version');
  const pkgVersion = require('../../package.json').version;
  // The quiet startup check (mock: a newer release) may already have appended "→ x.y.z".
  if (!statusVersion.startsWith(`v${pkgVersion}`)) throw new Error(`status bar version ${statusVersion} != v${pkgVersion}`);
  await page.click('#status-version');
  await page.waitForSelector(`.modal-scrim.is-open .about__version:has-text("Versi ${pkgVersion}")`);
  await shot('13-about');
  await page.click('.modal-scrim.is-open button:has-text("Periksa pembaruan")');
  await page.waitForSelector('.toast-item:has-text("0.2.0 tersedia")');
  await page.click('.toast-item:has-text("0.2.0 tersedia")');
  await page.waitForFunction(() => window.__opened?.includes('/releases/tag/v0.2.0'));
  await page.keyboard.press('Escape');
  // The update stays visible after the toast: dot on ☰, version badge, menu entry.
  await page.waitForSelector('#app-menu-btn.has-update', { state: 'attached' });
  if (!(await page.textContent('#status-version')).includes('→ 0.2.0')) throw new Error('status bar does not show the update');
  await page.evaluate(() => { window.__opened = ''; });
  await page.click('#status-version');
  await page.click('.modal-scrim.is-open .about__update');
  await page.waitForFunction(() => window.__opened?.includes('/releases/tag/v0.2.0'));
  step(`version v${pkgVersion} in status bar + About; update check toast, status bar badge and About button open the release page`);

  await menu('close-folder');
  await page.waitForFunction(() => !document.getElementById('tree-empty').classList.contains('is-hidden') && !document.querySelector('.file-tree__row'));
  if (await page.$('.tab')) throw new Error('close folder should close its tabs');
  step('menu: Close Folder closes tabs and empties the explorer');

  // Sidebar toggle
  await page.keyboard.press('Meta+b');
  await page.waitForFunction(() => document.getElementById('app').classList.contains('sidebar-collapsed'));
  await page.keyboard.press('Meta+b');
  await page.waitForFunction(() => !document.getElementById('app').classList.contains('sidebar-collapsed'));
  step('sidebar toggles (layout applied after transition)');

  const blur = await page.evaluate(() => [...document.querySelectorAll('*')].filter((el) => {
    const cs = getComputedStyle(el);
    return (cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.filter && cs.filter.includes('blur'));
  }).length);
  if (blur) throw new Error(`${blur} elements use blur`);
  step('zero blur filters in DOM');

  // ---------- Phone layout (Android UA, touch) ----------
  // No hasTouch/isMobile: Android with a hardware keyboard reports pointer: fine, and
  // the touch UI must still appear (regression found on the emulator).
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36',
  });
  const mp = await phone.newPage();
  mp.on('pageerror', (e) => errors.push(`phone pageerror: ${e.message}`));
  mp.on('console', (m) => { if (m.type() === 'error') errors.push(`phone console: ${m.text()}`); });
  await mp.addInitScript(mock);
  await mp.goto(URL);
  await mp.waitForSelector('#welcome:not(.is-hidden)');
  await mp.waitForTimeout(300);
  const navBottom = await mp.$eval('.activitybar', (el) => Math.round(el.getBoundingClientRect().bottom));
  if (navBottom !== 844) throw new Error(`activity bar not at the bottom (bottom=${navBottom})`);
  if (!(await mp.$eval('#app', (el) => el.classList.contains('sidebar-collapsed')))) throw new Error('phone should start with drawer closed');
  await mp.screenshot({ path: path.join(OUT, 'p1-phone-welcome.png') });
  step('phone: bottom navigation, drawer closed on start');

  await mp.click('#welcome [data-action="open-sample"]');
  await mp.waitForSelector('.tab.is-active[data-path="/ws/hello.py"]');
  step('phone: "Coba contoh" opens sample workspace + hello.py');

  await mp.click('.activitybar [data-sidebar-view="explorer"]');
  await mp.waitForFunction(() => !document.getElementById('app').classList.contains('sidebar-collapsed'));
  await mp.waitForTimeout(300);
  await mp.screenshot({ path: path.join(OUT, 'p2-phone-drawer.png') });
  await mp.click('.file-tree__row[data-path="/ws/main.py"]');
  await mp.waitForSelector('.tab.is-active[data-path="/ws/main.py"]');
  await mp.waitForFunction(() => document.getElementById('app').classList.contains('sidebar-collapsed'));
  step('phone: drawer opens, tapping a file opens it and closes the drawer');

  await mp.click('.cm-content');
  await mp.waitForSelector('.keybar .keybar__key');
  if (!(await mp.$eval('#keybar', (el) => el.getBoundingClientRect().height > 0))) throw new Error('symbol bar hidden while editing');
  if (await mp.$eval('.activitybar', (el) => el.getBoundingClientRect().height > 0)) throw new Error('bottom nav should hide while typing');
  await mp.keyboard.press('Control+End');
  await mp.click('.keybar__key:has-text("( )")');
  await mp.keyboard.type('x');
  const tail = await mp.evaluate(() => document.querySelector('.cm-content').textContent.slice(-3));
  if (tail !== '(x)') throw new Error(`symbol bar insert wrong: ${tail}`);
  await mp.screenshot({ path: path.join(OUT, 'p3-phone-editor.png') });
  step('phone: symbol bar shows while editing (nav hidden) and inserts "()" with caret inside');
  await mp.click('#tab-list .tab.is-active'); // blur the editor
  await mp.$eval('.cm-content', (el) => el.blur());
  await mp.waitForFunction(() => document.querySelector('.activitybar').getBoundingClientRect().height > 0);
  step('phone: bottom nav returns when the editor loses focus');

  // Run on Android: install Python (WebAssembly) once, then it runs in the app.
  await mp.click('#run-btn');
  await mp.waitForSelector('.modal-scrim.is-open .modal__title:has-text("Pasang Python untuk HP")');
  await mp.waitForTimeout(300);
  await mp.screenshot({ path: path.join(OUT, 'p4-phone-install.png') });
  await mp.click('.modal-scrim.is-open button:has-text("Pasang & Jalankan")');
  await mp.waitForSelector('.panel-terminal[data-view="run"] .run-head:not(.is-hidden)');
  if (PYODIDE_DIR) {
    await mp.waitForSelector('.run-input:not(.is-hidden)', { timeout: 120000 });
    if (!(await mp.textContent('.run-console__out')).includes('Nama: ')) throw new Error('input() prompt not shown');
    await mp.screenshot({ path: path.join(OUT, 'p4-phone-input.png') });
    await mp.waitForTimeout(2000); // past one 202 re-poll
    await mp.fill('.run-input__field', 'Budi');
    await mp.keyboard.press('Enter');
    await mp.waitForSelector('.run-head[data-state="err"]', { timeout: 30000 }); // the "(x)" typed earlier → NameError
    const out = await mp.textContent('.run-console__out');
    if (!out.includes('Halo Budi') || !out.includes("NameError: name 'x' is not defined")) throw new Error(`unexpected run output:\n${out}`);
    if (out.includes('_pyodide') || out.includes('__lazy_run')) throw new Error('traceback shows LazyEditor internals');
    await mp.waitForFunction(() => document.getElementById('problems-badge').textContent === '1');
    if (await mp.$('.panel-terminal.is-running')) throw new Error('Stop still shown after the run ended');
    await mp.screenshot({ path: path.join(OUT, 'p4-phone-run.png') });
    // Second run: Python is already loaded and input() must reach this run, not the first.
    await mp.click('#run-btn');
    await mp.waitForSelector('.run-input:not(.is-hidden)', { timeout: 30000 });
    await mp.fill('.run-input__field', 'Ani');
    await mp.keyboard.press('Enter');
    await mp.waitForSelector('.run-head[data-state="err"]', { timeout: 30000 });
    if (!(await mp.textContent('.run-console__out')).includes('Halo Ani')) throw new Error('second run did not get its input');
    step('phone: Run installs Python once, input() asks inline, output + traceback in Run panel, Problems updated; second run reuses Python');
  } else {
    await mp.click('.panel-terminal[data-view="run"] [data-action="stop"]');
    await mp.waitForSelector('.run-head[data-state="idle"]');
    step('phone: Run installs Python once and opens the Run panel (set PYODIDE_DIR to execute real Python)');
  }


  await mp.keyboard.press('Control+n');
  await mp.waitForSelector('.tab.is-active[data-path^="untitled:"]');
  await mp.keyboard.type('print(1)');
  await mp.keyboard.press('Control+s');
  await mp.waitForSelector('.modal-scrim.is-open .modal__title:has-text("Simpan file")');
  await mp.fill('.modal-scrim.is-open input', 'baru.py');
  await mp.click('.modal-scrim.is-open button:has-text("Simpan")');
  await mp.waitForSelector('.tab.is-active[data-path="/ws/baru.py"]');
  step('phone: new file → Save asks for a name and saves inside the project');

  await mp.keyboard.press('Control+n');
  await mp.waitForSelector('.tab.is-active[data-path^="untitled:"]');
  await mp.evaluate(() => {
    const view = document.querySelector('.cm-content').cmView?.view;
    if (view) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'console.log("halo", 1 + 1);\nconst n = prompt("Angka? ");\nconsole.log({ dobel: Number(n) * 2 });\n' } });
  });
  if (!(await mp.evaluate(() => document.querySelector('.cm-content').textContent.includes('prompt')))) {
    await mp.click('.cm-content');
    await mp.keyboard.insertText('console.log("halo", 1 + 1);\nconst n = prompt("Angka? ");\nconsole.log({ dobel: Number(n) * 2 });\n');
  }
  await mp.click('#run-btn');
  await mp.waitForSelector('.modal-scrim.is-open .modal__title:has-text("Simpan file")');
  await mp.fill('.modal-scrim.is-open input', 'tes.js');
  await mp.click('.modal-scrim.is-open button:has-text("Simpan")');
  await mp.waitForSelector('.run-input:not(.is-hidden)', { timeout: 20000 });
  await mp.fill('.run-input__field', '21');
  await mp.keyboard.press('Enter');
  await mp.waitForSelector('.run-head[data-state="ok"]', { timeout: 20000 });
  const jsOut = await mp.textContent('.run-console__out');
  if (!jsOut.includes('halo 2') || !jsOut.includes('"dobel": 42')) throw new Error(`unexpected JS output:\n${jsOut}`);
  await mp.screenshot({ path: path.join(OUT, 'p4-phone-js.png') });
  step('phone: JavaScript runs in the app without install, prompt() answered in the Run panel');

  await mp.click('.activitybar [data-sidebar-view="explorer"]');
  await mp.waitForFunction(() => !document.getElementById('app').classList.contains('sidebar-collapsed'));
  if (!(await mp.$('.file-tree__row[data-path="/ws/src/App.java"]'))) await mp.click('.file-tree__row[data-path="/ws/src"]');
  await mp.click('.file-tree__row[data-path="/ws/src/App.java"]');
  await mp.waitForSelector('.tab.is-active[data-path="/ws/src/App.java"]');
  await mp.click('#run-btn');
  await mp.waitForSelector('.run-input:not(.is-hidden)', { timeout: 10000 });
  await mp.fill('.run-input__field', 'Sari');
  await mp.keyboard.press('Enter');
  await mp.waitForSelector('.run-head[data-state="ok"]', { timeout: 10000 });
  const javaOut = await mp.textContent('.run-console__out');
  if (!javaOut.includes('Siapa namamu? Sari') || !javaOut.includes('Halo, Sari!')) throw new Error(`unexpected Java output:\n${javaOut}`);
  if ((await mp.evaluate(() => window.__javaRunPath)) !== '/ws/src/App.java') throw new Error('java_run got the wrong file');
  await mp.screenshot({ path: path.join(OUT, 'p4-phone-java.png') });
  step('phone: Java runs in the app (ECJ + ART), Scanner input from the Run panel');

  await mp.click('#app-menu-btn');
  await mp.waitForSelector('.app-menu .app-menu__item:has-text("Simpan Semua")');
  if (await mp.$('.app-menu__item:has-text("Jendela Baru")')) throw new Error('phones must not offer New Window');
  await mp.screenshot({ path: path.join(OUT, 'p5-phone-menu.png') });
  await mp.click('.app-menu__item:has-text("Auto Save")');
  await mp.waitForFunction(() => document.getElementById('status-autosave').textContent === 'Auto Save');
  step('phone: in-app File menu (no New Window on phones), Auto Save toggle');

  // Open Folder on Android = project picker; it must never seed the sample (hello.py).
  await mp.evaluate(() => { window.__samples = 0; });
  await mp.click('#app-menu-btn');
  await mp.click('.app-menu__item:has-text("Buka Proyek")');
  await mp.waitForSelector('.picker__item:has-text("Proyek baru")');
  await mp.waitForSelector('.picker__item:has-text("Contoh")');
  await mp.screenshot({ path: path.join(OUT, 'p6-phone-projects.png') });
  await mp.click('.picker__item:has-text("Proyek baru")');
  await mp.waitForSelector('.modal-scrim.is-open .modal__title:has-text("Proyek baru")');
  await mp.fill('.modal-scrim.is-open input', 'tugas-1');
  await mp.click('.modal-scrim.is-open button:has-text("Buat")');
  await mp.waitForFunction(() => window.__created === 'tugas-1');
  await mp.waitForTimeout(200);
  if (await mp.evaluate(() => window.__samples)) throw new Error('Open Folder on Android created the sample project');
  step('phone: Buka Proyek lists projects + "Proyek baru…" (empty folder), no sample files created');

  await mp.click('.activitybar [data-action="open-runtimes"]');
  await mp.waitForSelector('.modal-scrim.is-open .runtime-card');
  await mp.waitForTimeout(350);
  const phoneCards = await mp.$$eval('.runtime-card', (els) => els.map((e) => e.textContent));
  if (!phoneCards.some((t) => t.includes('Python') && t.includes('Terpasang'))) throw new Error(`Python should be installed: ${phoneCards}`);
  if (!phoneCards.some((t) => t.includes('JavaScript') && t.includes('Bawaan'))) throw new Error('JavaScript should be built in');
  if (!phoneCards.some((t) => t.startsWith('Java ') && t.includes('Bawaan'))) throw new Error(`Java should be built in: ${phoneCards}`);
  if (phoneCards.some((t) => /Installed|Coming Soon/.test(t))) throw new Error('runtime labels must be Indonesian');
  await mp.screenshot({ path: path.join(OUT, 'p7-phone-runtimes.png') });
  await mp.keyboard.press('Escape');
  step('phone: Runtime Manager shows Python installed (WebAssembly), Java and JavaScript built in');
  await mp.waitForSelector('#app-menu-btn.has-update', { timeout: 15000 }); // quiet startup check runs on Android too
  await mp.evaluate(() => { window.__opened = ''; });
  await mp.click('#app-menu-btn');
  await mp.click('.app-menu__item:has-text("Update 0.2.0 tersedia")');
  await mp.waitForFunction(() => window.__opened?.includes('/releases/tag/v0.2.0'));
  step('phone: startup update check marks ☰ and its menu entry opens the download page');
  await phone.close();

  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exitCode = 1;
  } else {
    console.log('no console/page errors');
  }
  await browser.close();
  rtServer.close();
})().catch((e) => {
  console.error('FAIL:', e.message);
  process.exit(1);
});
