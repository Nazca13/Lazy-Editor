import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRunOutput } from '../../src/js/run-problems.js';

test('python traceback → file, line, error', () => {
  const out = parseRunOutput(
    [
      'Traceback (most recent call last):',
      '  File "/ws/main.py", line 3, in <module>',
      '    print(1/0)',
      'ZeroDivisionError: division by zero',
    ].join('\r\n'),
  );
  assert.deepEqual(out, [
    { path: '/ws/main.py', line: 3, col: 1, severity: 'error', message: 'ZeroDivisionError: division by zero', source: 'python' },
  ]);
});

test('python syntax error uses the caret column', () => {
  const out = parseRunOutput(['  File "/ws/a.py", line 2', '    print("hi"', '         ^', 'SyntaxError: \'(\' was never closed'].join('\n'));
  assert.equal(out.length, 1);
  assert.equal(out[0].line, 2);
  assert.equal(out[0].col, 6);
  assert.match(out[0].message, /^SyntaxError/);
});

test('javac errors and warnings, ANSI stripped', () => {
  const out = parseRunOutput(
    "\x1b[0m/ws/src/App.java:5: error: ';' expected\n        int x = 1\n/ws/src/App.java:9: warning: [deprecation] foo\n2 errors",
  );
  assert.deepEqual(
    out.map((p) => [p.line, p.severity, p.message]),
    [
      [5, 'error', "';' expected"],
      [9, 'warning', '[deprecation] foo'],
    ],
  );
});

test('node uncaught error', () => {
  const out = parseRunOutput(['/ws/app.js:2', 'foo();', '^', '', 'ReferenceError: foo is not defined', '    at Object.<anonymous> (/ws/app.js:2:1)'].join('\n'));
  assert.deepEqual(out.map((p) => [p.path, p.line, p.message]), [['/ws/app.js', 2, 'ReferenceError: foo is not defined']]);
});

test('clean output → no problems; duplicates collapse', () => {
  assert.deepEqual(parseRunOutput('Halo, Budi!\n'), []);
  const twice = '  File "/a.py", line 1\nValueError: x\n  File "/a.py", line 1\nValueError: x\n';
  assert.equal(parseRunOutput(twice).length, 1);
});
