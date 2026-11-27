// TF-230: a map card's state comes from one stored outcome, never a guess. The six states the card picture needs, and the honest
// fallback for a terminal that ended before outcomes were stored. Run: node --experimental-strip-types --test tests/terminal-outcome.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { terminalOutcome } from '../src/lib/terminalOutcome.ts';

const sessions = [
  { id: 'live1', scrollbackBytes: 10 },
  { id: 'slept', scrollbackBytes: 10, providerSessionId: 'c1', outcome: { kind: 'asleep', by: 'sleep', at: 5 } },
  { id: 'closedAgent', scrollbackBytes: 10, outcome: { kind: 'closed', by: 'agent:closedAgent', at: 6 } },
  { id: 'closedConv', scrollbackBytes: 10, providerSessionId: 'c2', lifecycle: 'intentional-kill', outcome: { kind: 'closed', by: 'bot:x', at: 7 } },
  { id: 'old', scrollbackBytes: 10, lifecycle: 'recoverable' },
];
const ctx = { sessions, liveIds: new Set(['live1']), closedSessionIds: new Set(['byYou']) };

test('each card state comes from the stored outcome', () => {
  assert.equal(terminalOutcome('live1', ctx).kind, 'live');
  assert.deepEqual(terminalOutcome('slept', ctx), { kind: 'asleep', by: 'sleep', at: 5, conversation: true });
  assert.deepEqual(terminalOutcome('closedAgent', ctx), { kind: 'closed', by: 'agent:closedAgent', at: 6, conversation: false });
  assert.equal(terminalOutcome('closedConv', ctx).conversation, true, 'a closed terminal with a conversation can still be resumed');
  assert.equal(terminalOutcome('byYou', ctx).kind, 'removed', 'closed with the card\'s own X: the card is gone');
});

test('a terminal that ended before outcomes were stored says so honestly; a card with nothing behind it says that', () => {
  assert.deepEqual(terminalOutcome('old', ctx), { kind: 'stopped', by: null, at: null, conversation: false }, 'not running, no end recorded');
  assert.equal(terminalOutcome('nowhere', ctx).kind, 'nothing', 'no saved terminal and not running');
  assert.equal(terminalOutcome('nowhere', { ...ctx, unstarted: true }).kind, 'unstarted');
});

test('a press in flight and a refused start are states of their own', () => {
  assert.equal(terminalOutcome('old', { ...ctx, starting: new Set(['old']) }).kind, 'starting');
  assert.deepEqual(terminalOutcome('old', { ...ctx, refused: new Map([['old', 'the saved chat file is gone']]) }), { kind: 'refused', by: null, at: null, conversation: false, reason: 'the saved chat file is gone' });
});
