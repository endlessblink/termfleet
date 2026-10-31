import test from 'node:test';
import assert from 'node:assert/strict';
import { canResumeFileContinuationOwner } from '../bridge/continuation-file-runner.mjs';

const fixture = () => ({
  id: 'fixture', paused: false, draining: false,
  result: { newOwnerMessageId: 'new-owner', newOwnerQueue: ['New owner work'] },
  bots: { running: new Map(), queues: new Map([['fixture', ['New owner work']]]), read: () => ({ queued: ['New owner work'] }) },
  readChat: () => [{ role: 'operator', id: 'new-owner' }],
});
test('handoff admits only the exact saved newer owner queue', () => {
  assert.equal(canResumeFileContinuationOwner(fixture()), true);
  for (const overrides of [
    { paused: true }, { draining: true }, { result: {} },
    { readChat: () => [{ role: 'operator', id: 'later-owner' }] },
    { readChat: () => [null] },
    { readChat: () => { throw SyntaxError('malformed newer saved row'); } },
    { readChat: () => { throw Object.assign(Error('unreadable'), { code: 'EACCES' }); } },
  ]) assert.equal(canResumeFileContinuationOwner({ ...fixture(), ...overrides }), false);
});
test('handoff rejects mixed, changed, or still-running work', () => {
  for (const change of [
    value => value.bots.running.set('fixture', {}),
    value => value.bots.queues.set('fixture', ['Old automatic work', 'New owner work']),
    value => { value.bots.read = () => ({ queued: ['Different saved work'] }); },
  ]) { const value = fixture(); change(value); assert.equal(canResumeFileContinuationOwner(value), false); }
});
