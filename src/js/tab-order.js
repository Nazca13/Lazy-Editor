// Pure helpers for the tab strip: closed-tab history, reordering and "close others/right" selection.

export const CLOSED_LIMIT = 10;

/** Most recent first, de-duplicated, capped. Untitled buffers have no file to reopen. @returns {string[]} */
export function pushClosed(stack, path, limit = CLOSED_LIMIT) {
  if (!path || path.startsWith('untitled:')) return stack;
  return [path, ...stack.filter((p) => p !== path)].slice(0, limit);
}

/** @returns {string[]} the stack without `path` */
export const dropClosed = (stack, path) => stack.filter((p) => p !== path);

/** @returns {string[]} a copy of `list` with the item at `from` moved to index `to` */
export function moveIndex(list, from, to) {
  if (from < 0 || from >= list.length) return list;
  const out = list.slice();
  const [item] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, item);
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
