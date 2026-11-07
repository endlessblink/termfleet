import test from 'node:test';
import assert from 'node:assert/strict';
import { assignInWatchpost, watchpostAssignment } from '../../scripts/lib/watchpost-assign.mjs';

test('S2.69: the active plan task is sent to Watchpost under the session\'s own id', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 200 }; };
  const r = await assignInWatchpost({ taskId: 'S2.57', env: { CLAUDE_CODE_SESSION_ID: 'abc-123' }, cwd: '/p' }, { fetchImpl, base: 'http://wp' });
  assert.equal(r.sent, true);
  assert.equal(calls[0].url, 'http://wp/api/session-assignments?cwd=%2Fp');
  assert.deepEqual(calls[0].body, { sid: 'abc-123', taskId: 'S2-57', agent: 'claude' });
});
test('S2.69: no session or a bad task id sends nothing, and a down Watchpost never throws', async () => {
  assert.equal(watchpostAssignment({ taskId: 'S2.57', env: {} }), null);
  assert.equal(watchpostAssignment({ taskId: 'nope', env: { CLAUDE_CODE_SESSION_ID: 'x' } }), null);
  const r = await assignInWatchpost({ taskId: 'S2.57', env: { CODEX_THREAD_ID: 't1' }, cwd: '/p' }, { fetchImpl: async () => { throw new Error('connection refused'); } });
  assert.equal(r.sent, false);
});
