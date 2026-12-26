import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileIconKey, fileIconSvg } from '../../src/assets/file-icons.js';

test('maps common extensions to language icons', () => {
  assert.equal(fileIconKey('main.py'), 'python');
  assert.equal(fileIconKey('App.java'), 'java');
  assert.equal(fileIconKey('index.TSX'), 'typescript');
  assert.equal(fileIconKey('notes.md'), 'markdown');
  assert.equal(fileIconKey('data.json'), 'json');
});

test('special names and unknown files', () => {
  assert.equal(fileIconKey('.gitignore'), 'git');
  assert.equal(fileIconKey('Makefile'), 'config');
  assert.equal(fileIconKey('LICENSE'), 'file');
  assert.equal(fileIconKey('archive.xyz'), 'file');
});

test('every key resolves to SVG markup, folders included', () => {
  for (const name of ['a.py', 'a.java', 'a.js', 'a.css', 'a.html', 'a.c', 'a.go', 'a.rs', 'a.sh', 'a.png', 'a.toml', 'a.txt', 'x']) {
    assert.match(fileIconSvg(name), /^<svg /, name);
  }
  assert.notEqual(fileIconSvg('', { isDir: true }), fileIconSvg('', { isDir: true, open: true }));
});
