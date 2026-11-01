import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { designDecision, recordSkill, needsMockup, approvedMockup } from '../scripts/lib/design-gate.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'da-'));
const marker = path.join(dir, 'skill.json'), approval = path.join(dir, 'approved.json'), mock = path.join(dir, 'mock.html');
fs.writeFileSync(mock, '<html></html>');
recordSkill({ tool_name: 'Skill', session_id: 's', tool_input: { skill: 'impeccable' } }, { marker });
const edit = (file) => ({ tool_name: 'Edit', session_id: 's', tool_input: { file_path: file } });
const screen = '/r/termcontrol/app/work-panel.mjs';
test('a change to the app screens needs an approved mockup; other design files and code do not', () => {
  assert.equal(needsMockup(edit(screen)), true);
  assert.equal(needsMockup(edit('/r/termcontrol/trial-chat/screen.tsx')), true);
  assert.equal(needsMockup(edit('/r/docs/design/x/mock.src.html')), false);
  assert.equal(needsMockup(edit('/r/termcontrol/bridge/bots.mjs')), false);
});
test('refused with Impeccable loaded but no approval; allowed with a recent approval naming an existing mockup', () => {
  const r = designDecision(edit(screen), { marker, approval });
  assert.equal(r.allow, false); assert.match(r.message, /mockup/i);
  fs.writeFileSync(approval, JSON.stringify({ mockup: mock, words: 'abc123', at: Date.now() }));
  assert.equal(designDecision(edit(screen), { marker, approval }).allow, true);
});
test('an old approval, a missing mockup, or no words never unlock it', () => {
  fs.writeFileSync(approval, JSON.stringify({ mockup: mock, words: 'abc123', at: Date.now() - 25 * 3600_000 }));
  assert.equal(approvedMockup({ approval }), null);
  fs.writeFileSync(approval, JSON.stringify({ mockup: '/nope.html', words: 'abc123', at: Date.now() }));
  assert.equal(approvedMockup({ approval }), null);
  fs.writeFileSync(approval, JSON.stringify({ mockup: mock, at: Date.now() }));
  assert.equal(approvedMockup({ approval }), null);
});

import { ledgerHasRequest } from '../scripts/lib/design-gate.mjs';
test('a request id counts as his words only when it is in the request ledger', () => {
  const ledger = path.join(dir, 'ledger.jsonl');
  fs.writeFileSync(ledger, '{"e":"add","id":"R-21460"}\n');
  assert.equal(ledgerHasRequest('R-21460', ledger), true);
  assert.equal(ledgerHasRequest('R-99999', ledger), false);
  assert.equal(ledgerHasRequest('abc', ledger), false);
});
