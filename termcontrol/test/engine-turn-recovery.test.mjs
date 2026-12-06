import test from 'node:test';
import assert from 'node:assert/strict';
import { recoverDispatchedTurn, completedTurnItems } from '../bridge/engine-turn-recovery.mjs';

const turn = (id, clientId) => ({ id, status: 'completed', items: [{ id: `${id}-user`, type: 'userMessage', clientId }] });
function reader(pages) {
  const requests = [];
  return { threadId: 'exact-thread', requests, async request(method, params) {
    requests.push({ method, params });
    assert.equal(params.threadId, 'exact-thread');
    assert.equal(params.itemsView, 'full');
    return pages[params.cursor || 'first'];
  } };
}

test('recovery finds the exact request beyond the first history page', async () => {
  const engine = reader({ first: { data: [turn('newer', 'other')], nextCursor: 'older' }, older: { data: [turn('original', 'wanted')], nextCursor: null } });
  assert.equal((await recoverDispatchedTurn(engine, 'wanted'))?.id, 'original');
  assert.equal(engine.requests.length, 2);
});

test('recovery rejects duplicate correlation, cyclic pagination and incomplete item views', async () => {
  for (const pages of [
    { first: { data: [turn('one', 'wanted')], nextCursor: 'second' }, second: { data: [turn('two', 'wanted')], nextCursor: null } },
    { first: { data: [], nextCursor: 'loop' }, loop: { data: [], nextCursor: 'loop' } },
    { first: { data: [{ ...turn('one', 'wanted'), itemsView: 'summary' }], nextCursor: null } },
  ]) assert.equal(await recoverDispatchedTurn(reader(pages), 'wanted'), null);
});

test('only completed, well-formed items are replayed while a turn is still active', () => {
  const items = [null, {}, { type: 'agentMessage', id: 'streaming', text: 'part' },
    { type: 'agentMessage', id: 'done', text: 'finished', completedAtMs: 1 },
    { type: 'commandExecution', id: 'tool', status: 'completed' }];
  assert.deepEqual(completedTurnItems({ status: 'inProgress', items }).map(item => item.id), ['done', 'tool']);
  assert.deepEqual(completedTurnItems({ status: 'completed', items }).map(item => item.id), ['streaming', 'done', 'tool']);
});

test('interrupted or failed turns do not replay unconfirmed assistant text', () => {
  const items = [
    { id: 'abandoned', type: 'agentMessage', text: 'not yet confirmed' },
    { id: 'failed-text', type: 'agentMessage', text: 'not safe', status: 'failed', completedAtMs: 20 },
    { id: 'good', type: 'agentMessage', text: 'confirmed', status: 'completed' },
    { id: 'tool-failed', type: 'commandExecution', status: 'failed' },
    { id: 'stamp', type: 'agentMessage', text: 'confirmed with timestamp', completedAtMs: 21 },
    { id: 'user', type: 'userMessage', status: 'completed' },
  ];
  for (const status of ['interrupted', 'failed', 'inProgress']) {
    assert.deepEqual(completedTurnItems({ status, items }).map(item => item.id), ['good', 'tool-failed', 'stamp'], status);
  }
  assert.deepEqual(completedTurnItems({ status: 'cancelled', items }), []);
  assert.deepEqual(completedTurnItems({ status: 'completed', items }).map(item => item.id),
    ['abandoned', 'failed-text', 'good', 'tool-failed', 'stamp']);
});
