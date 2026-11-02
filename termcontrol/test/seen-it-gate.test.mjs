// Noam 2026-11-02 (structural plan step 0c, S2.20): "what gate prevents you from saying you did something when I dont see it done as clearly as day".
// Items of the rebuild cannot be marked done or ready without a passing proof read from his REAL chat record, not tests and not a screenshot alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkSeen } from '../../scripts/lib/seen-proof.mjs';
import { captureMessage, markItem, addTopic, loadLedger } from '../bridge/requirements.mjs';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-seen-'));
const T = 1_800_000_000_000;
const rows = [
  { at: T + 1000, role: 'operator', origin: 'owner', text: 'fix the scan' },
  { at: T + 2000, role: 'event', system: 'finished', text: 'Home storage view · finished · Dust finished' },
  { at: T + 3000, role: 'bot', text: 'Dust finished in 10 seconds; one folder needs access.' },
];
test('checkSeen needs the real event in the chat record and the bot answering after it', () => {
  assert.equal(checkSeen({ rows, expects: ['· finished ·'], since: T, needReply: true }).passed, true);
  assert.equal(checkSeen({ rows, expects: ['· finished ·'], since: T + 2500, needReply: true }).passed, false, 'event older than the window');
  assert.equal(checkSeen({ rows: rows.slice(0, 2), expects: ['· finished ·'], since: T, needReply: true }).passed, false, 'no bot answer after it');
  assert.equal(checkSeen({ rows, expects: ['something never said'], since: T, needReply: false }).passed, false);
});
test('an item of the rebuild cannot be marked done or ready without a fresh passing proof', () => {
  const dir = tmp();
  const [item] = captureMessage({ text: 'make the finish row appear', project: 'termfleet', source: 'conv-seen', askN: 1 }, { dir });
  addTopic([item.id], 'termcontrol-rebuild', { dir });
  const shot = path.join(tmp(), 'shot.png'); fs.writeFileSync(shot, 'png');
  const refused = markItem({ status: 'ready', id: item.id, evidence: `the row showed ${shot}`, note: 'Try: open the chat https://example.test/x and look for the row' }, { dir, checkLinks: () => null });
  assert.match(refused.error || '', /seen-proof|real chat/i, 'a screenshot alone is refused');
  const good = path.join(tmp(), 'seen-1.json');
  fs.writeFileSync(good, JSON.stringify({ at: Date.now(), passed: true, bot: 'x', expects: ['finished'] }));
  const ok = markItem({ status: 'ready', id: item.id, evidence: `real chat proof ${good}`, note: 'Try: open the chat https://example.test/x and look for the row' }, { dir, checkLinks: () => null });
  assert.equal(ok.error, undefined, ok.error);
  const stale = path.join(tmp(), 'seen-2.json'); fs.writeFileSync(stale, JSON.stringify({ at: Date.now() - 7 * 3600_000, passed: true }));
  assert.match(markItem({ status: 'done', id: item.id, evidence: `old proof ${stale}` }, { dir, checkLinks: () => null }).error || '', /old|fresh|seen-proof/i);
});
