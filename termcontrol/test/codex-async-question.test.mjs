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
