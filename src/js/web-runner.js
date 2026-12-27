// In-app Run (Android 10+ forbids executing downloaded binaries): Python on Pyodide
// and JavaScript in module workers; runtime files and the blocking input() endpoint
// are served by Rust on the `lazyrt` scheme. Java is compiled and run by Rust
// (android_java.rs: ECJ + D8 under dalvikvm). All output goes to the Run panel.
import { convertFileSrc } from '@tauri-apps/api/core';
import { ipc } from './ipc.js';
import * as editor from './editor.js';
import * as store from './store.js';
import * as runConsole from './run-console.js';

const LANG = { py: 'python', js: 'javascript', mjs: 'javascript', cjs: 'javascript', java: 'java' };
const MAX_PROJECT_FILES = 300;
const MAX_PROJECT_BYTES = 4 * 1024 * 1024;

/** @param {string} path */
export const languageOf = (path) => LANG[path.split('.').pop()?.toLowerCase() ?? ''] ?? null;

/** Python stays loaded between runs (start-up takes seconds on a phone). */
let pyWorker = null;
/** @type {{id: string|null, worker: Worker|null, lang: string, started: number, stderr: string, done: (code: number|null, stderr: string) => void} | null} */
let current = null;

const schemeBase = () => convertFileSrc('', 'lazyrt');

const newPyWorker = () => new Worker(new URL('./workers/py-worker.js', import.meta.url), { type: 'module' });

/** Start loading Python in the background (Android, once installed) so Run is quick. */
export function warmPython() {
  if (pyWorker) return;
  pyWorker = newPyWorker();
  pyWorker.onmessage = () => {}; // replaced by the first run; warm-up stays silent
  pyWorker.postMessage({ warm: true, baseUrl: `${schemeBase()}python/` });
}

async function contentOf(path) {
  if (editor.hasDocument(path)) return editor.getContent(path);
  return (await ipc.readFile(path)).content;
}

/** Every .py of the workspace, so `import helper` and relative open() work. */
async function projectFiles(root) {
  const { files } = await ipc.listAllFiles();
  const out = [];
  let bytes = 0;
  for (const f of files) {
    if (!/\.py$/i.test(f.relPath) || out.length >= MAX_PROJECT_FILES) continue;
    let content;
    try {
      content = await contentOf(f.absPath);
    } catch (err) {
      console.warn('[run] skipped', f.relPath, err); // binary/too large: not importable anyway
      continue;
    }
    bytes += content.length;
    if (bytes > MAX_PROJECT_BYTES) break;
    out.push({ rel: f.relPath.replaceAll('\\', '/'), content });
  }
  return { root, files: out };
}

function finish(code) {
  const run = current;
  if (!run) return;
  current = null;
  if (run.worker) ipc.webrunEnd(run.id).catch((err) => console.error('[run] stdin cleanup', err)); // nothing waits on it
  runConsole.end(code, (performance.now() - run.started) / 1000);
  run.done(code, run.stderr);
}

function onMessage(run, data) {
  if (current !== run) return;
  switch (data.type) {
    case 'status':
      runConsole.status(data.text);
      break;
    case 'started':
      runConsole.running();
      break;
    case 'stdout':
      runConsole.write(data.text, 'stdout');
      break;
    case 'stderr':
      run.stderr += data.text;
      runConsole.write(data.text, 'stderr');
      break;
    case 'stdin':
      runConsole.requestInput((line) => {
        ipc.webrunStdin(run.id, line).catch((err) => {
          runConsole.write(`${err?.message ?? err}\n`, 'stderr');
        });
      });
      break;
    case 'exit':
      if (data.loadError && run.lang === 'python') {
        pyWorker?.terminate();
        pyWorker = null;
      }
      finish(data.code);
      break;
    default:
      break;
  }
}

/**
 * Run one file. `done(exitCode|null, stderr)` fires once (null = stopped).
 * @param {string} path
 * @param {{done: (code: number|null, stderr: string) => void}} opts
 */
export async function runFile(path, { done }) {
  if (current) stop();
  const lang = languageOf(path);
  const name = path.split(/[\\/]/).pop();
  const root = store.get('workspace')?.rootPath ?? '';
  runConsole.begin(name);
  if (lang === 'java') return runJava(path, done);
  const code = await contentOf(path);
  const id = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const base = schemeBase();
  let worker;
  let message;
  if (lang === 'python') {
    pyWorker ??= newPyWorker();
    worker = pyWorker;
    const project = await projectFiles(root);
    const rel = root && path.startsWith(root) ? path.slice(root.length + 1).replaceAll('\\', '/') : name;
    const cwd = `/project/${rel}`.split('/').slice(0, -1).join('/') || '/project';
    message = { code, filename: path, files: project.files, cwd, baseUrl: `${base}python/`, stdinUrl: `${base}stdin/${id}` };
  } else {
    // A fresh worker per run: no globals or timers leak between runs.
    worker = new Worker(new URL('./workers/js-worker.js', import.meta.url), { type: 'module' });
    message = { code, filename: name, stdinUrl: `${base}stdin/${id}` };
  }
  const run = { id, worker, lang, started: performance.now(), stderr: '', done };
  current = run;
  worker.onmessage = ({ data }) => onMessage(run, data);
  worker.onerror = (e) => {
    if (current !== run) return;
    e.preventDefault();
    runConsole.write(`${e.message || 'Worker gagal dimulai.'}\n`, 'stderr');
    run.stderr += e.message ?? '';
    if (lang === 'python') pyWorker = null;
    worker.terminate();
    finish(1);
  };
  worker.postMessage(message);
}

/** Java: Rust compiles (ECJ), dexes (D8) and runs it; events arrive on a Channel. */
async function runJava(path, done) {
  const run = { id: null, worker: null, lang: 'java', started: performance.now(), stderr: '', done };
  current = run;
  const send = (line) => {
    if (!run.id) return;
    ipc.javaStdin(run.id, line).catch((err) => runConsole.write(`${err?.message ?? err}\n`, 'stderr'));
  };
  const onEvent = (ev) => {
    if (current !== run) return;
    switch (ev.type) {
      case 'status':
        runConsole.status(ev.text);
        break;
      case 'started':
        runConsole.running();
        runConsole.requestInput(send, { keep: true });
        break;
      case 'stdout':
        runConsole.write(ev.text, 'stdout');
        break;
      case 'stderr':
        run.stderr += ev.text;
        runConsole.write(ev.text, 'stderr');
        break;
      case 'exit':
        finish(ev.code);
        break;
      default:
        break;
    }
  };
  try {
    run.id = await ipc.javaRun(path, onEvent);
  } catch (err) {
    current = null;
    throw err;
  }
}

export const isRunning = () => current !== null;

/** Stop: the worker is killed (Python reloads on the next run). */
export function stop() {
  const run = current;
  if (!run) return;
  if (run.lang === 'java') {
    if (run.id) ipc.javaStop(run.id).catch((err) => console.error('[run] java stop', err)); // the panel already shows "Dihentikan"
  } else {
    run.worker.terminate();
    if (run.worker === pyWorker) pyWorker = null;
  }
  finish(null);
}

/** Workspace path for a /project/... traceback path, so Problems can jump to it. */
export function mapTracebackPaths(text) {
  const root = store.get('workspace')?.rootPath;
  if (!root) return text;
  const sep = root.includes('\\') ? '\\' : '/';
  return text.replace(/"\/project\/([^"]+)"/g, (_, rel) => `"${root}${sep}${rel.replaceAll('/', sep)}"`);
}
