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

const { mock } = require('./mock.cjs');

(async () => {
  const rtServer = await startRuntimeServer();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1160, height: 740 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`http ${r.status()} ${r.url()}`); });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.addInitScript(mock);
const updateDialog = (pg) => pg.locator('.modal-scrim.is-open .modal__title:has-text("Pembaruan")');
const dismissStartupUpdate = (pg) =>
  pg.addLocatorHandler(updateDialog(pg), () => pg.click('.modal-scrim.is-open:has(.modal__title:has-text("Pembaruan")) button:has-text("Batal")'));
await dismissStartupUpdate(page);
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
  await page.click('.file-tree__row[data-path="/ws/kosong"]');
  await page.waitForSelector('.file-tree__children[data-for="/ws/kosong"] .file-tree__empty-action');
  step('lazy folder expansion; an empty folder says so and offers File baru / Folder baru');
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

  // Tabs: drag reorder (persisted), context menu "Tutup yang lain" (asks for the dirty one), Mod+Shift+T reopen
  const tabOrder = () => page.$$eval('#tab-list .tab', (els) => els.map((el) => el.dataset.path));
  await page.click('.file-tree__row[data-path="/ws/notes.md"]');
  await page.waitForSelector('.tab.is-active[data-path="/ws/notes.md"]');
  const before3 = await tabOrder();
  if (before3.join() !== '/ws/main.py,/ws/src/App.java,/ws/notes.md') throw new Error(`unexpected tab order ${before3}`);
  const tabBox = async (p) => page.locator(`.tab[data-path="${p}"]`).boundingBox();
  const from = await tabBox('/ws/notes.md');
  const target = await tabBox('/ws/main.py');
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x - 40, from.y + from.height / 2, { steps: 6 });
  await page.mouse.move(target.x + 10, from.y + from.height / 2, { steps: 8 });
  const dragTransform = await page.$eval('.tab.is-dragging', (el) => el.style.transform);
  if (!dragTransform.includes('translate3d')) throw new Error('dragged tab does not follow the pointer via transform');
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('#tab-list .tab')?.dataset.path === '/ws/notes.md');
  const after3 = await tabOrder();
  if (after3.join() !== '/ws/notes.md,/ws/main.py,/ws/src/App.java') throw new Error(`drag order ${after3}`);
  await page.waitForFunction(() => {
    const saves = window.__calls.filter(([c]) => c === 'session_save');
    return saves.length && saves.at(-1)[1].session.openTabs.join() === '/ws/notes.md,/ws/main.py,/ws/src/App.java';
  }, null, { timeout: 5000 });
  step('drag a tab to the front: DOM order changes and the next session_save has the new order');

  await page.click('.tab[data-path="/ws/notes.md"]', { button: 'right' });
  await page.waitForSelector('.context-menu button:has-text("Salin path")');
  await shot('03b-tab-menu');
  await page.click('.context-menu button:has-text("Tutup yang lain")');
  await page.waitForSelector('.modal-scrim.is-open .modal__title:has-text("Perubahan belum disimpan")');
  await page.click('.modal-scrim.is-open button:has-text("Jangan Simpan")');
  await page.waitForFunction(() => document.querySelectorAll('#tab-list .tab').length === 1);
  if ((await tabOrder()).join() !== '/ws/notes.md') throw new Error('Tutup yang lain should leave only the clicked tab');
  step('tab menu: "Tutup yang lain" asks for the dirty tab, then leaves one tab');

  await page.keyboard.press('Meta+Shift+t');
  await page.waitForSelector('.tab[data-path="/ws/src/App.java"]');
  await page.keyboard.press('Meta+Shift+t');
  await page.waitForSelector('.tab[data-path="/ws/main.py"]');
  if (await page.$('.tab.is-dirty')) throw new Error('reopened tab must show the disk content, not the discarded edit');
  if ((await tabOrder()).join() !== '/ws/notes.md,/ws/main.py,/ws/src/App.java') throw new Error(`reopen after Tutup yang lain changed order: ${await tabOrder()}`);
  step('Mod+Shift+T reopens closed tabs (most recent first, original order), discarded edits stay discarded');
  await page.click('.tab[data-path="/ws/notes.md"]', { button: 'right' });
  await page.click('.context-menu button:has-text("Tutup di kanan")');
  await page.waitForFunction(() => document.querySelectorAll('#tab-list .tab').length === 1);
  await page.keyboard.press('Meta+Shift+t');
  await page.waitForSelector('.tab[data-path="/ws/src/App.java"]');
  await page.keyboard.press('Meta+Shift+t');
  await page.waitForSelector('.tab[data-path="/ws/main.py"]');
  if ((await tabOrder()).join() !== '/ws/notes.md,/ws/main.py,/ws/src/App.java') throw new Error(`reopen after Tutup di kanan changed order: ${await tabOrder()}`);
  step('tab menu: "Tutup di kanan", then reopen from history restores original order');

  // Closing and reopening a middle tab puts it back at its original index.
  await page.click('.tab[data-path="/ws/main.py"]');
  await page.keyboard.press('Meta+w');
  await page.waitForFunction(() => document.querySelectorAll('#tab-list .tab').length === 2);
  if ((await tabOrder()).join() !== '/ws/notes.md,/ws/src/App.java') throw new Error(`after closing middle tab: ${await tabOrder()}`);
  await page.keyboard.press('Meta+Shift+t');
  await page.waitForSelector('.tab[data-path="/ws/main.py"]');
  const reopenedMid = await tabOrder();
  if (reopenedMid.join() !== '/ws/notes.md,/ws/main.py,/ws/src/App.java') throw new Error(`middle tab reopened out of place: ${reopenedMid}`);
  step('closing and reopening a middle tab returns it to its original index');

  // Escape while dragging an inactive tab clears drag visuals, keeps order, and swallows the release click.
  const activeBeforeEsc = await page.$eval('#tab-list .tab.is-active', (el) => el.dataset.path);
  if (activeBeforeEsc === '/ws/src/App.java') throw new Error('expected /ws/src/App.java to be inactive before Esc drag test');
  const dragFrom = await tabBox('/ws/src/App.java');
  const dragTo = await tabBox('/ws/notes.md');
  await page.mouse.move(dragFrom.x + 20, dragFrom.y + dragFrom.height / 2);
  await page.mouse.down();
  await page.mouse.move(dragFrom.x - 40, dragFrom.y + dragFrom.height / 2, { steps: 6 });
  await page.mouse.move(dragTo.x + 10, dragFrom.y + dragFrom.height / 2, { steps: 8 });
  await page.waitForSelector('.tab.is-dragging[data-path="/ws/src/App.java"]');
  await page.keyboard.press('Escape');
  const afterEscState = await page.evaluate(() => ({
    dragging: !!document.querySelector('.tab.is-dragging'),
    reordering: document.getElementById('tab-list').classList.contains('is-reordering'),
    transforms: [...document.querySelectorAll('#tab-list .tab')].map((el) => el.style.transform).filter(Boolean),
  }));
  if (afterEscState.dragging || afterEscState.reordering || afterEscState.transforms.length) {
    throw new Error(`Esc did not clear drag state: ${JSON.stringify(afterEscState)}`);
  }
  await page.mouse.up();
  await page.waitForTimeout(100);
  if ((await tabOrder()).join() !== '/ws/notes.md,/ws/main.py,/ws/src/App.java') {
    throw new Error(`Esc drag changed tab order: ${await tabOrder()}`);
  }
  const activeAfterEsc = await page.$eval('#tab-list .tab.is-active', (el) => el.dataset.path);
  if (activeAfterEsc !== activeBeforeEsc) {
    throw new Error(`Esc drag release leaked a click and changed active tab from ${activeBeforeEsc} to ${activeAfterEsc}`);
  }
  step('Esc during inactive tab drag clears classes/transforms, keeps order, and swallows release click');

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

  // Outside the workspace the drop asks first (like VS Code's trust prompt).
  const drop = (paths) => page.evaluate((p) => window['_' + window.__listeners['tauri://drag-drop']]({ event: 'tauri://drag-drop', id: 1, payload: { paths: p, position: { x: 10, y: 10 } } }), paths);
  await drop(['/other/notes.txt']);
  await page.waitForSelector('.modal-scrim.is-open .modal__title:has-text("Beri akses ke folder ini?")');
  await page.click('.modal-scrim.is-open button:has-text("Hanya file ini")');
  await page.waitForSelector('.tab.is-active[data-path="/other/notes.txt"]');
  await drop(['/proj2']);
  await page.waitForSelector('.modal-scrim.is-open .modal__title:has-text("Beri akses ke folder ini?")');
  await page.click('.modal-scrim.is-open button:has-text("Batal")');
  await page.waitForSelector('.modal-scrim.is-open', { state: 'detached' });
  if ((await page.textContent('#workspace-name')) !== 'ws') throw new Error('Batal must keep the current workspace');
  step('drag & drop outside the workspace asks for access: "Hanya file ini" opens it, "Batal" keeps the workspace');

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
  const cards = await page.$$eval('.runtime-card', (els) => els.map((e) => e.textContent));
  await page.keyboard.press('Escape');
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
  await page.fill('.settings__search', 'versi');
  await page.waitForSelector('.settings__about:not(.is-hidden) .setting-row__label:has-text("LazyEditor ")');
  await page.click('.settings__about button:has-text("Periksa pembaruan")');
  await page.waitForSelector('.settings__update-status:has-text("Versi 0.2.0 tersedia")');
  await page.fill('.settings__search', '');
  await shot('11-settings');
  await page.keyboard.press('Escape');
  step('Settings: search filters rows; line numbers apply live; version + manual update check inline');

  // Version is visible and About / Check for Updates work
  const statusVersion = await page.textContent('#status-version');
  const pkgVersion = require('../../package.json').version;
  // The quiet startup check (mock: a newer release) may already have appended "→ x.y.z".
  if (!statusVersion.startsWith(`v${pkgVersion}`)) throw new Error(`status bar version ${statusVersion} != v${pkgVersion}`);
  await page.click('#status-version');
  await page.waitForSelector(`.modal-scrim.is-open .about__version:has-text("Versi ${pkgVersion}")`);
  await shot('13-about');
  await page.evaluate(() => { window.__opened = ''; });
  await page.click('.about__links button:has-text("Dukung di Ko-fi")');
  await page.waitForFunction(() => window.__opened === 'https://ko-fi.com/nazca13');
  await page.click('.about__links button:has-text("Dukung di Saweria")');
  await page.waitForFunction(() => window.__opened === 'https://saweria.co/Nazca13');
  await page.waitForSelector('.about__facts dd:has-text("3.12.1 (sistem)")');
  await page.waitForSelector('.about__facts dd:has-text("22.3.0 (LazyEditor)")');
  await page.waitForSelector('.about__facts dd:has-text("Belum terpasang")');
  await page.waitForSelector('.about__facts dt:has-text("Git") + dd:has-text("2.43.0 (sistem)")');
  await page.removeLocatorHandler(updateDialog(page)); // from here the update dialog is the thing under test
  await page.click('.modal-scrim.is-open button:has-text("Periksa pembaruan")');
  await page.waitForSelector('.modal-scrim.is-open .modal__title:has-text("Pembaruan 0.2.0 tersedia")');
  await page.click('.modal-scrim.is-open button:has-text("Perbarui sekarang")');
  await page.waitForFunction(() => window.__opened?.includes('/releases/tag/v0.2.0'));
  if (!(await calls('app_apply_update')).length) throw new Error('desktop update must try the in-app updater first');
  await page.keyboard.press('Escape');
  // The update stays visible after the toast: dot on ☰, version badge, menu entry.
  await page.waitForSelector('#app-menu-btn.has-update', { state: 'attached' });
  if (!(await page.textContent('#status-version')).includes('→ 0.2.0')) throw new Error('status bar does not show the update');
  await page.evaluate(() => { window.__opened = ''; });
  await page.click('#status-version');
  await page.click('.modal-scrim.is-open .about__update');
  await page.waitForFunction(() => window.__opened?.includes('/releases/tag/v0.2.0'));
  step(`version v${pkgVersion} in status bar + About; update dialog, status bar badge and About button open the release page`);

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
await dismissStartupUpdate(mp);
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
  // Comment key: needs a language with a comment token (main.py, not a plain untitled buffer).
  const activeLine = () => mp.evaluate(() => document.querySelector('.cm-activeLine')?.textContent ?? '');
  const lineBefore = await activeLine();
  await mp.click('.keybar__key[aria-label="Beri/hapus komentar"]');
  if (!/^#\s?/.test(await activeLine())) throw new Error(`comment key: ${JSON.stringify(await activeLine())}`);
  await mp.click('.keybar__key[aria-label="Beri/hapus komentar"]');
  if ((await activeLine()) !== lineBefore) throw new Error(`uncomment key: ${JSON.stringify(await activeLine())}`);
  step('phone: comment key toggles the line comment on and off');
  // These steps edit a scratch buffer so the Run steps below keep their program.
  await mp.keyboard.press('Control+n');
  await mp.waitForSelector('.tab.is-active[data-path^="untitled:"]');
  await mp.click('.cm-content');
  // Soft keyboard: the viewport shrinks while it is up; hiding it must blur the editor (symbol bar + nav back).
  const vp = mp.viewportSize();
  await mp.setViewportSize({ width: vp.width, height: vp.height - 300 });
  await mp.waitForTimeout(150);
  await mp.setViewportSize(vp);
  await mp.waitForFunction(() => !document.querySelector('#editor-host').contains(document.activeElement));
  await mp.waitForFunction(() => document.querySelector('.activitybar').getBoundingClientRect().height > 0);
  if (await mp.$eval('#keybar', (el) => el.getBoundingClientRect().height > 0)) throw new Error('symbol bar still visible after the keyboard went down');
  step('phone: hiding the soft keyboard blurs the editor, hides the symbol bar and brings the nav back');

  // Quick action keys (same scrollable row): comment, duplicate/delete line, outdent, save.
  await mp.click('.cm-content');
  await mp.keyboard.type('abc');
  const lines = () => mp.evaluate(() => document.querySelectorAll('.cm-line').length);
  const curLine = () => mp.evaluate(() => document.querySelector('.cm-activeLine')?.textContent ?? '');
  const n0 = await lines();
  await mp.click('.keybar__key:has-text("Gandakan")');
  if ((await lines()) !== n0 + 1) throw new Error('duplicate line key did not add a line');
  await mp.click('.keybar__key:has-text("Hapus baris")');
  if ((await lines()) !== n0) throw new Error('delete line key did not remove a line');
  await mp.keyboard.press('Home');
  await mp.keyboard.type('    ');
  await mp.click('.keybar__key[aria-label="Geser kiri / outdent"]');
  if (/^\s/.test(await curLine())) throw new Error(`outdent key: ${JSON.stringify(await curLine())}`);
  await mp.click('.keybar__key:has-text("Simpan")');
  await mp.waitForSelector('.modal-scrim.is-open .modal__title:has-text("Simpan file")');
  await mp.keyboard.press('Escape');
  await mp.waitForFunction(() => !document.querySelector('.modal-scrim.is-open'));
  step('phone: quick keys duplicate line, delete line, outdent and Save (opens the save prompt)');

  // Paste from outside: a leading space (Python "unexpected indent") and curly quotes are cleaned.
  await mp.click('.cm-content');
  await mp.keyboard.press('Control+End');
  await mp.keyboard.insertText('\n');
  await mp.evaluate(async () => {
    const dt = new DataTransfer();
    dt.setData('text/plain', ' print (\u201Chalo\u201D)');
    document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  const pasted = await mp.evaluate(() => [...document.querySelectorAll('.cm-line')].map((l) => l.textContent).find((t) => t.includes('halo')));
  if (pasted !== 'print (\u201Chalo\u201D)') throw new Error(`paste not cleaned: ${JSON.stringify(pasted)} in ${JSON.stringify(await mp.evaluate(() => document.querySelector('.cm-content').innerText))}`);
  step('phone: pasted text loses its stray leading space (curly quotes stay in plain text)');

  // Tab finishes the suggestion instead of indenting.
  await mp.keyboard.press('Control+End');
  await mp.keyboard.type('pri');
  await mp.waitForSelector('.cm-tooltip-autocomplete [aria-selected="true"]'); // suggestions computed and one selected
  await mp.click('.keybar__key:has-text("Tab")');
  const accepted = await mp.evaluate(() => [...document.querySelectorAll('.cm-line')].map((l) => l.textContent).findLast((t) => t.trim()));
  if (!/^print\b/.test(accepted) || /^\s/.test(accepted) || accepted === 'pri') throw new Error(`Tab did not accept the suggestion: ${JSON.stringify(accepted)}`);
  step('phone: Tab (key and bar) accepts the autocomplete suggestion');

  await mp.keyboard.press('Control+w');
  await mp.click('.modal-scrim.is-open button:has-text("Jangan Simpan")');
  await mp.waitForSelector('.tab.is-active[data-path="/ws/main.py"]');
  // Paste into a .py file (code: true): strip invisible chars (keep ZWJ/ZWNJ), convert smart quotes.
  await mp.click('.cm-content');
  await mp.keyboard.press('Control+End');
  await mp.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', '\n\u200B\u2060\uFEFF\u00ADprint(\u201Chi \u{1F468}\u200D\u{1F4BB}\u200C\u201D, \u2018ok\u2019)');
    document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  const expectedPyPaste = 'print("hi \u{1F468}\u200D\u{1F4BB}\u200C", \'ok\')';
  const pastedPy = await mp.evaluate(() => {
    const doc = document.querySelector('.cm-content')?.cmView?.view?.state.doc;
    if (!doc) throw new Error('CodeMirror view not found on .cm-content');
    return doc.toString().split('\n').at(-1);
  });
  if (pastedPy !== expectedPyPaste) throw new Error(`code paste not cleaned: ${JSON.stringify(pastedPy)} !== ${JSON.stringify(expectedPyPaste)}`);
  await mp.click('.keybar__key[aria-label="Urungkan"]');
  await mp.waitForFunction(() => {
    const doc = document.querySelector('.cm-content')?.cmView?.view?.state.doc;
    return doc && !doc.toString().includes('ok') && doc.toString().endsWith('(x)');
  });
  step('phone: .py paste strips ZWSP/WJ/BOM/soft-hyphen, keeps ZWJ/ZWNJ, converts smart quotes');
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
    await mp.waitForSelector('.run-input:not(.is-hidden)', { timeout: 120000 }).catch(async (e) => {
      throw new Error(`${e.message.split('\n')[0]} | out=${JSON.stringify(await mp.textContent('.run-console__out'))} | doc=${JSON.stringify(await mp.evaluate(() => [...document.querySelectorAll('.cm-line')].map((l) => l.textContent).join('\n')))}`);
    });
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
    await mp.click('.panel-terminal[data-view="run"] [data-action="stop"]:visible');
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
  await mp.waitForSelector('.app-menu__item:has-text("Buka Lagi Tab yang Ditutup")');
  await mp.screenshot({ path: path.join(OUT, 'p5-phone-menu.png') });
  await mp.click('.app-menu__item:has-text("Auto Save")');
  await mp.waitForFunction(() => document.getElementById('status-autosave').textContent === 'Auto Save');
  step('phone: in-app File menu (no New Window on phones), Auto Save toggle');
  await mp.evaluate(() => document.querySelector('#tab-list .tab').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 })));
  await mp.waitForSelector('.context-menu button:has-text("Tutup di kanan")');
  const menuInside = await mp.$eval('.context-menu', (el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; });
  if (!menuInside) throw new Error('tab menu overflows the phone screen');
  await mp.keyboard.press('Escape');
  await mp.waitForFunction(() => !document.querySelector('.context-menu'));
  step('phone: tab context menu opens (long press equivalent) and fits the screen');

  // Open Folder on Android = project picker; it must never seed the sample (hello.py).
  await mp.evaluate(() => { window.__samples = 0; });
  await mp.click('#app-menu-btn');
  await mp.click('.app-menu__item:has-text("Buka Proyek")');
  await mp.waitForSelector('.picker__item:has-text("Proyek baru")');
  await mp.waitForSelector('.picker__item:has-text("Contoh")');
  // Without storage access the first row offers it; granting reopens the picker on LazyEditor/.
  await mp.click('.picker__item:has-text("Tampilkan proyek di File Manager")');
  await mp.waitForSelector('.picker__input[placeholder*="Penyimpanan internal › LazyEditor"]');
  await mp.waitForFunction(() => {
    const open = [...document.querySelectorAll('.modal-scrim.is-open .picker__item')];
    return open.length && !open.some((el) => el.textContent.includes('Tampilkan proyek di File Manager'));
  }, null, { timeout: 5000 });
  await mp.screenshot({ path: path.join(OUT, 'p6-phone-projects.png') });
  await mp.click('.picker__item:has-text("Proyek baru")');
  await mp.waitForSelector('.modal-scrim.is-open .modal__title:has-text("Proyek baru")');
  await mp.fill('.modal-scrim.is-open input', 'tugas-1');
  await mp.click('.modal-scrim.is-open button:has-text("Buat")');
  await mp.waitForFunction(() => window.__created === 'tugas-1');
  await mp.waitForTimeout(200);
  await mp.waitForFunction(() => !document.getElementById('app').classList.contains('sidebar-collapsed')); // explorer opens
  if (await mp.evaluate(() => window.__samples)) throw new Error('Open Folder on Android created the sample project');
  step('phone: Buka Proyek lists projects + "Proyek baru…", offers storage access → LazyEditor/ folder, no sample files');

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
  await mp.waitForFunction(() => window.__calls.some(([c, a]) => c === 'app_install_update' && a.url.endsWith('/v0.2.0/LazyEditor-android.apk')));
  await mp.waitForSelector('.toast-item:has-text("Ketuk Pasang")');
  step('phone: startup update check marks ☰; its menu entry downloads and installs the APK inside the app');
  await phone.close();

  // ---------- Never lose typing: flush on hide + hot-exit backup (fresh context = empty localStorage) ----------
  const hctx = await browser.newContext({ viewport: { width: 1160, height: 740 } });
  const rp = await hctx.newPage();
  rp.on('pageerror', (e) => errors.push(`backup pageerror: ${e.message}`));
  rp.on('console', (m) => { if (m.type() === 'error') errors.push(`backup console: ${m.text()}`); });
  await rp.addInitScript(mock);
  await dismissStartupUpdate(rp);
  await rp.goto(URL);
  await rp.waitForSelector('#welcome:not(.is-hidden)');
  const hide = () => rp.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const backupOf = () => rp.evaluate(() => JSON.parse(localStorage.getItem('lazyeditor.backup.v1') ?? 'null'));
  await rp.click('#welcome [data-action="new-untitled"]');
  await rp.waitForSelector('.tab.is-active[data-path^="untitled:"]');
  await rp.click('.cm-content');
  await rp.keyboard.type('halo dunia');
  if (await backupOf()) throw new Error('backup should be debounced, not written per keystroke');
  await hide();
  const stored = await backupOf();
  const untitledKey = Object.keys(stored?.entries ?? {})[0];
  if (!untitledKey?.startsWith('untitled:') || stored.entries[untitledKey].content !== 'halo dunia') throw new Error(`hide must back up the untitled buffer: ${JSON.stringify(stored)}`);
  step('hiding the page writes the untitled buffer to the hot-exit backup immediately');

  await rp.reload();
  await rp.waitForSelector(`.tab.is-active[data-path="${untitledKey}"]`);
  await rp.waitForFunction(() => document.querySelector('.cm-content')?.textContent === 'halo dunia');
  await rp.waitForSelector('.toast-item:has-text("1 file yang belum disimpan dipulihkan")');
  if (!(await rp.$('.tab.is-dirty'))) throw new Error('restored buffer must stay unsaved');
  step('reload: the untitled tab comes back with its text, dirty, with a recovery toast');

  // Saved/closed buffers leave the backup: close the restored tab (discard) → entry gone.
  await rp.click('.tab.is-active .tab__close');
  await rp.click('.modal-scrim.is-open button:has-text("Jangan Simpan")');
  await rp.waitForFunction(() => !document.querySelector('.tab'));
  await hide();
  if (await backupOf()) throw new Error('closing the tab must remove its backup');
  step('closing (discarding) a buffer removes its backup');

  await rp.click('#welcome [data-action="open-folder"]');
  await rp.waitForSelector('.file-tree__row[data-path="/ws/main.py"]');
  await rp.click('.file-tree__row[data-path="/ws/main.py"]');
  await rp.waitForSelector('.tab.is-active[data-path="/ws/main.py"]');
  await rp.evaluate(() => window['_' + window.__listeners['lazy://menu']]({ event: 'lazy://menu', id: 1, payload: 'auto-save' }));
  await rp.waitForFunction(() => document.getElementById('status-autosave').textContent === 'Auto Save');
  await rp.evaluate(() => { window.__calls.length = 0; });
  await rp.click('.cm-content');
  await rp.keyboard.type('# bye');
  await hide(); // far inside the 500 ms debounce: only the flush can have written it
  await rp.waitForFunction(() => window.__calls.some(([c, a]) => c === 'write_file' && a.path === '/ws/main.py' && a.content.includes('# bye')), null, { timeout: 400 });
  step('Auto Save on: hiding the page flushes the dirty file with write_file right away');
  await hctx.close();

  // New Window / Duplicate Workspace share localStorage with the primary window: they must not touch the backup.
  const sctx = await browser.newContext({ viewport: { width: 1160, height: 740 } });
  const sp = await sctx.newPage();
  sp.on('pageerror', (e) => errors.push(`secondary pageerror: ${e.message}`));
  await sp.addInitScript(mock);
  await dismissStartupUpdate(sp);
  const seeded = JSON.stringify({ v: 1, entries: { 'untitled:Untitled-1': { content: 'milik jendela utama', base: null, t: 1 } } });
  await sp.addInitScript((raw) => { window.__startup = ''; if (!localStorage.getItem('lazyeditor.backup.v1')) localStorage.setItem('lazyeditor.backup.v1', raw); }, seeded);
  await sp.goto(URL);
  await sp.waitForSelector('#welcome:not(.is-hidden)');
  await sp.waitForTimeout(500);
  if (await sp.$('.tab')) throw new Error('a New Window must not restore the primary window backup');
  await sp.click('#welcome [data-action="new-untitled"]');
  await sp.click('.cm-content');
  await sp.keyboard.type('jendela kedua');
  await sp.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await sp.waitForTimeout(1800); // past the 1.5 s debounce
  if ((await sp.evaluate(() => localStorage.getItem('lazyeditor.backup.v1'))) !== seeded) throw new Error('a New Window must leave the backup key untouched');
  step('New Window (startup mode set): never restores, writes or clears the primary window backup');
  await sctx.close();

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
