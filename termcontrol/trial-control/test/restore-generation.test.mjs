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
  assert.deepEqual({...restored,generationId:original.generationId},original);
  assert.equal(bots.write({...original,job:'Stale callback'}),false);
  assert.deepEqual(bots.read(id),restored);
  assert.deepEqual(control.read().settings.bot,restored);
});
