// TF-230: a map card's state comes from one stored outcome, never a guess, and every card that is not live has a way back:
// resume its own conversation when it still exists, otherwise a fresh terminal in the same folder. Removal is never the state.
// Run: node --experimental-strip-types --test tests/terminal-outcome.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { terminalOutcome } from '../src/lib/terminalOutcome.ts';

const sessions = [
  { id: 'live1' },
  { id: 'slept', providerSessionId: 'c1', outcome: { kind: 'asleep', by: 'sleep', at: 5 } },
  { id: 'closedSelf', outcome: { kind: 'closed', by: 'agent:closedSelf', at: 6 } },
  { id: 'closedConv', providerSessionId: 'c2', outcome: { kind: 'closed', by: 'bot:x', at: 7 } },
  { id: 'old' },
];
const ctx = { sessions, liveIds: new Set(['live1']), closedSessionIds: new Set(['byYou']) };

test('each card state comes from the stored outcome', () => {
  assert.equal(terminalOutcome('live1', ctx).kind, 'live');
  assert.deepEqual(terminalOutcome('slept', ctx), { kind: 'asleep', by: 'sleep', at: 5, conversation: true, wayBack: 'resume' });
  assert.equal(terminalOutcome('closedConv', ctx).wayBack, 'resume', 'a closed terminal with its conversation resumes it');
  assert.equal(terminalOutcome('byYou', ctx).kind, 'removed', 'closed with the card\'s own X: the card is gone');
});

test('a terminal that closed itself still has a way back: its own conversation if it still exists, else a fresh terminal there', () => {
  assert.equal(terminalOutcome('closedSelf', { ...ctx, conversations: new Map([['closedSelf', true]]) }).wayBack, 'resume', 'the pane\'s own conversation id, still on this machine');
  assert.equal(terminalOutcome('closedSelf', { ...ctx, conversations: new Map([['closedSelf', false]]) }).wayBack, 'fresh', 'conversation gone: a fresh terminal in its folder');
  assert.equal(terminalOutcome('closedSelf', { ...ctx, folderExists: false }).wayBack, 'none', 'folder gone and no conversation: nothing to offer but the saved text');
});

test('a terminal that ended before outcomes were stored, and a card with nothing behind it, say so honestly and still offer a way back', () => {
  assert.deepEqual(terminalOutcome('old', ctx), { kind: 'stopped', by: null, at: null, conversation: false, wayBack: 'fresh' });
  assert.deepEqual(terminalOutcome('old', { ...ctx, conversations: new Map([['old', true]]) }).wayBack, 'resume');
  assert.equal(terminalOutcome('nowhere', ctx).kind, 'nothing');
  assert.equal(terminalOutcome('nowhere', ctx).wayBack, 'start');
  assert.equal(terminalOutcome('nowhere', { ...ctx, unstarted: true }).kind, 'unstarted');
});

test('a press in flight and a refused start are states of their own; a refused start keeps its way back', () => {
  assert.equal(terminalOutcome('old', { ...ctx, starting: new Set(['old']) }).kind, 'starting');
  const refused = terminalOutcome('old', { ...ctx, refused: new Map([['old', 'the saved chat file is gone']]) });
  assert.deepEqual([refused.kind, refused.reason, refused.wayBack], ['refused', 'the saved chat file is gone', 'fresh']);
});
