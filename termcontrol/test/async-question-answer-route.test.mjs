// Noam R-26082 (10 Nov): a tap on a choice of a question the agent asked without stopping was refused and never reached the agent.
// The reader must mark such a question, because that mark is what sends his tapped words to the agent as a message.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pendingQuestionFromRecords } from '../bridge/adapters/codex.mjs';

test('a question asked without stopping is marked, so a tapped choice can be sent as his message', () => {
  const records = [{ timestamp: 't1', payload: { type: 'function_call', name: 'request_user_input_async', call_id: 'c1', arguments: JSON.stringify({ questions: [{ title: 'Which terminal should own the release?', options: ['Make this helper the sole owner', 'Keep the existing Desk owner'] }] }) } }];
  assert.equal(pendingQuestionFromRecords(records).async, true);
});
