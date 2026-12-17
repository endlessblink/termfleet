// Q.51 H / Q.53 (17 Dec 2026): "Open new" has the project on top and three one-tap rows: בוט / צ'אט עם Claude או Codex / טרמינל.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openKindsHtml, OPEN_KINDS, chatProviders, canOpenTerminal } from '../app/open-new-sheet.mjs';

test('three rows in his order and words', () => {
  assert.deepEqual(OPEN_KINDS, ['bot', 'chat', 'terminal']);
  const html = openKindsHtml(true);
  const names = [...html.matchAll(/class="open-kind-name">([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(names, ['בוט', "צ'אט עם Claude או Codex", 'טרמינל']);
});

test('the chat row never offers the plain shell; the terminal row needs it', () => {
  const providers = [{ id: 'claude' }, { id: 'codex' }, { id: 'shell' }];
  assert.deepEqual(chatProviders(providers).map((p) => p.id), ['claude', 'codex']);
  assert.equal(canOpenTerminal(providers), true);
  assert.equal(canOpenTerminal([{ id: 'claude' }]), false);
});

test('the sheet puts the rows under the project and wires each tap', () => {
  const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(html, /<div class="project-folder" dir="ltr"><\/div>\$\{openKindsHtml\(/);
  assert.match(html, /if\(kind==='bot'\)\{close\(\);fleetAct\('bots','\.new-bot'\);return;\}/);
  assert.match(html, /shell\.checked=true;task\.value='';sync\(\);if\(!go\.disabled\)form\.requestSubmit\(\);/);
  assert.match(html, /href="\/app\/open-new-sheet\.css"/);
});
