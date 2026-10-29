// Bounded baseline diagnosis only. Synthetic records; no runtime or provider I/O.
import assert from 'node:assert/strict';
import { captureContinuation, evaluateContinuation } from '../../../termcontrol/bridge/helper-continuation.mjs';

const identity = { botId: 'abcdef123456', paneId: 'synthetic-pane', incarnation: '100',
  provider: 'codex', sessionId: 'synthetic-session', turnId: 'synthetic-turn', kind: 'completion' };
const item = { id: 'R-1', source: 'bot:abcdef123456', status: 'partial', statusAt: 101,
  assigned: [{ pane: identity.paneId, at: 100, delivery: 'D-synthetic' }],
  open: ['Verification remains unfinished'], note: '', evidence: [] };
const captured = captureContinuation(identity, [item], 'synthetic-owner-message');
const context = { identity, items: [item], ownerMessageId: 'synthetic-owner-message',
  pendingQuestionIds: [], activeTurn: null };
const cases = [
  ['partial_without_blocker_record', context, 'owed'],
  ['partial_with_external_approval_prose', { ...context, items: [{ ...item,
    note: 'Waiting for exact external approval; do not restart.' }] }, 'owed'],
  ['canonical_waiting_without_observed_authority', { ...context,
    items: [{ ...item, status: 'waiting' }] }, 'unknown'],
  ['observed_pending_question', { ...context, pendingQuestionIds: ['synthetic-question'] }, 'blocked'],
  ['host_identity_unavailable', { ...context, identity: undefined }, 'unknown'],
];
const results = cases.map(([scenario, observation, expected]) => {
  const result = evaluateContinuation(captured, observation);
  assert.equal(result.state, expected, scenario);
  return { scenario, ...result };
});
console.log(JSON.stringify({ kind: 'synthetic_baseline_diagnosis', acceptance: false, results }, null, 2));
