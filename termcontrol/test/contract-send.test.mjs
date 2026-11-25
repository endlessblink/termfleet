// S2.31 wiring: the bot's send command asks the assignment contract before it types into a busy agent, only for bots in the rollout table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { contractGate } from '../../scripts/lib/contract-send.mjs';
const NOW = 2_000_000_000_000;
const handoff = (text, at, pane = 'p1') => ({ role: 'start-request', entry: 'delivery', state: 'received', pane, words: text, receivedAt: at, at });
const base = { caller: { kind: 'bot', botId: 'cff7c7441fe8' }, pane: { id: 'p1', turn: 'working', statedTask: 'Adding the in-progress state to the plan store' }, now: NOW, table: { assignmentContract: { canary: ['cff7c7441fe8'], promoted: false } } };

test('the incident: a status question sent into the busy agent is refused and answered from the agent\'s own status line', () => {
  const chat = [handoff('PLAN-0301 3.1 ... move this to in progress too', NOW - 120_000)];
  const d = contractGate({ ...base, chat, text: 'Please provide the exact durable log path for your reported 1717 passing tests and the release-owner gate.', reqIds: [], flags: {} });
  assert.equal(d.action, 'refuse');
  assert.match(d.message, /busy/i); assert.match(d.message, /Adding the in-progress state to the plan store/);
});
test('a new request (with request ids) to a busy agent is queued and labelled, not mixed in', () => {
  const chat = [handoff('PLAN-0301 3.1 ... move this to in progress too', NOW - 120_000)];
  const d = contractGate({ ...base, chat, text: 'Also work on PLAN-0302 now', reqIds: ['R-1'], flags: {} });
  assert.equal(d.action, 'queue'); assert.match(d.label, /queued, not started/);
});
test('--interrupt (explicit stop or replacement) and an idle agent go straight through', () => {
  const chat = [handoff('x', NOW - 120_000)];
  assert.equal(contractGate({ ...base, chat, text: 'stop, do this instead', reqIds: [], flags: { interrupt: true } }).action, 'send');
  assert.equal(contractGate({ ...base, pane: { id: 'p1', turn: 'idle' }, chat, text: 'hello there friend', reqIds: [], flags: {} }).action, 'send');
});
test('a bot that is not in the rollout table is never touched, and a human or agent caller is never gated', () => {
  const chat = [handoff('x', NOW - 120_000)];
  assert.equal(contractGate({ ...base, caller: { kind: 'bot', botId: 'other' }, chat, text: 'status?', reqIds: [], flags: {} }).action, 'send');
  assert.equal(contractGate({ ...base, caller: { kind: 'agent' }, chat, text: 'status?', reqIds: [], flags: {} }).action, 'send');
});
test('no earlier hand-off to this agent means there is nothing running to disturb', () => {
  assert.equal(contractGate({ ...base, chat: [handoff('old', NOW - 5 * 3600_000)], text: 'anything at all', reqIds: [], flags: {} }).action, 'send');
});

// Safety review (Noam 2 Nov "make sure it is safe and reliable"): a missing or unreadable rollout table must switch a NEW behaviour OFF, never ON for every bot.
test('with no rollout table at all, the new contract touches no bot', () => {
  const chat = [handoff('x', NOW - 120_000)];
  for (const table of [{}, null, { somethingElse: { canary: [], promoted: true } }]) assert.equal(contractGate({ ...base, table, chat, text: 'status?', reqIds: [], flags: {} }).action, 'send');
});
