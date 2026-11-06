// A test run must never open the real plan database (6 Nov: a full-suite run wiped the live plan three times).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { openStore } from '../bridge/task-store.mjs';
test('openStore refuses the real plan database while tests run, and still opens temporary ones', () => {
  assert.ok(process.env.NODE_TEST_CONTEXT, 'this file runs under node --test');
  assert.throws(() => openStore(path.join(os.homedir(), '.local/share/termfleet/plan-tasks.db')), /refusing to open the real plan database/);
  const db = openStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tf-iso-')), 'ok.db'));
  assert.ok(db);
  db.close();
});
test('the plan tool, started from inside a test with the real default path, is refused too', () => {
  const run = spawnSync(process.execPath, [new URL('../../scripts/plan-door.mjs', import.meta.url).pathname, 'check'], { encoding: 'utf8', env: { ...process.env, PLAN_DOOR_DB: '' } });
  assert.notEqual(run.status, 0);
  assert.match(String(run.stderr) + String(run.stdout), /refusing to open the real plan database/);
});
