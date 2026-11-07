import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../bridge/task-store.mjs';
import { importTasksMd, registerPlanPolicy } from '../bridge/task-door.mjs';

// S2.37 fix proof (literal strings only, so it also runs on the live version): the busy-bot recipe can carry a policy on its exact bounded task.
test('the busy-bot evidence recipe can carry a policy on its exact bounded task', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-recipe-proof5-'));
  const db = openStore(path.join(dir, 'plan.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  importTasksMd(db, '# Tasks\n\n## Slice 2\n- [ ] S2.55 A busy bot whose newest 100 evidence rows are all tool successes still gets a full answer about waiting deliveries and refused tools, so its finished-helper result is not held for ever (part of S2.24)\n');
  assert.doesNotThrow(() => registerPlanPolicy(db, 'S2.55', 'termfleet-busy-bot-evidence-v1'));
});
