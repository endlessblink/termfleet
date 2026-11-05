import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Bots} from '../../bridge/bots.mjs';
import {issueBotCaller,resolveBotCaller} from '../../../scripts/lib/bot-caller.mjs';
import {createOwnerReportDispatcher} from '../../bridge/owner-report-dispatcher.mjs';
import {captureOwnerFollowCheckpoint,readOwnerFollowCompletion} from '../../bridge/owner-follow-completion.mjs';
import {reportIntentObservation} from '../../bridge/owner-report-intent.mjs';

export async function assignedReportFixture(t,{policy,assertion,BotsClass=Bots,result=assertion}={}) {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-checked-report-')),lifecycle=path.join(root,'worker.jsonl');
 const auth={base:path.join(root,'callers')},effects=[];let ready,release,caller,body,outcome;
 const started=new Promise(resolve=>{ready=resolve;}),finish=new Promise(resolve=>{release=resolve;});
 fs.writeFileSync(lifecycle,JSON.stringify({type:'session_meta',payload:{id:'worker-session'}})+'\n');
 const pane=()=>({id:'worker',provider:'codex',sessionId:'worker-session',runtimeRunId:'exclusive-run',alive:true,turn:'idle',pendingTools:false,
  providerPresence:{state:'running',provider:'codex',sessionId:'worker-session',runtimeRunId:'exclusive-run',rootPid:100,rootStartTime:'1000',pid:101,startTime:'1001',observedAt:Date.now()}});
 const bots=new BotsClass({dir:path.join(root,'bots'),fill:()=>null,providerGate:()=>{},callerIssuer:input=>issueBotCaller(input,auth),run:async(runner,_text,{onEvent})=>{
  onEvent({session:'parent-session'});caller=resolveBotCaller({TERMFLEET_BOT_CALLER_TOKEN:runner.callerToken},auth);
  const claim=bots.read(caller.id).ownerTaskReturn;
  body={assignmentId:claim.claimId,paneId:'worker',deliveryId:'D-123456ab',requestIds:[...claim.requestIds],text:'Return the exact bounded assertion after checking the work.'};
  const dispatch=createOwnerReportDispatcher({bots,currentPanes:async()=>({daemon:true,panes:[pane()]}),
   captureCheckpoint:p=>captureOwnerFollowCheckpoint(p,{file:lifecycle}),reportPolicyFor:()=>policy,
   readPrompt:async(_p,phase)=>({clear:true,draft:phase==='enter'?effects[0].data.slice(6,-6):''}),hasHeld:()=>false,sleep:async()=>{},
   write:async request=>{effects.push(request);if(request.data==='\r'){
    const row=payload=>JSON.stringify({type:'event_msg',timestamp:'2026-11-05T00:00:00Z',payload})+'\n';
    fs.appendFileSync(lifecycle,row({type:'task_started',turn_id:'exact-work'})+row({type:'user_message',message:effects[0].data.slice(6,-6)})+row({type:'task_complete',turn_id:'exact-work',last_agent_message:result}));
   }return {ok:true,value:{ok:true}};}});
  outcome=await dispatch(caller,body);
  const bot=bots.read(caller.id),record=bot.ownerAssignments[claim.claimId],helper=JSON.parse(fs.readFileSync(path.join(bots.folder(caller.id),'helpers.json'),'utf8'))[0];
  const observation=readOwnerFollowCompletion(helper,pane(),{file:lifecycle});
  record.reportObservation=reportIntentObservation(record.reportIntent,observation);
  assert.equal(bots.writeHelperState(bot),true);ready();await finish;return {text:'The bounded report operation finished.'};
 }});
 bots.ownerWordsBase=path.join(root,'owner');bots.requirementsDir=path.join(root,'requests');bots.preflight=()=>({ok:true});bots.terminalDigest=()=>'';bots.liveNow=()=>null;bots.returnIfReset=()=>{};bots.freshStartIfFull=()=>{};
 const {bot}=bots.create({name:'Private checked report',cwd:root,provider:'codex',fallback:null});
 t.after(async()=>{release();for(let n=0;n<200&&bots.running.has(bot.id);n++)await new Promise(resolve=>setTimeout(resolve,5));fs.rmSync(root,{recursive:true,force:true});});
 bots.send(bot.id,assertion,{owner:true,sendId:'original'});
 await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(Error('Private report fixture did not start')),5000).unref())]);
 assert.equal(outcome.ok,true,outcome.message);assert.equal(effects.length,2);
 return {bots,id:bot.id,caller,body,effects,root,end:async()=>{release();for(let n=0;n<200&&bots.running.has(bot.id);n++)await new Promise(resolve=>setTimeout(resolve,5));assert.equal(bots.running.has(bot.id),false);}};
}
