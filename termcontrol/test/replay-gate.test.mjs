import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pendingQuestionFromRecords } from '../bridge/adapters/codex.mjs';

// S2.79 (Noam R-25606, 9 Nov): every failure Noam hit is kept as a fixture and the real code is run over it before any
// release. Each entry in replays/index.json names the request that reported it and must be replayed here.
const dir = new URL('./fixtures/replays/', import.meta.url);
// A missing index reads as empty, so on code without the fixtures this fails by assertion, not by a crash.
let index = [];
try { index = JSON.parse(fs.readFileSync(new URL('index.json', dir), 'utf8')); } catch { index = []; }
const records = (file) => fs.readFileSync(new URL(file, dir), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const REPLAYS = {
  'income-zen-async-question': () => {
    const q = pendingQuestionFromRecords(records('income-zen-async-question.jsonl'));
    assert.ok(q, 'the open question is found on the real record');
    assert.match(q.title, /\S/);
  },
  'final-message-needs-noam': () => {
    const q = pendingQuestionFromRecords([{ payload: { type: 'message', role: 'user', content: [{ text: 'go' }] } }, { payload: { type: 'task_complete', turn_id: 't9', last_agent_message: '`manual_action_required` Next steps: run X, then reply granted.' } }]);
    assert.equal(q?.sourceId, 't9'.replace('t9', 'final:t9'));
  },
  'unasked-dead-terminal': async () => {
    const { auditUnaskedTerminals } = await import('../bridge/unasked-terminals.mjs');
    const out = auditUnaskedTerminals({ now: 1e7, records: [{ requestId: 'r', state: 'attached', provider: 'shell', childPaneId: 'p', startedAt: 0, request: { title: 'proof' } }], owners: { livePanes: new Set() } });
    assert.equal(out[0]?.kind, 'dead-no-owner');
  },
};

test('every recorded failure in the index has a replay, and every replay passes on the real code', async () => {
  assert.ok(index.length >= 3, 'the index lists the recorded failures');
  for (const entry of index) {
    assert.ok(REPLAYS[entry.id], `no replay for recorded failure ${entry.id}`);
    assert.match(entry.asked, /^R-\d+$/, `${entry.id} names the request that reported it`);
    if (entry.file) assert.ok(fs.existsSync(new URL(entry.file, dir)), `${entry.id} fixture file exists`);
    await REPLAYS[entry.id]();
  }
  for (const id of Object.keys(REPLAYS)) assert.ok(index.some((e) => e.id === id), `${id} is listed in the index`);
});
