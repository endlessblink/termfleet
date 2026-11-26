// Send door, steps 2 and 4 (approved desktop release, 26 Nov): which finished helper of a bot can be continued, and why not.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// Loaded softly, so a release without the rule fails by assertion, not by a missing file.
const continuing = await import('../scripts/lib/continue-helper.mjs').catch(() => ({}));

test('a finished Codex helper with its saved conversation can be continued; Claude, unknown and unsaved ones say why not', (t) => {
  assert.equal(typeof continuing.continueRefusal, 'function', 'the send door has one rule for continuing a finished helper');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-continue-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'helpers.json'), JSON.stringify([{ paneId: 'p1', provider: 'codex', sessionId: 'old', at: 1 }, { paneId: 'p1', provider: 'codex', sessionId: '01a218b1-4484-7d33-afef-53fd40f380b0', at: 2 }, { paneId: 'p2', provider: 'claude', sessionId: 'x', at: 3 }, { paneId: 'p3', provider: 'codex', at: 4 }]));
  assert.equal(continuing.finishedHelper(dir, 'p1').sessionId, '01a218b1-4484-7d33-afef-53fd40f380b0', 'the latest record of that card');
  assert.equal(continuing.continueRefusal(continuing.finishedHelper(dir, 'p1')), null);
  assert.match(continuing.continueRefusal(continuing.finishedHelper(dir, 'p2')), /Claude.*revive a Claude agent only when it was running/);
  assert.match(continuing.continueRefusal(continuing.finishedHelper(dir, 'p3')), /no saved conversation/);
  assert.match(continuing.continueRefusal(null, 'No terminal matches "p9".'), /No terminal matches/);
});
