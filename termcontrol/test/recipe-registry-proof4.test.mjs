import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../bridge/task-store.mjs';
import { importTasksMd, registerPlanPolicy } from '../bridge/task-door.mjs';

// S2.37 fix proof (literal strings only, so it also runs on the live version): the compaction-reinject recipe can carry a policy on its exact bounded task.
test('the compaction-reinject recipe can carry a policy on its exact bounded task', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-recipe-proof4-'));
  const db = openStore(path.join(dir, 'plan.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  importTasksMd(db, '# Tasks\n\n## Slice 2\n- [ ] S2.54 After a Claude compaction the items assigned to this terminal and still open come back verbatim from the durable record, never from the agent summary (part of S2.40)\n');
  assert.doesNotThrow(() => registerPlanPolicy(db, 'S2.54', 'termfleet-compaction-reinject-v1'));
});
