// Noam 2026-10-25..30: closed tasks kept coming back ("the Desk keeps re-asking about tasks I closed").
import test from 'node:test';
import assert from 'node:assert/strict';
import { foldRequirementsEvents } from '../bridge/requirements.mjs';

const capture = (id) => ({ e: 'capture', id, n: 1, words: 'fix it', at: 1, source: 'bot:abc', topics: [] });
test('a late assignment never reopens an answered, waiting or background request', () => {
  for (const status of ['answered', 'waiting', 'context', 'ready', 'done', 'dropped']) {
    const { items } = foldRequirementsEvents([capture('R-1'), { e: 'status', id: 'R-1', status, at: 2 }, { e: 'assign', id: 'R-1', pane: 'p', at: 3 }]);
    assert.equal(items.get('R-1').status, status, status);
    assert.equal(items.get('R-1').assigned.length, 1, 'the assignment is still recorded');
  }
});
test('new and partial work becomes assigned as before', () => {
  for (const status of [null, 'partial']) {
    const events = [capture('R-2'), ...(status ? [{ e: 'status', id: 'R-2', status, at: 2 }] : []), { e: 'assign', id: 'R-2', pane: 'p', at: 3 }];
    assert.equal(foldRequirementsEvents(events).items.get('R-2').status, 'assigned');
  }
});
