import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import { Bots } from '../bridge/bots.mjs';
import { issueBotCaller, resolveBotCaller } from '../../scripts/lib/bot-caller.mjs';
import { holdMessage, deliverHeldTo, takeHeld, hasHeld } from '../bridge/held-messages.mjs';
import {captureOwnerFollowCheckpoint,readOwnerFollowCompletion} from '../bridge/owner-follow-completion.mjs';
import {loadStrictRequirementsLedger} from '../bridge/bot-requirements-command.mjs';
import {assignmentClaim} from '../../scripts/lib/owner-assignment.mjs';
import {record as recordRequirement} from '../bridge/requirements.mjs';
import {ownerReportSourceBinding,ownerReportSourcesDigest,ownerReportAssignmentBy} from '../bridge/owner-report-source.mjs';

// An absent implementation refuses, allowing the baseline to reach behavioral assertions.
const {createOwnerReportDispatcher}=await import('../bridge/owner-report-dispatcher.mjs').catch(error=>{
 if(error.code!=='ERR_MODULE_NOT_FOUND')throw error;
 return {createOwnerReportDispatcher:()=>async()=>({ok:false,code:'dispatcher-unavailable',notSent:true})};
});

async function fixture(t,mode='success') {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-report-dispatch-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const authority={base:path.join(root,'callers')},effects=[],lifecycle=path.join(root,'worker.jsonl');let result,duplicate,body,caller,dispatcher,hostReads=0,observed,initialRequests;
 fs.writeFileSync(lifecycle,JSON.stringify({type:'session_meta',payload:{id:'worker-session'}})+'\n');
 const pane=()=>({id:'worker',provider:'codex',sessionId:'worker-session',runtimeRunId:'exclusive-run',alive:true,turn:'idle',pendingTools:false,
  providerPresence:{state:'running',provider:'codex',sessionId:'worker-session',runtimeRunId:'exclusive-run',rootPid:100,rootStartTime:'1000',pid:101,startTime:'1001',observedAt:Date.now()}});
 const bots=new Bots({dir:path.join(root,'bots'),fill:()=>null,providerGate:()=>{},callerIssuer:input=>issueBotCaller(input,authority),run:async(runner,_text,{onEvent})=>{
  onEvent({session:'parent-session'});if(result!==undefined)return {text:'No further terminal input was sent.'};
  caller=resolveBotCaller({TERMFLEET_BOT_CALLER_TOKEN:runner.callerToken},authority);
  const claim=bots.read(caller.id).ownerTaskReturn;
   initialRequests=[...loadStrictRequirementsLedger(bots.reqDir(),{requestedIds:claim.requestIds}).items.values()];
  body={assignmentId:claim.claimId,paneId:'worker',deliveryId:'D-123456ab',requestIds:[...claim.requestIds],text:'Check this isolated artifact.'};
  if(mode==='unknown-key')body.checkpoint={source:'forged'};
  if(mode==='forged-owner')body.ownerWordsId='foreign';
  dispatcher=createOwnerReportDispatcher({bots,currentPanes:async()=>{
   hostReads++;const p=pane();if(mode==='busy')p.turn='working';if(mode==='sleeping')p.sleeping=true;
   if(mode==='runtime-replaced' && effects.length)p.runtimeRunId='replaced';
   if(mode==='provider-replaced' && effects.length)p.providerPresence.startTime='1002';
   return {daemon:true,panes:[p]};
    },captureCheckpoint:p=>mode==='seal'?captureOwnerFollowCheckpoint(p,{file:lifecycle}):({source:'1:2',cursor:100,activeTurn:null,activeStartedAt:null}),readPrompt:async(_pane,phase)=>({clear:mode!=='startup',draft:phase==='enter'?(mode==='empty-after-paste'?'':mode==='foreign-after-paste'?'unrelated draft':effects[0]?.data.slice(6,-6)):''}),hasHeld:()=>mode==='held',
  write:async(request)=>{
   const saved=bots.read(caller.id).ownerAssignments[claim.claimId];
   assert.equal(saved.dispatch.state,'effect-claimed');assert.equal(saved.report.state,'owed');
   const helpers=JSON.parse(fs.readFileSync(path.join(bots.folder(caller.id),'helpers.json'),'utf8'));
   assert.equal(helpers.some(row=>row.followAssignment?.id===saved.reportIntent.core.assignment.id),true,'helper enrollment precedes every write');
    const requests=[...loadStrictRequirementsLedger(bots.reqDir(),{requestedIds:body.requestIds}).items.values()];
    assert.ok(requests.every(item=>item.assigned.at(-1)?.delivery===body.deliveryId&&item.assigned.at(-1)?.pane===body.paneId),'canonical assignment readback precedes every terminal write');
   effects.push(request);
    if(mode==='seal'&&request.data==='\r'){
     const row=payload=>JSON.stringify({type:'event_msg',timestamp:'2026-11-05T00:00:00Z',payload})+'\n';
     fs.appendFileSync(lifecycle,row({type:'task_started',turn_id:'exact-work'})+row({type:'user_message',message:effects[0].data.slice(6,-6)})+row({type:'task_complete',turn_id:'exact-work',last_agent_message:'The isolated artifact was checked.'}));
     observed=readOwnerFollowCompletion(helpers.find(row=>row.followAssignment?.id===saved.reportIntent.core.assignment.id),pane(),{file:lifecycle});
    }
   if(mode==='stop-after-paste'){const b=bots.read(caller.id);b.coordinationReportStopId='stopped';bots.writeHelperState(b);}
   if(mode==='pause-after-paste'){const b=bots.read(caller.id);b.paused=true;bots.writeHelperState(b);}
    if(mode==='foreign-assignment-after-paste')recordRequirement(body.requestIds.map(id=>({e:'assign',id,pane:'foreign',delivery:'D-876543ab',by:'different-host-turn'})),{dir:bots.reqDir(),fsync:true});
    if(mode==='request-scope-after-paste')recordRequirement(body.requestIds.map(id=>({e:'status',id,status:'waiting',note:'Different acceptance state',by:'different-host-turn'})),{dir:bots.reqDir(),fsync:true});
   if(mode==='denial-after-paste')bots.running.get(caller.id).returnBlocked=true;
   if(mode==='write-uncertain')throw Error('private uncertain write');
   return mode==='daemon-rejected'?{ok:true,value:{ok:false,error:'agent_input_identity_changed'}}:{ok:true,value:{ok:true}};
  },sleep:async()=>{}});
  result=await dispatcher(caller,body);duplicate=await dispatcher(caller,body);
  return {text:'No further terminal input was sent.'};
 }});
 bots.ownerWordsBase=path.join(root,'owner');bots.requirementsDir=path.join(root,'requests');bots.preflight=()=>({ok:true});bots.terminalDigest=()=>'';bots.liveNow=()=>null;bots.returnIfReset=()=>{};bots.freshStartIfFull=()=>{};
 const {bot}=bots.create({name:'Private dispatch fixture',cwd:root,provider:'codex',fallback:null});bots.send(bot.id,'Send one checked assignment to the existing worker.',{owner:true,sendId:'original'});
 for(let n=0;n<200&&bots.running.has(bot.id);n++)await new Promise(r=>setTimeout(r,5));
 assert.equal(bots.running.has(bot.id),false);return {bots,id:bot.id,result,duplicate,effects,body,caller,dispatcher,hostReads,root,observed,initialRequests};
}
test('host dispatcher reserves and enrolls before bounded paste and Enter; submission is not receipt',async t=>{
 const f=await fixture(t);assert.equal(f.result.ok,true);assert.equal(f.result.state,'submitted-unverified');assert.equal(f.result.received,false);
 assert.equal(f.effects.length,2);assert.match(f.effects[0].data,/\[delivery D-123456ab\]/);assert.equal(f.effects[1].data,'\r');
 for(const effect of f.effects){assert.equal(effect.type,'writeAgentSession');assert.equal(effect.runtimeRunId,'exclusive-run');assert.equal(effect.sessionId,'worker-session');assert.equal(effect.pid,100);assert.equal(effect.providerPid,101);assert.equal(effect.providerStartTime,'1001');}
 assert.equal(f.duplicate.ok,false);assert.equal(f.effects.length,2,'retry never replays input');
 const saved=f.bots.read(f.id).ownerAssignments[f.body.assignmentId];assert.equal(saved.dispatch.state,'submitted-unverified');assert.equal(saved.report.state,'owed');
 assert.ok(f.hostReads>=3);
});
test('a fresh unassigned request dispatches, proves its exact structured input and seals with canonical assignment sources',async t=>{
 const f=await fixture(t,'seal');
 assert.ok(f.initialRequests.length);assert.ok(f.initialRequests.every(item=>item.status==='new'&&item.assigned.length===0));
 assert.equal(f.result.ok,true);assert.equal(f.observed.completion.turnId,'exact-work');assert.equal(f.observed.completion.resultCapture.completeness,'complete');
 const sealed=assignmentClaim(f.bots.read(f.id),f.body.assignmentId);
 assert.ok(sealed,'the clean host turn must seal a newly dispatched canonical request');
 assert.equal(f.bots.ownerAssignmentSources(f.id,f.body.assignmentId),true);
 const assigned=[...loadStrictRequirementsLedger(f.bots.reqDir(),{requestedIds:f.body.requestIds}).items.values()];
 assert.ok(assigned.every(item=>item.assigned.length===1&&item.assigned[0].pane==='worker'&&item.assigned[0].delivery===f.body.deliveryId));
 assert.equal(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].report.state,'owed','sealing is not checked delivery');
});
test('request binding subtracts only its exact host assignment and never upgrades historical bindings',()=>{
 const a={botId:'bot',claimId:'claim',paneId:'worker',deliveryId:'D-123456ab'},ids=['R-1'];
 const items=new Map([['R-1',{id:'R-1',words:'Exact owner scope',source:'bot:bot',msgId:'original',status:'new',assigned:[],open:[],evidence:[],updatedAt:1}]]);
 const binding=ownerReportSourceBinding(items,ids),before=ownerReportSourcesDigest(items,ids,binding,a);
 const own={pane:a.paneId,delivery:a.deliveryId,by:ownerReportAssignmentBy(a),at:2};
 items.get('R-1').assigned.push(own);items.get('R-1').status='assigned';items.get('R-1').updatedAt=2;
 assert.equal(ownerReportSourcesDigest(items,ids,binding,a),before);
 for(const change of [item=>item.words='Changed words',item=>item.open.push('New acceptance obligation'),item=>item.evidence.push('Different evidence'),item=>item.status='waiting']){
  const changed=structuredClone(items);change(changed.get('R-1'));assert.notEqual(ownerReportSourcesDigest(changed,ids,binding,a),before);
 }
 const foreign=structuredClone(items);foreign.get('R-1').assigned.push({...own,by:'foreign'});
 assert.throws(()=>ownerReportSourcesDigest(foreign,ids,binding,a),/history/i);
 assert.throws(()=>ownerReportSourcesDigest(items,ids,undefined,a),/binding/i);
});
for(const mode of ['busy','sleeping','held','startup','unknown-key','forged-owner'])test(`dispatch refuses ${mode} before any terminal input`,async t=>{
 const f=await fixture(t,mode);assert.equal(f.result.ok,false);assert.equal(f.effects.length,0);assert.equal(f.result.notSent,true);
});
for(const mode of ['stop-after-paste','pause-after-paste','denial-after-paste','runtime-replaced','provider-replaced','write-uncertain','daemon-rejected','empty-after-paste','foreign-after-paste','foreign-assignment-after-paste','request-scope-after-paste'])test(`dispatch preserves debt and never presses Enter after ${mode}`,async t=>{
 const f=await fixture(t,mode);assert.equal(f.result.ok,false);assert.equal(f.effects.length,1);assert.equal(f.result.received,false);
 const saved=f.bots.read(f.id).ownerAssignments[f.body.assignmentId];assert.equal(saved.report.state,'owed');assert.equal(saved.dispatch.state,'uncertain');
});
test('protected held report rows cannot be generically replayed, receipted or taken',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tf-protected-held-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const pane={id:'worker',provider:'codex',sessionId:'worker-session',alive:true,turn:'idle'};
 holdMessage(pane.id,'protected frame',{dir,target:pane,reportIntent:{version:1,assignmentId:randomUUID(),reportIntentId:randomUUID()}});
 let effects=0;const result=await deliverHeldTo(pane,{dir,resolveTarget:async()=>pane,send:async()=>{effects++;return {ok:true};},receipt:()=>true});
 assert.equal(result.blocked,true);assert.equal(effects,0);assert.deepEqual(takeHeld(pane.id,{dir}),[]);assert.equal(hasHeld(pane.id,{dir}),true);
});
test('same-generation stale writes cannot erase debt or reset a submitted attempt after restart',async t=>{
 const f=await fixture(t),saved=f.bots.read(f.id),record=structuredClone(saved.ownerAssignments[f.body.assignmentId]);
 const stale=structuredClone(saved);delete stale.ownerAssignments;stale.paused=true;
 assert.equal(f.bots.write(stale),true);
 let current=f.bots.read(f.id);for(const key of ['reportIntent','dispatch','report'])assert.deepEqual(current.ownerAssignments?.[f.body.assignmentId]?.[key],record[key]);assert.equal(current.paused,true,'legitimate pause persists');
 assert.equal(current.ownerAssignments[f.body.assignmentId].claim.helperReturn.state,'cancelled','pause cancels sealed authority without erasing debt');
 const rollback=structuredClone(current);rollback.ownerAssignments[f.body.assignmentId].dispatch={version:1,state:'reserved-unsent'};
 assert.equal(f.bots.write(rollback),true);current=f.bots.read(f.id);assert.deepEqual(current.ownerAssignments[f.body.assignmentId].dispatch,record.dispatch);
 const restarted=new Bots({dir:f.bots.dir,fill:()=>null});
 assert.equal(restarted.claimOwnerReportDispatch(f.caller,{assignmentId:f.body.assignmentId,reportIntentId:record.reportIntent.core.assignment.id,framedSha256:record.reportIntent.core.assignment.framedSha256},{}),null);
 assert.deepEqual(restarted.read(f.id).ownerAssignments[f.body.assignmentId].report,{version:1,state:'owed'});
});
test('independent process bot lock refuses competing writes and preserves debt after crash release',async t=>{
 const f=await fixture(t),before=f.bots.read(f.id),script=path.join(f.root,'lock-owner.mjs'),ready=path.join(f.root,'lock-ready');
 fs.writeFileSync(script,`import fs from 'node:fs';import {withFileMutationLock} from ${JSON.stringify(new URL('../../scripts/lib/helper-history.mjs',import.meta.url).href)};withFileMutationLock(process.argv[2],()=>{fs.writeFileSync(process.argv[3],'ready');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,30000);});`);
 const owner=spawn(process.execPath,[script,path.join(f.bots.dir,f.id+'.bot-write'),ready],{stdio:'ignore'});
 t.after(()=>{if(owner.exitCode===null)owner.kill('SIGKILL');});
 for(let n=0;n<200&&!fs.existsSync(ready)&&owner.exitCode===null;n++)await new Promise(r=>setTimeout(r,5));
 assert.equal(fs.existsSync(ready),true);const stale=structuredClone(before);delete stale.ownerAssignments;stale.paused=true;
 assert.equal(f.bots.write(stale),false,'competing writer cannot enter read+merge+replace');assert.deepEqual(f.bots.read(f.id),before);
 const exited=once(owner,'exit');owner.kill('SIGKILL');await exited;
 assert.equal(f.bots.write(stale),true);const after=f.bots.read(f.id).ownerAssignments[f.body.assignmentId];
 for(const key of ['reportIntent','dispatch','report'])assert.deepEqual(after[key],before.ownerAssignments[f.body.assignmentId][key]);
 assert.equal(after.claim.helperReturn.state,'cancelled');
});
for(const action of ['pause','stop'])test(`stale same-generation snapshot cannot restore revoked ${action} authority`,async t=>{
 const f=await fixture(t),stale=f.bots.read(f.id),saved=f.bots.read(f.id);
 if(action==='pause')saved.paused=true;
 else{saved.coordinationReportStopId=randomUUID();saved.helperStop={stopId:saved.coordinationReportStopId};saved.ownerTaskReturn.helperReturn.state='cancelled';}
 assert.equal(f.bots.writeHelperState(saved),true);
 const revoked=f.bots.read(f.id);
 assert.equal(f.bots.write(stale),false,'a stale authority epoch cannot replace current revocation');
 const current=f.bots.read(f.id);assert.deepEqual(current,revoked);
 assert.equal(current.ownerAssignments[f.body.assignmentId].claim.helperReturn.state,'cancelled');
 const fresh=f.bots.read(f.id);fresh.paused=false;assert.equal(f.bots.write(fresh),true,'fresh explicit unpause remains possible');
 assert.equal(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].claim.helperReturn.state,'cancelled','unpause does not regrant authority');
 assert.equal(f.bots.write(stale),false,'pause then fresh resume cannot accept an earlier ABA snapshot');
});
test('sealed-only grant revocation invalidates stale snapshots without a current owner claim',async t=>{
 const f=await fixture(t),without=f.bots.read(f.id);delete without.ownerTaskReturn;assert.equal(f.bots.write(without),true);
 const stale=f.bots.read(f.id),revoked=f.bots.read(f.id);revoked.ownerAssignments[f.body.assignmentId].claim.helperReturn.state='cancelled';
 assert.equal(f.bots.write(revoked),true);assert.equal(f.bots.write(stale),false);
 assert.equal(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].claim.helperReturn.state,'cancelled');
});
test('authority revision exhaustion refuses before provider or bot replacement',async t=>{
 const f=await fixture(t),file=path.join(f.bots.folder(f.id),'bot.json'),raw=JSON.parse(fs.readFileSync(file));raw.ownerAuthorityRevision=Number.MAX_SAFE_INTEGER;fs.writeFileSync(file,JSON.stringify(raw));
 const before=fs.readFileSync(file,'utf8'),fresh=f.bots.read(f.id);fresh.paused=true;assert.equal(f.bots.write(fresh),false);assert.equal(fs.readFileSync(file,'utf8'),before);
});
