// Noam 2026-11-02 (S2.31, PLAN-0301 incident): "When I ask you to work on a task, you must work on that task."
// The regression cases come BEFORE the wiring. Each case is one rule of the assignment contract, decided by a pure function so it can be replayed on real chats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { operationOf, decideSend, evidenceFor, canSayStarted } from '../bridge/assignment-contract.mjs';

test('the operation of a request is review, status, implement or check; his real PLAN-0301 words classify correctly', () => {
  assert.equal(operationOf('PLAN-0301 3.1 ... - please review this task and check if you can work on it reliably'), 'review');
  assert.equal(operationOf('PLAN-0301 3.1 ... - move this to in progress too'), 'status');
  assert.equal(operationOf('eta? why is this taking so long?'), 'status-question');
  assert.equal(operationOf('work on PLAN-0301 3.1 now'), 'implement');
  assert.equal(operationOf('check that the conflict cards come one at a time'), 'check');
});
test('an occupied agent: an UNRELATED new instruction is held as its own assignment, never mixed into the running one (the 18:16 message)', () => {
  const open = { id: 'A1', task: 'PLAN-0301', operation: 'status', owner: 'agent-1' };
  const d = decideSend({ agentBusy: true, open, incoming: { task: 'DESK-RELEASE', operation: 'status-question', newRequest: false } });
  assert.equal(d.action, 'refuse'); assert.match(d.reason, /busy/i); assert.ok(d.answerFrom === 'agent-status');
});
test('an occupied agent: a NEW assignment is queued as a separate, labelled assignment (queued, not started)', () => {
  const d = decideSend({ agentBusy: true, open: { id: 'A1', task: 'PLAN-0301', operation: 'status' }, incoming: { task: 'PLAN-0302', operation: 'implement', newRequest: true } });
  assert.equal(d.action, 'queue'); assert.equal(d.label, 'queued, not started');
});
test('the same task, a correction or an explicit stop or replacement goes through the supported interruption', () => {
  const open = { id: 'A1', task: 'PLAN-0301', operation: 'status' };
  assert.equal(decideSend({ agentBusy: true, open, incoming: { task: 'PLAN-0301', operation: 'status', newRequest: false, correction: true } }).action, 'send');
  assert.equal(decideSend({ agentBusy: true, open, incoming: { task: 'PLAN-0301', operation: 'implement', newRequest: true, replace: true } }).action, 'interrupt');
});
test('an idle agent just receives it, but delivery is never acceptance: the label stays "delivered, not accepted" until the agent says so', () => {
  const d = decideSend({ agentBusy: false, open: null, incoming: { task: 'PLAN-0301', operation: 'status', newRequest: true } });
  assert.equal(d.action, 'send'); assert.equal(d.label, 'delivered, not accepted');
});
test('similar task ids are never confused: PLAN-0301 is not PLAN-0302, nor 3.1 of another plan', () => {
  const open = { id: 'A1', task: 'PLAN-0301', operation: 'status' };
  assert.equal(decideSend({ agentBusy: true, open, incoming: { task: 'PLAN-0302', operation: 'status', newRequest: true } }).action, 'queue');
});
test('"started" needs current evidence about THIS task and THIS operation; terminal lifetime, other tests and old averages never count', () => {
  const task = 'PLAN-0301';
  assert.equal(canSayStarted({ task, operation: 'status', evidence: [{ kind: 'terminal-lifetime', minutes: 180 }] }), false);
  assert.equal(canSayStarted({ task, operation: 'status', evidence: [{ kind: 'tests', task: 'DESK-RELEASE', passed: 1717 }] }), false);
  assert.equal(canSayStarted({ task, operation: 'status', evidence: [{ kind: 'average', minutes: 10 }] }), false);
  assert.equal(canSayStarted({ task, operation: 'status', evidence: [{ kind: 'agent-accepted', task, operation: 'status', at: 1 }] }), true);
  assert.equal(canSayStarted({ task, operation: 'implement', evidence: [{ kind: 'agent-accepted', task, operation: 'status', at: 1 }] }), false, 'accepting a status change is not starting the implementation');
});
test('evidenceFor reports exactly what exists, so a report can name the gap instead of guessing', () => {
  assert.deepEqual(evidenceFor({ task: 'PLAN-0301', operation: 'status', evidence: [] }), { started: false, gap: 'no acknowledgement from the agent for PLAN-0301 (status)' });
});

// The remaining incident cases (S2.31): duplicate delivery, restart, late reply, one owner, zero conflicts.
import { isDuplicate, claimOwner, attachReply, workflowProof } from '../bridge/assignment-contract.mjs';
test('duplicate delivery of the same message creates no second assignment', () => {
  assert.equal(isDuplicate({ seen: ['d1', 'd2'], delivery: 'd2' }), true);
  assert.equal(isDuplicate({ seen: ['d1'], delivery: 'd3' }), false);
});
test('one owner per task: a second claimant is refused unless it is an explicit transfer; a restart keeps the recorded owner', () => {
  const owners = { 'PLAN-0301': 'agent-1' };
  assert.deepEqual(claimOwner({ owners, task: 'PLAN-0301', agent: 'agent-2' }), { ok: false, owner: 'agent-1', reason: 'already owned by agent-1; transfer explicitly' });
  assert.deepEqual(claimOwner({ owners, task: 'PLAN-0301', agent: 'agent-1' }), { ok: true, owner: 'agent-1' });
  assert.deepEqual(claimOwner({ owners, task: 'PLAN-0301', agent: 'agent-2', transfer: true }), { ok: true, owner: 'agent-2', transferredFrom: 'agent-1' });
  assert.deepEqual(claimOwner({ owners, task: 'PLAN-0302', agent: 'agent-2' }), { ok: true, owner: 'agent-2' });
});
test('a late reply attaches to the assignment it answers, never to the newest one', () => {
  const open = [{ id: 'A1', task: 'PLAN-0301' }, { id: 'A2', task: 'DESK-RELEASE' }];
  assert.equal(attachReply({ open, reply: { assignmentId: 'A1' } }).id, 'A1');
  assert.equal(attachReply({ open, reply: { assignmentId: 'A9' } }), null, 'an unknown reply is not guessed onto another assignment');
});
test('zero current conflicts proves nothing about whether the question workflow exists', () => {
  assert.deepEqual(workflowProof({ conflicts: 0, exercisedWithSynthetic: false }), { proven: false, why: 'no conflicts exist, so the workflow was never exercised; use isolated synthetic conflicts' });
  assert.equal(workflowProof({ conflicts: 0, exercisedWithSynthetic: true }).proven, true);
});
