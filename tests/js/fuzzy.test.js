import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fuzzyScore, fuzzyFilter } from '../../src/js/fuzzy.js';

test('non-subsequences are rejected', () => {
  assert.equal(fuzzyScore('xyz', 'src/main.py'), -1);
  assert.equal(fuzzyScore('pm', 'main.py'), -1);
});

test('empty query matches everything', () => {
  assert.equal(fuzzyScore('', 'anything'), 0);
  assert.deepEqual(fuzzyFilter('', ['a', 'b'], (x) => x), ['a', 'b']);
});

test('file name and consecutive matches rank first', () => {
  const files = ['docs/main-notes.md', 'src/com/demo/App.java', 'src/main.py', 'tests/test_main.py'];
  assert.equal(fuzzyFilter('main.py', files, (x) => x)[0], 'src/main.py');
  assert.equal(fuzzyFilter('app', files, (x) => x)[0], 'src/com/demo/App.java');
  assert.equal(fuzzyFilter('MAIN', files, (x) => x).length, 3);
});

test('limit is honored', () => {
  const many = Array.from({ length: 100 }, (_, i) => `file${i}.py`);
  assert.equal(fuzzyFilter('file', many, (x) => x, 10).length, 10);
});

test('literal word match beats scattered subsequence', () => {
  const cmds = ['Terminal: Terminal Baru', 'Terminal: Clear', 'Preferences: Ganti Tema (Obsidian/Paper)'];
  assert.equal(fuzzyFilter('tema', cmds, (x) => x)[0], 'Preferences: Ganti Tema (Obsidian/Paper)');
  assert.equal(fuzzyFilter('term', cmds, (x) => x)[0].startsWith('Terminal'), true);
});
