// TF-221 (manager, 27 Nov): holds left by the deleted publication-hold Retry rule kept Freelance-desk in "needs you" with a panel that
// had no button. They are settled once, quietly: no new row, told, the held text kept. A hold from another rule, or one whose text
// holds a message of his, is left as it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

test('holds of the deleted publication-hold rule are settled quietly; others and any holding his words stay', (t) => {
  const dir = fs.mkdtempSync('/tmp/tc-held-'), home = path.join(dir, 'home');
  for (const f of ['.codex', '.claude']) fs.mkdirSync(path.join(home, f), { recursive: true });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const make = () => { const b = new Bots({ dir: path.join(dir, 'bots'), fill: () => null, checks: { home, socket: '/nonexistent' }, notify: () => {}, run: async () => ({ text: '' }) });
    b.requirementsDir = path.join(dir, 'req'); return b; };
  const first = make(), { bot } = first.create({ name: 'Desk', cwd: dir, provider: 'codex', fallback: null }), id = bot.id;
  first.append(id, { role: 'operator', text: 'Please check the memory repair before you report.' });
  const hold = (bots, eventId, reason, text) => { bots.handOffs.begin(id, { state: 'finished', kind: 'event', eventId, by: 'record' }); bots.handOffs.hold(id, { text, eventIds: [eventId], reason, at: Date.now() }); };
  const settledBefore = typeof first.handOffs.settleRemovedHolds === 'function';
  if (settledBefore) first.handOffs.settledHolds = new Set([id]); // the fixture writes old holds first, as the deleted rule did
  hold(first, 'e1'.padEnd(64, '1'), 'Reply publication was held: Before reporting a fix, include one plain line: Try: <action>', '[Your terminals right now — …] Helper result one.');
  hold(first, 'e2'.padEnd(64, '2'), 'Provider transfer interrupted', 'Helper result two.');
  hold(first, 'e3'.padEnd(64, '3'), 'Reply publication was held: Before reporting a fix, include one plain line: Try: <action>', 'Noam wrote: Please check the memory repair before you report.');
  const rowsBefore = first.messages(id).length;
  const later = make(); // a bridge start
  const held = later.handOffs.held(id);
  assert.deepEqual(held.map((h) => h.reason).sort(), ['Provider transfer interrupted', 'Reply publication was held: Before reporting a fix, include one plain line: Try: <action>'],
    'only the deleted rule\'s hold without his words is settled');
  assert.ok(held.some((h) => h.text.includes('Please check the memory repair')), 'a hold holding his words is never settled here');
  const settled = later.messages(id).filter((m) => m.entry === 'hand-off' && m.settledHold);
  assert.equal(settled.length, 1);
  assert.equal(settled[0].settledHold.how, 'rule removed');
  assert.equal(settled[0].told, true, 'it counts as told');
  assert.match(settled[0].settledHold.text, /Helper result one/, 'the held text is kept');
  assert.equal(later.messages(id).length, rowsBefore, 'no new row');
});
