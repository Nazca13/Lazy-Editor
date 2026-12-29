import { test } from 'node:test';
import assert from 'node:assert/strict';
import { remapProjectPath } from '../../src/js/remap.js';

const ROOT = '/storage/emulated/0/LazyEditor';

test('old private project path moves to the shared folder', () => {
  assert.equal(
    remapProjectPath('/data/user/0/id.lazyeditor.app/files/Projects/tugas-1/Main.java', ROOT),
    `${ROOT}/tugas-1/Main.java`,
  );
});

test('paths already in the shared folder or elsewhere are untouched', () => {
  assert.equal(remapProjectPath(`${ROOT}/tugas-1`, ROOT), `${ROOT}/tugas-1`);
  assert.equal(remapProjectPath('/storage/emulated/0/Download/a.py', ROOT), '/storage/emulated/0/Download/a.py');
});
