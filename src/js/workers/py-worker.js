// Python (Pyodide/WebAssembly) in a module worker, for Android where downloaded
// binaries may not be executed. The UI stays responsive and Stop = terminate().
// stdout/stderr stream back as messages; input() blocks on a synchronous XHR that
// the host answers once the user submits a line (no SharedArrayBuffer needed).

/** @type {Promise<any> | null} */
let loading = null;
/** stdin endpoint of the run in progress (a new one per run). */
let stdinUrl = '';
let ready = false;
const decoder = { out: new TextDecoder(), err: new TextDecoder() };

const post = (type, extra = {}) => self.postMessage({ type, ...extra });

/**
 * One line from the host. 202 = no answer yet, ask again (Android drops responses
 * held longer than 30 s); 204 = EOF (Stop). A few transport errors are retried.
 * @returns {string|null}
 */
function pollLine(stdinUrl) {
  for (let failures = 0; failures < 5; ) {
    const xhr = new XMLHttpRequest();
    try {
      xhr.open('GET', `${stdinUrl}?t=${Date.now()}`, false);
      xhr.send();
    } catch {
      failures++;
      continue;
    }
    if (xhr.status === 202) continue;
    return xhr.status === 200 ? xhr.responseText : null;
  }
  return null;
}

function readLine() {
  post('stdin');
  const line = pollLine(stdinUrl);
  if (line === null) return null;
  return line.endsWith('\n') ? line : `${line}\n`;
}

async function load(baseUrl) {
  const { loadPyodide } = await import(/* @vite-ignore */ `${baseUrl}pyodide.mjs`);
  const py = await loadPyodide({ indexURL: baseUrl, fullStdLib: false });
  const writer = (kind) => ({
    write(buf) {
      post(kind, { text: decoder[kind === 'stdout' ? 'out' : 'err'].decode(buf, { stream: true }) });
      return buf.length;
    },
  });
  py.setStdout(writer('stdout'));
  py.setStderr(writer('stderr'));
  py.setStdin({ stdin: readLine, isatty: true });
  return py;
}

/** Project files go to /project so `import helper` and open('data.txt') work. */
function mountProject(py, files, cwd) {
  const FS = py.FS;
  py.runPython(`
import sys
for name in [n for n, m in sys.modules.items() if (getattr(m, '__file__', '') or '').startswith('/project/')]:
    del sys.modules[name]
`);
  try {
    FS.mkdirTree('/project');
  } catch {
    // already exists: files below are overwritten
  }
  for (const { rel, content } of files) {
    const dir = `/project/${rel}`.split('/').slice(0, -1).join('/');
    FS.mkdirTree(dir);
    FS.writeFile(`/project/${rel}`, content);
  }
  FS.chdir(cwd);
  py.runPython(`
import sys
sys.path[:] = [p for p in sys.path if not p.startswith('/project')]
sys.path.insert(0, ${JSON.stringify(cwd)})
`);
}

// exec() in a fresh namespace; SystemExit becomes the exit code and tracebacks skip
// this harness frame, so users only see their own files and lines.
const HARNESS = `
import sys, traceback, linecache
def __lazy_run(code, filename):
    g = {'__name__': '__main__', '__file__': filename, '__builtins__': __builtins__}
    # Source for traceback lines: the host path is not in the worker's filesystem.
    linecache.cache[filename] = (len(code), None, code.splitlines(True), filename)
    try:
        exec(compile(code, filename, 'exec'), g)
        return 0
    except SystemExit as e:
        if e.code is None:
            return 0
        if isinstance(e.code, int):
            return e.code
        print(e.code, file=sys.stderr)
        return 1
    except BaseException as e:
        traceback.print_exception(type(e), e, e.__traceback__.tb_next)
        return 1
    finally:
        sys.stdout.flush()
        sys.stderr.flush()
__lazy_run
`;

self.onmessage = async ({ data }) => {
  // `warm` loads Python ahead of the first Run (it takes a while on phones).
  if (!data.warm && !ready) post('status', { text: 'Memuat Python… (pertama kali bisa ±1 menit)' });
  loading ??= load(data.baseUrl).then((py) => {
    ready = true;
    return py;
  });
  let pyodide;
  try {
    pyodide = await loading;
  } catch (err) {
    loading = null;
    if (data.warm) return;
    post('stderr', { text: `Python gagal dimuat: ${err?.message ?? err}\n` });
    post('exit', { code: 1, loadError: true });
    return;
  }
  if (data.warm) return;
  const { code, filename, files = [], cwd = '/project' } = data;
  stdinUrl = data.stdinUrl;
  try {
    mountProject(pyodide, files, cwd);
    post('started');
    const runner = pyodide.runPython(HARNESS);
    const exitCode = runner(code, filename);
    runner.destroy();
    post('exit', { code: exitCode });
  } catch (err) {
    post('stderr', { text: `${err?.message ?? err}\n` });
    post('exit', { code: 1 });
  }
};
