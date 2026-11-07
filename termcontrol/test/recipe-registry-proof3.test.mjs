import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../bridge/task-store.mjs';
import { importTasksMd, registerPlanPolicy } from '../bridge/task-door.mjs';

// S2.37 fix proof (literal strings only, so it also runs on the live version): the follow-reservation recipe can carry a policy on its exact bounded task.
test('the follow-reservation recipe can carry a policy on its exact bounded task', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-recipe-proof3-'));
  const db = openStore(path.join(dir, 'plan.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  importTasksMd(db, '# Tasks\n\n## Slice 2\n- [ ] S2.53 A follow reserved before an ask sends input stays inactive until the receiver record proves delivery, so a killed sender neither loses the wake nor causes a false finished row (part of S2.39)\n');
  assert.doesNotThrow(() => registerPlanPolicy(db, 'S2.53', 'termfleet-follow-reservation-v1'));
});
