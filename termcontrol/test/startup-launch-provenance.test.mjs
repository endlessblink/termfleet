import test from 'node:test';
import assert from 'node:assert/strict';
import { projectLivenessInventory, projectPaneLiveness } from '../bridge/liveness.mjs';

const pane = { id: 'startup-fixture', provider: 'codex', managedAgentProvider: 'claude' };
const session = { id: pane.id, pid: 42, runtimeRunId: 'run-a', lastExit: null, scrollbackBytes: 0 };
const inventory = extra => projectLivenessInventory({ ok: true, value: { sessions: [{ ...session, ...extra }] } }, { samples: new Map() });

test('startup policy receives launch provenance from the current daemon run', () => {
  const value = inventory({ managedAgentProvider: 'codex' });
  assert.equal(value.byId.get(pane.id).managedAgentProvider, 'codex');
  assert.equal(projectPaneLiveness(pane, value).managedAgentProvider, 'codex');
});

test('missing, invalid, ended, sleeping and unavailable runs never inherit launch authority', () => {
  for (const extra of [{}, { managedAgentProvider: 'shell' }, { managedAgentProvider: true },
    { managedAgentProvider: 'codex', lastExit: { success: true, code: 0, description: 'exit' } }]) {
    assert.equal(projectPaneLiveness(pane, inventory(extra)).managedAgentProvider, null);
  }
  for (const value of [null, { reachable: false }, { reachable: true, byId: new Map() },
    { reachable: true, byId: new Map([[pane.id, { sleeping: true, managedAgentProvider: 'codex' }]]) }]) {
    assert.equal(projectPaneLiveness(pane, value).managedAgentProvider, null);
  }
});

test('a provider presence failure keeps launch provenance separate from running authority', () => {
  const result = projectPaneLiveness({ ...pane, providerPresence: { state: 'unknown' } }, inventory({ managedAgentProvider: 'codex' }));
  assert.equal(result.managedAgentProvider, 'codex');
  assert.equal(result.providerPresence.state, 'unknown');
  assert.equal(result.turn, 'unknown');
});
