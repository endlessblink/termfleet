import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../bridge/task-store.mjs';
import { importTasksMd, registerPlanPolicy } from '../bridge/task-door.mjs';

// S2.37 fix proof (literal strings only, so it also runs on the live version): the restart-wake recipe can carry a policy on its exact bounded task.
test('the restart-wake recipe can carry a policy on its exact bounded task', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-recipe-proof2-'));
  const db = openStore(path.join(dir, 'plan.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  importTasksMd(db, '# Tasks\n\n## Slice 2\n- [ ] S2.52 A bridge killed after saving a finished row and before waking the follower still wakes it once after restart, never twice (part of S2.25)\n');
  assert.doesNotThrow(() => registerPlanPolicy(db, 'S2.52', 'termfleet-restart-wake-v1'));
});
