// Proof test, 10 Nov 2026 (pc-helper, pane terminal-76bb7062…): Noam's corrections were passed four times to a
// helper that had been asleep since 01:33. Each one was stored (orchestrate.mjs: `target.sleeping` held it), nothing
// ever wakes a sleeper for stored words, yet the chat showed four "Handed to" rows and four follow events. The bot
// kept answering as if the helper worked, then closed it: "NOT delivered: Your 4 messages…".
// Rule (Noam chose it): a message to a sleeping terminal goes through the ordinary send, which wakes the sleeper
// and delivers. A message that was only stored is never recorded as handed over, and nobody is told to follow it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { delegate } from '../bridge/orchestrate.mjs';
import { heldPanes } from '../bridge/held-messages.mjs';

const fixture = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tc-sleeping-target-'));
const sleeper = { id: 'terminal-76bb7062', provider: 'codex', sessionId: 'conversation-1', alive: true, sleeping: true, turn: 'idle' };

test('a message to a sleeping terminal is sent (the send wakes it); it is not stored to wait for nobody', async () => {
  const dir = fixture(); const sent = [];
  try {
    const result = await delegate(sleeper, 'need better explanation non technical', {
      from: { bot: 'pc-helper', id: 'bot:fecef58f219d' }, delivery: 'D-1234abcd', heldOpts: { dir },
      send: async (pane, text) => { sent.push({ pane: pane.id, text }); return { ok: true }; },
    });
    assert.equal(sent.length, 1, 'the message went to the send layer, which wakes a sleeping terminal first');
    assert.equal(sent[0].pane, sleeper.id);
    assert.match(sent[0].text, /need better explanation non technical/);
    assert.match(sent[0].text, /\[delivery D-1234abcd\]\s*$/);
    assert.notEqual(result.held, true, 'not reported as held');
    assert.deepEqual(heldPanes({ dir }), [], 'nothing was stored');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a sleeper that cannot be woken is an honest "not sent", never a silent store', async () => {
  const dir = fixture();
  try {
    const result = await delegate(sleeper, 'I need the fast run', {
      from: { bot: 'pc-helper', id: 'bot:fecef58f219d' }, heldOpts: { dir },
      send: async () => ({ error: 'That terminal is asleep and could not be woken: daemon refused', notSent: true }),
    });
    assert.equal(result.notSent, true);
    assert.match(result.error, /could not be woken/);
    assert.deepEqual(heldPanes({ dir }), [], 'nothing was stored');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the send command records "Handed to" and a follow only for a message that was actually sent, not one that was only stored', () => {
  const source = fs.readFileSync(new URL('../../scripts/termfleet-team.mjs', import.meta.url), 'utf8');
  assert.match(source, /if \(!receipt\.queued\) recordInBot\(\{ role: 'handoff', pane: pane\.id, to: name, text: text\.trim\(\)\.slice\(0, 600\) \}\);/,
    'no hand-off row at store time');
  assert.doesNotMatch(source, /receipt\.queued && !flags\.observe && botFolder\(\) && !\(reservation \? settleOwnReservation\(delivery, 'promote'\)/,
    'a stored message does not promote or enrol a follow');
  assert.match(source, /receipt\.queued && !reservation && !flags\.observe && botFolder\(\) && !recordHelper\(\{[^}]*followed: true, reserved: \{ delivery, at: Date\.now\(\)/,
    'its follow is only reserved: inactive until the receiver record proves the read');
  assert.match(source, /if \(receipt\.queued\) return out\(`\$\{pane\.profile\?\.name \|\| pane\.project \|\| pane\.id\} has not read the message yet/,
    'an ask whose message was only stored says so and starts no follow');
});
