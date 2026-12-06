// TF-263 (6 Dec 2026, dogfood of his real Income-Zen chat): "Yes, send it anyway" on a held-message card recorded his tap, ran
// nothing and said nothing. Cause: a bot pause (holdProviderWork) swept every open waiting row to `moved`, including rows that
// wait on HIS answer, so the card pointed at a row the answer path could no longer find. Real Bots, fake engine, no stand-in
// for the code under test.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Bots } from '../bridge/bots.mjs';
import { projectInteractiveQuestions } from '../bridge/interactive-questions.mjs';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const SECOND = 'איפה הם? אני רוצה לראות את אישור העיצוב';
const HEBREW = /[֐-׿]/;

// Two real ways a queued message ends up held for his judgement.
const CHANGED = (bots, id, second) => bots.chat(id).replace(second.message.id, row => ({ ...row, text: 'מילים אחרות.' }));
const UNCONFIRMED = (bots, id, second, entryId) => bots.queues.change(id, bots.queues.entries(id).find(r => r.id === entryId), 'open', { ownerAdmission: null });

async function fixture(t, fault = CHANGED) {
  const root = fs.mkdtempSync('/tmp/tf-blockers-held-'), home = path.join(root, 'home');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [dir, file] of [['.claude', '.credentials.json'], ['.codex', 'auth.json']]) {
    fs.mkdirSync(path.join(home, dir), { recursive: true }); fs.writeFileSync(path.join(home, dir, file), '{}');
  }
  const socket = path.join(root, 'daemon.sock'); fs.writeFileSync(socket, '');
  const bins = Object.fromEntries(['claude', 'codex'].map(provider => {
    const file = path.join(root, provider); fs.writeFileSync(file, '#!/bin/sh\nexit 91\n', { mode: 0o700 }); return [provider, file];
  }));
  const calls = []; let release, clock = Date.now();
  const bots = new Bots({ dir: path.join(root, 'bots'), bins, checks: { home, socket }, fill: () => null, now: () => clock,
    contextTokens: () => 0, notify: () => {}, run: async (runner, text) => {
      calls.push(text);
      if (calls.length === 1) return new Promise(resolve => { release = resolve; });
      return { text: 'הנה אישור העיצוב.' };
    } });
  bots.codexHome = home; bots.requirementsDir = path.join(root, 'requirements');
  const { bot } = bots.create({ name: 'Held card fixture', cwd: root, provider: 'codex', fallback: 'none' });
  const initial = bots.read(bot.id); initial.sessions.codex = 'private-parent-session'; bots.write(initial);
  assert.equal(bots.send(bot.id, 'תבדוק את הקובץ הראשון.', { owner: true, sendId: 'first' }).ok, true);
  for (let n = 0; n < 100 && !release; n++) await pause(2);
  const second = bots.send(bot.id, SECOND, { owner: true, sendId: 'second' });
  assert.equal(second.ok, true);
  const entryId = bots.queues.entries(bot.id).find(row => row.of === second.message.id)?.id;
  assert.ok(entryId, 'the second owner message waits in line');
  const wait = async () => { for (let n = 0; n < 300 && bots.running.has(bot.id); n++) await pause(2); };
  const sweep = async () => { for (let step = 0; step < 4; step++) { bots.kick(bot.id); await pause(5); await wait(); clock += 2 * 60_000; } };
  // The saved message changed after it was queued: the exact gate holds it for his judgement and raises one card.
  fault(bots, bot.id, second, entryId);
  release({ text: 'הקובץ הראשון נבדק.' }); await pause(5); await wait(); await sweep();
  const f = { bots, id: bot.id, entryId, calls, wait, sweep, row: () => bots.strictTaskChat(bot.id).find(r => r.id === entryId) };
  f.card = () => projectInteractiveQuestions(bots.messages(bot.id)).filter(q => q.status === 'pending' && q.text.includes(SECOND));
  assert.equal(f.card().length, 1, 'one held-message card is open');
  assert.equal(calls.length, 1, 'the held message has not run');
  return f;
}
const ran = f => f.calls.filter(text => text.includes(SECOND)).length;
const tap = (f, n, sendId) => { const [q] = f.card(); return f.bots.send(f.id, '', { owner: true, answerTo: q.id, questionAnswer: { kind: 'choice', optionId: q.options[n].id }, sendId }); };
const linesAfter = (f, at) => f.bots.messages(f.id).filter(m => m.at >= at && ['note', 'system', 'event'].includes(m.role)).map(m => String(m.text || ''));

test('a bot pause does not swallow a message that waits on his answer: "send it anyway" still runs it once, with the normal acknowledgement', async t => {
  const f = await fixture(t);
  // The real pause path of drain()'s catch (6 Dec, 15:43: the bot paused twice while five such cards were open).
  f.bots.holdProviderWork(f.id, '[Event, not from Noam] nudge', 'Work paused before continuing.');
  assert.equal(f.card().length, 1, 'his card is still open after the pause');
  const before = Date.now();
  const answer = tap(f, 0, 'send-after-pause');
  assert.equal(answer.ok, true, JSON.stringify(answer));
  await pause(5); await f.wait(); await f.sweep();
  assert.equal(ran(f), 1, 'his original message ran exactly once after his tap');
  assert.ok(f.bots.messages(f.id).some(m => m.role === 'note' && m.text === 'ההודעה התקבלה.' && m.at >= before - 1000), 'the normal acknowledgement is in the chat');
  assert.equal(f.card().length, 0);
});

test('a held message an earlier pause already moved aside (his live chat on 6 Dec) still runs once when he taps "send it anyway"', async t => {
  const f = await fixture(t);
  f.bots.queues.change(f.id, f.bots.queues.entries(f.id).find(r => r.id === f.entryId), 'moved');
  assert.equal(f.row().state, 'moved');
  const answer = tap(f, 0, 'send-orphan');
  assert.equal(answer.ok, true, JSON.stringify(answer));
  await pause(5); await f.wait(); await f.sweep();
  assert.equal(ran(f), 1, 'his original message ran exactly once');
  await f.sweep();
  assert.equal(ran(f), 1, 'and never a second time');
});

test('a card written before this fix (it carries no words of its own) sends his original message, taken from the message itself', async t => {
  const f = await fixture(t, UNCONFIRMED);
  const [q] = f.card();
  f.bots.chat(f.id).replace(q.id, row => ({ ...row, ownerHold: { ...row.ownerHold, words: undefined } }));
  f.bots.queues.change(f.id, f.bots.queues.entries(f.id).find(r => r.id === f.entryId), 'moved');
  assert.equal(tap(f, 0, 'send-legacy-orphan').ok, true);
  await pause(5); await f.wait(); await f.sweep();
  assert.equal(ran(f), 1, 'his original message ran exactly once');
});

test('"drop it" leaves a visible line saying the message was dropped', async t => {
  const f = await fixture(t);
  const at = Date.now() - 1000;
  assert.equal(tap(f, 1, 'drop').ok, true);
  await pause(5); await f.wait(); await f.sweep();
  assert.equal(ran(f), 0, 'a dropped message never runs');
  const lines = linesAfter(f, at).filter(text => text.includes(SECOND.slice(0, 12)));
  assert.equal(lines.length, 1, `exactly one line names the dropped message (lines: ${JSON.stringify(linesAfter(f, at))})`);
  assert.match(lines[0], HEBREW);
});

test('putting the card away without answering leaves a visible line saying the message was not sent', async t => {
  const f = await fixture(t);
  const at = Date.now() - 1000, [q] = f.card();
  assert.equal(f.bots.resolveQuestion(f.id, q.id, 'dismissed', { requestId: crypto.randomUUID(), channel: 'authenticated-control' }).error, undefined);
  await f.sweep();
  assert.equal(f.row().state, 'cancelled');
  assert.equal(ran(f), 0);
  const lines = linesAfter(f, at).filter(text => text.includes(SECOND.slice(0, 12)));
  assert.equal(lines.length, 1, `exactly one line names the message that was not sent (lines: ${JSON.stringify(linesAfter(f, at))})`);
  assert.match(lines[0], HEBREW);
});

test('"already answered" on the card puts the message away with one line and never raises the card again', async t => {
  const f = await fixture(t);
  const at = Date.now() - 1000, [q] = f.card();
  assert.equal(f.bots.resolveQuestion(f.id, q.id, 'answered', { requestId: crypto.randomUUID(), channel: 'authenticated-control' }).error, undefined);
  await f.sweep(); await f.sweep();
  assert.equal(ran(f), 0);
  assert.equal(f.card().length, 0, 'the card does not come back');
  assert.equal(f.row().state, 'cancelled');
  assert.equal(linesAfter(f, at).filter(text => text.includes(SECOND.slice(0, 12))).length, 1, 'one line says it was not sent');
});
