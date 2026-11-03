import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveItem, reopenFailing } from '../../scripts/lib/proven-items.mjs';
import { renderMasterPlan } from '../../scripts/lib/plan-generate.mjs';

test('an item is archived only with a proof link, and nothing is deleted', () => {
  const carried = [{ id: 'TF-1', title: 'a', state: 'Review' }];
  assert.throws(() => archiveItem(carried, 'TF-1', ''), /proof link/);
  archiveItem(carried, 'TF-1', '/tmp/proof.png');
  assert.equal(carried[0].archived, true); assert.equal(carried[0].proof, '/tmp/proof.png'); assert.equal(carried.length, 1);
});
test('an archived item comes back to Review when its signal fails again, with the reason recorded', () => {
  const carried = [{ id: 'TF-1', archived: true, state: 'Done' }, { id: 'TF-2', archived: true, state: 'Done' }];
  const back = reopenFailing(carried, new Set(['TF-1', 'TF-9']));
  assert.deepEqual(back.map((c) => c.id), ['TF-1']);
  assert.equal(carried[0].state, 'Review'); assert.equal(carried[0].archived, false); assert.ok(carried[0].reopenedAt);
  assert.equal(carried[1].archived, true);
});
