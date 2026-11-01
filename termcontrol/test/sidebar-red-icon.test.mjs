// Noam 2026-11-02 (R-21938/39): "I dont need all of this mess on the side. a small red icon is enough".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripCockpitLines } from '../bridge/reply-contract.mjs';
import { housekeepingCss } from '../app/housekeeping.mjs';
test('a bot that needs him shows one small red icon, not the question text', () => {
  const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(html, /kind==='needs-you'\?`<span class="rs-redicon"/);
  assert.match(housekeepingCss, /\.rs-redicon\{[^}]*background:#e5534b/);
});
test('the internal done-when block never reaches the chat', () => {
  assert.equal(stripCockpitLines('I will check.\n[done-when]\n- tool installed\n- scanned\n[/done-when]'), 'I will check.');
});
