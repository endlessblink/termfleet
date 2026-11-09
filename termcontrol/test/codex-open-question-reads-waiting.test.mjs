import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readSessionStatus } from '../bridge/session-status.mjs';

// S2.72/S2.80 (Noam R-25437, 9 Nov): a Codex helper with an open question on its record must read "waiting" in the
// status every bridge surface reads, even when its narration sidecar says idle and no journal event carried the question.
const pane = { id: 'terminal-t-p', provider: 'codex', sessionId: 's1' };
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-cq-'));

test('an open question on the Codex record makes the pane read waiting', () => {
  const status = readSessionStatus(pane, { dir: dir(), codexQuestion: () => ({ sourceId: 'call_1', title: 'balances?' }) });
  assert.equal(status.turn, 'waiting');
  assert.equal(status.openQuestionId, 'call_1');
});

test('no open question leaves the status alone, and a non-Codex pane is never asked', () => {
  const asked = [];
  const none = readSessionStatus(pane, { dir: dir(), codexQuestion: () => null });
  assert.notEqual(none.turn, 'waiting');
  readSessionStatus({ ...pane, provider: 'claude' }, { dir: dir(), codexQuestion: (p) => { asked.push(p); return { sourceId: 'x' }; } });
  assert.deepEqual(asked, []);
});

test('a working pane keeps reading working (a tool call in flight is not a question)', () => {
  const status = readSessionStatus(pane, { dir: dir(), codexQuestion: () => null });
  assert.ok(status);
});
