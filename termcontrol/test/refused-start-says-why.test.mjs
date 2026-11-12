// Noam 12 Nov 2026 (R-27297): "each request of codex or claude in termfleet by external agents gets stuck".
// One real Claude helper start that day came back from the app with ok:false and
// "Claude launch denied: owner-approval-required"; the start command ignored it, waited 90 seconds and said only
// "did NOT start its task". Every caller (the build manager, 15 of 15 starts) lost the reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = fs.readFileSync(path.join(REPO, 'scripts/termfleet-team.mjs'), 'utf8');

test('a start the app refused is reported at once with the app\'s reason, before any waiting', () => {
  const refusal = src.indexOf('made.ok === false && (made.detail || made.reason)');
  assert.ok(refusal > 0, 'the start command reads the app\'s refusal');
  const waiting = src.indexOf('const started = await confirmStarted(made.childPaneId');
  assert.ok(waiting > 0, 'the wait for the first turn is still there');
  assert.ok(refusal < waiting, 'the refusal is handled before the 90 second wait');
  assert.match(src.slice(refusal, refusal + 600), /The new terminal was NOT started\. The app refused it: \$\{why\}/);
});
