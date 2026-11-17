import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { issueBotCaller, resolveBotCaller } from '../../scripts/lib/bot-caller.mjs';
import { recordHelper } from '../../scripts/termfleet-team.mjs';
import { record } from '../bridge/requirements.mjs';
import { createManualHelperReturnObserver } from '../bridge/helper-manual-return.mjs';
import { changeGeneration } from './fixtures/change-generation.mjs';
const settle=async(bots,id)=>{for(let n=0;n<200&&bots.running.has(id);n++)await new Promise(r=>setTimeout(r,5));assert.equal(bots.running.has(id),false);};
async function fixture(t,{ack=true,drop=false,denied=false,doubleAck=false,holdStatus=false,initialDenied=false,preDenied=false,unknownHelperSession=false,reviewTool=null}={}) {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-assignment-review-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const authority={base:path.join(root,'callers')},calls=[];let original,ackResult,duplicateAck,statusRelease;
 const open=()=>{const bots=new Bots({dir:path.join(root,'bots'),fill:()=>null,providerGate:()=>{},callerIssuer:input=>issueBotCaller(input,authority),run:async(runner,text,{onEvent})=>{
  const caller=resolveBotCaller({TERMFLEET_BOT_CALLER_TOKEN:runner.callerToken},authority);calls.push({text,scope:caller.workflowScope});onEvent({session:'parent-session'});
  if(calls.length===1){original=bots.read(caller.id).ownerTaskReturn;
   assert.equal(recordHelper({paneId:'worker',provider:'codex',...(unknownHelperSession?{}:{sessionId:'worker-session'}),completionEnrollment:{source:'fixture',cursor:0}},{TERMFLEET_BOT_CALLER_TOKEN:runner.callerToken},authority),true);
   record(original.requestIds.map(id=>({v:1,e:'assign',id,pane:'worker',delivery:'original-delivery',at:Date.now()})),{dir:bots.reqDir()});
   if(initialDenied){onEvent({step:{id:'initial-denied',name:'exec'}});onEvent({outcome:{id:'initial-denied',name:'exec',ok:false,denied:true}});}
  }else if(!text.includes('Exact helper return:')){
   if(drop)record(original.requestIds.map(id=>({v:1,e:'status',id,status:'dropped',at:Date.now()})),{dir:bots.reqDir()});
   if(preDenied){onEvent({step:{id:'pre-denied',name:'exec'}});onEvent({outcome:{id:'pre-denied',name:'exec',ok:false,denied:true}});}
   if(reviewTool){
    onEvent({step:{id:'review-command',name:'command_execution',input:{command:reviewTool==='wrapped'?`/bin/bash -lc 'termfleet-team review-assignment ${original.claimId} --json'`:reviewTool==='wrapped-injected'?`/bin/bash -lc 'termfleet-team review-assignment ${original.claimId} --json; true'`:reviewTool==='foreign-id'?`termfleet-team review-assignment 00000000-0000-4000-8000-000000000000 --json`:reviewTool==='injected'?`termfleet-team review-assignment ${original.claimId} --json; true`:`termfleet-team review-assignment ${original.claimId} --json`}}});
    if(reviewTool==='unrelated')onEvent({step:{id:'other-command',name:'command_execution',input:{command:'pwd'}}});
   }
   if(ack)ackResult=bots.acknowledgeOwnerAssignment(caller,{assignmentId:original.claimId});
   if(reviewTool && reviewTool!=='unfinished')onEvent({outcome:{id:'review-command',ok:reviewTool!=='failed',...(reviewTool==='failed'?{denied:true}:{})}});
   if(reviewTool==='unrelated')onEvent({outcome:{id:'other-command',ok:true}});
   if(doubleAck)duplicateAck=bots.acknowledgeOwnerAssignment(caller,{assignmentId:original.claimId});
   if(holdStatus)await new Promise(resolve=>{statusRelease=resolve;});
   if(denied){onEvent({step:{id:'denied',name:'exec'}});onEvent({outcome:{id:'denied',name:'exec',ok:false,denied:true}});}
  }
  return{text:calls.length>2?'Independently verified the original helper result.':'The task remains in progress.'};
 }});bots.ownerWordsBase=path.join(root,'owner');bots.requirementsDir=path.join(root,'requests');bots.preflight=()=>({ok:true});bots.terminalDigest=()=>'';bots.liveNow=()=>null;bots.returnIfReset=()=>{};bots.freshStartIfFull=()=>{};return bots;};
 const bots=open(),{bot}=bots.create({name:'Assignment fixture',cwd:root,provider:'codex',fallback:null});
 bots.send(bot.id,'Produce one isolated artifact with one helper.',{owner:true,sendId:'original'});await settle(bots,bot.id);
 const first=JSON.parse(JSON.stringify(bots.read(bot.id).ownerTaskReturn));
 let statusCount=0;const status=()=>bots.send(bot.id,'What is the status of that work?',{owner:true,sendId:`status-${++statusCount}`});
 const helper=JSON.parse(fs.readFileSync(path.join(bots.folder(bot.id),'helpers.json')))[0];
 const identity={botId:bot.id,paneId:'worker',incarnation:String(helper.at),provider:'codex',sessionId:'worker-session',turnId:'worker-turn',kind:'completion'};
 const complete=(instance=bots)=>instance.acceptHelperEvent(bot.id,{identity,text:'Exact original result',enrollmentKey:'fixture',enrollment:{cursor:5}},{observationOnly:true});
 const observe=instance=>createManualHelperReturnObserver({automatic:{paused:true,draining:false},bots:instance,currentPanes:async()=>({daemon:true,panes:[{id:'worker',provider:'codex',sessionId:'worker-session',alive:true,turn:'idle',producing:false,pendingTools:false}]}),readQuestion:async()=>null,readLifecycle:()=>({activeTurn:null,unresolved:false,more:false,completions:[{turnId:'worker-turn'}]})});
 return{bots,id:bot.id,root,authority,open,calls,first,status,complete,observe,get duplicateAck(){return duplicateAck;},get releaseStatus(){return statusRelease;},get ackResult(){return ackResult;}};
}
test('original task is sealed prospectively with exact enrollment and request assignment',async t=>{const f=await fixture(t);const task=f.bots.read(f.id).ownerAssignments?.[f.first.claimId];assert.equal(task?.version,1);assert.equal(task.claim.helperReturn.issuingTurnId,f.first.helperReturn.issuingTurnId);assert.equal(task.core.helper.parentCaller.taskClaimId,f.first.claimId);assert.deepEqual(task.core.requestIds,f.first.requestIds);});
test('explicit current-turn acknowledgment preserves one original return across restart and automatic pause',async t=>{const f=await fixture(t);f.status();await settle(f.bots,f.id);assert.equal(f.ackResult?.ok,true);const restarted=f.open();restarted.resumeInterrupted();f.complete(restarted);await f.observe(restarted)();await settle(restarted,f.id);await f.observe(restarted)();assert.equal(f.calls.length,3);assert.deepEqual(f.calls[2].scope.requestIds,f.first.requestIds);assert.equal(f.calls[2].scope.originMessageId,f.first.messageId);assert.equal(restarted.messages(f.id).filter(row=>row.role==='operator').length,2);assert.equal(restarted.read(f.id).ownerAssignments[f.first.claimId].claim.helperReturn.state,'produced-unverified');});
for(const mode of ['no-ack','drop','denied','stop','question','new-owner','provider-roundtrip','pause'])test(`task acknowledgment cannot override ${mode}`,async t=>{
 const f=await fixture(t,{ack:mode!=='no-ack',drop:mode==='drop',denied:mode==='denied'});f.status();await settle(f.bots,f.id);
 if(mode==='stop')f.bots.stop(f.id);
 if(mode==='question')f.bots.append(f.id,{role:'bot',text:'Need a decision',question:{text:'Choose',options:['A','B']}});
 if(mode==='new-owner')f.bots.append(f.id,{role:'operator',text:'A different task now.'});
 if(mode==='provider-roundtrip'){f.bots.update(f.id,{provider:'claude'});f.bots.update(f.id,{provider:'codex'});}
 if(mode==='pause'){const b=f.bots.read(f.id);b.paused=true;f.bots.writeHelperState(b);}
 f.complete();await f.observe(f.bots)();await settle(f.bots,f.id);assert.equal(f.calls.length,2);
});


test('supported new-session enrollment without a helper session preserves exact original identity',async t=>{const f=await fixture(t,{unknownHelperSession:true});f.status();await settle(f.bots,f.id);assert.equal(f.ackResult.ok,true);f.complete();await f.observe(f.bots)();await settle(f.bots,f.id);assert.equal(f.calls.length,3);assert.equal(f.bots.read(f.id).ownerAssignments[f.first.claimId].core.helper.sessionId,null);});
test('double acknowledgment cannot replace or extend the first current-turn gate',async t=>{const f=await fixture(t,{doubleAck:true});f.status();await settle(f.bots,f.id);assert.equal(f.ackResult.ok,true);assert.equal(f.duplicateAck.ok,false);f.complete();await f.observe(f.bots)();await settle(f.bots,f.id);assert.equal(f.calls.length,3);});
for(const mode of ['initial-denied','denied-before-ack'])test(`no task return through ${mode}`,async t=>{const f=await fixture(t,{initialDenied:mode==='initial-denied',preDenied:mode==='denied-before-ack'});f.status();await settle(f.bots,f.id);assert.equal(f.ackResult.ok,false);f.complete();await f.observe(f.bots)();await settle(f.bots,f.id);assert.equal(f.calls.length,2);});
test('pending acknowledgment cannot dispatch and interrupted acknowledgment never arms on restart',async t=>{
 const f=await fixture(t,{holdStatus:true});f.status();for(let n=0;n<100&&!f.releaseStatus;n++)await new Promise(r=>setTimeout(r,5));
 assert.equal(f.ackResult.ok,true);assert.equal(f.bots.read(f.id).ownerAssignments[f.first.claimId].ack.state,'pending');
 f.complete();await f.observe(f.bots)();assert.equal(f.calls.length,2);
 const restarted=f.open();restarted.drain=()=>{};restarted.resumeInterrupted();
 assert.equal(restarted.read(f.id).ownerAssignments[f.first.claimId].ack.state,'interrupted');
 f.releaseStatus();await settle(f.bots,f.id);await f.observe(restarted)();assert.equal(f.calls.length,2);
});
for(const mode of ['helper-replacement','assignment-replacement','duplicate-original','tampered-core','changed-owner-text','expired','changed-generation','waiting-request','finished-request'])test(`retained original task refuses ${mode}`,async t=>{
 const f=await fixture(t);f.status();await settle(f.bots,f.id);assert.equal(f.ackResult.ok,true);
 const b=f.bots.read(f.id),recorded=b.ownerAssignments[f.first.claimId];
 if(mode==='tampered-core'){recorded.core.messageId='foreign';f.bots.writeHelperState(b);}
 if(mode==='expired')f.bots.now=()=>recorded.core.expiresAt+1;
 if(mode==='changed-generation')changeGeneration(f.bots,b,'changed',{helperState:true});
 if(mode==='waiting-request'||mode==='finished-request')record(f.first.requestIds.map(id=>({v:1,e:'status',id,status:mode==='waiting-request'?'waiting':'done',at:Date.now()})),{dir:f.bots.reqDir()});
 if(mode==='assignment-replacement')record(f.first.requestIds.map(id=>({v:1,e:'assign',id,pane:'worker',delivery:'replacement-delivery',at:Date.now()})),{dir:f.bots.reqDir()});
 if(mode==='helper-replacement'||mode==='duplicate-original'){const file=path.join(f.bots.folder(f.id),'helpers.json'),helpers=JSON.parse(fs.readFileSync(file));if(mode==='helper-replacement')helpers[0].at++;else helpers.push({...helpers[0]});fs.writeFileSync(file,JSON.stringify(helpers));}
 if(mode==='changed-owner-text'){const file=path.join(f.bots.folder(f.id),'chat.jsonl'),rows=f.bots.strictTaskChat(f.id);rows.findLast(row=>row.role==='operator').text='Cancel original work';fs.writeFileSync(file,rows.map(row=>JSON.stringify(row)).join('\n')+'\n');}
 f.complete();await f.observe(f.bots)();await settle(f.bots,f.id);assert.equal(f.calls.length,2);
});
test('claimed return interrupted by restart never spends the original capability twice',async t=>{
 const f=await fixture(t);f.status();await settle(f.bots,f.id);f.complete();let release;
 f.bots.run=async()=>new Promise(resolve=>{release=resolve;});await f.observe(f.bots)();assert.equal(typeof release,'function');
 const restarted=f.open();restarted.resumeInterrupted();assert.equal(restarted.read(f.id).ownerAssignments[f.first.claimId].claim.helperReturn.state,'interrupted');
 release({text:'STALE_RETURN_MUST_NOT_APPEAR'});await settle(f.bots,f.id);await f.observe(restarted)();assert.equal(f.calls.length,2);
 assert.equal(restarted.messages(f.id).some(row=>String(row.text).includes('STALE_RETURN_MUST_NOT_APPEAR')),false);
});

test('each later status turn needs its own clean gate without extending original authority or expiry',async t=>{
 const f=await fixture(t);f.status();await settle(f.bots,f.id);const firstAck=structuredClone(f.bots.read(f.id).ownerAssignments[f.first.claimId].ack);
 f.status();await settle(f.bots,f.id);assert.equal(f.ackResult.ok,true);const saved=f.bots.read(f.id).ownerAssignments[f.first.claimId];
 assert.notEqual(saved.ack.ownerMessageId,firstAck.ownerMessageId);assert.deepEqual(saved.acknowledgments,[firstAck]);assert.equal(saved.claim.helperReturn.expiresAt,f.first.helperReturn.expiresAt);
 f.complete();await f.observe(f.bots)();await settle(f.bots,f.id);await f.observe(f.bots)();assert.equal(f.calls.length,4);
 assert.deepEqual(f.calls[3].scope.requestIds,f.first.requestIds);
});

for(const mode of ['success','wrapped','wrapped-injected','foreign-id','injected','unrelated','unfinished','failed'])test(`acknowledgment command tool ordering preserves ${mode} settlement`,async t=>{
 const f=await fixture(t,{reviewTool:mode});f.status();await settle(f.bots,f.id);
 assert.equal(f.ackResult.ok,['success','wrapped','unfinished','failed'].includes(mode));
 f.complete();await f.observe(f.bots)();await settle(f.bots,f.id);assert.equal(f.calls.length,['success','wrapped'].includes(mode)?3:2);
});
