// Noam 2026-11-02: Work Order, first slice (pc-helper only).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isRealRequest, takeDoneWhen, readbackQuestion, isConfirm, isChange, orderBlock, takeOrderDone, proposeInstruction } from '../bridge/work-order.mjs';
import { Bots } from '../bridge/bots.mjs';
import { recordPrompt } from '../bridge/prompt-record.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('real requests are told apart from nudges and status questions', () => {
  assert.equal(isRealRequest('install the faster search and get me the results'), true);
  for (const no of ['well?', 'eta now?', 'ok so review it', 'clicked', 'what scope? what are you talking about?', 'yes']) assert.equal(isRealRequest(no), false, no);
});
test('the done-when block is read, limited to three checks, and becomes a one-tap read-back', () => {
  const r = takeDoneWhen('Sure.\n[done-when]\n- tool installed\n- home folder scanned\n- list of biggest folders\n- extra\n[/done-when]');
  assert.deepEqual(r.checks, ['tool installed', 'home folder scanned', 'list of biggest folders']);
  assert.equal(r.text, 'Sure.');
  assert.match(readbackQuestion(r.checks, false), /\[question\][\s\S]*\(1\) tool installed[\s\S]*- Yes, that is it\n- Change it/);
  assert.ok(isConfirm('Yes, that is it') && isChange('Change it') && !isConfirm('Change it'));
});
test('a confirmed order rides in the turn and closes only on [order-done]', () => {
  const block = orderBlock({ words: 'install the faster search', checks: [{ text: 'installed', met: true }, { text: 'results listed' }] });
  assert.match(block, /Work Order confirmed by Noam[\s\S]*1\. installed \(met\)[\s\S]*2\. results listed[\s\S]*never limits/);
  assert.deepEqual(takeOrderDone('All met. [order-done]'), { text: 'All met.', done: true });
});

function make(replies) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-wo-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  const prompts = [];
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-wo-bots-')), notify: () => {}, run: async (r, t) => { prompts.push(String(t)); return { text: replies[Math.min(prompts.length - 1, replies.length - 1)] }; } });
  return { bots, prompts };
}
const settle = async (bots, id, n, prompts) => { for (let i = 0; i < 600 && (bots.running.has(id) || prompts.length < n); i++) await wait(5); };

test('a bot explicitly switched off gets no work order at all', async () => {
  const plain = make(['ok']);
  const { bot: other } = plain.bots.create({ name: 'Plain', cwd: os.tmpdir() });
  const o = plain.bots.read(other.id); o.workOrders = false; plain.bots.write(o);
  plain.bots.send(other.id, 'install the faster search and get me the results', { owner: true });
  await settle(plain.bots, other.id, 1, plain.prompts);
  assert.doesNotMatch(plain.prompts[0], /Work Order/);
});

// Noam 2026-11-02 (Freelance-desk_dev screenshot): "it doesnt do the work it was requested to". The order must never block the work, and only HIS typed requests make an order, never routines.
test('his typed request: the checks are recorded and confirmed by the system and the work goes on in the same reply, no card to tap', async () => {
  const { bots, prompts } = make(['Starting now.\n[done-when]\n- tool installed\n- results listed\n[/done-when]', 'ok']);
  const { bot } = bots.create({ name: 'Doer', cwd: os.tmpdir() });
  bots.send(bot.id, 'install the faster search and get me the results', { owner: true });
  await settle(bots, bot.id, 1, prompts); await wait(60);
  assert.match(prompts[0], /do the work now|carry out the work/i);
  assert.doesNotMatch(prompts[0], /Do not start work yet/);
  const o = bots.read(bot.id).workOrder;
  assert.equal(o?.state, 'confirmed'); assert.equal(o.checks.length, 2);
  const last = bots.messages(bot.id).filter((m) => m.role === 'bot').at(-1);
  assert.ok(!last.question, 'no card that waits for a tap'); assert.match(last.text, /Starting now/);
});
test('every message row records who sent it; only his own typed messages are origin owner', () => {
  const { bots } = make(['ok']);
  const { bot } = bots.create({ name: 'Routined', cwd: os.tmpdir() });
  bots.send(bot.id, 'Daily sort: start the helper, run the intake, then close it and report one line');   // exactly how the routine scheduler sends
  bots.send(bot.id, 'install the faster search and get me the results', { owner: true });
  const rows = bots.messages(bot.id).filter((m) => m.role === 'operator');
  assert.equal(rows.find((m) => /Daily sort/.test(m.text)).origin, 'system');
  assert.equal(rows.find((m) => /faster search/.test(m.text)).origin, 'owner');
});

// Noam 2026-11-02 15:58 ("doesnt do anything", bot "bots"): his message was acknowledged, then sat in the queue for 10+ minutes because an intake hold only re-checks itself when a NEW message arrives. A queue with nothing running is kicked by the system.
test('a queued message with nothing running is picked up by the system once an old intake hold has expired, without a new message', async () => {
  const { bots, prompts } = make(['Working on it.']);
  const { bot } = bots.create({ name: 'Stuck', cwd: os.tmpdir() });
  const b = bots.read(bot.id);
  b.ownerTaskIntake = { state: 'pending', receiptId: 'r1', at: Date.now() - 11 * 60_000, generationId: b.generationId };
  bots.write(b);
  bots.queues.set(bot.id, ['why did you stop?']);
  assert.equal(prompts.length, 0);
  bots.kick(bot.id);
  await settle(bots, bot.id, 1, prompts);
  assert.equal(prompts.length, 1, 'the queued message ran');
  assert.match(prompts[0], /why did you stop/);
});

// Noam 2026-11-02 16:00 (bot "bots", message never answered): after a restart a pending intake whose turn NEVER started (nothing recorded as sent to the model) kept its queued message forever.
test('after a restart a pending intake whose turn never started is released and its queued message runs; one whose turn did start is left alone', async () => {
  const { bots, prompts } = make(['Working on it.']);
  const { bot } = bots.create({ name: 'Restarted', cwd: os.tmpdir() });
  const b = bots.read(bot.id);
  b.ownerTaskIntake = { state: 'pending', receiptId: 'r1', at: Date.now() - 6 * 60_000, generationId: b.generationId };
  b.queued = ['please check the dashboard'];
  bots.write(b);
  bots.resumeInterrupted();
  await settle(bots, bot.id, 1, prompts);
  assert.equal(prompts.length, 1, 'the message ran after the restart');
  assert.equal(bots.read(bot.id).ownerTaskIntake.state, 'cancelled');
  // a turn that did start must never be replayed
  const { bots: b2, prompts: p2 } = make(['x']);
  const { bot: bot2 } = b2.create({ name: 'Started', cwd: os.tmpdir() });
  const c = b2.read(bot2.id); c.ownerTaskIntake = { state: 'pending', receiptId: 'r2', at: Date.now() - 6 * 60_000, generationId: c.generationId }; c.queued = ['already sent']; b2.write(c);
  recordPrompt(b2.folder(bot2.id), { turnId: 't1', text: 'sent to the model', at: Date.now() - 5 * 60_000 });
  b2.resumeInterrupted(); await wait(100);
  assert.equal(p2.length, 0, 'no replay of a turn that started');
});
