import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {assignmentDigest} from '../../scripts/lib/owner-assignment.mjs';
import {openStore} from '../bridge/task-store.mjs';
import {importTasksMd,registerPlanPolicy} from '../bridge/task-door.mjs';
import {ownerReportPlanPolicy} from '../bridge/plan-completion.mjs';
import {createOwnerReportReceiver} from '../bridge/owner-checked-report.mjs';
import {issueReportReceiver,saveReportReceiverAttempt,createOwnerReportRecoveryObserver,validReportOnlyGrant} from '../bridge/owner-report-recovery.mjs';
import {retainOwnerReportDebt} from '../bridge/owner-report-intent.mjs';
import {record as recordRequirements} from '../bridge/requirements.mjs';
import {assignedReportFixture} from './fixtures/owner-checked-report-fixture.mjs';
const scope='Keep plan progress visible without changing acceptance scope (part of S2.38)',assertion=`S2.40: ${scope}`;
async function fixture(t){
 const dir=fs.mkdtempSync('/tmp/tf-recovery-policy-'),db=openStore(path.join(dir,'plan.db'));
 t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true});});
 importTasksMd(db,`# Tasks\n## Slice 2\n- [ ] S2.40 ${scope}\n`);registerPlanPolicy(db,'S2.40','termfleet-plan-progress-v1');
 const f=await assignedReportFixture(t,{policy:ownerReportPlanPolicy(db,[assertion]),assertion});return {...f,db};
}
test('prospective fixed receiver survives ended execution without borrowing its caller grant',async t=>{
 const f=await fixture(t),key=f.body.assignmentId;
 assert.equal(validReportOnlyGrant(f.bots.read(f.id).ownerAssignments[key].reportIntent),true);
 assert.equal(f.bots.ownerReportReceiverState(f.id,key),null,'no delivery into running original turn');
 await f.end();assert.ok(f.bots.ownerReportReceiverState(f.id,key));
 const bot=f.bots.read(f.id);bot.ownerTaskReturn.helperReturn.expiresAt=1;f.bots.writeHelperState(bot);
 assert.ok(f.bots.ownerReportReceiverState(f.id,key),'expired execution grant neither enables nor disables report-only authority');
 assert.equal(f.bots.ownerCheckedReportState(f.caller,key),null,'old CLI caller retains original refusal');
 const report=createOwnerReportReceiver({bots:f.bots,db:f.db});
 assert.equal(report({id:f.id,assignmentId:key}).ok,false,'JSON cannot substitute receiver capability');
 const cap=issueReportReceiver(f.bots,f.id,key),result=report(cap);
 assert.equal(result.ok,false);assert.equal(result.notSent,true,'missing canonical checker proof remains before effect');
 assert.equal(report(cap).ok,false,'opaque receiver is one use');
 assert.equal(f.bots.read(f.id).ownerAssignments[key].receiverAttempt,undefined);
 assert.equal(f.effects.length,2);assert.equal(f.bots.strictTaskChat(f.id).filter(row=>row.checkedOwnerReport).length,0);
});
test('receiver enforces current owner sources, runtime route and every execution blocker independently',async t=>{
 const f=await fixture(t),key=f.body.assignmentId;await f.end();
 const original=f.bots.read(f.id),record=original.ownerAssignments[key];assert.ok(f.bots.ownerReportReceiverState(f.id,key));
 const mutations=[
  b=>b.paused=true,b=>b.blocked={},b=>b.retry={},b=>b.providerSwitch={},b=>b.failedProviderSwitch={},
  b=>b.inflight={},b=>b.generationId='changed',b=>b.active='claude',
  b=>b.sessions.codex='changed',b=>b.helperStop={id:'stopped'},b=>b.coordinationReportStopId='stop',
  b=>b.ownerAssignments[key].reportObservation.resultCapture.text='changed',
  b=>b.ownerAssignments[key].report.state='delivered',
  b=>b.ownerAssignments[key].receiverAttempt={id:'old',state:'uncertain'},
  b=>b.ownerAssignments[key].receiverRevocation={version:1,reason:'bot-paused'},
  b=>{const intent=b.ownerAssignments[key].reportIntent;delete intent.core.reportOnlyGrant;intent.coreSha256=assignmentDigest(intent.core);},
 ];
 const read=f.bots.read.bind(f.bots);
 try{for(const mutate of mutations){const current=structuredClone(original);mutate(current);f.bots.read=id=>id===f.id?current:read(id);assert.equal(f.bots.ownerReportReceiverState(f.id,key),null,String(mutate));}}
 finally{f.bots.read=read;}
 f.bots.queues.add(f.id,'new work');assert.equal(f.bots.ownerReportReceiverState(f.id,key),null,'waiting work');f.bots.queues.set(f.id,[]);
 const chat=f.bots.strictTaskChat.bind(f.bots);f.bots.strictTaskChat=id=>[...chat(id),{id:'new-owner',role:'operator',text:'different work'}];
 assert.equal(f.bots.ownerReportReceiverState(f.id,key),null,'new owner turn cannot receive an old automatic answer');f.bots.strictTaskChat=chat;
 f.bots.running.set(f.id,{});assert.equal(f.bots.ownerReportReceiverState(f.id,key),null);f.bots.running.delete(f.id);
 for(const [map,value] of [[f.bots.queues,['new queued input']],[f.bots.sides,{busy:true}],[f.bots.sides,{pending:['new']}],[f.bots.sides,{inflight:['new']}],[f.bots.echoes,new Set(['new'])]]){
  map.set(f.id,value);assert.equal(f.bots.ownerReportReceiverState(f.id,key),null);map.delete(f.id);
 }
 f.bots.verifyingProviders=new Set([f.id]);assert.equal(f.bots.ownerReportReceiverState(f.id,key),null);delete f.bots.verifyingProviders;
 f.bots.closing=true;assert.equal(f.bots.ownerReportReceiverState(f.id,key),null);f.bots.closing=false;
 const folder=path.join(f.bots.folder(f.id),'steer');fs.mkdirSync(folder,{recursive:true});fs.writeFileSync(path.join(folder,'pending'),'new input');
 assert.equal(f.bots.ownerReportReceiverState(f.id,key),null);fs.rmSync(folder,{recursive:true});
 f.bots.strictTaskChat=id=>[...chat(id),{id:'pending-prompt',role:'terminal-ask',pane:'worker',askId:'open',text:'permission'}];
 assert.equal(f.bots.ownerReportReceiverState(f.id,key),null);f.bots.strictTaskChat=chat;
 assert.equal(validReportOnlyGrant({...record.reportIntent,core:{...record.reportIntent.core,reportOnlyGrant:{...record.reportIntent.core.reportOnlyGrant,checkPolicySha256:'forged'}}}),false);
});
test('a bot pause permanently revokes only its saved receiver grant across resume and stale snapshots',async t=>{
 const f=await fixture(t),key=f.body.assignmentId;await f.end();const prior=f.bots.read(f.id);
 const paused=f.bots.read(f.id);paused.paused=true;assert.equal(f.bots.writeHelperState(paused),true);
 const resumed=f.bots.read(f.id);resumed.paused=false;assert.equal(f.bots.writeHelperState(resumed),true);
 assert.equal(f.bots.ownerReportReceiverState(f.id,key),null);
 const record=f.bots.read(f.id).ownerAssignments[key];assert.equal(record.receiverRevocation.reason,'bot-paused');
 assert.equal(retainOwnerReportDebt(prior.ownerAssignments,{[key]:record})[key].receiverRevocation.reason,'bot-paused');
 assert.equal(record.report.state,'owed','pause does not delete the owed result');
});
test('a canonical selected request change winning before receiver admission denies all report effects',async t=>{
 const f=await fixture(t),key=f.body.assignmentId;await f.end();assert.ok(f.bots.ownerReportReceiverState(f.id,key));
 recordRequirements([{e:'status',id:f.body.requestIds[0],status:'dropped',note:'Private owner disposition changed before receiver admission'}],{dir:f.bots.reqDir(),fsync:true});
 assert.equal(f.bots.ownerReportReceiverState(f.id,key),null);assert.equal(issueReportReceiver(f.bots,f.id,key),null);
 assert.equal(f.bots.read(f.id).ownerAssignments[key].report.state,'owed');
 assert.equal(f.bots.strictTaskChat(f.id).filter(row=>row.checkedOwnerReport).length,0);assert.equal(f.effects.length,2);
});
test('durable receiver claim survives stale writes and cannot be serialized, erased or retried',async t=>{
 const f=await fixture(t),key=f.body.assignmentId;await f.end();
 const old=f.bots.read(f.id),record=old.ownerAssignments[key],attempt={version:1,id:'private-attempt',state:'claimed'};
 const forged=structuredClone(old.ownerAssignments);forged[key].receiverAttempt=attempt;
 assert.equal(retainOwnerReportDebt(forged,old.ownerAssignments)[key].receiverAttempt,undefined);
 saveReportReceiverAttempt(f.bots,f.id,key,record.reportIntent.coreSha256,attempt);
 f.bots.writeHelperState(old);
 assert.equal(assignmentDigest(f.bots.read(f.id).ownerAssignments[key].receiverAttempt),assignmentDigest(attempt));
 assert.equal(f.bots.ownerReportReceiverState(f.id,key),null);assert.equal(issueReportReceiver(f.bots,f.id,key),null);
 assert.throws(()=>saveReportReceiverAttempt(f.bots,f.id,key,record.reportIntent.coreSha256,{...attempt,id:'replacement'}),/cannot be replaced/);
 saveReportReceiverAttempt(f.bots,f.id,key,record.reportIntent.coreSha256,{...attempt,state:'uncertain'});
 assert.equal(f.bots.ownerReportReceiverState(f.id,key,{attemptId:attempt.id}),null);
});
test('nested canonical chat append revalidates the actual held lock identity before writing',async t=>{
 const f=await fixture(t);await f.end();const file=path.join(f.bots.folder(f.id),'chat.jsonl'),lock=file+'.mutation.lock';
 f.bots.withChatMutation(f.id,()=>{
  fs.chmodSync(lock,0o644);
  try{assert.throws(()=>f.bots.append(f.id,{role:'note',text:'must not append through changed lock'}),/Mutation lock/);}
  finally{fs.chmodSync(lock,0o600);}
 });
 assert.equal(f.bots.strictTaskChat(f.id).some(row=>row.text==='must not append through changed lock'),false);
});
test('report cadence uses separate automatic and maintenance admission and has no report effect when refused',async()=>{
 let effects=0,admissions=0;const record={reportIntent:{coreSha256:'exact'}};
 const bots={list:()=>[{id:'bot'}],read:()=>({ownerAssignments:{claim:record}}),ownerReportReceiverState:()=>({record})};
 const maintenanceAdmission={admit:()=>{admissions++;return false;},finish:()=>{},assertCurrent:()=>{}};
 const observer=createOwnerReportRecoveryObserver({bots,automatic:{run:()=>({notSent:true})},maintenanceAdmission,withStore:()=>{effects++;},report:()=>{effects++;}});
 await observer();assert.equal(admissions,0);assert.equal(effects,0,'global pause blocks before maintenance/checker');
 await createOwnerReportRecoveryObserver({bots,automatic:{run:fn=>fn()},maintenanceAdmission,withStore:()=>{effects++;},report:()=>{effects++;}})();
 assert.equal(admissions,1);assert.equal(effects,0,'maintenance refuses before checker or append');
 let result;
 await createOwnerReportRecoveryObserver({bots,automatic:{run:fn=>{result=fn();return result;}},maintenanceAdmission:{admit:()=>true,assertCurrent:()=>{},finish:()=>{}},
  withStore:fn=>{fn({});throw Error('Store close failed after report returned');},report:()=>()=>{effects++;return {ok:true};}})();
 assert.equal(effects,1);assert.equal(result.uncertain,true,'an exception after receiver invocation cannot claim nothing was sent');assert.equal(result.notSent,undefined);
});
