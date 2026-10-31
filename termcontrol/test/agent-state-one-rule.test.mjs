// One place decides an agent's state (Noam 2026-10-25..30: busy agents were labelled crashed or stuck).
import test from 'node:test';
import assert from 'node:assert/strict';
import { stateOf } from '../bridge/orchestrate.mjs';

test('a silent agent with a tool still running is working, never stuck', () => {
  assert.equal(stateOf({ alive: true, turn: 'working', stalledForMs: 40 * 60_000, pendingTools: true }), 'working');
  assert.equal(stateOf({ alive: true, turn: 'working', stalledForMs: 40 * 60_000 }), 'stuck');
});
test('a stalled agent with a question open is waiting for Noam', () => {
  assert.equal(stateOf({ alive: true, turn: 'working', stalledForMs: 40 * 60_000, attention: { kind: 'permission' } }), 'waiting');
});
test('missing or ended panes are closed; an unknown alive field is not', () => {
  assert.equal(stateOf(null), 'closed');
  assert.equal(stateOf({ alive: false, turn: 'working' }), 'closed');
  assert.equal(stateOf({ turn: 'idle' }), 'idle');
});
