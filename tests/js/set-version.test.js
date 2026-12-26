import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setJsonVersion, setCargoVersion } from '../../scripts/set-version.mjs';

test('json version is replaced, formatting normalised', () => {
  assert.equal(setJsonVersion('{"name":"x","version":"0.1.0"}', '0.2.0'), '{\n  "name": "x",\n  "version": "0.2.0"\n}\n');
});

test('only the [package] version in Cargo.toml changes', () => {
  const src = '[package]\nname = "x"\nversion = "0.1.0"\n\n[dependencies]\nfoo = { version = "1" }\n[x]\nversion = "9.9.9"\n';
  const out = setCargoVersion(src, '0.2.0');
  assert.match(out, /^version = "0\.2\.0"$/m);
  assert.match(out, /foo = \{ version = "1" \}/);
  assert.match(out, /^version = "9\.9\.9"$/m);
});
