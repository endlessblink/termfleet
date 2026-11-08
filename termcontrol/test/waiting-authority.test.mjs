import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionState, reduceSessionStatus, selectSessionView } from '../../shared/sessionState.mjs';
import { buildTerminalProgress } from '../bridge/terminal-progress.mjs';
import { stateOf } from '../bridge/orchestrate.mjs';
import { pendingQuestionFromRecords } from '../bridge/adapters/codex.mjs';

const identity = { paneId: 'pane', sessionId: 'chat', runId: 'run', epoch: 0 };
const event = (extra = {}) => ({ identity, id: 'question', producer: 'hook', seq: 1, at: 1000,
  source: 'hook', kind: 'report', lifecycle: 'waiting', question: { id: 'q', reason: 'input', title: 'Choose an account' }, ...extra });
const reduce = (state, e) => reduceSessionStatus(state, e, { now: e.at, wallNow: e.at, leaseMs: 100 });

for (const reason of ['input', 'approval']) {
  test(`unanswered ${reason} survives silence, disconnect and reconnect until the exact answer`, () => {
    let state = reduce(createSessionState(identity), event({ question: { id: 'q', reason } }));
    const waiting = () => {
      const view = selectSessionView(state, 999999);
      assert.equal(view.lifecycle, 'waiting');
      assert.equal(view.attention, 'waiting');
      assert.equal(view.question.id, 'q');
    };
    waiting();
    state = reduce(state, event({ id: 'disconnect', producer: 'transport', source: 'transport', kind: 'transport.disconnected', at: 1100 }));
    waiting();
    state = reduce(state, event({ identity: state.identity, id: 'reconnect', producer: 'transport', seq: 2, source: 'transport', kind: 'transport.reconnected', at: 1200 }));
    waiting();
    state = reduce(state, event({ identity: state.identity, id: 'answer', seq: 2, kind: 'question.resolved', questionId: 'q', at: 1300 }));
    assert.equal(selectSessionView(state, 999999).question, null);
    assert.equal(selectSessionView(state, 999999).lifecycle, 'unknown');
  });
}

test('confirmed process ending clears a question; silence alone never clears it', () => {
  const waiting = reduce(createSessionState(identity), event());
  const ended = reduce(waiting, event({ id: 'gone', producer: 'process', source: 'process', kind: 'process.gone', at: 1100 }));
  assert.equal(selectSessionView(ended, 999999).lifecycle, 'ended');
  assert.equal(selectSessionView(ended, 999999).question, null);
});

test('progress consumes the actual waiting state even with stale working status', () => {
  for (const turn of ['working', 'idle', 'unknown', 'waiting']) {
    const p = buildTerminalProgress({ turn, now: 'Checking accounts' }, { paneState: 'waiting' });
    assert.equal(p.state, 'waiting-on-noam');
    assert.ok(p.waitingOnNoam);
  }
});

test('a verified open question outranks unknown connection without asserting process health', () => {
  const pane = { provider: 'codex', turn: 'unknown', alive: null, connection: 'unavailable',
    providerPresence: { state: 'unknown' }, attention: { kind: 'question', title: 'Choose an account' } };
  assert.equal(stateOf(pane), 'waiting');
  assert.equal(pane.alive, null);
  assert.equal(stateOf({ ...pane, attention: null }), 'unknown');
  for (const ending of [{ alive: false }, { exited: true }, { providerPresence: { state: 'replaced' } }])
    assert.equal(stateOf({ ...pane, ...ending }), 'closed');
});

test('Income-Zen incident shape: async question, queued output, turn end and restart retain the human wait', () => {
  // Sanitized event shape from the reported ordinals 140 and 203; no private transcript copied.
  const records = Array.from({ length: 204 }, () => ({ type: 'event_msg', payload: { type: 'token_count' } }));
  records[140] = { type: 'response_item', payload: { type: 'function_call', name: 'functions.request_user_input_async', call_id: 'incident-question',
    arguments: JSON.stringify({ questions: [{ title: 'Which account should I review?', options: [] }] }) } };
  records[141] = { type: 'response_item', payload: { type: 'function_call_output', call_id: 'incident-question', output: 'queued' } };
  records[203] = { type: 'event_msg', payload: { type: 'task_complete' } };
  for (const replay of [records, JSON.parse(JSON.stringify(records))]) {
    const question = pendingQuestionFromRecords(replay);
    assert.equal(question?.sourceId, 'incident-question');
    const pane = { turn: 'idle', providerPresence: { state: 'unknown' }, attention: question };
    assert.equal(stateOf(pane), 'waiting');
    assert.equal(buildTerminalProgress(pane, { paneState: stateOf(pane) }).state, 'waiting-on-noam');
  }
  records.push({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ text: 'Review the first account' }] } });
  assert.equal(pendingQuestionFromRecords(records), null);
});
