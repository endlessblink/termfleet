import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { missingReleaseImports, assertReleaseImports, RELEASE_PARTS } from '../scripts/lib/release-imports.mjs';
const repo = fileURLToPath(new URL('..', import.meta.url));
test('ESM requires exact filenames and imported assets must exist in the artifact', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-import-exact-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'entry.mjs'), "import './missing.mjs'; import './data.json' with { type: 'json' };");
  fs.writeFileSync(path.join(root, 'missing.mjs.js'), '');
  assert.deepEqual(missingReleaseImports(root, ['entry.mjs', 'missing.mjs.js', 'data.json']), ['entry.mjs -> ./data.json', 'entry.mjs -> ./missing.mjs']);
});
test('every packaged local module import is contained in the release', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--', ...RELEASE_PARTS], { cwd: repo, encoding: 'utf8' }).split('\0').filter(Boolean);
  assert.deepEqual(missingReleaseImports(repo, files), []);
});
test('missing imports, re-exports, literal dynamic imports and require calls are detected for any file', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-imports-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'scripts'));
  fs.writeFileSync(path.join(root, 'scripts/entry.mjs'), `import './one.mjs?fresh'; export * from './two.mjs'; await import('./three.mjs'); require('./four.cjs'); // import './comment.mjs'
    const text = "import './string.mjs'"; import fs from 'node:fs';`);
  const targets = ['one.mjs', 'two.mjs', 'three.mjs', 'four.cjs'];
  assert.equal(missingReleaseImports(root, ['scripts/entry.mjs']).length, 4);
  assert.throws(() => assertReleaseImports(root, ['scripts/entry.mjs']), /Release omits imported modules/);
  for (const file of targets) fs.writeFileSync(path.join(root, 'scripts', file), '');
  assert.deepEqual(missingReleaseImports(root, ['scripts/entry.mjs', ...targets.map(f => `scripts/${f}`)]), []);
});
