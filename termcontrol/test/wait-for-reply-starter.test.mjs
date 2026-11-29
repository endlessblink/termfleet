import test from 'node:test';
import assert from 'node:assert/strict';
import { waitForReply } from '../bridge/orchestrate.mjs';

test('waitForReply does not return early on a single idle flicker or while producing/pendingTools', async () => {
  const frames = [
    { id: 'p1', provider: 'codex', turn: 'working', alive: true },
    { id: 'p1', provider: 'codex', turn: 'idle', producing: true, alive: true },
    { id: 'p1', provider: 'codex', turn: 'idle', pendingTools: true, alive: true },
    { id: 'p1', provider: 'codex', turn: 'idle', alive: true },
    { id: 'p1', provider: 'codex', turn: 'working', alive: true },
    { id: 'p1', provider: 'codex', turn: 'idle', alive: true },
    { id: 'p1', provider: 'codex', turn: 'idle', alive: true },
  ];
  let idx = 0;
  const res = await waitForReply('p1', {
    since: Date.now(),
    pollMs: 1,
    timeoutMs: 2000,
    panesFn: async () => [frames[Math.min(idx++, frames.length - 1)]],
  });
  assert.equal(idx, frames.length, 'waited through producing, pendingTools, and single-poll flicker');
  assert.equal(res.state, 'idle');
  assert.equal(res.needsStarter, true);
  assert.equal(res.stoppedReason, 'turn-finished');
});

test('waitForReply reports a helper stopped in waiting state with needsStarter', async () => {
  const frames = [
    { id: 'p2', provider: 'codex', turn: 'working', alive: true },
    { id: 'p2', provider: 'codex', turn: 'waiting', alive: true },
    { id: 'p2', provider: 'codex', turn: 'waiting', alive: true },
  ];
  let idx = 0;
  const res = await waitForReply('p2', {
    since: Date.now(),
    pollMs: 1,
    timeoutMs: 2000,
    panesFn: async () => [frames[Math.min(idx++, frames.length - 1)]],
  });
  assert.equal(res.state, 'waiting');
  assert.equal(res.needsStarter, true);
  assert.equal(res.stoppedReason, 'waiting-for-input');
  assert.match(res.note, /waiting for a person/i);
});

test('waitForReply surfaces an unreachable helper as unreachable instead of silent idle', async () => {
  const pane = {
    id: 'p3',
    provider: 'codex',
    turn: 'idle',
    alive: true,
    sessionId: 'sess-1',
    runtimeRunId: 'run-1',
    providerPresence: { state: 'hosted', reason: 'nested-sub-agent' },
  };
  const res = await waitForReply('p3', {
    since: Date.now(),
    pollMs: 1,
    timeoutMs: 2000,
    panesFn: async () => [pane],
  });
  assert.equal(res.state, 'unreachable');
  assert.equal(res.needsStarter, true);
  assert.equal(res.stoppedReason, 'nested-sub-agent');
  assert.match(res.note, /cannot be reached/i);
});
