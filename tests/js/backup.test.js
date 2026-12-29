import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP_KEY, hashText, parseBackups, pruneBackups, serializeBackups, loadBackups, saveBackups, diskUnchanged } from '../../src/js/backup.js';

const memory = () => {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

test('serialize → parse round trip', () => {
  const entries = { 'untitled:Untitled-1': { content: 'halo', base: null, t: 5 }, '/a.py': { content: 'x', base: hashText('y'), t: 9 } };
  assert.deepEqual(parseBackups(serializeBackups(entries)), entries);
});

test('corrupt or foreign JSON gives no entries', () => {
  assert.deepEqual(parseBackups('{not json'), {});
  assert.deepEqual(parseBackups('{"v":2,"entries":{"a":{"content":"x"}}}'), {});
  assert.deepEqual(parseBackups('null'), {});
  assert.deepEqual(parseBackups('{"v":1,"entries":{"a":{"content":5},"b":{"content":"ok"}}}'), { b: { content: 'ok', base: null, t: 0 } });
  const s = memory();
  s.setItem(BACKUP_KEY, 'garbage');
  assert.deepEqual(loadBackups(s), {});
});

test('quota exceeded on set returns false and does not throw', () => {
  const s = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} };
  assert.equal(saveBackups(s, { a: { content: 'x', base: null, t: 1 } }), false);
  const broken = { getItem: () => { throw new Error('denied'); } };
  assert.deepEqual(loadBackups(broken), {});
});

test('size cap drops the oldest entries first', () => {
  const entries = {
    old: { content: 'a'.repeat(60), base: null, t: 1 },
    mid: { content: 'b'.repeat(60), base: null, t: 2 },
    new: { content: 'c'.repeat(60), base: null, t: 3 },
  };
  assert.deepEqual(Object.keys(pruneBackups(entries, 130)).sort(), ['mid', 'new']);
  assert.deepEqual(Object.keys(pruneBackups(entries, 50)), []);
  const s = memory();
  saveBackups(s, entries, 130);
  assert.deepEqual(Object.keys(loadBackups(s)).sort(), ['mid', 'new']);
});

test('saving an empty set (after save/close) removes the key', () => {
  const s = memory();
  saveBackups(s, { a: { content: 'x', base: null, t: 1 } });
  assert.ok(s.m.has(BACKUP_KEY));
  assert.equal(saveBackups(s, {}), true);
  assert.equal(s.m.has(BACKUP_KEY), false);
});

test('diskUnchanged compares the disk text with the base hash, ignoring CRLF', () => {
  const entry = { content: 'edit', base: hashText('a\nb\n'), t: 1 };
  assert.equal(diskUnchanged(entry, 'a\r\nb\r\n'), true);
  assert.equal(diskUnchanged(entry, 'a\nB\n'), false);
  assert.equal(diskUnchanged({ content: 'x', base: null, t: 1 }, ''), false);
  assert.equal(diskUnchanged(undefined, ''), false);
});
