// Pure helpers for the tab strip: closed-tab history, reordering and "close others/right" selection.

export const CLOSED_LIMIT = 10;

/**
 * Most recent first, de-duplicated, capped. Untitled buffers have no file to reopen.
 * Each entry remembers the tab index it had, so reopening puts it back in place.
 * @param {{path: string, index: number}[]} stack
 * @returns {{path: string, index: number}[]}
 */
export function pushClosed(stack, path, index = 0, limit = CLOSED_LIMIT) {
  if (!path || path.startsWith('untitled:')) return stack;
  return [{ path, index }, ...stack.filter((e) => e.path !== path)].slice(0, limit);
}

/** @returns {{path: string, index: number}[]} the stack without `path` */
export const dropClosed = (stack, path) => stack.filter((e) => e.path !== path);

/**
 * @template T
 * @param {T[]} list
 * @param {number} from
 * @param {number} to
 * @returns {T[]} a copy of `list` with the item at `from` moved to index `to`
 */
export function moveIndex(list, from, to) {
  if (!Number.isInteger(from) || from < 0 || from >= list.length) return list.slice();
  const out = list.slice();
  const [item] = out.splice(from, 1);
  out.splice(clampIndex(to, out.length), 0, item);
  return out;
}

/** Paths closed by "Tutup yang lain". */
export const othersOf = (paths, keep) => paths.filter((p) => p !== keep);

/** Paths closed by "Tutup di kanan". */
export function rightOf(paths, from) {
  const i = paths.indexOf(from);
  return i < 0 ? [] : paths.slice(i + 1);
}

/**
 * Where the dragged tab lands: `x` is its centre, `rects` are the tab boxes measured before the drag.
 * The result is the index in the final order (number of other tabs whose centre is left of `x`).
 */
export function dropIndex(rects, from, x) {
  let n = 0;
  rects.forEach((r, i) => {
    if (i !== from && r.left + r.width / 2 < x) n++;
  });
  return n;
}

/** Clamp a remembered tab index to the current tab count. */
export function clampIndex(index, length) {
  const n = Number.isFinite(index) ? index : length;
  return Math.max(0, Math.min(length, n));
}
