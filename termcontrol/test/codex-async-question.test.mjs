import test from 'node:test';
import assert from 'node:assert/strict';
import { pendingQuestionFromRecords } from '../bridge/adapters/codex.mjs';

const ask = (id, title) => ({ payload: { type: 'function_call', name: 'request_user_input_async', call_id: id, arguments: JSON.stringify({ questions: [{ title }] }) } });
const noamSays = () => ({ payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'done' }] } });

test('S2.57: a Codex async question to Noam is a pending question, with its text', () => {
  const q = pendingQuestionFromRecords([ask('c1', 'Create a new RiseUp key and save it in Doppler')]);
  assert.ok(q, 'the helper\'s blocking question is seen');
  assert.equal(q.kind, 'question');
  assert.match(q.title, /new RiseUp key/);
});
test('S2.57: it stays open until Noam writes in that session, then it is closed', () => {
  assert.equal(pendingQuestionFromRecords([ask('c1', 'Need a key'), noamSays()]), null);
  assert.ok(pendingQuestionFromRecords([noamSays(), ask('c2', 'Need a key')]));
});

test('S2.57: a hook-injected prompt is not Noam answering, the question stays open', () => {
  const hook = { payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<hook_prompt hook_run_id="x">Partial assigned work</hook_prompt>' }] } };
  assert.ok(pendingQuestionFromRecords([ask('c1', 'Need a key'), hook]));
});

test('S2.57: the immediate queued output of an async question does not close it', () => {
  const out = { payload: { type: 'function_call_output', call_id: 'c1', output: 'queued' } };
  assert.ok(pendingQuestionFromRecords([ask('c1', 'Need a key'), out]));
});

// Noam R-26071 (10 Nov, Freelance Desk helper, screenshot): the card showed two blank buttons and the question cut off at "release o".
test('an async question with plain-text choices keeps its choices and its whole question', () => {
  const title = 'The repair is prepared and passes 75 focused checks; evidence: /media/x/freelance-desk/.worktrees/desk-thread-memory-20261104/docs/reviews/desk-context-recovery-20261110.md. Your repository’s one-owner freeze requires an identified release owner, while another automatic release is active. '.padEnd(420, ' ') + 'Which terminal should own integration and release of this repair?';
  const records = [{ timestamp: 't1', payload: { type: 'function_call', name: 'request_user_input_async', call_id: 'c1', arguments: JSON.stringify({ questions: [{ title, options: ['Make this helper the sole owner after the active release finishes', 'Keep the existing Desk owner; I will identify it'] }] }) } }];
  const ask = pendingQuestionFromRecords(records);
  assert.deepEqual(ask.options.map((o) => [o.key, o.label]), [['1', 'Make this helper the sole owner after the active release finishes'], ['2', 'Keep the existing Desk owner; I will identify it']]);
  assert.ok(ask.title.endsWith('Which terminal should own integration and release of this repair?'), 'the question itself is not cut off');
});
