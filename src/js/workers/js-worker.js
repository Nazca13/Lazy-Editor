// JavaScript runner for Android: the user's file runs in a module worker (no DOM,
// no access to the editor or IPC). console.* streams back to the Run panel;
// prompt() reads a line through the same synchronous stdin bridge as Python.

const post = (type, extra = {}) => self.postMessage({ type, ...extra });

function show(value) {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack || `${value.name}: ${value.message}`;
  try {
    const seen = new WeakSet();
    return JSON.stringify(
      value,
      (_, v) => {
        if (typeof v === 'bigint') return `${v}n`;
        if (typeof v === 'function') return `[Function ${v.name || 'anonymous'}]`;
        if (v && typeof v === 'object') {
          if (seen.has(v)) return '[Circular]';
          seen.add(v);
        }
        return v;
      },
      typeof value === 'object' && value !== null ? 2 : undefined,
    ) ?? String(value);
  } catch {
    return String(value);
  }
}

const line = (args) => `${args.map(show).join(' ')}\n`;

function install(stdinUrl) {
  const out = (...a) => post('stdout', { text: line(a) });
  const err = (...a) => post('stderr', { text: line(a) });
  self.console = { ...console, log: out, info: out, debug: out, warn: err, error: err, table: out, dir: out };
  self.prompt = (message = '') => {
    if (message) post('stdout', { text: String(message) });
    post('stdin');
    // 202 = no answer yet, ask again (Android drops responses held over 30 s).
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
      return xhr.status === 200 ? xhr.responseText.replace(/\r?\n$/, '') : null;
    }
    return null;
  };
  self.alert = (message = '') => post('stdout', { text: `${message}\n` });
  // Just enough of Node for beginner programs (the sample uses readline.question).
  const write = (kind) => ({ write: (t) => (post(kind, { text: String(t) }), true) });
  const readline = {
    createInterface: () => ({
      question(query, cb) {
        cb(self.prompt(query) ?? '');
      },
      close() {},
      on() {
        return this;
      },
    }),
  };
  self.process = {
    argv: ['node'],
    env: {},
    platform: 'android',
    stdout: write('stdout'),
    stderr: write('stderr'),
    exit: (code = 0) => {
      throw Object.assign(new Error('process.exit'), { exitCode: code });
    },
  };
  self.require = (name) => {
    if (name === 'readline' || name === 'node:readline') return readline;
    throw new Error(`Modul "${name}" belum tersedia saat Run di HP (hanya readline). Jalankan di laptop untuk modul Node lainnya.`);
  };
}

/** Only the user's lines: drop frames of this worker from the stack. */
function cleanStack(err, filename) {
  const text = err?.stack || String(err);
  return text
    .split('\n')
    .filter((l) => !/js-worker|^\s*at (?:async )?(?:self\.onmessage|run) /.test(l))
    .join('\n')
    .replaceAll('anonymous', filename);
}

self.onmessage = async ({ data }) => {
  const { code, filename, stdinUrl } = data;
  install(stdinUrl);
  post('started');
  try {
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    // sourceURL names the file in stack traces; top-level await works.
    await new AsyncFunction(`${code}\n//# sourceURL=${filename}`)();
    post('exit', { code: 0 });
  } catch (err) {
    if (err && 'exitCode' in err) {
      post('exit', { code: Number(err.exitCode) || 0 });
      return;
    }
    post('stderr', { text: `${cleanStack(err, filename)}\n` });
    post('exit', { code: 1 });
  }
};
