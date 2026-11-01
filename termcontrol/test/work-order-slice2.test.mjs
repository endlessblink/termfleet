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
