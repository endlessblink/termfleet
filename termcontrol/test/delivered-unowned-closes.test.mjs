import test from 'node:test';
import assert from 'node:assert/strict';
import { closeUnownedDelivery } from '../bridge/bots.mjs';

const unowned = () => ({ state: 'delivered', continuation: { state: 'unknown', attempts: 0, assignments: [], reason: 'Exact completion identity is unavailable or changed.' } });
test('a delivered result with no assignment authority is closed, with the reason written down', () => {
  const e = unowned();
  assert.equal(closeUnownedDelivery(e, 123), true);
  assert.equal(e.continuation.state, 'resolved'); assert.match(e.continuation.reason, /nothing further is owed/);
});
test('results that DO carry assignments, or are not delivered yet, are left alone', () => {
  const withWork = unowned(); withWork.continuation.assignments = [{ id: 'r1' }];
  assert.equal(closeUnownedDelivery(withWork, 1), false); assert.equal(withWork.continuation.state, 'unknown');
  const pending = unowned(); pending.state = 'pending';
  assert.equal(closeUnownedDelivery(pending, 1), false);
  const owed = unowned(); owed.continuation.state = 'owed';
  assert.equal(closeUnownedDelivery(owed, 1), false);
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
test('the regular reconcile pass closes already-delivered results (the coach case) and saves it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-unowned-'));
  const bots = new Bots({ dir, fill: () => null });
  const { bot } = bots.create({ name: 'Coach', cwd: dir });
  const saved = bots.read(bot.id);
  saved.helperEvents = { e1: { ...unowned(), identity: { botId: bot.id } } };
  bots.writeHelperState(saved);
  bots.reconcileHelperEvents(bot.id);
  assert.equal(bots.read(bot.id).helperEvents.e1.continuation.state, 'resolved');
});
