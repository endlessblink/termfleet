// S2.160 / TF-252: a held owner message never rests in silence.
// Every owner message ends in a reply, one open question to Noam, or a visible failure within N minutes.
// Drives the real Bots class with a fake engine, one case per hold reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { projectInteractiveQuestions, validateInteractiveAnswer } from '../bridge/interactive-questions.mjs';
import { parseBrainLine } from '../bridge/bot-run.mjs';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const N = 3 * 60_000;
const SECOND = 'Inspect the separate second private note and describe it.';

async function fixture(t) {
  const root = fs.mkdtempSync('/tmp/tf-held-owner-'), home = path.join(root, 'home');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [dir, file] of [['.claude', '.credentials.json'], ['.codex', 'auth.json']]) {
    fs.mkdirSync(path.join(home, dir), { recursive: true }); fs.writeFileSync(path.join(home, dir, file), '{}');
  }
  const socket = path.join(root, 'daemon.sock'); fs.writeFileSync(socket, '');
  const bins = Object.fromEntries(['claude', 'codex'].map(provider => {
    const file = path.join(root, provider); fs.writeFileSync(file, '#!/bin/sh\nexit 91\n', { mode: 0o700 }); return [provider, file];
  }));
  const calls = []; let release, bots, clock = Date.now();
  const options = { dir: path.join(root, 'bots'), bins, checks: { home, socket }, fill: () => null, now: () => clock,
    contextTokens: () => 0, notify: () => {}, run: async (runner, text) => {
      calls.push(text);
      if (calls.length === 1) return new Promise(resolve => { release = resolve; });
      return { text: 'The second private note was inspected.' };
    } };
  bots = new Bots(options); bots.codexHome = home; bots.requirementsDir = path.join(root, 'requirements');
  const { bot } = bots.create({ name: 'Held owner fixture', cwd: root, provider: 'codex', fallback: 'none' });
  const initial = bots.read(bot.id); initial.sessions.codex = 'private-parent-session'; bots.write(initial);
  const first = bots.send(bot.id, 'Inspect the first private note and describe it.', { owner: true, sendId: 'first-private-owner' });
  assert.equal(first.ok, true);
  for (let n = 0; n < 100 && !release; n++) await pause(2);
  assert.equal(typeof release, 'function');
  const second = bots.send(bot.id, SECOND, { owner: true, sendId: 'second-private-owner' });
  assert.equal(second.ok, true);
  const entryId = bots.queues.entries(bot.id).find(row => row.of === second.message.id)?.id;
  assert.ok(entryId, 'the second owner message waits in line');
  const row = () => bots.strictTaskChat(bot.id).find(r => r.id === entryId);
  const wait = async () => { for (let n = 0; n < 300 && bots.running.has(bot.id); n++) await pause(2); };
  const settle = async () => { release({ text: 'The first private note was inspected.' }); await pause(5); await wait(); };
  // The sweep (server: every 30 s) runs past N minutes on a fake clock.
  const sweep = async () => { for (let step = 0; step < 4; step++) { bots.kick(bot.id); await pause(5); await wait(); clock += 2 * 60_000; } };
  return { bots, id: bot.id, second, entryId, row, calls, settle, sweep, wait };
}

const reasonOf = row => row?.ownerAdmission?.hold || row?.ownerAdmissionHold || null;
const openQuestions = f => projectInteractiveQuestions(f.bots.messages(f.id)).filter(q => q.status === 'pending' && q.text.includes(SECOND));

function assertNeverSilent(f, label) {
  const chat = f.bots.messages(f.id);
  const replied = f.calls.some(text => text.includes(SECOND));
  const asked = openQuestions(f);
  const failed = chat.some(r => r.role === 'error' && r.waitingAlertFor === f.entryId);
  assert.ok(replied || asked.length === 1 || failed,
    `${label}: owner message held as "${reasonOf(f.row())}" rests in silence after ${N / 60_000}+ minutes (no reply, no question, no visible failure)`);
}

const CASES = [
  { reason: 'authority', expect: /no confirmed execution admission/,
    fault: f => f.bots.queues.change(f.id, f.bots.queues.entries(f.id).find(r => r.id === f.entryId), 'open', { ownerAdmission: null }) },
  { reason: 'identity', expect: /identity changed/,
    fault: f => f.bots.chat(f.id).replace(f.second.message.id, row => ({ ...row, text: 'Different private owner words.' })) },
  // A stop recorded after the message was queued: today nothing even annotates the row; it simply stays open.
  { reason: 'unannotated', expect: /^null$/,
    fault: f => { const bot = f.bots.read(f.id); bot.coordinationReportStopId = 'later-private-stop'; f.bots.writeHelperState(bot); } },
  { reason: 'blocker', expect: /waiting for the current blocker/,
    fault: f => { const bot = f.bots.read(f.id); bot.paused = true; f.bots.write(bot); } },
  { reason: 'receipt', expect: /receipt is unconfirmed/,
    fault: f => { const write = f.bots.writeHelperState.bind(f.bots);
      f.bots.writeHelperState = (bot, ...rest) => bot?.ownerTaskReturn?.messageId === f.second.message.id ? true : write(bot, ...rest); } },
  { reason: 'error', expect: /admission is unavailable/,
    fault: f => { const scope = f.bots.ownerReturnScope.bind(f.bots);
      f.bots.ownerReturnScope = (id, claim) => { if (claim?.messageId === f.second.message.id) throw Error('ledger read failed'); return scope(id, claim); }; } },
];

for (const c of CASES) test(`a held owner message (${c.reason}) ends in a reply, one question, or a visible failure`, async t => {
  const f = await fixture(t);
  c.fault(f);
  await f.settle();
  assert.equal(f.calls.length, 1, 'the held message did not run');
  assert.match(String(reasonOf(f.row())), c.expect, `the gate held it for the expected reason (row: ${JSON.stringify({ ...f.row(), words: undefined })})`);
  await f.sweep();
  assertNeverSilent(f, c.reason);
  // Held means held: nothing runs without his answer, and he gets exactly one question that quotes his words.
  assert.equal(f.calls.length, 1, `${c.reason}: a held message must not run without his answer`);
  assert.equal(openQuestions(f).length, 1, `${c.reason}: exactly one question to him`);
  assert.equal(f.bots.summary(f.id).health.text, 'Needs you', `${c.reason}: the bot list shows Needs you`);
  await f.sweep();
  assert.equal(openQuestions(f).length, 1, `${c.reason}: the sweep never asks twice`);
});

test('answering "send it anyway" runs the held message once, as an ordinary turn', async t => {
  const f = await fixture(t);
  CASES[1].fault(f); await f.settle(); await f.sweep();
  const [q] = openQuestions(f); assert.ok(q, 'a question was asked');
  const answer = f.bots.send(f.id, '', { owner: true, answerTo: q.id, questionAnswer: { kind: 'choice', optionId: q.options[0].id }, sendId: 'held-send-anyway' });
  assert.equal(answer.ok, true, JSON.stringify(answer));
  await pause(5); await f.wait(); await f.sweep();
  assert.equal(f.calls.filter(text => text.includes(SECOND)).length, 1, 'his message ran exactly once after his answer');
  assert.equal(f.row().state, 'answered');
  assert.equal(openQuestions(f).length, 0);
  assert.notEqual(f.bots.summary(f.id).health.text, 'Needs you');
});

test('answering "drop it" closes the held message without running it', async t => {
  const f = await fixture(t);
  CASES[0].fault(f); await f.settle(); await f.sweep();
  const [q] = openQuestions(f); assert.ok(q, 'a question was asked');
  const answer = f.bots.send(f.id, '', { owner: true, answerTo: q.id, questionAnswer: { kind: 'choice', optionId: q.options[1].id }, sendId: 'held-drop' });
  assert.equal(answer.ok, true, JSON.stringify(answer));
  await pause(5); await f.wait(); await f.sweep();
  assert.equal(f.calls.length, 1, 'a dropped message never runs');
  assert.equal(f.row().state, 'cancelled');
  assert.equal(openQuestions(f).length, 0);
  assert.equal(f.bots.queues.entries(f.id).length, 0, 'nothing is left waiting');
});

test('a held message the exact gate re-admits unchanged runs once and its card is withdrawn', async t => {
  const f = await fixture(t), scope = f.bots.ownerReturnScope.bind(f.bots); let failing = true;
  f.bots.ownerReturnScope = (id, claim) => { if (failing && claim?.messageId === f.second.message.id) return false; return scope(id, claim); };
  await f.settle(); await f.sweep();
  assert.equal(openQuestions(f).length, 1, 'a read that fails looks like a change: he is asked');
  failing = false; await f.sweep();
  assert.equal(f.row().state, 'answered', 'the unchanged original admission ran it');
  assert.equal(openQuestions(f).length, 0, 'its card was withdrawn by the bridge');
});

test('dismissing a held card drops the message and never asks again', async t => {
  const f = await fixture(t);
  CASES[1].fault(f); await f.settle(); await f.sweep();
  const [q] = openQuestions(f); assert.ok(q, 'a question was asked');
  // The phone's dismiss button goes through the server with the authenticated-control channel.
  assert.equal(f.bots.resolveQuestion(f.id, q.id, 'dismissed', { requestId: crypto.randomUUID(), channel: 'authenticated-control' }).error, undefined);
  await f.sweep();
  assert.equal(f.row().state, 'cancelled');
  assert.equal(openQuestions(f).length, 0);
  assert.equal(f.calls.length, 1);
});

test('a typed message does not release a held message: it waits for a tap on its own card', async t => {
  const f = await fixture(t);
  CASES[1].fault(f); await f.settle(); await f.sweep();
  assert.equal(openQuestions(f).length, 1);
  const bot = f.bots.read(f.id); delete bot.coordinationReportStopId; f.bots.writeHelperState(bot);
  f.bots.send(f.id, 'Something unrelated.', { owner: true, sendId: 'typed-unrelated' });
  await pause(5); await f.wait(); await f.sweep();
  // (The unrelated turn may quote the open card, so the proof is the held row itself, not the prompt text.)
  assert.equal(f.row().state, 'open', 'his held message did not run on unrelated words');
  assert.match(String(reasonOf(f.row())), /identity changed/, 'it is still held for his answer');
  assert.equal(openQuestions(f).length, 1, 'its question is still open');
});

test('system owner-hold card quoting visual words (עיצוב/design) is never blocked by preview-required, and localizes to Hebrew', () => {
  const card = {
    id: 'held-design-card',
    role: 'bot',
    at: Date.now(),
    text: '',
    ownerHold: { version: 1, entryId: 'e1', messageId: 'm1', reason: 'Queued owner identity changed; the saved request needs review.' },
    question: {
      text: 'I could not start this message of yours: "איפה הם? אני רוצה לראות את אישור העיצוב". The reason: it changed after it was saved. Nothing runs until you choose.',
      options: ['Yes, send it anyway', 'No, drop it'],
    },
  };
  const checked = validateInteractiveAnswer([card], card.id, { kind: 'choice', optionId: `${card.id}:0` });
  assert.equal(checked.ok, true, `system ownerHold card must never fail with preview-required: ${JSON.stringify(checked)}`);
});

test('Claude synthetic API/OAuth error assistant line is parsed as error, never as bot speech', () => {
  const syntheticAuthLine = JSON.stringify({
    type: 'assistant',
    error: 'authentication_failed',
    is_api_error_message: true,
    message: {
      model: '<synthetic>',
      role: 'assistant',
      content: [{ type: 'text', text: 'Failed to authenticate: OAuth session expired and could not be refreshed' }],
    },
  });
  const parsed = parseBrainLine('claude', syntheticAuthLine);
  assert.equal(parsed?.said, undefined, 'synthetic auth error must never become bot speech');
  assert.match(String(parsed?.error || ''), /Failed to authenticate/i);
});
