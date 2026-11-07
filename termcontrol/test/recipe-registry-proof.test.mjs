import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../bridge/task-store.mjs';
import { importTasksMd, registerPlanPolicy } from '../bridge/task-door.mjs';

// S2.37 fix proof: a second behavior-specific completion checker can be registered (literal strings only, so this also runs on the live version).
test('the automation-pause recipe can carry a policy on its exact bounded task', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-recipe-proof-'));
  const db = openStore(path.join(dir, 'plan.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  importTasksMd(db, '# Tasks\n\n## Slice 2\n- [ ] S2.51 An interrupted scheduled sweep never pauses other automatic work, and an interrupted delivery is never replayed (part of S2.35)\n');
  assert.doesNotThrow(() => registerPlanPolicy(db, 'S2.51', 'termfleet-automation-pause-v1'));
});
