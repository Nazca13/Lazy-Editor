import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPaste } from '../../src/js/paste.js';

test('strips the stray leading space that broke Python ("unexpected indent")', () => {
  assert.equal(cleanPaste(' print ("hello world!!")', { atLineStart: true, code: true }), 'print ("hello world!!")');
});

test('keeps indentation when pasting mid-line', () => {
  assert.equal(cleanPaste('  x', { atLineStart: false, code: true }), '  x');
});

test('removes the common indent of a pasted block, keeps relative indent', () => {
  const block = '    if x:\n        y()\n\n    z()';
  assert.equal(cleanPaste(block, { atLineStart: true, code: true }), 'if x:\n    y()\n\nz()');
});

test('normalizes CRLF, non-breaking spaces, zero-width chars', () => {
  assert.equal(cleanPaste('a\r\nb\u00A0c\u200Bd\uFEFF', { atLineStart: false, code: true }), 'a\nb cd');
});

test('smart quotes become plain quotes in code only', () => {
  assert.equal(cleanPaste('print(\u201Chalo\u201D, \u2018x\u2019)', { atLineStart: false, code: true }), 'print("halo", \'x\')');
  assert.equal(cleanPaste('\u201Chalo\u201D', { atLineStart: false, code: false }), '\u201Chalo\u201D');
});
