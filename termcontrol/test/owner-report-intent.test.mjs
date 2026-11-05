import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto, { randomUUID } from 'node:crypto';
import { createOwnerReportIntent, validOwnerReportIntent, ownerReportHelper, reportIntentObservation } from '../bridge/owner-report-intent.mjs';
import { Bots } from '../bridge/bots.mjs';
import { issueBotCaller, resolveBotCaller } from '../../scripts/lib/bot-caller.mjs';
import { assignmentClaim } from '../../scripts/lib/owner-assignment.mjs';
import { createHelperCompletionObserver } from '../bridge/helper-completion-observer.mjs';
import { recordHelper } from '../../scripts/termfleet-team.mjs';
import { record } from '../bridge/requirements.mjs';

function intentFixture() {
 const claimId=randomUUID(),generationId=randomUUID(),issuingTurnId=randomUUID();
 const assignment={version:1,kind:'owner-follow-delivery-v1',id:randomUUID(),accepted:true,botId:'123456abcdef',claimId,
  ownerMessageId:'original',generationId,issuingTurnId,requestIds:['R-1'],paneId:'worker',provider:'codex',sessionId:'worker-session',
  deliveryId:'D-123456ab',framedSha256:'a'.repeat(64),checkpoint:{source:'1:2',cursor:100,activeTurn:null,activeStartedAt:null}};
 return createOwnerReportIntent({assignment,runtimeRunId:'exclusive-run',providerLifetime:{rootPid:100,rootStartTime:'1000',pid:101,startTime:'1001'},callerSessionId:'parent-session',ownerSources:[{messageId:'original',sha256:'b'.repeat(64)}],requestSourcesSha256:'c'.repeat(64),stop:{report:null,helper:null},at:10});
}
test('immutable reservation is observation debt only, cannot satisfy an assignment claim',()=>{
 const intent=intentFixture();assert.equal(validOwnerReportIntent(intent),true);
 assert.equal(assignmentClaim({ownerAssignments:{[intent.core.assignment.claimId]:{version:1,reportIntent:intent}}},intent.core.assignment.claimId),null);
 for(const field of ['runtimeRunId','callerSessionId','ownerSources','stop']){const changed=structuredClone(intent);changed.core[field]=null;assert.equal(validOwnerReportIntent(changed),false);}
 const helper=ownerReportHelper(intent);assert.equal(helper.followAssignment.id,intent.core.assignment.id);
});
test('observation preserves exact receipt without granting execution or retiring debt',()=>{
 const intent=intentFixture(),a=intent.core.assignment;
 const proof={assignmentId:a.id,deliveryId:a.deliveryId,source:'1:2',inputOffset:101,inputSha256:a.framedSha256,turnId:'finished',startedAt:'2026-11-04T10:00:00Z',completedAt:'2026-11-04T10:00:01Z',completionCursor:200};
 const observed={completion:{turnId:'finished',result:'untrusted result'},proof};
 const next=reportIntentObservation(intent,observed);assert.equal(next.state,'observed');assert.deepEqual(next.proof,proof);assert.equal(next.checkedDelivery,undefined);
 assert.equal(reportIntentObservation(intent,{...observed,proof:{...proof,inputSha256:'d'.repeat(64)}}).state,'unresolved');
 assert.equal(reportIntentObservation(intent,{unresolved:'not complete'}).state,'unresolved');
});
test('passive observation retains full capture only with exact digest and receipt binding',()=>{
 const intent=intentFixture(),a=intent.core.assignment,text='Full exact result';
 const proof={assignmentId:a.id,deliveryId:a.deliveryId,source:'1:2',inputOffset:101,inputSha256:a.framedSha256,turnId:'finished',startedAt:'2026-11-04T10:00:00Z',completedAt:'2026-11-04T10:00:01Z',completionOffset:150,completionCursor:200};
 const capture={version:1,completeness:'complete',text,sha256:crypto.createHash('sha256').update(text).digest('hex'),byteLength:Buffer.byteLength(text),assignmentId:a.id,sessionId:a.sessionId,turnId:'finished',source:'1:2',completionOffset:150,completionCursor:200};
 const observed={proof,completion:{turnId:'finished',result:text,resultCapture:capture}};
 assert.deepEqual(reportIntentObservation(intent,observed).resultCapture,capture);
 assert.equal(reportIntentObservation(intent,observed).resultCompleteness,'complete');
 for(const field of ['text','sha256','byteLength','sessionId','completionOffset']){
  const bad=structuredClone(observed);bad.completion.resultCapture[field]='tampered';
  assert.equal(reportIntentObservation(intent,bad).state,'unresolved',field);
 }
});

async function fixture(t,change=()=>{},afterReserve=()=>{}) {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-report-intent-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const authority={base:path.join(root,'callers')};let result,body,host,caller,firstIntent;
 const bots=new Bots({dir:path.join(root,'bots'),fill:()=>null,providerGate:()=>{},callerIssuer:input=>issueBotCaller(input,authority),run:async(runner,_text,{onEvent})=>{
  onEvent({session:'parent-session'});if(result!==undefined)return {text:'No terminal input was sent.'};caller=resolveBotCaller({TERMFLEET_BOT_CALLER_TOKEN:runner.callerToken},authority);
  const current=bots.read(caller.id),claim=current.ownerTaskReturn;
  body={assignmentId:claim.claimId,paneId:'worker',deliveryId:'D-123456ab',framedSha256:'a'.repeat(64),requestIds:[...claim.requestIds]};
  host={pane:{id:'worker',provider:'codex',sessionId:'worker-session',runtimeRunId:'exclusive-run',alive:true,providerPresence:{state:'running',provider:'codex',sessionId:'worker-session',runtimeRunId:'exclusive-run',observedAt:Date.now(),rootPid:100,rootStartTime:'1000',pid:101,startTime:'1001'}},checkpoint:{source:'1:2',cursor:100,activeTurn:null,activeStartedAt:null},stop:{report:current.coordinationReportStopId??null,helper:current.helperStop??null}};
  change({bots,caller,body,host,current});result=bots.reserveOwnerReportIntent?.(caller,body,host) ?? {ok:false,code:'missing-reservation'};
  firstIntent=structuredClone(bots.read(caller.id)?.ownerAssignments?.[claim.claimId]?.reportIntent??null);
  afterReserve({bots,caller,body,host,intent:firstIntent,runner,authority,result});
  return {text:'No terminal input was sent.'};
 }});
 bots.ownerWordsBase=path.join(root,'owner');bots.requirementsDir=path.join(root,'requests');bots.preflight=()=>({ok:true});bots.terminalDigest=()=>'';bots.liveNow=()=>null;bots.returnIfReset=()=>{};bots.freshStartIfFull=()=>{};
 const {bot}=bots.create({name:'Private report fixture',cwd:root,provider:'codex',fallback:null});
 bots.send(bot.id,'Check the isolated worker result and report in this chat.',{owner:true,sendId:'original'});
 for(let n=0;n<200&&bots.running.has(bot.id);n++)await new Promise(r=>setTimeout(r,5));
 assert.equal(bots.running.has(bot.id),false);return {bots,id:bot.id,result,body,host,caller,firstIntent,root};
}
test('host reservation persists unsent immutable intent before any helper exists',async t=>{
 const f=await fixture(t);assert.equal(f.result.ok,true);assert.match(f.result.message,/unsent/i);assert.equal(validOwnerReportIntent(f.firstIntent),true);
 assert.equal(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].core,undefined);
 assert.deepEqual(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].dispatch,{version:1,state:'reserved-unsent'});
 assert.deepEqual(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].report,{version:1,state:'owed'});
 assert.equal(f.bots.messages(f.id).some(row=>row.role==='event'),false);
});
test('exact reservation retry is idempotent and conflicting frame cannot overwrite debt',async t=>{
 let duplicate,conflict;
 const f=await fixture(t,()=>{},({bots,caller,body,host})=>{
  duplicate=bots.reserveOwnerReportIntent(caller,body,host);
  conflict=bots.reserveOwnerReportIntent(caller,{...body,framedSha256:'d'.repeat(64)},host);
 });assert.equal(duplicate.ok,true);assert.equal(duplicate.duplicate,true);assert.equal(conflict.ok,false);
 assert.deepEqual(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].reportIntent,f.firstIntent);
});
test('sealing upgrades the reserved record while preserving immutable reporting ownership',async t=>{
 const f=await fixture(t,()=>{},({bots,caller,body,intent,runner,authority})=>{
  assert.equal(recordHelper({...ownerReportHelper(intent),completionEnrollment:intent.core.assignment.checkpoint},{TERMFLEET_BOT_CALLER_TOKEN:runner.callerToken},authority),true);
  record(body.requestIds.map(id=>({v:1,e:'assign',id,pane:'worker',delivery:body.deliveryId,at:Date.now()})),{dir:bots.reqDir()});
 });const saved=f.bots.read(f.id).ownerAssignments[f.body.assignmentId];assert.deepEqual(saved.reportIntent,f.firstIntent);assert.ok(assignmentClaim(f.bots.read(f.id),f.body.assignmentId));
});
for(const mode of ['foreign-caller','foreign-session','foreign-turn','unknown-key','missing-run','missing-checkpoint','missing-presence','unknown-presence','absent-presence','replaced-presence','stale-presence','wrong-stop','paused','queue','cancelled','denial','pending-question','expired','wrong-requests'])test(`reservation refuses ${mode} without debt or effects`,async t=>{
 const f=await fixture(t,({bots,caller,body,host,current})=>{
  if(mode==='foreign-caller')caller.generationId=randomUUID();if(mode==='foreign-session')caller.sessionId='foreign';if(mode==='foreign-turn')caller.issuingTurnId=randomUUID();
  if(mode==='unknown-key')body.checkpoint={source:'forged'};if(mode==='missing-run')delete host.pane.runtimeRunId;if(mode==='missing-checkpoint')delete host.checkpoint;if(mode==='wrong-stop')host.stop.report='foreign';
  if(mode==='missing-presence')delete host.pane.providerPresence;
  for(const state of ['unknown','absent','replaced'])if(mode===state+'-presence')host.pane.providerPresence.state=state;
  if(mode==='stale-presence')host.pane.providerPresence.observedAt-=2000;
  if(mode==='paused'){current.paused=true;bots.writeHelperState(current);}if(mode==='queue')bots.queues.set(caller.id,['pending']);if(mode==='cancelled')bots.running.get(caller.id).cancelled=true;if(mode==='denial')bots.running.get(caller.id).returnBlocked=true;
  if(mode==='pending-question')bots.append(caller.id,{role:'bot',text:'Choose one',question:{id:'question',text:'Choose one',options:['One','Two']}});
  if(mode==='expired'){current.ownerTaskReturn.helperReturn.expiresAt=1;bots.writeHelperState(current);}if(mode==='wrong-requests')body.requestIds=['R-999999'];
 });assert.equal(f.result.ok,false);assert.equal(f.firstIntent,null);
});
test('historical reserved observation survives Stop and generation changes without any event dispatch',async t=>{
 const f=await fixture(t);const old=f.bots.read(f.id),intent=f.firstIntent;assert.ok(intent);old.generationId=randomUUID();old.paused=true;old.ownerTaskReturn.helperReturn.state='cancelled';f.bots.writeHelperState(old);
 const before=f.bots.messages(f.id);let calls=0;
 f.bots.acceptHelperEvent=()=>{throw Error('Historical intent must not acquire current event authority');};
 const observe=createHelperCompletionObserver({automatic:{draining:false,observe:fn=>fn()},bots:f.bots,currentPanes:async()=>({daemon:false,panes:[]}),readHelpers:()=>[],readLifecycle:()=>{throw Error('unexpected');},readFollowCompletion:(helper,pane)=>{calls++;assert.deepEqual(helper,ownerReportHelper(intent));assert.equal(pane.runtimeRunId,'exclusive-run');return {unresolved:'No exact result yet.'};}});
 await observe();await observe();assert.equal(calls,2);const saved=f.bots.read(f.id).ownerAssignments[f.body.assignmentId];assert.deepEqual(saved.reportIntent,intent);assert.equal(saved.reportObservation.state,'unresolved');assert.deepEqual(f.bots.messages(f.id),before);assert.equal(f.bots.queues.get(f.id)?.length||0,0);assert.equal(saved.reportDelivered,undefined);
});
test('first exact report observation survives restart and later unreadable lifecycle',async t=>{
 const f=await fixture(t),intent=f.firstIntent,a=intent.core.assignment;
 const proof={assignmentId:a.id,deliveryId:a.deliveryId,source:a.checkpoint.source,inputOffset:101,inputSha256:a.framedSha256,turnId:'finished',startedAt:'2026-11-04T10:00:00Z',completedAt:'2026-11-04T10:00:01Z',completionCursor:200};
 let readable=true;
 const options={automatic:{draining:false,observe:fn=>fn()},bots:f.bots,currentPanes:async()=>{throw Error('offline');},readHelpers:()=>[],readLifecycle:()=>{throw Error('unused');},readFollowCompletion:()=>readable?{completion:{turnId:'finished',result:'result'},proof}:{unresolved:'temporarily unreadable'}};
 await createHelperCompletionObserver(options)();const saved=structuredClone(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].reportObservation);assert.equal(saved.state,'observed');assert.equal(saved.resultCompleteness,'preview-only');
 readable=false;await createHelperCompletionObserver({...options,bots:new Bots({dir:f.bots.dir,fill:()=>null})})();
 assert.deepEqual(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].reportObservation,saved);
});
test('saved preview upgrades only to a full capture of the same receipt and preserves owed debt',async t=>{
 const f=await fixture(t),intent=f.firstIntent,a=intent.core.assignment,text='Complete historical result';
 const proof={assignmentId:a.id,deliveryId:a.deliveryId,source:a.checkpoint.source,inputOffset:101,inputSha256:a.framedSha256,turnId:'finished',startedAt:'2026-11-04T10:00:00Z',completedAt:'2026-11-04T10:00:01Z',completionCursor:200};
 let observed={proof,completion:{turnId:'finished',result:text}};
 const options={automatic:{draining:false,observe:fn=>fn()},bots:f.bots,currentPanes:async()=>({daemon:false,panes:[]}),readHelpers:()=>[],readLifecycle:()=>{throw Error('unused');},readFollowCompletion:()=>observed};
 f.bots.acceptHelperEvent=()=>{throw Error('No historical delivery authority');};
 await createHelperCompletionObserver(options)();
 const capture={version:1,completeness:'complete',text,sha256:crypto.createHash('sha256').update(text).digest('hex'),byteLength:Buffer.byteLength(text),assignmentId:a.id,sessionId:a.sessionId,turnId:'finished',source:a.checkpoint.source,completionOffset:150,completionCursor:200};
 observed={proof:{...proof,completionOffset:150},completion:{turnId:'finished',result:text,resultCapture:capture}};
 await createHelperCompletionObserver(options)();
 const saved=structuredClone(f.bots.read(f.id).ownerAssignments[f.body.assignmentId]);
 assert.deepEqual(saved.reportObservation.resultCapture,capture);assert.equal(saved.report.state,'owed');
 observed={unresolved:'source temporarily missing'};
 await createHelperCompletionObserver({...options,bots:new Bots({dir:f.bots.dir,fill:()=>null})})();
 assert.deepEqual(f.bots.read(f.id).ownerAssignments[f.body.assignmentId],saved);
});
test('passive receipt retries one fresh read after concurrent revocation without regrant or dispatch',async t=>{
 const f=await fixture(t),intent=f.firstIntent,a=intent.core.assignment;
 const proof={assignmentId:a.id,deliveryId:a.deliveryId,source:a.checkpoint.source,inputOffset:101,inputSha256:a.framedSha256,turnId:'finished',startedAt:'2026-11-04T10:00:00Z',completedAt:'2026-11-04T10:00:01Z',completionCursor:200};
 const write=f.bots.writeHelperState.bind(f.bots);let intercepted=false;
 f.bots.writeHelperState=bot=>{if(!intercepted&&bot.ownerAssignments?.[a.claimId]?.reportObservation){intercepted=true;const revoked=f.bots.read(f.id);revoked.paused=true;assert.equal(write(revoked),true);}return write(bot);};
 f.bots.acceptHelperEvent=()=>{throw Error('No event dispatch');};
 await createHelperCompletionObserver({automatic:{draining:false,observe:fn=>fn()},bots:f.bots,currentPanes:async()=>({daemon:false,panes:[]}),readHelpers:()=>[],readLifecycle:()=>{throw Error('unused');},readFollowCompletion:()=>({proof,completion:{turnId:'finished',result:'exact result'}})})();
 const saved=f.bots.read(f.id);assert.equal(intercepted,true);assert.equal(saved.paused,true);assert.equal(saved.ownerTaskReturn.helperReturn.state,'cancelled');assert.equal(saved.ownerAssignments[a.claimId].reportObservation.state,'observed');assert.equal(saved.ownerAssignments[a.claimId].report.state,'owed');
});
