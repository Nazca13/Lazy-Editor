// Lightweight fuzzy matcher for Quick Open & Command Palette (no dependency).

const BOUNDARY = new Set(['/', '\\', '.', '_', '-', ' ']);

/**
 * Subsequence score: consecutive runs, word starts and file-name hits rank higher.
 * @returns {number} -1 when `query` is not a subsequence of `target`
 */
export function fuzzyScore(query, target) {
  if (!query) return 0;
  const q = query.toLowerCase();
  const s = target.toLowerCase();
  const nameStart = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')) + 1;
  let score = 0;
  let qi = 0;
  let prev = -2;
  for (let i = 0; i < s.length && qi < q.length; i++) {
    if (s[i] !== q[qi]) continue;
    let bonus = 1;
    if (i === prev + 1) bonus += 4;
    if (i === 0 || BOUNDARY.has(s[i - 1])) bonus += 3;
    if (i >= nameStart) bonus += 2;
    score += bonus;
    prev = i;
    qi++;
  }
  if (qi < q.length) return -1;
  // A literal substring (best at a word start) beats a scattered subsequence.
  const sub = s.indexOf(q);
  if (sub >= 0) score += q.length * 3 + (sub === 0 || BOUNDARY.has(s[sub - 1]) ? 10 : 0);
  return score - s.length * 0.01; // shorter targets win ties
}

/**
 * @template T
 * @param {string} query
 * @param {T[]} items
 * @param {(item: T) => string} key
 * @returns {T[]} best matches first
 */
export function fuzzyFilter(query, items, key, limit = 50) {
  if (!query) return items.slice(0, limit);
  const scored = [];
  for (const item of items) {
    const score = fuzzyScore(query, key(item));
    if (score >= 0) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.item);
}
