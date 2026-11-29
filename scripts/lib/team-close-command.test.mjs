import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runCloseCommand } from './team-close-command.mjs';
const starter = { kind: 'session', provider: 'claude', pid: 123, startTicks: '44', bootId: 'boot' };
function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'close-command-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  assert.equal(spawnSync('git', ['-C', cwd, 'init', '-qb', 'main']).status, 0);
  const pane = { id: 'terminal-child', cwd, provider: 'codex', sessionId: null, runtimeRunId: 'run-1' };
  const row = { version: 1, requestId: 'launch-1', paneId: pane.id, cwd, provider: pane.provider, runtimeRunId: pane.runtimeRunId, at: 1, starter, state: 'started' };
  const events = [];
  const args = { query: pane.id, flags: {}, caller: {}, dir: null, look: async () => [pane],
    resolvePane: panes => ({ pane: panes[0] }), stateOf: () => 'idle', refreshCaller: () => ({}),
    record: () => {}, noteHandOff: () => {}, observe: () => starter, readRecords: () => [row],
    twoLooks: look => look(),
    boardPlan: async () => { events.push('plan'); return { needed: true }; },
    request: async () => { events.push('close'); return { ok: true, closure: { daemonAbsent: true } }; },
    saveClosure: () => { events.push('saved'); return {}; },
    releaseBoard: () => { events.push('released'); },
  };
  return { cwd, pane, row, events, args };
}
test('command closes for the outside starter, saving its outcome before board release', async t => {
  const f = fixture(t), result = await runCloseCommand(f.args);
  assert.equal(result.ok, true, result.text);
  assert.deepEqual(f.events, ['plan', 'close', 'saved', 'released']);
});
test('command refuses another outside session and leaves Noam hand-started panes alone', async t => {
  const f = fixture(t);
  for (const overrides of [{ observe: () => ({ ...starter, pid: 456 }) }, { readRecords: () => [] }]) {
    const result = await runCloseCommand({ ...f.args, ...overrides });
    assert.equal(result.ok, false); assert.match(result.text, /did not start/);
  }
  assert.deepEqual(f.events, []);
});
test('missing launch execution evidence reports the real blocker without closing', async t => {
  const f = fixture(t); f.row.runtimeRunId = null;
  const result = await runCloseCommand(f.args);
  assert.equal(result.ok, false); assert.match(result.text, /you started this helper.*exact execution/);
  assert.deepEqual(f.events, []);
});
test('command protects real uncommitted files before any close or board operation', async t => {
  const f = fixture(t); fs.writeFileSync(path.join(f.cwd, 'unsaved.txt'), 'precious');
  const result = await runCloseCommand(f.args);
  assert.equal(result.ok, false); assert.match(result.text, /unsaved work/);
  assert.deepEqual(f.events, []);
});
test('changed execution or caller identity immediately before close is refused', async t => {
  for (const change of ['runtimeRunId', 'sessionId', 'caller']) {
    const f = fixture(t); let reads = 0, observations = 0;
    const result = await runCloseCommand({ ...f.args,
      look: async () => [++reads > 1 && change !== 'caller' ? { ...f.pane, [change]: 'replacement' } : f.pane],
      observe: () => ++observations > 1 && change === 'caller' ? { ...starter, pid: 456 } : starter,
    });
    assert.equal(result.ok, false, change); assert.deepEqual(f.events, []);
  }
});
test('failed close or failed outcome persistence never releases the claim', async t => {
  const f = fixture(t);
  const failed = await runCloseCommand({ ...f.args, request: async () => ({ ok: false, error: 'still alive' }) });
  assert.equal(failed.ok, false); assert.deepEqual(f.events, ['plan']);
  f.events.length = 0;
  const unsaved = await runCloseCommand({ ...f.args, saveClosure: () => { throw Error('disk unavailable'); } });
  assert.equal(unsaved.ok, false); assert.match(unsaved.text, /follow-up is incomplete/);
  assert.deepEqual(f.events, ['plan', 'close']);
});
test('closed receipt retries only verify absence; it never sends another close', async t => {
  const f = fixture(t); f.row.state = 'closed'; f.row.outcome = { session: 'helper-session' };
  const result = await runCloseCommand({ ...f.args, request: async (_id, options) => {
    assert.equal(options.verifyAbsentOnly, true); return { ok: true };
  } });
  assert.equal(result.ok, true); assert.deepEqual(f.events, ['plan', 'released']);
});
test('outside self close never guesses from a shared folder or supplied pane label', async t => {
  const f = fixture(t);
  const result = await runCloseCommand({ ...f.args, query: 'self', caller: { paneId: f.pane.id } });
  assert.equal(result.ok, false); assert.match(result.text, /cannot tell/);
  assert.deepEqual(f.events, []);
});
