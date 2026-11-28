import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// No ability is lost when a bot moves: every case of the owner-exclusive helper start, for a bot whose chat is on the record.
test('a moved bot starts an owner-exclusive helper exactly as before (same cases, chat on the record)', { timeout: 120000 }, () => {
  const env = { ...process.env, TC_TEST_CHAT_ON_RECORD: '1' }; delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', fileURLToPath(new URL('./owner-exclusive-launch.test.mjs', import.meta.url))], { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
  const count = (name) => Number(new RegExp(`^# ${name} (\\d+)`, 'm').exec(r.stdout)?.[1]);
  assert.equal(r.status, 0, r.stdout.split('\n').filter((l) => /^not ok|error:/.test(l)).join('\n'));
  assert.deepEqual([count('fail'), count('skipped')], [0, 1]); assert.ok(count('pass') >= 51);
});
