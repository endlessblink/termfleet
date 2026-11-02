// Noam 2026-11-02 (R-21941): Work Order slice 2 - the system, not the bot's prose, says which checks are met and when an order closes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { takeMet, applyMet, reportRow, orderBlock, takeOrderDone, canClose } from '../bridge/work-order.mjs';

const order = () => ({ state: 'confirmed', words: 'install the faster search', checks: [{ text: 'tool installed', met: false }, { text: 'results listed', met: false }] });
test('a [met: 1] tag is taken out of the reply and marks exactly that check', () => {
  const t = takeMet('Installed it. [met: 1]');
  assert.deepEqual(t, { text: 'Installed it.', met: [1] });
  const o = applyMet(order(), t.met);
  assert.deepEqual(o.checks.map((c) => c.met), [true, false]);
});
test('the system builds the per-check line: met / open, one line', () => {
  const o = applyMet(order(), [1]);
  assert.equal(reportRow(o), 'Done when · met: tool installed · open: results listed');
});
test('an order cannot close while a check is open, even if the bot says [order-done]', () => {
  assert.equal(canClose(order()), false);
  assert.equal(canClose(applyMet(order(), [1, 2])), true);
  assert.deepEqual(takeOrderDone('All met. [order-done]'), { text: 'All met.', done: true });
});
test('the confirmed order tells the bot to mark checks with [met: n]', () => {
  assert.match(orderBlock(order()), /\[met: 1\]/);
});
// Step 3 (S2.23): the status of the checks no longer depends on the bot remembering to mark them; the system shows it after every reply of a confirmed order.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
test('after every reply of a confirmed order the system shows the checks, once per change, even when the bot marked nothing', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-s3-'));
  for (const d of ['.claude', '.codex']) fs.mkdirSync(path.join(home, d));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}'); fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}'); fs.writeFileSync(path.join(home, 'daemon.sock'), '');
  let n = 0;
  const bots = new Bots({ checks: { home, socket: path.join(home, 'daemon.sock') }, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'tc-s3b-')), notify: () => {}, run: async () => ({ text: `Still working ${++n}.` }) });
  const { bot } = bots.create({ name: 'Stat', cwd: os.tmpdir() });
  const b = bots.read(bot.id); b.workOrder = { state: 'confirmed', words: 'scan', checks: [{ text: 'scan done', met: false }] }; bots.write(b);
  for (const word of ['how is it going now please', 'and again how is it going please']) {
    bots.send(bot.id, word, { owner: true });
    for (let i = 0; i < 600 && bots.running.has(bot.id); i++) await new Promise((r) => setTimeout(r, 5));
    await new Promise((r) => setTimeout(r, 40));
  }
  const rows = bots.messages(bot.id).filter((m) => m.system === 'order');
  assert.equal(rows.length, 1, 'shown once, not repeated while nothing changed');
  assert.match(rows[0].text, /open: scan done/);
});
