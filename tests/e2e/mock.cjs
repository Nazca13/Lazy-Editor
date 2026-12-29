// Mocked Tauri IPC for the E2E scripts (injected with page.addInitScript).
// Android behaviour switches on the user agent (navigator.userAgent contains "Android").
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
    '/ws/kosong': [],
  };
  tree['/ws'].push(entry('/ws/kosong', true));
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
    startup_folder: () => (window.__startup === undefined ? null : window.__startup),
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
    app_check_update: () => ({ current: '0.1.0', latest: '0.2.0', newer: true, url: 'https://github.com/Nazca13/Lazy-Editor/releases/tag/v0.2.0', downloadUrl: /Android/.test(navigator.userAgent) ? 'https://github.com/Nazca13/Lazy-Editor/releases/download/v0.2.0/LazyEditor-android.apk' : undefined }),
    app_install_update: () => ({ started: true, needsPermission: false }),
    // No signed feed yet: the app must fall back to the download page.
    app_apply_update: () => { throw { code: 'NETWORK_ERROR', message: 'no latest.json', detail: null }; },
    'plugin:opener|open_url': ({ url }) => { window.__opened = url; return null; },
    session_get: () => ({ lastWorkspace: null, openTabs: [], activeTab: null, sidebarOpen: true, sidebarWidth: 240, terminalOpen: false, terminalHeight: 230 }),
    session_save: ({ session }) => session,
    runtime_get_catalog: () => catalog(),
    runtime_versions: () => [
      { id: 'python', name: 'Python', version: '3.12.1', source: 'sistem' },
      { id: 'node', name: 'Node.js', version: '22.3.0', source: 'LazyEditor' },
      { id: 'java', name: 'Java', version: null, source: '' },
      { id: 'git', name: 'Git', version: '2.43.0', source: 'sistem' },
    ],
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
    storage_status: () => ({ shared: Boolean(window.__storageGranted), canRequest: !window.__storageGranted, root: window.__storageGranted ? '/storage/emulated/0/LazyEditor' : '/data/user/0/id.lazyeditor.app/Projects' }),
    storage_request: () => { window.__storageGranted = true; return { shared: true, canRequest: false, root: '/storage/emulated/0/LazyEditor' }; },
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

module.exports = { mock };
