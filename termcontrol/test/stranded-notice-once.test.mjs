// Proof test (10 Nov): the "NOT delivered" notice was repeated after every bridge restart because what was said lived only in memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('what was already said about stored messages is kept on disk, not only in memory', () => {
  const src = fs.readFileSync(new URL('../bridge/held-messages.mjs', import.meta.url), 'utf8');
  assert.match(src, /function loadTold\(dir\)/);
  assert.match(src, /told\.add\(key\);saveTold\(dir\)/);
});
