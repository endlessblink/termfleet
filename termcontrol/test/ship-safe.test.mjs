// Noam 2026-11-02 (structural plan step 0b, S2.19): a ship stops on the first failed check; there is no hand-made chain to get wrong.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runSteps } from '../../scripts/lib/ship-safe.mjs';
import { featureOn } from '../bridge/rollout.mjs';

test('the ship stops at the first failed step and never reaches the ship step', () => {
  const ran = [];
  const steps = [['verify', () => { ran.push('verify'); return 0; }], ['private-check', () => { ran.push('private-check'); return 1; }], ['ship', () => { ran.push('ship'); return 0; }]];
  const result = runSteps(steps);
  assert.deepEqual(ran, ['verify', 'private-check']);
  assert.equal(result.ok, false); assert.equal(result.failedAt, 'private-check');
  assert.equal(runSteps([['a', () => 0], ['ship', () => 0]]).ok, true);
});
test('a new behaviour is on for its canary bot only until promoted; unknown features stay on (nothing existing changes)', () => {
  const table = { newThing: { canary: ['bot-1'], promoted: false }, oldThing: { canary: [], promoted: true } };
  assert.equal(featureOn('newThing', { id: 'bot-1' }, table), true);
  assert.equal(featureOn('newThing', { id: 'bot-2' }, table), false);
  assert.equal(featureOn('oldThing', { id: 'bot-2' }, table), true);
  assert.equal(featureOn('neverListed', { id: 'bot-2' }, table), true);
});
