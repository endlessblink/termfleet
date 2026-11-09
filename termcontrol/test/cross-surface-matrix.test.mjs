import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createSessionState, reduceSessionStatus, selectSessionView } from '../../shared/sessionState.mjs';

// S2.80 (Noam R-25607, 9 Nov): the agent chat, the visual terminal and the map card must show the same truth. They all
// read one model (shared/sessionState.mjs); this matrix runs the situations that broke in real use through it and
// checks what every surface is told. A cell that fails is a bug to fix, not a test to change.
const ID = { paneId: 'terminal-p', sessionId: 's1', runId: 'r1', epoch: 0 };
const NOW = 1_000_000;
const ask = { id: 'q1', reason: 'input', title: 'What are the balances?' };
let n = 0;
const ev = (over) => ({ id: `e${++n}`, identity: ID, source: 'hook', producer: 'hook', at: NOW, ...over });
const run = (events, now = NOW + 1) => {
  let state = createSessionState(ID);
  for (const e of events) state = reduceSessionStatus(state, e, { now: e.at, wallNow: e.at });
  return selectSessionView(state, now);
};
const working = ev({ kind: 'report', lifecycle: 'working', startsNewTurn: true });
const asking = () => ev({ kind: 'report', lifecycle: 'waiting', question: ask, at: NOW + 10 });

const SCENARIOS = [
  ['working, no question', [working], { lifecycle: 'working', attention: 'running' }],
  ['a question is asked', [working, asking()], { lifecycle: 'waiting', attention: 'waiting', question: true }],
  ['asked, then the connection drops (Connection unknown)', [working, asking(), ev({ kind: 'transport.disconnected', source: 'transport', producer: 'transport', at: NOW + 20 })], { lifecycle: 'waiting', attention: 'waiting', question: true }],
  ['asked, then the agent reports idle without an answer', [working, asking(), ev({ kind: 'report', lifecycle: 'idle', at: NOW + 30 })], { lifecycle: 'waiting', attention: 'waiting', question: true }],
  ['asked, then silence past the lease', [working, asking()], { lifecycle: 'waiting', attention: 'waiting', question: true, later: NOW + 10 * 60_000 }],
  ['asked, then answered', [working, asking(), ev({ kind: 'question.resolved', questionId: 'q1', at: NOW + 40 })], { question: false }],
];

for (const [name, events, want] of SCENARIOS) {
  test(`every surface is told the same thing: ${name}`, () => {
    const view = run(events, want.later ?? NOW + 100);
    if (want.lifecycle) assert.equal(view.lifecycle, want.lifecycle, 'lifecycle');
    if (want.attention) assert.equal(view.attention, want.attention, 'attention');
    if (want.question !== undefined) assert.equal(Boolean(view.question), want.question, 'question shown');
  });
}

test('the bridge and the app both read that one model', () => {
  const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.ok(read('../bridge/session-status.mjs').includes('selectSessionView'), 'the bridge reads the shared view');
  assert.ok(read('../../src/lib/sessionStateAdapter.ts').includes('selectSessionView') || read('../../src/lib/sessionStateAdapter.ts').includes('sessionState'), 'the app reads the shared model');
});
