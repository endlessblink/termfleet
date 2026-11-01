// Noam 2026-11-02: Work Order, first slice (pc-helper only).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isRealRequest, takeDoneWhen, readbackQuestion, isConfirm, isChange, orderBlock, takeOrderDone, proposeInstruction } from '../bridge/work-order.mjs';
import { Bots } from '../bridge/bots.mjs';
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

test('with Work Orders on: a real request is proposed, confirmed with one tap, and the order rides in the next turn; off bots are untouched', async () => {
  const { bots, prompts } = make(['[done-when]\n- tool installed\n- results listed\n[/done-when]', 'Installing now.']);
  const { bot } = bots.create({ name: 'Orderly', cwd: os.tmpdir() });
  const b = bots.read(bot.id); b.workOrders = true; bots.write(b);
  bots.send(bot.id, 'install the faster search and get me the results', { owner: true });
  await settle(bots, bot.id, 1, prompts);
  assert.match(prompts[0], /\[Work Order\] This is a real request/);
  await wait(50);
  assert.equal(bots.read(bot.id).workOrder?.state, 'proposed');
  const card = bots.messages(bot.id).filter((m) => m.role === 'bot').at(-1);
  assert.ok(card.question && card.question.options.length === 2);
  bots.send(bot.id, 'Yes, that is it', { owner: true });
  await settle(bots, bot.id, 2, prompts);
  assert.match(prompts[1], /Work Order confirmed by Noam[\s\S]*1\. tool installed/);
  assert.equal(bots.read(bot.id).workOrder?.state, 'confirmed');
  // a bot explicitly switched off gets none of this (every other bot has Work Orders by default)
  const plain = make(['ok']);
  const { bot: other } = plain.bots.create({ name: 'Plain', cwd: os.tmpdir() });
  const o = plain.bots.read(other.id); o.workOrders = false; plain.bots.write(o);
  plain.bots.send(other.id, 'install the faster search and get me the results', { owner: true });
  await settle(plain.bots, other.id, 1, plain.prompts);
  assert.doesNotMatch(plain.prompts[0], /Work Order/);
});
