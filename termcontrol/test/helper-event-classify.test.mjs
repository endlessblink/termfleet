import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classifyHelperEvent } from '../bridge/helper-event-classify.mjs';

test('a delivered event is settled', () => assert.equal(classifyHelperEvent({ state: 'delivered' }), 'settled'));
test('a closeability record is held by design', () =>
  assert.equal(classifyHelperEvent({ state: 'observed', identity: { kind: 'closeability' } }), 'held-by-design'));
test('a stale parent is held by design', () =>
  assert.equal(classifyHelperEvent({ state: 'observed', identity: { kind: 'completion' }, wakeVerdict: { failed: 'stop-changed' } }), 'held-by-design'));
test('a completion with a matching parent that stays undelivered is possibly lost', () =>
  assert.equal(classifyHelperEvent({ state: 'observed', identity: { kind: 'completion' }, wakeVerdict: { failed: 'no-observation' } }), 'possibly-lost'));
test('an older result whose helper later delivered a newer turn is held by design (superseded)', () => {
  const old = { state: 'pending', enrollmentKey: 'e1', identity: { kind: 'completion', turnId: '01a-1' }, wakeVerdict: { failed: 'no-observation' } };
  const newer = { state: 'delivered', enrollmentKey: 'e1', identity: { kind: 'completion', turnId: '01a-2' } };
  assert.equal(classifyHelperEvent(old, { a: old, b: newer }), 'held-by-design');
  assert.equal(classifyHelperEvent(old, { a: old }), 'possibly-lost');
  assert.equal(classifyHelperEvent(old, { a: old, b: { ...newer, state: 'pending' } }), 'possibly-lost');
});
test('the checker script exists and changes nothing', () => {
  const src = fs.readFileSync(new URL('../../scripts/classify-helper-events.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /writeFile|appendFile|rename/);
});
