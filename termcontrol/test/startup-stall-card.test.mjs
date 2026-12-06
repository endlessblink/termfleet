// TF-231 / S2.106 (6 Dec 2026): helpers a bot started in Income-Zen sat at Codex's "Trust this folder?" screen and never
// began, with no card and no question to Noam: 23 `not-started` entries in startup-watch.jsonl, each `waitingFor: "unknown"`.
// Rule (D22 + D88): an agent stuck before its first turn ends, within the stall window, in exactly one of two outcomes:
// a logged automatic answer (only for a prompt on his approved list) or ONE card that says what the screen asks, the
// folder, and offers Stop. "No card and no answer" must be impossible; a refused write shows its reason on that card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStartupWatch } from '../bridge/startup-watch.mjs';
import { pendingAsk } from '../bridge/asks.mjs';
import { trustDecision } from '../bridge/delivery.mjs';
import { answerScreenChoice } from '../bridge/send.mjs';
import { startupMenuInputRequest } from '../bridge/agent-input.mjs';

// The exact screen of the last `not-started` entry in ~/.config/termcontrol/startup-watch.jsonl (6 Dec 2026).
const FOLDER = '/home/endlessblink/TermFleet/bots/Income-Zen';
const TODAY = [
  'Folder access',
  FOLDER,
  'Trust this folder? Codex can read, edit, and run files here, subject to your permission settings. Folder settings can run code',
  'automatically, even without a model request. Continue only if you trust these files. Your trust decision will be saved.',
  '› 1. Trust and continue',
  '2. Back to Agent Command Center',
  'enter continue · esc back',
].join('\n');
// The earlier wording, which the old code did recognise (its menu ended with "Quit").
const OLDER = [
  'Folder access', FOLDER,
  'Trust this folder? Codex can read, edit, and run files here.',
  '› 1. Trust and continue', '  2. Quit', '', '  enter confirm · esc quit',
].join('\n');
// A start screen nobody has a rule for.
const STRANGE = ['Welcome to Codex', 'Choose how to sign in before continuing?', 'Press enter to pick'].join('\n');

// A stand-in Codex helper that has not begun: no conversation id, no launch proof, no agent process proof.
const helper = (id) => ({ id, provider: 'codex', project: 'Income-Zen', cwd: FOLDER, alive: true, turn: 'unknown', title: 'Agent: research' });
const none = { codexApproval: () => null, codexQuestion: () => null, codexTranscript: () => null };
const notApproved = (screen, ctx) => trustDecision(screen, { ...ctx, folderRoots: [] });
const approved = (screen, ctx) => trustDecision(screen, { ...ctx, folderRoots: ['/home/endlessblink/TermFleet/bots'] });

async function runPastStall({ pane, screen, decide, answer }) {
  let clock = 2_000_000;
  const records = [];
  const watch = createStartupWatch({ currentPanes: async () => ({ panes: [pane] }), readScreen: async () => (typeof screen === 'function' ? screen() : screen),
    decide, answer, record: (e) => records.push(e), now: () => clock });
  await watch();
  clock += 60_000; await watch();
  clock += 61_000; await watch();
  clock += 30_000; await watch();
  return { records };
}

test("today's folder-trust screen, folder not on the approved list: one card with the question, the folder and Stop", async () => {
  const pane = helper('terminal-stall-today');
  const answers = [];
  const { records } = await runPastStall({ pane, screen: TODAY, decide: notApproved, answer: async (...a) => { answers.push(a); return { ok: true }; } });
  assert.equal(answers.length, 0, 'a folder that is not on his list is never answered for him');
  const stalls = records.filter((e) => e.action === 'not-started');
  assert.equal(stalls.length, 1, 'written down once');
  const card = stalls[0].card;
  assert.ok(card, 'the stall ends in a card, never in a bare log line');
  assert.match(card.title, /Trust this folder\?/);
  assert.ok(String(card.detail || '').includes(FOLDER), 'the card names the folder');
  assert.ok(card.options.some((o) => o.key === 'stop'), 'the card offers Stop');
  const live = pendingAsk(pane, { screen: TODAY, ...none });
  assert.ok(live, 'the same card is what Needs you shows for that terminal');
  assert.equal(live.id, card.id);
  assert.ok(live.options.some((o) => o.key === 'stop'));
});

test("today's folder-trust screen in an approved folder is answered once, logged, through the real startup input", async () => {
  const pane = helper('terminal-stall-approved');
  const keys = [];
  let screen = TODAY;
  const answer = (p, menu, key) => answerScreenChoice(p, menu, key, {
    live: async () => new Set([p.id]), screen: async () => screen, pause: async () => {}, record: () => {},
    // The agent begins once its start question is answered: its conversation appears.
    write: async (data) => { keys.push(data); screen = 'Working (0s • esc to interrupt)'; pane.sessionId = 'conversation-1'; },
  });
  const { records } = await runPastStall({ pane, screen: () => screen, decide: approved, answer });
  const answered = records.filter((e) => e.action === 'answered');
  assert.equal(answered.length, 1, 'one logged automatic answer');
  assert.equal(records.filter((e) => e.action === 'not-started').length, 0, 'and no card: the answer was the one outcome');
  assert.equal(answered[0].ok, true);
  assert.equal(answered[0].choice, '1');
  assert.deepEqual(keys, ['1']);
});

test('TF-231: an approved answer whose write the input gate refuses gives one card with the reason, not only a log line', async () => {
  const pane = helper('terminal-stall-refused');
  const answer = (p, menu, key) => answerScreenChoice(p, menu, key, {
    live: async () => new Set([p.id]), screen: async () => OLDER, pause: async () => {}, record: () => {},
    // The real narrow startup gate: this stand-in has no launch proof, so it refuses before anything is typed.
    write: async (data) => startupMenuInputRequest(p, 'folder-trust', data),
  });
  const { records } = await runPastStall({ pane, screen: OLDER, decide: approved, answer });
  const stalls = records.filter((e) => e.action === 'not-started');
  assert.equal(stalls.length, 1);
  const card = stalls[0].card;
  assert.ok(card, 'a refused automatic answer ends in a card');
  assert.ok(card.options.some((o) => o.key === 'stop'));
  assert.match(String(card.detail || ''), /could not answer it automatically/i, 'the card says the automatic answer failed');
  assert.match(String(card.detail || ''), /started by TermFleet/i, 'and why, in words');
  const live = pendingAsk(pane, { screen: OLDER, ...none });
  assert.ok(live, 'Needs you shows it');
  assert.match(String(live.detail || ''), /could not answer it automatically/i);
});

test('a start screen nobody has a rule for still ends in one card with what it asks, the folder and Stop', async () => {
  const pane = helper('terminal-stall-strange');
  const { records } = await runPastStall({ pane, screen: STRANGE, decide: notApproved, answer: async () => { throw new Error('must not answer'); } });
  const stalls = records.filter((e) => e.action === 'not-started');
  assert.equal(stalls.length, 1);
  const card = stalls[0].card;
  assert.ok(card, 'an unknown screen still asks Noam');
  assert.match(card.title, /Choose how to sign in before continuing\?/);
  assert.ok(String(card.detail || '').includes(FOLDER));
  assert.deepEqual(card.options.map((o) => o.key), ['stop']);
  const live = pendingAsk(pane, { screen: STRANGE, ...none });
  assert.ok(live, 'Needs you shows it');
  assert.equal(live.id, card.id);
});

test('Stop on a startup card closes that terminal and types nothing into it', async () => {
  const pane = helper('terminal-stall-stop');
  await runPastStall({ pane, screen: STRANGE, decide: notApproved, answer: async () => ({ ok: true }) });
  const card = pendingAsk(pane, { screen: STRANGE, ...none });
  assert.ok(card, 'the card exists');
  const closed = [], typed = [];
  const result = await answerScreenChoice(pane, card, 'stop', {
    live: async () => new Set([pane.id]), screen: async () => STRANGE, pause: async () => {}, record: () => {},
    write: async (d) => typed.push(d), stop: async () => closed.push(pane.id),
  });
  assert.equal(result.ok, true);
  assert.deepEqual(closed, [pane.id]);
  assert.deepEqual(typed, []);
});
