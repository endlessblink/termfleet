import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {openStore} from '../bridge/task-store.mjs';
import {importTasksMd,registerPlanPolicy} from '../bridge/task-door.mjs';
import {ownerReportPlanPolicy} from '../bridge/plan-completion.mjs';
import {createOwnerCheckedReporter} from '../bridge/owner-checked-report.mjs';
import {assignedReportFixture} from './fixtures/owner-checked-report-fixture.mjs';
const scope='Keep plan progress visible without changing acceptance scope (part of S2.38)',assertion=`S2.40: ${scope}`;
test('full result and a registered prospective policy alone cannot claim checked delivery',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-report-policy-')),db=openStore(path.join(root,'plan.db'));
 t.after(()=>{db.close();fs.rmSync(root,{recursive:true,force:true});});
 importTasksMd(db,`# Tasks\n## Slice 2\n- [ ] S2.40 ${scope}\n`);registerPlanPolicy(db,'S2.40','termfleet-plan-progress-v1');
 const policy=ownerReportPlanPolicy(db,[assertion]),f=await assignedReportFixture(t,{policy,assertion});
 const record=f.bots.read(f.id).ownerAssignments[f.body.assignmentId];
 assert.deepEqual(record.reportIntent.core.checkPolicy,policy,'checker policy must precede all terminal effects');
 assert.equal(record.reportObservation.resultCapture.text,assertion);
 // A clean private release HOME has no installed command. Independently prove
 // that exact missing host source instead of accepting arbitrary ENOENT errors.
 let missingInstalledSource=null;
 try{fs.realpathSync(path.join(os.homedir(),'.local/bin/termfleet-team'));}
 catch(error){assert.equal(error.code,'ENOENT');missingInstalledSource=error.message;}
 const report=createOwnerCheckedReporter({bots:f.bots,db}),result=report(f.caller,{assignmentId:f.body.assignmentId});
 assert.equal(result.ok,false);
 if(result.message.startsWith('ENOENT:')){
  assert.notEqual(missingInstalledSource,null,'the fixed installed command must independently be absent');
  assert.equal(result.message,missingInstalledSource,'missing fixed installed source cannot establish checked delivery');
 }
 else assert.match(result.message,/committed|candidate|canonical|release|dirty/i);
 assert.equal(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].report.state,'owed');
 assert.equal(f.bots.strictTaskChat(f.id).filter(row=>row.checkedOwnerReport).length,0);
 const bot=f.bots.read(f.id);bot.ownerAssignments[f.body.assignmentId].report={version:1,state:'delivered',checked:true};f.bots.writeHelperState(bot);
 assert.equal(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].report.state,'owed','serialized success cannot retire debt');
});
test('an original owner retraction shares the checked-report chat mutation boundary',async t=>{
 const f=await assignedReportFixture(t,{assertion,policy:{version:1,unsupported:'lock fixture only'}}),file=path.join(f.root,'retract.mjs');
 const source=new URL('../bridge/bots.mjs',import.meta.url).href,owner=f.bots.read(f.id).ownerTaskReturn.messageId;
 fs.writeFileSync(file,`import {Bots} from ${JSON.stringify(source)};try{const result=new Bots({dir:${JSON.stringify(f.bots.dir)}}).retract(${JSON.stringify(f.id)},${JSON.stringify(owner)});process.exitCode=result.ok?1:2;}catch(error){process.exitCode=/flock -n 3/.test(error.message)?0:3;}`);
 f.bots.withChatMutation(f.id,()=>{const result=spawnSync(process.execPath,[file],{stdio:'pipe'});assert.equal(result.status,0,String(result.stderr));});
 assert.equal(f.bots.strictTaskChat(f.id).find(row=>row.id===owner).deleted,undefined);
});
test('terminal prompt settlement cannot replace a checked-report chat snapshot while its lock is held',async t=>{
 const f=await assignedReportFixture(t,{assertion,policy:{version:1,unsupported:'lock fixture only'}}),file=path.join(f.root,'settle.mjs');
 const card=f.bots.append(f.id,{role:'terminal-ask',pane:'worker',askId:'exact-ask',text:'Exact question',options:[]});
 const botsSource=new URL('../bridge/bots.mjs',import.meta.url).href,eventsSource=new URL('../bridge/bot-events.mjs',import.meta.url).href;
 fs.writeFileSync(file,`import {Bots} from ${JSON.stringify(botsSource)};import {retireTerminalPrompt} from ${JSON.stringify(eventsSource)};retireTerminalPrompt(new Bots({dir:${JSON.stringify(f.bots.dir)}}),'worker','exact-ask',{checkedReportLockProbe:true});`);
 const invoke=()=>{const result=spawnSync(process.execPath,[file],{stdio:'pipe'});assert.equal(result.status,0,String(result.stderr));};
 f.bots.withChatMutation(f.id,()=>{invoke();assert.equal(f.bots.strictTaskChat(f.id).find(row=>row.id===card.id).settled,undefined);});
 invoke();assert.equal(f.bots.strictTaskChat(f.id).find(row=>row.id===card.id).settled,true,'same actual operation works after the lock is released');
});
