import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pushClosed, dropClosed, moveIndex, othersOf, rightOf, dropIndex, clampIndex, CLOSED_LIMIT } from '../../src/js/tab-order.js';

test('pushClosed puts the latest first, de-duplicates and remembers the index', () => {
  let s = [];
  s = pushClosed(s, '/a', 3);
  s = pushClosed(s, '/b', 0);
  s = pushClosed(s, '/a', 1);
  assert.deepEqual(s, [{ path: '/a', index: 1 }, { path: '/b', index: 0 }]);
});

test('pushClosed ignores untitled buffers and caps at the limit', () => {
  assert.deepEqual(pushClosed([], 'untitled:Untitled-1', 0), []);
  let s = [];
  for (let i = 0; i < 15; i++) s = pushClosed(s, `/f${i}`, i);
  assert.equal(s.length, CLOSED_LIMIT);
  assert.equal(s[0].path, '/f14');
  assert.equal(s.at(-1).path, '/f5');
});

test('dropClosed removes one path', () => {
  assert.deepEqual(dropClosed([{ path: '/a', index: 0 }, { path: '/b', index: 1 }], '/a'), [{ path: '/b', index: 1 }]);
});

test('clampIndex keeps a remembered index inside the current tab list', () => {
  assert.equal(clampIndex(2, 5), 2);
  assert.equal(clampIndex(9, 3), 3);
  assert.equal(clampIndex(-1, 3), 0);
  assert.equal(clampIndex(NaN, 3), 3);
  assert.equal(clampIndex(Infinity, 3), 3);
  assert.equal(clampIndex(-Infinity, 3), 3);
});

test('moveIndex moves forwards, backwards and clamps', () => {
  assert.deepEqual(moveIndex(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(moveIndex(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(moveIndex(['a', 'b', 'c'], 1, 99), ['a', 'c', 'b']);
  assert.deepEqual(moveIndex(['a', 'b', 'c'], 0, NaN), ['b', 'c', 'a']);
  assert.deepEqual(moveIndex(['a', 'b', 'c'], 0, Infinity), ['b', 'c', 'a']);
  assert.deepEqual(moveIndex(['a', 'b'], 5, 0), ['a', 'b']);
});

test('moveIndex handles invalid from safely and returns a non-mutating copy', () => {
  const input = ['a', 'b', 'c'];
  for (const bad of [-1, 3, NaN, Infinity, 1.5]) {
    const out = moveIndex(input, bad, 0);
    assert.deepEqual(out, ['a', 'b', 'c']);
    assert.notEqual(out, input);
  }
  const moved = moveIndex(input, 0, 2);
  assert.deepEqual(input, ['a', 'b', 'c']);
  assert.notEqual(moved, input);
});

test('othersOf / rightOf', () => {
  const p = ['a', 'b', 'c', 'd'];
  assert.deepEqual(othersOf(p, 'b'), ['a', 'c', 'd']);
  assert.deepEqual(rightOf(p, 'b'), ['c', 'd']);
  assert.deepEqual(rightOf(p, 'd'), []);
  assert.deepEqual(rightOf(p, 'zz'), []);
});

test('dropIndex counts other tabs left of the dragged centre', () => {
  const rects = [0, 100, 200].map((left) => ({ left, width: 100 })); // centres 50, 150, 250
  assert.equal(dropIndex(rects, 0, 40), 0);
  assert.equal(dropIndex(rects, 0, 160), 1);
  assert.equal(dropIndex(rects, 0, 400), 2);
  assert.equal(dropIndex(rects, 2, 10), 0);
  assert.equal(dropIndex(rects, 1, 150), 1);
});
