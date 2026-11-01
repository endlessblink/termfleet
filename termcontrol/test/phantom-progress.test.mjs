// Noam 2026-11-02 (R-21911/12): "if its running it is not represented here. if it isnt its another failure".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { replyProblem } from '../bridge/reply-contract.mjs';
const claim = 'The speed check remains in progress. I will report when the helper returns evidence; the scheduled check is in about two minutes.';
test('a progress claim with nothing running is a problem; with a running process it is not', () => {
  assert.equal(replyProblem('install the faster search and get me the results', claim, { running: 0 })?.kind, 'phantom');
  assert.equal(replyProblem('install the faster search and get me the results', claim, { running: 1 }), null);
  assert.equal(replyProblem('install the faster search and get me the results', claim), null, 'unknown facts never block a reply');
});
test('the gate passes the number of really running processes', () => {
  const src = fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8');
  assert.match(src, /replyProblem\([^\n]*asked\.text, \{ running \}\)/);
});
