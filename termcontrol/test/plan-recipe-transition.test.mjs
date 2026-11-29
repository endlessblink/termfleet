// Exercise the existing admission/transition path independently of host launch
// fixtures. Only the observation collector is synthetic; the door is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
const hook = registerHooks({ load(url, context, next) {
  if (!url.endsWith('/scripts/lib/plan-progress-recipe.mjs')) return next(url, context);
  return { format: 'module', shortCircuit: true, source: `
    import { createHash } from 'node:crypto';
    export const PLAN_PROGRESS_RECIPE='test-registered-recipe';
    export const PLAN_PROGRESS_SCOPE='exact bounded test scope';
    export const PLAN_PROGRESS_POLICY={recipe:PLAN_PROGRESS_RECIPE};
    export const planProofDigest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
    export const collectInstalledPlanProgress=()=>({observation:{checks:8}});
    export const inspectPlanProgressEvidence=receipt=>{if(receipt.observation?.checks!==8)throw Error('invalid observation');};
    export const collectInstalledEvidence=()=>{throw Error('Other collectors are outside this fixture');};
    export const inspectInstalledEvidence=()=>{throw Error('Other inspectors are outside this fixture');};
  ` };
} });
const door = await import('../bridge/task-door.mjs');
const completion = await import('../bridge/plan-completion.mjs');
const { openStore } = await import('../bridge/task-store.mjs');
test.after(() => hook.deregister());
test('registered completion still requires one-use admission and supports audited reopening', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-recipe-transition-')), db = openStore(path.join(dir, 'plan.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  door.importTasksMd(db, '# Tasks\n## Slice 2\n- [ ] S2.999 exact bounded test scope\n');
  door.registerPlanPolicy(db, 'S2.999', 'test-registered-recipe');
  const admission = completion.requestCompletionAdmission(db, 'S2.999');
  assert.throws(() => door.setTaskStatus(db, 'S2.999', 'done', { admission: {} }), /admission/);
  const done = door.setTaskStatus(db, 'S2.999', 'done', { admission });
  assert.equal(door.taskList(db)[0].state, 'Done');
  assert.equal(done.evidence.observation.checks, 8);
  assert.throws(() => door.setTaskStatus(db, 'S2.999', 'done', { admission }), /admission/);
  door.setTaskStatus(db, 'S2.999', 'working', { reason: 'a further fix is needed' });
  assert.equal(door.taskList(db)[0].state, 'Working');
  door.completePlanTask(db, 'S2.999');
  assert.equal(door.taskList(db)[0].state, 'Done');
});
