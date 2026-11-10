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

// Noam R-26082 (10 Nov, screenshot): a tap on the choice was refused with "needs a fresh visible single-answer field", so the
// answer never reached the agent. A question asked without stopping is marked, and the tapped choice's words are what is sent.
test('an async question is marked as one, and a tapped choice turns into that choice\'s own words', async () => {
  const { asyncAnswerText } = await import('../bridge/async-answer.mjs');
  const fs = await import('node:fs');
  const records = [{ timestamp: 't1', payload: { type: 'function_call', name: 'request_user_input_async', call_id: 'c1', arguments: JSON.stringify({ questions: [{ title: 'Which terminal should own the release?', options: ['Make this helper the sole owner', 'Keep the existing Desk owner'] }] }) } }];
  const open = pendingQuestionFromRecords(records);
  assert.equal(open.async, true);
  assert.equal(asyncAnswerText(open, { choice: '2' }), 'Keep the existing Desk owner');
  assert.equal(asyncAnswerText(open, { choice: '7' }), null, 'a choice that is not on the question sends nothing');
  assert.equal(asyncAnswerText(open, { answer: '  Wait for the running release.  ' }), 'Wait for the running release.');
  const blocking = pendingQuestionFromRecords([{ payload: { type: 'function_call', name: 'request_user_input', call_id: 'c2', arguments: JSON.stringify({ questions: [{ question: 'Pick', options: [{ label: 'A' }, { label: 'B' }] }] }) } }]);
  assert.equal(blocking.async, undefined, 'a question that stops the agent keeps its on-screen form');
  const server = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /freshAsk\.async\) \{[\s\S]{0,400}sendToPane\(fresh, words\)/, 'the answer route sends the words as his message');
  assert.doesNotMatch(server, /fresh visible single-answer field/, 'the technical refusal text is gone');
});
