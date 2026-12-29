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

const ch = (...cps) => String.fromCodePoint(...cps);

test('keeps ZWJ/ZWNJ (emoji sequences, Persian) but removes soft hyphen/ZWSP/word joiner/BOM', () => {
  const family = ch(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467);
  const flag = ch(0x1f3f3, 0xfe0f, 0x200d, 0x1f308);
  const persian = ch(0x645, 0x6cc, 0x200c, 0x62e, 0x648, 0x627, 0x647, 0x645);
  for (const s of [family, flag, persian]) assert.equal(cleanPaste(s, { atLineStart: false, code: false }), s);
  assert.equal(cleanPaste(`a${ch(0x00ad)}b${ch(0x200b)}c${ch(0x2060)}d${ch(0xfeff)}e`, { atLineStart: false, code: false }), 'abcde');
});
