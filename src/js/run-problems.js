// Turn the terminal output of a Run into Problems entries (pure: unit-tested in
// tests/js). Recognises Python tracebacks, javac diagnostics and Node.js errors.

/** @typedef {{path: string, line: number, col: number, severity: 'error'|'warning', message: string, source: string}} Problem */

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g;

/**
 * @param {string} raw terminal text (may contain ANSI escapes and \r\n)
 * @returns {Problem[]}
 */
export function parseRunOutput(raw) {
  const lines = raw.replace(ANSI, '').replace(/\r/g, '').split('\n');
  /** @type {Problem[]} */
  const out = [];

  // javac: /path/App.java:5: error: ';' expected
  for (const line of lines) {
    const m = /^(.+\.java):(\d+): (error|warning): (.+)$/.exec(line);
    if (m) out.push({ path: m[1], line: Number(m[2]), col: 1, severity: m[3], message: m[4], source: 'javac' });
  }

  // Python: the last `File "x", line N` before the final `SomeError: message`.
  let pyFrame = null;
  for (let i = 0; i < lines.length; i++) {
    const frame = /^\s*File "(.+)", line (\d+)/.exec(lines[i]);
    if (frame && !frame[1].startsWith('<')) pyFrame = { path: frame[1], line: Number(frame[2]) };
    const err = /^([A-Za-z_][\w.]*(?:Error|Exception|Warning|Interrupt)): ?(.*)$/.exec(lines[i]);
    if (err && pyFrame) {
      const caret = lines.slice(Math.max(0, i - 2), i).find((l) => /^\s*\^+\s*$/.test(l));
      out.push({
        path: pyFrame.path,
        line: pyFrame.line,
        col: caret ? caret.indexOf('^') - 3 : 1,
        severity: err[1].endsWith('Warning') ? 'warning' : 'error',
        message: err[2] ? `${err[1]}: ${err[2]}` : err[1],
        source: 'python',
      });
      pyFrame = null;
    }
  }

  // Node.js: `/path/app.js:3` header, then later `TypeError: message`.
  for (let i = 0; i < lines.length; i++) {
    const head = /^((?:\/|[A-Za-z]:\\).+\.[cm]?js):(\d+)$/.exec(lines[i]);
    if (!head) continue;
    const errLine = lines.slice(i + 1, i + 8).find((l) => /^[A-Z]\w*(Error|Exception)\b/.test(l));
    if (errLine) {
      out.push({ path: head[1], line: Number(head[2]), col: 1, severity: 'error', message: errLine.trim(), source: 'node' });
    }
  }

  // Same file+line+message reported twice (e.g. chained tracebacks) → keep one.
  const seen = new Set();
  return out.filter((p) => {
    const key = `${p.path}:${p.line}:${p.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
