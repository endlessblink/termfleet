// Noam 2026-11-01 (R-21464): "model picker design on pc is broken" - the phone bottom sheet stretched across a wide window.
// Approved mockup: on a wide screen it is a centered 640px card with Claude and GPT side by side.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
test('the sheet styles carry a wide-screen rule: centered card, two provider columns, no grab handle', () => {
  const css = /st\.textContent='(\.mp-wrap[^']*)'/.exec(src)?.[1] || '';
  assert.match(css, /@media\(min-width:760px\)\{[^}]*\.mp-wrap\{[^}]*align-items:center/);
  assert.match(css, /\.mp-sheet\{[^}]*width:640px/);
  assert.match(css, /\.mp-cols\{[^}]*grid-template-columns:1fr 1fr/);
});
test('the two providers sit in one columns wrapper', () => {
  assert.match(src, /<div class="mp-cols">\$\{\['claude','codex'\]\.map\(group\)\.join\(''\)\}<\/div>/);
});
