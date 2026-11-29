// Baseline diagnosis for TF-231, not acceptance of a repaired startup path.
// Exercise the real bridge input constructor rather than the watch's answer stub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { notBegun } from '../bridge/startup-watch.mjs';
import { agentInputRequest } from '../bridge/agent-input.mjs';

test('a pre-conversation startup cannot bypass the existing agent input identity boundary', () => {
  const pane = { id: 'fixture-startup', provider: 'codex', alive: true, runtimeRunId: 'fixture-run',
    managedAgentProvider: 'codex', turn: 'unknown', sessionId: null,
    providerPresence: { state: 'running', provider: 'codex', sessionId: null, runtimeRunId: 'fixture-run',
      rootPid: 42, pid: 43, rootStartTime: '100', startTime: '101' } };
  assert.equal(notBegun(pane), true);
  assert.throws(() => agentInputRequest(pane, '2'), /Exact supported agent input identity is unavailable/);
});
