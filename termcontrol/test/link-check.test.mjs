import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyEvent, checkBot } from '../../scripts/link-check.mjs';

const bot = { generationId: 'g1', provider: 'codex' };
const chat = [{ id: 'm1', role: 'operator' }, { id: 'm2', role: 'bot' }];
const ev = (parent, state = 'observed') => ({ state, parentIdentity: { generationId: 'g1', provider: 'codex', ownerMessageId: 'm1', ...parent } });

test('events held on purpose are stale, not lost', () => {
  assert.equal(classifyEvent(ev({ generationId: 'g0' }), bot, chat), 'stale-generation');
  assert.equal(classifyEvent(ev({ provider: 'claude' }), bot, chat), 'stale-provider');
  assert.equal(classifyEvent(ev({ ownerMessageId: 'old' }), bot, chat), 'stale-newer-message');
  assert.equal(classifyEvent(ev({}), { ...bot, blocked: { code: 'x' } }, chat), 'held-bot-blocked');
});
test('a waiting event whose parent still matches is LOST and only that is flagged', () => {
  assert.equal(classifyEvent(ev({}), bot, chat), 'lost');
  const r = checkBot({ ...bot, helperEvents: { aaaaaaaaaaaaaaaa: ev({}), bbbbbbbbbbbbbbbb: ev({ provider: 'claude' }), cccccccccccccccc: ev({}, 'delivered') } }, chat);
  assert.deepEqual(r.lost, ['aaaaaaaaaaaa']);
  assert.deepEqual(r.counts, { lost: 1, 'stale-provider': 1 });
});
