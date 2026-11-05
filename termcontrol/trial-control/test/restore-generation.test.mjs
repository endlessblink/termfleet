import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

// Behavior plan: restore saved settings under the new incarnation, verify that
// exact result, and retain the generation guard against every old callback.
test('real bot restoration keeps its fresh generation and rejects pre-move callbacks',async t=>{
  const root=fs.mkdtempSync('/tmp/tf-restore-');
  const keys=['TC_CONFIG_DIR','HOME','XDG_DATA_HOME','TERMFLEET_REQ_DIR','TERMFLEET_DAEMON_SOCKET'];
  const savedEnv=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  Object.assign(process.env,{TC_CONFIG_DIR:root,HOME:root,XDG_DATA_HOME:path.join(root,'data'),TERMFLEET_REQ_DIR:path.join(root,'req'),TERMFLEET_DAEMON_SOCKET:path.join(root,'absent.sock')});
  t.after(()=>{for(const key of keys)if(savedEnv[key]===undefined)delete process.env[key];else process.env[key]=savedEnv[key];fs.rmSync(root,{recursive:true,force:true});});
  const {Bots}=await import('../../bridge/bots.mjs');
  const {Routines}=await import('../../bridge/routines.mjs');
  const {legacyAdapter}=await import('../legacy.mjs');
  const {TrialSwitch,TRIAL_BOT_ID:id}=await import('../switch.mjs');
  const bots=new Bots({dir:path.join(root,'bots'),bins:{claude:'/bin/false',codex:'/bin/false'},panesNow:async()=>[]});
  const original={id,generationId:randomUUID(),name:'health-coach_dev',provider:'claude',active:'claude',cwd:root,watches:[],sessions:{},job:'Saved job'};
  assert.equal(bots.write(original,{create:true}),true);
  const routines=new Routines({file:path.join(root,'routines.json')});
  let control;
  const adapter=legacyAdapter({bots,routines,blocksOld:()=>control.blocksOld()});
  control=new TrialSwitch({directory:path.join(root,'trial'),adapter:{...adapter,verifyNew:async()=>({ok:true}),stopNew:async()=>({ok:true}),reconcileNew:async()=>({ok:true})}});
  await control.command('on');
  assert.equal(control.read().mode,'on');
  await control.command('off');
  assert.equal(control.read().mode,'off');
  const restored=bots.read(id);
  assert.notEqual(restored.generationId,original.generationId);
  assert.equal(restored.job,original.job);
  assert.ok(restored.ownerAuthorityRevision>original.ownerAuthorityRevision);
  assert.equal(bots.write({...original,job:'Stale callback'}),false);
  assert.deepEqual(bots.read(id),restored);
  assert.deepEqual(control.read().settings.bot,restored);
});

test('authorized settings restore retains current revoked authority and owed results instead of historical grants',async t=>{
  const root=fs.mkdtempSync('/tmp/tf-restore-authority-');
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const {Bots}=await import('../../bridge/bots.mjs');
  const {Routines}=await import('../../bridge/routines.mjs');
  const {legacyAdapter}=await import('../legacy.mjs');
  const id='92e6640f5c55',bots=new Bots({dir:path.join(root,'bots'),bins:{claude:'/bin/false',codex:'/bin/false'}});
  const current={id,generationId:randomUUID(),name:'health-coach_dev',provider:'claude',active:'claude',cwd:root,watches:[],sessions:{},job:'Current job',paused:true,
    coordinationReportStopId:'current-stop',helperStop:{id:'current-helper-stop'},ownerTaskReturn:{claimId:'claim',helperReturn:{state:'cancelled'}},
    helperEvents:{result:{state:'observed',result:'Still owed'}},ownerTaskIntake:{state:'settled'},
    ownerAssignments:{debt:{version:1,claim:{claimId:'debt',helperReturn:{state:'cancelled'}},report:{state:'owed'},dispatch:{state:'uncertain',effects:[{phase:'paste'}]}}}};
  assert.equal(bots.write(current,{create:true}),true);
  const before=bots.read(id),saved={routines:[],watches:[],bot:{...structuredClone(before),generationId:randomUUID(),ownerAuthorityRevision:0,job:'Saved job',paused:false,
    coordinationReportStopId:'old-stop',helperStop:{id:'old-stop'},ownerTaskReturn:{claimId:'claim',helperReturn:{state:'granted'}},
    helperEvents:{},ownerAssignments:{},ownerTaskIntake:{state:'pending'},agentTask:{helperReturn:{state:'granted'}}}};
  const adapter=legacyAdapter({bots,routines:new Routines({file:path.join(root,'routines.json')}),blocksOld:()=>false});
  const receipt=adapter.restoreSettings(saved),restored=bots.read(id);
  assert.equal(receipt.ok,true);assert.equal(restored.job,'Saved job');
  for(const key of ['generationId','ownerAuthorityRevision','paused','coordinationReportStopId','helperStop','ownerTaskReturn','helperEvents','ownerTaskIntake','ownerAssignments'])assert.deepEqual(restored[key],before[key],key);
  assert.equal(Object.hasOwn(restored,'agentTask'),false,'historical missing-key authority cannot return');
  assert.equal(bots.write(saved.bot),false,'historical callbacks remain outside the restored generation');
});

test('restore receipts cannot disguise changed user settings or incomplete authority as host identity',async()=>{
  const {applyRestoredAuthority,RESTORED_AUTHORITY_FIELDS}=await import('../switch.mjs');
  const values={generationId:randomUUID(),ownerAuthorityRevision:3};
  const receipt={version:1,values,missing:RESTORED_AUTHORITY_FIELDS.filter(key=>!Object.hasOwn(values,key))};
  assert.equal(applyRestoredAuthority({job:'Original job'},receipt).job,'Original job');
  for(const invalid of [
    {...receipt,values:{...values,job:'Forged setting'}},
    {...receipt,missing:[...receipt.missing,'paused']},
    {...receipt,missing:receipt.missing.slice(1)},
    {...receipt,values:{...values,ownerAuthorityRevision:-1}},
    {...receipt,extra:true},
  ])assert.throws(()=>applyRestoredAuthority({job:'Original job'},invalid),/receipt invalid/);
});
