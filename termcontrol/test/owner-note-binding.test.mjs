import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {bindOwnerNotePlan} from '../bridge/owner-note-binding.mjs';
const setup=t=>{
  const d=fs.mkdtempSync('/tmp/wp-plan-binding-test-');
  t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
  const repoRoot=path.join(d,'repo'),dataRoot=path.join(d,'data');
  const detail=path.join(repoRoot,'openspec/changes/rebuild-termcontrol-message-core');
  const review=path.join(repoRoot,'docs/plan-review');
  for(const p of [dataRoot,detail,review])fs.mkdirSync(p,{recursive:true});
  for(const p of [path.join(dataRoot,'plan-tasks.db'),path.join(detail,'tasks.md'),
    path.join(review,'carried.json'),path.join(repoRoot,'MASTER_PLAN.md')])fs.writeFileSync(p,'synthetic');
  return {repoRoot,dataRoot};
};
test('only the fixed store is bound; generated views may be atomically refreshed',t=>{
  const options=setup(t);const get=bindOwnerNotePlan(options);const initial=get();
  fs.writeFileSync(initial.PLAN_DOOR_MASTER+'.next','next projection');
  fs.renameSync(initial.PLAN_DOOR_MASTER+'.next',initial.PLAN_DOOR_MASTER);
  assert.equal(get(),initial);assert.equal(Object.isFrozen(initial),true);
  assert.equal(Object.keys(initial).length,4);
});
test('a replaced store requires explicit rebinding; no lookup changes destinations',t=>{
  const options=setup(t);const get=bindOwnerNotePlan(options);const p=get().PLAN_DOOR_DB;
  fs.renameSync(p,p+'.old');fs.writeFileSync(p,'other synthetic store');
  assert.throws(get,/Canonical store changed/);
});
test('a noncanonical deployment path is refused before any mutator is mounted',t=>{
  const options=setup(t);const link=options.dataRoot+'.alias';
  fs.symlinkSync(options.dataRoot,link,'dir');
  assert.throws(()=>bindOwnerNotePlan({...options,dataRoot:link}),/fixed plan binding/);
});
