// Baseline diagnosis for TF-231, not acceptance of a repaired startup path.
// Exercise the real bridge input constructor rather than the watch's answer stub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { notBegun } from '../bridge/startup-watch.mjs';
import { agentInputRequest, startupMenuInputRequest } from '../bridge/agent-input.mjs';

test('a pre-conversation startup cannot bypass the existing agent input identity boundary', () => {
  const pane = { id: 'fixture-startup', provider: 'codex', alive: true, runtimeRunId: 'fixture-run',
    managedAgentProvider: 'codex', turn: 'unknown', sessionId: null,
    providerPresence: { state: 'starting', provider: 'codex', sessionId: null, runtimeRunId: 'fixture-run',
      rootPid: 42, pid: 43, rootStartTime: '100', startTime: '101' } };
  assert.equal(notBegun(pane), true);
  assert.throws(() => agentInputRequest(pane, '2'), /Exact supported agent input identity is unavailable/);
});

// TF-231: a helper with no conversation is observed as 'starting' (inventory.mjs); 'running' with no conversation never exists.
test('narrow startup menu input builds writeStartupMenuInput and rejects unsafe keys, kinds, or started sessions', () => {
  const pane = { id: 'fixture-startup', provider: 'codex', alive: true, runtimeRunId: 'fixture-run',
    managedAgentProvider: 'codex', turn: 'unknown', sessionId: null,
    launchProvenance: { termfleetStarted: true },
    providerPresence: { state: 'starting', provider: 'codex', sessionId: null, runtimeRunId: 'fixture-run',
      rootPid: 42, pid: 43, rootStartTime: '100', startTime: '101' } };
  assert.deepEqual(startupMenuInputRequest(pane, 'hooks-review', '2'), {
    type: 'writeStartupMenuInput',
    version: 1,
    id: 'fixture-startup',
    runtime_run_id: 'fixture-run',
    provider: 'codex',
    menu_kind: 'hooks-review',
    pid: 42,
    root_start_time: '100',
    provider_pid: 43,
    provider_start_time: '101',
    data: '2',
  });
  assert.throws(() => startupMenuInputRequest(pane, 'hooks-review', 'rm -rf /'), /narrow startup menu keys/);
  assert.throws(() => startupMenuInputRequest(pane, 'arbitrary-menu', '2'), /Unsupported startup menu kind/);
  assert.throws(() => startupMenuInputRequest({ ...pane, sessionId: 'conv-123' }, 'hooks-review', '2'), /without a conversation/);
  assert.throws(() => startupMenuInputRequest({ ...pane, managedAgentProvider: null, launchProvenance: null }, 'hooks-review', '2'), /Exact supported agent input identity is unavailable/);
});
