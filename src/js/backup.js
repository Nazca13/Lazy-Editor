// Hot-exit backup of unsaved text (pure logic; storage is injected so it can be tested).
// Shape in storage: {"v":1,"entries":{"<tab key>":{"content":"…","base":"<hash>"|null,"t":<ms>}}}

export const BACKUP_KEY = 'lazyeditor.backup.v1';
export const MAX_BACKUP_CHARS = 2 * 1024 * 1024;

/** Small non-cryptographic hash (FNV-1a) of the text as the editor sees it (LF endings). */
export function hashText(text) {
  const s = text.replace(/\r\n/g, '\n');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${s.length}:${h.toString(16)}`;
}

/** @returns {Record<string, {content: string, base: string|null, t: number}>} never throws */
export function parseBackups(raw) {
  if (!raw) return {};
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return {}; // corrupt JSON: treat as no backup, the next write replaces it
  }
  const out = {};
  const entries = data && data.v === 1 && data.entries && typeof data.entries === 'object' ? data.entries : {};
  for (const [key, e] of Object.entries(entries)) {
    if (e && typeof e.content === 'string') {
      out[key] = { content: e.content, base: typeof e.base === 'string' ? e.base : null, t: Number(e.t) || 0 };
    }
  }
  return out;
}

/** Drop the oldest entries until the total text fits `maxChars`. Returns a new object. */
export function pruneBackups(entries, maxChars = MAX_BACKUP_CHARS) {
  const keys = Object.keys(entries).sort((a, b) => entries[b].t - entries[a].t); // newest first
  const out = {};
  let total = 0;
  for (const key of keys) {
    const size = entries[key].content.length;
    if (total + size > maxChars) continue; // too big to keep: an older, smaller one may still fit
    total += size;
    out[key] = entries[key];
  }
  return out;
}

export function serializeBackups(entries, maxChars = MAX_BACKUP_CHARS) {
  return JSON.stringify({ v: 1, entries: pruneBackups(entries, maxChars) });
}

/** @param {{getItem(k: string): string|null}} storage */
export function loadBackups(storage) {
  try {
    return parseBackups(storage.getItem(BACKUP_KEY));
  } catch {
    return {}; // storage unavailable (private mode): backups are best effort, non-fatal
  }
}

/**
 * Persist `entries` (empty → remove the key). @returns {boolean} false when storage refused
 * (quota, private mode): non-fatal, the editor keeps working and retries on the next edit.
 */
export function saveBackups(storage, entries, maxChars = MAX_BACKUP_CHARS) {
  try {
    if (!Object.keys(entries).length) storage.removeItem(BACKUP_KEY);
    else storage.setItem(BACKUP_KEY, serializeBackups(entries, maxChars));
    return true;
  } catch {
    return false; // quota exceeded / storage blocked: non-fatal
  }
}

/** A dirty real file may only be restored when the disk still holds what it held at backup time. */
export function diskUnchanged(entry, diskText) {
  return Boolean(entry && entry.base !== null && entry.base === hashText(diskText));
}
