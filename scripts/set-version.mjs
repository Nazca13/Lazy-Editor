#!/usr/bin/env node
// Set the app version everywhere it lives: `npm run version:set 0.2.0`
// (package.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml). Then commit,
// `git tag v0.2.0 && git push origin v0.2.0` to publish the release.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** Pure helpers (exported for tests). */
export function setJsonVersion(text, version) {
  const data = JSON.parse(text);
  data.version = version;
  return `${JSON.stringify(data, null, 2)}\n`;
}

export function setCargoVersion(text, version) {
  // Only the [package] version line (the first `version = "..."` in the file).
  let done = false;
  return text.replace(/^version = "[^"]*"$/m, (line) => {
    if (done) return line;
    done = true;
    return `version = "${version}"`;
  });
}

// Paths with spaces are URL-encoded in import.meta.url, so compare real paths.
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const version = (process.argv[2] ?? '').replace(/^v/, '');
  if (!SEMVER.test(version)) {
    console.error('Usage: npm run version:set <major.minor.patch>   e.g. 0.2.0');
    process.exit(1);
  }
  const root = new URL('../', import.meta.url);
  for (const [file, fn] of [
    ['package.json', setJsonVersion],
    ['src-tauri/tauri.conf.json', setJsonVersion],
    ['src-tauri/Cargo.toml', setCargoVersion],
  ]) {
    const url = new URL(file, root);
    writeFileSync(url, fn(readFileSync(url, 'utf8'), version));
    console.log(`✓ ${file} → ${version}`);
  }
  console.log(`\nNext: update Docs/CHANGELOG.md, commit, then: git tag v${version} && git push origin v${version}`);
}
