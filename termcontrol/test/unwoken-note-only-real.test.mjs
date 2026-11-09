import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { unwokenNoteDue } from '../bridge/unwoken-note.mjs';

// S2.67 — "an agent finished but I have not answered you" only when that is true and fixable.
const ev = (kind, failed, extra = {}) => ({ state: 'observed', identity: { kind }, wakeVerdict: { failed, since: 0 }, ...extra });

test('a closeability record never produces the note', () => {
  assert.equal(unwokenNoteDue(ev('closeability', 'no-observation'), 120000), false);
});
test('a completion result with no observation still does, after a minute', () => {
  assert.equal(unwokenNoteDue(ev('completion', 'no-observation'), 30000), false);
  assert.equal(unwokenNoteDue(ev('completion', 'no-observation'), 120000), true);
});
test('records held on purpose stay quiet', () => {
  for (const why of ['stop-changed', 'provider-changed', 'question-waiting', 'bot-generation-changed'])
    assert.equal(unwokenNoteDue(ev('completion', why), 120000), false, why);
});
test('a note already shown is not shown again', () => {
  assert.equal(unwokenNoteDue(ev('completion', 'no-observation', { wakeVerdict: { failed: 'no-observation', since: 0, shownAt: 5 } }), 120000), false);
});
test('the bot uses the rule', () => {
  assert.match(fs.readFileSync(new URL('../bridge/bots.mjs', import.meta.url), 'utf8'), /unwokenNoteDue\(event, this\.now\(\), 60000, bot\.helperEvents\)/);
});

test('an older result whose helper later delivered a newer turn is not announced as unanswered (S2.67/S2.24)', async () => {
  const { unwokenNoteDue } = await import('../bridge/unwoken-note.mjs');
  const old = { state: 'observed', enrollmentKey: 'e', identity: { kind: 'completion', turnId: '01-a' }, wakeVerdict: { failed: 'no-observation', since: 0 } };
  const newer = { state: 'delivered', enrollmentKey: 'e', identity: { kind: 'completion', turnId: '01-b' } };
  assert.equal(unwokenNoteDue(old, 120000, 60000, { old, newer }), false);
  assert.equal(unwokenNoteDue(old, 120000, 60000, { old }), true);
});
