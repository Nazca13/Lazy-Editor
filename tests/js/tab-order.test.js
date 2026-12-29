import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pushClosed, dropClosed, moveIndex, othersOf, rightOf, dropIndex, CLOSED_LIMIT } from '../../src/js/tab-order.js';

test('pushClosed puts the latest first and de-duplicates', () => {
  let s = [];
  s = pushClosed(s, '/a');
  s = pushClosed(s, '/b');
  s = pushClosed(s, '/a');
  assert.deepEqual(s, ['/a', '/b']);
});

test('pushClosed ignores untitled buffers and caps at the limit', () => {
  assert.deepEqual(pushClosed([], 'untitled:Untitled-1'), []);
  let s = [];
  for (let i = 0; i < 15; i++) s = pushClosed(s, `/f${i}`);
  assert.equal(s.length, CLOSED_LIMIT);
  assert.equal(s[0], '/f14');
  assert.equal(s.at(-1), '/f5');
});

test('dropClosed removes one path', () => {
  assert.deepEqual(dropClosed(['/a', '/b'], '/a'), ['/b']);
});

test('moveIndex moves forwards, backwards and clamps', () => {
  assert.deepEqual(moveIndex(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(moveIndex(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(moveIndex(['a', 'b', 'c'], 1, 99), ['a', 'c', 'b']);
  assert.deepEqual(moveIndex(['a', 'b'], 5, 0), ['a', 'b']);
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
