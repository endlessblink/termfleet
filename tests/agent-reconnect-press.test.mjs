// TF-230 (27 Nov, his words: dead terminals on the map cannot be switched on, no button works): a press on a card whose saved
// conversation is not running brings it back NOW in that card, instead of parking it until "the next relaunch". Startup
// reconnection (no press) keeps its old rule. Run: node --experimental-strip-types --test tests/agent-reconnect-press.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { reconnectStoppedAgents } from '../src/lib/agentReconnect.ts';

const target = { provider: 'codex', sessionId: '019d2a77-aaaa-4bbb-8ccc-dddddddddddd' };
const deps = (extra = {}) => ({
  readRunningIdentity: async () => null,
  readRecovery: async () => target,
  sessionExists: async () => true,
  conversationOwner: async () => null,
  confirmExactConversation: async () => true,
  ...extra,
});

test('a press on a dormant saved conversation restores it now and confirms that exact conversation', async () => {
  const restored = [];
  const result = await reconnectStoppedAgents(['terminal-a-p1'], deps({ restoreNow: async (paneId, t) => { restored.push([paneId, t.sessionId]); return true; } }));
  assert.deepEqual(restored, [['terminal-a-p1', target.sessionId]], 'the pane is brought back with its own conversation');
  assert.deepEqual(result.resumed, ['terminal-a-p1']);
  assert.deepEqual(result.pendingColdRestore, [], 'never parked until the next relaunch');
});

test('a restore the service refuses is a failure with its reason, never silence', async () => {
  const result = await reconnectStoppedAgents(['terminal-a-p1'], deps({ restoreNow: async () => { throw new Error('PTY terminal-a-p1 was closed by the operator and cannot be restored'); } }));
  assert.deepEqual(result.failed, [{ paneId: 'terminal-a-p1', reason: 'PTY terminal-a-p1 was closed by the operator and cannot be restored' }]);
  assert.deepEqual(result.pendingColdRestore, []);
});

test('startup reconnection without a press keeps the old rule', async () => {
  const result = await reconnectStoppedAgents(['terminal-a-p1'], deps());
  assert.deepEqual(result.pendingColdRestore, ['terminal-a-p1']);
});
