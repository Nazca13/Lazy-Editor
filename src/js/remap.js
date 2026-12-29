// Android: projects created before "All files access" lived in `<app data>/Projects/<name>`
// and were moved to `<internal storage>/LazyEditor/<name>` once access was granted.
// Paths saved in the session and the recent lists still point to the old place.

/**
 * @param {string} path saved absolute path
 * @param {string} root current shared projects folder, e.g. /storage/emulated/0/LazyEditor
 */
export function remapProjectPath(path, root) {
  const normal = path.replace(/\\/g, '/');
  const marker = '/Projects/';
  const at = normal.indexOf(marker);
  if (at < 0 || normal.startsWith(`${root}/`)) return path;
  return `${root}/${normal.slice(at + marker.length)}`;
}
