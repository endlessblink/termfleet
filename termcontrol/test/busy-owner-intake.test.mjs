import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Bots} from '../bridge/bots.mjs';
import {workflowScopeCurrent,ownerBatchCurrent} from '../../scripts/lib/bot-caller.mjs';

async function fixture(t,{session="known-parent-session",nextResult={text:'The exact new request was examined.'}}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-busy-owner-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const calls=[],callers=[],snapshots=[];let release,event;
 const bots=new Bots({dir:path.join(root,'bots'),fill:()=>null,callerIssuer:input=>{callers.push(input);snapshots.push({bot:bots.read(input.id),chat:bots.strictTaskChat(input.id)});return null;},run:async(runner,text,options)=>{event=options.onEvent;calls.push({runner,text});if(calls.length===1)return new Promise(r=>{release=r;});return nextResult;}});
 bots.ownerWordsBase=path.join(root,'owner');bots.requirementsDir=path.join(root,'requirements');bots.preflight=()=>({ok:true});bots.terminalDigest=()=>'';bots.liveNow=()=>null;bots.returnIfReset=()=>{};bots.freshStartIfFull=()=>{};
 const {bot}=bots.create({name:'Busy request fixture',cwd:root,provider:'codex',fallback:null});const saved=bots.read(bot.id);saved.sessions.codex=session;bots.write(saved);
 const initial=bots.send(bot.id,'Inspect the existing isolated project task.',{owner:true,sendId:'initial-owner-task'});assert.equal(initial.ok,true);
 for(let n=0;n<50&&!release;n++)await new Promise(r=>setTimeout(r,1));assert.equal(typeof release,'function');
 const send=()=>bots.send(bot.id,'Create and verify a separate isolated report with a helper.',{owner:true,sendId:'busy-owner-task-once'});
 const settle=async()=>{for(let n=0;n<200&&bots.running.has(bot.id);n++)await new Promise(r=>setTimeout(r,2));};
 return{root,bots,id:bot.id,calls,callers,snapshots,send,settle,event:ev=>event(ev),release:()=>release({text:'The original inspection finished.'})};
}

test('busy genuine request is durably queued without steer, then receives only its own fresh caller scope',async t=>{
 const f=await fixture(t),receipt=f.send();assert.equal(receipt.ok,true);const saved=f.bots.read(f.id);
 assert.equal(saved.ownerTaskIntake?.state,'pending','intake is a durable receipt, never a same-turn grant');
 assert.equal(saved.ownerTaskIntake.messageId,receipt.message.id);assert.notEqual(saved.ownerTaskReturn.messageId,receipt.message.id);
 assert.equal(saved.queued.length,1);assert.deepEqual(saved.queued,f.bots.queues.get(f.id));
 assert.equal(fs.existsSync(path.join(f.bots.folder(f.id),'steer')),false);
 assert.equal(f.bots.send(f.id,'ignored replay',{owner:true,sendId:'busy-owner-task-once'}).repeated,true);assert.equal(f.calls.length,1);
 f.release();await f.settle();assert.equal(f.calls.length,2);
 const claim=f.bots.read(f.id).ownerTaskReturn;assert.equal(claim.messageId,receipt.message.id);assert.equal(f.callers[1].workflowScope.originMessageId,receipt.message.id);
 assert.deepEqual(f.callers[1].workflowScope.requestIds,claim.requestIds);assert.notEqual(f.callers[0].issuingTurnId,f.callers[1].issuingTurnId);
 assert.equal(f.bots.messages(f.id).filter(r=>r.id===receipt.message.id).length,1);
});

for(const mode of ['stop','new-owner','provider','session','question','per-bot-pause','closing'])test(`busy intake cannot promote after ${mode}`,async t=>{
 const f=await fixture(t);f.send();const b=f.bots.read(f.id);
 if(mode==='stop')f.bots.stop(f.id);
 if(mode==='new-owner')f.bots.append(f.id,{role:'operator',text:'A newer owner correction supersedes that task.'});
 if(mode==='provider'){b.active='claude';f.bots.write(b);}
 if(mode==='session'){b.sessions.codex='replacement-session';f.bots.write(b);}
 if(mode==='question')f.bots.append(f.id,{role:'bot',text:'',question:{text:'May I publish this unrelated material?',options:['Approve','No']}});
 if(mode==='per-bot-pause'){b.paused=true;f.bots.write(b);}
 if(mode==='closing')f.bots.closing=true;
 f.release();await f.settle();assert.equal(f.calls.length,1,'no fresh execution may occur after the scope/admission changed');
});

test('restart retains a busy receipt and exact queue but does not automatically replay it',async t=>{
 const f=await fixture(t);f.send();const before=f.bots.read(f.id);assert.equal(before.ownerTaskIntake?.state,'pending');
 const reopened=new Bots({dir:f.bots.dir,run:async()=>{throw Error('Restart must never execute this receipt');}});reopened.ownerWordsBase=f.bots.ownerWordsBase;reopened.requirementsDir=f.bots.requirementsDir;
 reopened.resumeInterrupted();assert.deepEqual(reopened.read(f.id).ownerTaskIntake,before.ownerTaskIntake);assert.deepEqual(reopened.read(f.id).queued,before.queued);
 f.bots.stop(f.id);f.release();await f.settle();
});

for(const mode of ['mutated-queue','generation','provider-away-back'])test(`busy receipt retains but refuses ${mode}`,async t=>{
 const f=await fixture(t);f.send();const original=f.bots.read(f.id).ownerTaskIntake;
 if(mode==='two-requests')f.bots.send(f.id,'Inspect a different isolated report before continuing.',{owner:true,sendId:'second-busy-request'});
 if(mode==='mutated-queue'){f.bots.queues.set(f.id,['Unrelated queue content']);}
 if(mode==='generation'){const b=f.bots.read(f.id);b.generationId='changed-generation';f.bots.write(b);}
 if(mode==='provider-away-back'){f.bots.update(f.id,{provider:'claude'});f.bots.update(f.id,{provider:'codex'});}
 f.release();await f.settle();assert.equal(f.calls.length,1);assert.ok(f.bots.read(f.id).ownerTaskIntake);assert.notEqual(f.bots.read(f.id).ownerTaskReturn.messageId,original.messageId);
 assert.ok(f.bots.read(f.id).queued.length,'held exact work remains durable rather than silently launched');
});

test('exact original-turn first host session binding preserves and binds pending receipt once',async t=>{
 const f=await fixture(t,{session:null});const receipt=f.send();assert.equal(f.bots.read(f.id).ownerTaskIntake.sessionId,null);
 const prior=f.bots.read(f.id).ownerTaskIntake.priorTurnId;f.event({session:'first-host-session'});
 const saved=f.bots.read(f.id).ownerTaskIntake;assert.equal(saved.messageId,receipt.message.id);assert.equal(saved.sessionId,'first-host-session');
 assert.deepEqual(saved.sessionBinding,{issuingTurnId:prior,initialSessionId:null});f.release();await f.settle();assert.equal(f.calls.length,2);
 assert.equal(f.callers[1].sessionId,'first-host-session');assert.equal(f.callers[1].workflowScope.originMessageId,receipt.message.id);
});

test('missing first host session never authorizes a null-session receipt',async t=>{const f=await fixture(t,{session:null});f.send();f.release();await f.settle();assert.equal(f.calls.length,1);assert.equal(f.bots.read(f.id).ownerTaskIntake.state,'pending');});

for(const mode of ['active-claude','invalid-fallback','protected-owner-return'])test(`unsupported busy lane retains existing delivery for ${mode}`,async t=>{
 const f=await fixture(t);let side=0;f.bots.side=()=>{};f.bots.sideAnswer=()=>{side++;};
 const b=f.bots.read(f.id);if(mode==='active-claude')b.active='claude';if(mode==='invalid-fallback')b.fallback=b.provider;f.bots.write(b);
 if(mode==='protected-owner-return')f.bots.running.get(f.id).ownerWorkflow=true;
 const received=f.send();assert.equal(received.ok,true);assert.equal(side,1);assert.equal(f.bots.read(f.id).ownerTaskIntake,undefined);
 f.bots.stop(f.id);f.release();await f.settle();
});

for(const mode of ['write-failure','unconfirmed-readback'])test(`busy intake ${mode} never dispatches the saved request`,async t=>{
 const f=await fixture(t),write=f.bots.writeHelperState.bind(f.bots);let once=true;
 f.bots.writeHelperState=b=>{if(once&&b.ownerTaskIntake){once=false;if(mode==='write-failure')throw Error('EROFS');write(b);throw Error('Readback unavailable');}return write(b);};
 const received=f.send();assert.equal(received.ok,false);assert.equal(received.held,true);assert.equal(f.calls.length,1);
 f.release();await f.settle();assert.equal(f.calls.length,1);assert.equal(f.bots.messages(f.id).filter(r=>r.role==='operator').length,2);
});

for(const count of [2,3])test(`exact ${count}-message busy batch gets one fresh caller with per-origin scope`,async t=>{
 const f=await fixture(t),accepted=[f.send()];
 for(let n=1;n<count;n++)accepted.push(f.bots.send(f.id,`Verify separate private report number ${n}.`,{owner:true,sendId:`busy-batch-${n}`}));
 const receipt=f.bots.read(f.id).ownerTaskIntake;
 assert.equal(receipt.origins.length,count);f.release();await f.settle();assert.equal(f.calls.length,2);
 const claim=f.bots.read(f.id).ownerTaskReturn;assert.equal(claim.messageId,accepted.at(-1).message.id);
 assert.deepEqual(claim.ownerBatch.origins.map(x=>x.messageId),accepted.map(x=>x.message.id));
 assert.deepEqual(f.callers[1].workflowScope.requestIds,claim.ownerBatch.origins.flatMap(x=>x.requestIds));
 assert.ok(accepted.every(r=>f.calls[1].text.includes(r.message.text)));
});

for(const mode of ['unchanged','foreign-origin','changed-origin','deleted-origin','routed-origin','missing-origin','duplicate-origin','reordered','union-changed','new-outside-owner'])test(`batch caller validates every original: ${mode}`,async t=>{
 const f=await fixture(t);f.send();f.bots.send(f.id,'Also verify a second isolated report.',{owner:true,sendId:'batch-scope-second'});f.release();await f.settle();
 const {bot,chat}=structuredClone(f.snapshots[1]),record=f.callers[1],claim=bot.ownerTaskReturn;
 if(mode==='foreign-origin')claim.ownerBatch.origins[0].messageId='foreign';
 if(mode==='changed-origin')chat.find(r=>r.id===claim.ownerBatch.origins[0].messageId).text='Changed original';
 if(mode==='deleted-origin')chat.find(r=>r.id===claim.ownerBatch.origins[0].messageId).deleted=true;
 if(mode==='routed-origin')chat.find(r=>r.id===claim.ownerBatch.origins[0].messageId).from={id:'other'};
 if(mode==='missing-origin')chat.splice(chat.findIndex(r=>r.id===claim.ownerBatch.origins[0].messageId),1);
 if(mode==='duplicate-origin')claim.ownerBatch.origins.push(claim.ownerBatch.origins[0]);
 if(mode==='reordered')claim.ownerBatch.origins.reverse();
 if(mode==='union-changed')claim.ownerBatch.origins[0].requestIds=['R-999'];
 if(mode==='new-outside-owner')chat.push({id:'new-owner',role:'operator',text:'Stop that work.'});
 assert.equal(workflowScopeCurrent(record,bot,chat),mode==='unchanged');
});

test('clean predecessor settlement recovers undispatched exact busy batch after restart',async t=>{
 const f=await fixture(t);f.send();f.bots.send(f.id,'Also verify the next isolated report.',{owner:true,sendId:'restart-batch-second'});
 const write=f.bots.writeHelperState.bind(f.bots);f.bots.writeHelperState=b=>{write(b);if(b.ownerTaskIntake?.settlement)f.bots.closing=true;};
 f.release();await f.settle();assert.equal(f.calls.length,1);const saved=f.bots.read(f.id);assert.equal(saved.ownerTaskIntake.state,'pending');assert.equal(saved.ownerTaskIntake.settlement.clean,true);
 const calls=[],reopened=new Bots({dir:f.bots.dir,fill:()=>null,callerIssuer:input=>{calls.push(input);return null;},run:async()=>({text:'The saved exact batch was examined.'})});
 reopened.ownerWordsBase=f.bots.ownerWordsBase;reopened.requirementsDir=f.bots.requirementsDir;reopened.preflight=()=>({ok:true});reopened.terminalDigest=()=>'';reopened.liveNow=()=>null;reopened.returnIfReset=()=>{};reopened.freshStartIfFull=()=>{};
 assert.equal(reopened.busyOwnerSettlementCurrent(reopened.read(f.id),reopened.read(f.id).ownerTaskIntake),true,'settlement exact');
 assert.equal(reopened.busyOwnerTaskReady(f.id,reopened.read(f.id).queued),true,JSON.stringify({state:reopened.read(f.id),closing:reopened.closing}));
 assert.equal(reopened.list().some(b=>b.id===f.id),true,'reopened list includes fixture');
 assert.equal(reopened.busyOwnerTaskReady(f.id,reopened.read(f.id).queued),true,'readiness after summary');
 assert.equal(reopened.resumeInterrupted(),1);for(let n=0;n<100&&reopened.running.has(f.id);n++)await new Promise(r=>setTimeout(r,2));
 assert.equal(calls.length,1,JSON.stringify({bot:reopened.read(f.id),chat:reopened.messages(f.id).slice(-2)}));assert.deepEqual(calls[0].workflowScope.requestIds,saved.ownerTaskIntake.origins.flatMap(x=>x.requestIds));assert.equal(reopened.read(f.id).ownerTaskIntake.state,'admitted');
 assert.equal(reopened.resumeInterrupted(),0);assert.equal(calls.length,1);
});

for(const mode of ['killed','limit','error','stopped'])test(`dispatched busy batch ${mode} is retained uncertain, never automatically repeated`,async t=>{
 const f=await fixture(t,{nextResult:mode==='error'?{error:'Synthetic scoped failure'}:{[mode]:true}});f.send();f.release();await f.settle();
 assert.equal(f.calls.length,2,'one original turn and one batch attempt only');
 const b=f.bots.read(f.id);assert.equal(b.ownerTaskIntake.state,'admitted');assert.equal(b.ownerTaskReturn.helperReturn.state,'interrupted');
 const reopened=new Bots({dir:f.bots.dir,run:async()=>{throw Error('uncertain input replayed');}});assert.equal(reopened.resumeInterrupted(),0);
});

for(const mode of ['missing-settlement','unclean','wrong-predecessor','generation','session','provider','stop','new-owner','paused','queue-changed','already-admitted'])test(`restart refuses retained batch after ${mode}`,async t=>{
 const f=await fixture(t);f.send();const write=f.bots.writeHelperState.bind(f.bots);f.bots.writeHelperState=b=>{write(b);if(b.ownerTaskIntake?.settlement)f.bots.closing=true;};
 f.release();await f.settle();const b=f.bots.read(f.id),receipt=b.ownerTaskIntake;
 if(mode==='missing-settlement')delete receipt.settlement;
 if(mode==='unclean')receipt.settlement.clean=false;
 if(mode==='wrong-predecessor')receipt.settlement.priorTurnId='different-turn';
 if(mode==='generation')b.generationId='replacement-generation';
 if(mode==='session')b.sessions.codex='replacement-session';
 if(mode==='provider')b.active='claude';
 if(mode==='stop')b.coordinationReportStopId='new-stop';
 if(mode==='new-owner')f.bots.append(f.id,{role:'operator',text:'Newer independent request.'});
 if(mode==='paused')b.paused=true;
 if(mode==='queue-changed')b.queued.push('Unbound extra work');
 if(mode==='already-admitted')receipt.state='admitted';
 write(b);let calls=0;const reopened=new Bots({dir:f.bots.dir,fill:()=>null,run:async()=>{calls++;return{text:'Unexpected replay'};}});
 reopened.ownerWordsBase=f.bots.ownerWordsBase;reopened.requirementsDir=f.bots.requirementsDir;
 assert.equal(reopened.resumeInterrupted(),0);await new Promise(r=>setTimeout(r,2));assert.equal(calls,0);assert.deepEqual(reopened.read(f.id).queued,b.queued,'exact queued work retained');
});

for(const mode of ['failed','denied','pending'])test(`unclean predecessor ${mode} tool never supplies restart settlement`,async t=>{
 const f=await fixture(t);f.send();f.event({step:{id:'predecessor-tool',name:'private_fixture'}});
 if(mode!=='pending')f.event({outcome:{id:'predecessor-tool',name:'private_fixture',ok:false,...(mode==='denied'?{denied:true}:{})}});
 f.release();await f.settle();assert.equal(f.calls.length,1);assert.equal(f.bots.read(f.id).ownerTaskIntake.settlement,undefined);
 const reopened=new Bots({dir:f.bots.dir,run:async()=>{throw Error('unclean predecessor replayed');}});assert.equal(reopened.resumeInterrupted(),0);
});

test('an internal nudge in the queue does not keep the owner message waiting for ever (Noam 9 Nov)',async t=>{
 const f=await fixture(t);f.send();
 f.bots.queues.get(f.id).unshift('[Closing reply needed] Your last turn ended without any written reply.');
 f.release();await f.settle();assert.equal(f.calls.length,2,'the owner request must run');
});
