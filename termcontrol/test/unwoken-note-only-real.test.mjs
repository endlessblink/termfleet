import test from 'node:test';
import assert from 'node:assert/strict';
import { Bots } from '../bridge/bots.mjs';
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
  let now = 30000;
  const event = ev('completion', 'no-observation', { text: 'Result preview\nThe private check passed.\nDo not close this terminal' });
  const bot = { helperEvents: { result: event } }, notes = [];
  const context = {
    read: () => bot, strictTaskChat: () => [], now: () => now,
    handOffs: { all: () => [] }, writeHelperState: () => true,
    completionWakeVerdict: () => 'no-observation',
    append: (_id, row) => notes.push(row),
  };
  // Call the real public entry point: extracting its implementation must retain
  // the clock, completion gate and once-only publication behavior.
  Bots.prototype.reconcileHelperEvents.call(context, 'private-parent');
  assert.equal(notes.length, 0, 'a recent failure is not announced');
  now = 120000;
  Bots.prototype.reconcileHelperEvents.call(context, 'private-parent');
  Bots.prototype.reconcileHelperEvents.call(context, 'private-parent');
  assert.equal(notes.length, 1, 'the public bot entry point publishes the due report once');
  assert.match(notes[0].text, /Its own report:\nThe private check passed\./);
  assert.equal(event.wakeVerdict.shownAt, now);
});

test('an older result whose helper later delivered a newer turn is not announced as unanswered (S2.67/S2.24)', async () => {
  const { unwokenNoteDue } = await import('../bridge/unwoken-note.mjs');
  const old = { state: 'observed', enrollmentKey: 'e', identity: { kind: 'completion', turnId: '01-a' }, wakeVerdict: { failed: 'no-observation', since: 0 } };
  const newer = { state: 'delivered', enrollmentKey: 'e', identity: { kind: 'completion', turnId: '01-b' } };
  assert.equal(unwokenNoteDue(old, 120000, 60000, { old, newer }), false);
  assert.equal(unwokenNoteDue(old, 120000, 60000, { old }), true);
});
