import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bots, runBrain } from '../bridge/bots.mjs';
import { issueBotCaller, BOT_CALLER_TOKEN_ENV } from '../../scripts/lib/bot-caller.mjs';
import { recordHelper } from '../../scripts/termfleet-team.mjs';
import { createManualHelperReturnObserver } from '../bridge/helper-manual-return.mjs';
const settle=async f=>{const deadline=Date.now()+5000;while(f.bots.running.has(f.id)&&Date.now()<deadline)await new Promise(r=>setTimeout(r,5));const bot=f.bots.read(f.id);assert.equal(f.bots.running.has(f.id),false,JSON.stringify({state:bot?.state,inflight:bot?.inflight?.issuingTurnId??null,taskState:bot?.agentTask?.state,returnState:bot?.agentTask?.helperReturn?.state}));};
async function fixture(t,{optIn=true,denied=false,realProcess=false,toolState='completed',helperRows=null}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-manual-return-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const authority={base:path.join(root,'callers')};
 const bots=new Bots({dir:path.join(root,'bots'),fill:()=>null,callerIssuer:input=>issueBotCaller(input,authority),providerGate:()=>{}});
 bots.requirementsDir=path.join(root,'requirements');bots.preflight=()=>({ok:true});bots.terminalDigest=()=>'';bots.liveNow=()=>null;
 const {bot}=bots.create({name:'Manual fixture',cwd:root,provider:'codex',fallback:null});const id=bot.id;
 const saved=bots.read(id);saved.active='codex';saved.fallback=null;bots.write(saved);
 const pane={id:'worker',provider:'codex',sessionId:'worker-session',alive:true,turn:'idle',producing:false,pendingTools:false};let calls=0;
 bots.run=async(runner,text,options)=>{
  calls++;
  if(calls===1){
   assert.equal(recordHelper({paneId:pane.id,provider:'codex',sessionId:pane.sessionId,task:'Exact worker task',completionEnrollment:{source:'fixture-source',cursor:0}},{[BOT_CALLER_TOKEN_ENV]:runner.callerToken},authority),true);
   if(denied)options.onEvent({outcome:{id:'declined',name:'command_execution',ok:false,denied:true}});
   return {text:'Worker is still completing the original task.'};
  }
  assert.match(text,/Exact helper return/);return {text:'The original worker result was independently checked.'};
 };
 if(realProcess){
  const config=path.join(root,'process-fixture.json');
  fs.writeFileSync(config,JSON.stringify({toolState,teamModule:new URL('../../scripts/termfleet-team.mjs',import.meta.url).href,authority:authority.base,artifact:path.join(root,'artifact'),invocations:path.join(root,'invocations.jsonl')}));
  bots.run=(runner,text,options)=>{calls++;return runBrain(runner,text,{...options,onUsage:()=>{},bins:{codex:fileURLToPath(new URL('./fixtures/manual-return-cli.mjs',import.meta.url))},env:{TF_MANUAL_RETURN_FIXTURE:config,TERMFLEET_GENTLE_BRAINS:'0'}});};
 }
 const input={id,text:'Perform one isolated task with one helper and verify its result.',sendId:'manual-return-once',expected:{generationId:bot.generationId,ownerMessageId:null,provider:'codex',requireIdle:true,requireEmpty:true},...(optIn?{helperReturn:'one-return-v1'}:{})};
 assert.equal(bots.agentTask(input).ok,true);await settle({bots,id});
 const helper=JSON.parse(fs.readFileSync(path.join(bots.folder(id),'helpers.json'),'utf8'))[0];
 if(helperRows)fs.writeFileSync(path.join(bots.folder(id),'helpers.json'),JSON.stringify(helperRows(helper)));
 const identity={botId:id,paneId:pane.id,incarnation:String(helper.at),provider:'codex',sessionId:pane.sessionId,turnId:'worker-turn',kind:'completion'};
 const receipt=bots.acceptHelperEvent(id,{identity,text:'Exact immutable worker result',enrollmentKey:'fixture',enrollment:{cursor:10}},{observationOnly:true});
 const state={question:null,draining:false,activeTurn:null,more:false};
 const observe=()=>createManualHelperReturnObserver({automatic:{get draining(){return state.draining;}},bots,currentPanes:async()=>({daemon:true,panes:[pane]}),readQuestion:async()=>state.question,readLifecycle:()=>({source:'fixture-source',cursor:10,activeTurn:state.activeTurn,more:state.more,completions:[{turnId:'worker-turn'}]})})();
 return{bots,id,root,authority,input,helper,pane,receipt,identity,state,observe,get calls(){return calls;}};
}

test('new intake-time return runs once under global automatic pause without draining unrelated queues',async t=>{
 const f=await fixture(t);assert.equal(f.calls,1);await f.observe();await settle(f);
 assert.equal(f.calls,2);assert.equal(f.bots.read(f.id).agentTask.helperReturn.state,'produced-unverified');
 await f.observe();assert.equal(f.calls,2);
 assert.equal(f.bots.read(f.id).queued,undefined);assert.equal(f.bots.messages(f.id).filter(r=>r.role==='operator').length,0);
 assert.equal(f.bots.agentTask({...f.input,helperReturn:undefined}).ok,false,'replay binds opt-in capability');
 const restored=new Bots({dir:f.bots.dir});restored.requirementsDir=f.bots.reqDir();restored.drain=()=>{throw Error('No replay');};restored.resumeInterrupted();assert.equal(restored.read(f.id).agentTask.helperReturn.state,'produced-unverified');
});
for(const mode of ['no-opt-in','parent-denial','stop','new-owner','pending-question','helper-question','new-helper-turn','changed-session','draining','queue','foreign-enrollment','expired','restart-claimed'])test(`manual return refuses ${mode}`,async t=>{
 const f=await fixture(t,{optIn:mode!=='no-opt-in',denied:mode==='parent-denial'});
 if(mode==='stop')f.bots.stop(f.id);
 if(mode==='new-owner')f.bots.append(f.id,{role:'operator',text:'Cancel original work.'});
 if(mode==='pending-question')f.bots.append(f.id,{role:'bot',text:'',question:{text:'Real approval?',options:['One','Two']}});
 if(mode==='helper-question')f.state.question={text:'Permission required'};
 if(mode==='new-helper-turn')f.state.activeTurn='new-turn';
 if(mode==='changed-session')f.pane.sessionId='different-session';
 if(mode==='draining')f.state.draining=true;
 if(mode==='queue'){const b=f.bots.read(f.id);b.queued=['unrelated'];f.bots.writeHelperState(b);}
 if(mode==='foreign-enrollment'){const helper={...f.helper,parentCaller:{...f.helper.parentCaller,issuingTurnId:'foreign'}};fs.writeFileSync(path.join(f.bots.folder(f.id),'helpers.json'),JSON.stringify([helper]));}
 if(mode==='expired'){const b=f.bots.read(f.id);b.agentTask.helperReturn.expiresAt=Date.now()-1;f.bots.writeHelperState(b);}
 if(mode==='restart-claimed'){const b=f.bots.read(f.id);b.agentTask.helperReturn.state='claimed';b.inflight={agentTask:true,returnEventId:f.receipt.eventId};f.bots.writeHelperState(b);const restored=new Bots({dir:f.bots.dir});restored.resumeInterrupted();}
 await f.observe();await settle(f);assert.equal(f.calls,1);
});

test('actual offline CLI enrollment and verification crosses a host restart once with no global admission',async t=>{
 const f=await fixture(t,{realProcess:true});assert.equal(f.calls,1);
 const reopened=new Bots({dir:f.bots.dir,fill:()=>null,callerIssuer:input=>issueBotCaller(input,f.authority),providerGate:()=>{}});
 reopened.requirementsDir=f.bots.reqDir();reopened.preflight=()=>({ok:true});reopened.terminalDigest=()=>'';reopened.liveNow=()=>null;reopened.run=f.bots.run;
 reopened.resumeInterrupted();
 const observe=createManualHelperReturnObserver({automatic:{paused:true,draining:false},bots:reopened,currentPanes:async()=>({daemon:true,panes:[f.pane]}),readQuestion:async()=>null,readLifecycle:()=>({source:'fixture-source',cursor:10,activeTurn:null,more:false,completions:[{turnId:'worker-turn'}]})});
 await observe();await settle({bots:reopened,id:f.id});await observe();assert.equal(f.calls,2);
 assert.match(reopened.messages(f.id).findLast(row=>row.role==='bot').text,/independently read and verified/);
 const history=fs.readFileSync(path.join(f.root,'invocations.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 assert.deepEqual(history.map(row=>row.returning),[false,true]);
 const again=new Bots({dir:f.bots.dir});again.resumeInterrupted();assert.equal(again.read(f.id).agentTask.helperReturn.state,'produced-unverified');
});

for(const correction of ['stop','new-owner'])test(`a ${correction} during the actual return suppresses stale publication`,async t=>{
 const f=await fixture(t);let release;f.bots.run=async()=>new Promise(resolve=>{release=resolve;});
 await f.observe();assert.equal(typeof release,'function');
 if(correction==='stop')f.bots.stop(f.id);else f.bots.append(f.id,{role:'operator',text:'New exact owner correction.'});
 release({text:'STALE_RETURN_MUST_NOT_APPEAR'});await settle(f);
 assert.equal(f.bots.messages(f.id).some(row=>String(row.text).includes('STALE_RETURN_MUST_NOT_APPEAR')),false);
});

test('a later helper completion cannot replace the exact first capability-bound return',async t=>{
 const f=await fixture(t),saved=f.bots.read(f.id);assert.equal(saved.agentTask.helperReturn.eventId,f.receipt.eventId);
 const laterIdentity={...f.identity,turnId:'later-worker-turn'};
 f.bots.acceptHelperEvent(f.id,{identity:laterIdentity,text:'Later unrelated result',enrollmentKey:'fixture',enrollment:{cursor:20}},{observationOnly:true});
 const observe=createManualHelperReturnObserver({automatic:{paused:true,draining:false},bots:f.bots,currentPanes:async()=>({daemon:true,panes:[f.pane]}),readQuestion:async()=>null,readLifecycle:()=>({source:'fixture-source',cursor:20,activeTurn:null,more:false,completions:[{turnId:'worker-turn'},{turnId:'later-worker-turn'}]})});
 await observe();await settle(f);assert.equal(f.calls,1);assert.equal(f.bots.read(f.id).agentTask.helperReturn.eventId,f.receipt.eventId);
});

for(const toolState of ['pending','declined','unknown-id'])test(`actual CLI ${toolState} tool prevents the helper return`,async t=>{
 const f=await fixture(t,{realProcess:true,toolState});
 assert.equal(f.bots.read(f.id).agentTask.helperReturn.state,'blocked');
 await f.observe();await settle(f);assert.equal(f.calls,1);
});

for(const realProcess of [false,true])test(`agent-task return selects its exact original amid historical and follow rows (CLI process ${realProcess})`,async t=>{
 const f=await fixture(t,{realProcess,helperRows:helper=>[
  {...helper,paneId:'old-worker',parentCaller:{...helper.parentCaller,issuingTurnId:'old-parent-turn'},ended:helper.at-1},
  helper,{...helper,followed:true,at:helper.at+1},
 ]});
 assert.equal(f.bots.read(f.id).agentTask.helperReturn.eventId,f.receipt.eventId);
 await f.observe();await settle(f);await f.observe();assert.equal(f.calls,2);
 assert.equal(f.bots.read(f.id).agentTask.helperReturn.state,'produced-unverified');
 assert.equal(f.bots.messages(f.id).some(row=>row.role==='operator'),false);
});
