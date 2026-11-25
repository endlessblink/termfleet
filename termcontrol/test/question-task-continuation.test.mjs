import {loadLedger,stopProblem,itemsView} from '../bridge/requirements.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Bots} from '../bridge/bots.mjs';
import {questionBudgetCurrent,questionContinuationCurrent,questionTaskDigest} from '../../scripts/lib/question-task-binding.mjs';
import {workflowScopeCurrent} from '../../scripts/lib/bot-caller.mjs';
import {assignmentClaim,assignmentDigest} from '../../scripts/lib/owner-assignment.mjs';
import {pendingChatQuestions} from '../bridge/question-state.mjs';
import { changeGeneration } from './fixtures/change-generation.mjs';

// Prospective contract only. All saved messages and the injected runner are private fixtures.
const question='[question]\nWhich meals should the weekly plan cover?\n- Breakfast, lunch, dinner and snacks\n- Dinner only\n[/question]';
async function settled(bots,id){
 const until=Date.now()+5000;
 while(bots.running.has(id)&&Date.now()<until)await new Promise(r=>setTimeout(r,5));
 assert.equal(bots.running.has(id),false,'private synthetic turn must settle');
}
async function fixture(t,{genuine=true,firstResult=question,secondResult='The selected meal coverage is recorded.',firstEvent=null}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-question-task-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const calls=[],callers=[],snapshots=[];
 const bots=new Bots({dir:path.join(root,'bots'),fill:()=>null,
  callerIssuer:input=>{callers.push(structuredClone(input));snapshots.push({bot:bots.read(input.id),chat:bots.strictTaskChat(input.id)});return null;},
  run:async(_runner,text,options)=>{calls.push(text);if(calls.length===1 && firstEvent)firstEvent(options,bots);return{text:calls.length===1?firstResult:typeof secondResult==='function'?secondResult(calls.length):secondResult};}});
 bots.ownerWordsBase=path.join(root,'owner');bots.requirementsDir=path.join(root,'requirements');
 bots.preflight=()=>({ok:true});bots.terminalDigest=()=>'';bots.liveNow=()=>null;
 bots.returnIfReset=()=>{};bots.freshStartIfFull=()=>{};
 const {bot}=bots.create({name:'Private question task fixture',cwd:root,provider:'codex',fallback:null});
 const state=bots.read(bot.id);state.sessions.codex='fixture-parent-session';bots.write(state);
 const original=bots.send(bot.id,'Prepare an isolated weekly plan, asking for the missing meal preference first.',{owner:genuine,sendId:'original-task'});
 assert.equal(original.ok,true);await settled(bots,bot.id);
 const card=bots.messages(bot.id).findLast(row=>row.role==='bot'&&row.question);
 assert.ok(card,'real question parser must persist the synthetic question');
 return{root,bots,id:bot.id,calls,callers,snapshots,card,original,claim:structuredClone(bots.read(bot.id).ownerTaskReturn),
  answer:()=>bots.send(bot.id,'',{owner:true,answerTo:card.id,questionAnswer:{kind:'choice',optionId:`${card.id}:0`},sendId:'typed-answer'})};
}

test('prospective: host-generated question retains the original execution authority binding',async t=>{
 const f=await fixture(t);assert.ok(f.claim,'fixture has a genuine original host claim');
 const binding=f.card.questionTaskBinding;
 assert.ok(binding,'missing host question-to-original-task binding is the baseline defect');
 assert.equal(binding.claimId,f.claim.claimId);
 assert.equal(binding.generationId,f.claim.generationId);
 assert.deepEqual(binding.requestIds,f.claim.requestIds);
 assert.equal(binding.expiresAt,f.claim.helperReturn.expiresAt,'answer cannot renew original authority');
});

test('prospective: genuine typed answer delivers once and continues the original scoped task',async t=>{
 const f=await fixture(t),receipt=f.answer();assert.equal(receipt.ok,true);await settled(f.bots,f.id);
 assert.equal(f.calls.length,2,'answer already starts a normal turn; this is not total delivery blockage');
 assert.deepEqual(pendingChatQuestions(f.bots.strictTaskChat(f.id)),[]);
 const saved=f.bots.messages(f.id).find(row=>row.id===receipt.message.id);
 assert.equal(saved.answerTo,f.card.id);assert.equal(saved.questionAnswer.optionId,`${f.card.id}:0`);
 const scope=f.callers[1]?.workflowScope;
 assert.ok(scope,'accepted typed answer currently loses the original task workflow scope');
 assert.deepEqual(scope.requestIds,f.claim.requestIds,'answer capture adds no executable request IDs');
 assert.equal(scope.originMessageId,saved.id,'exact genuine answer is the current owner fence');
 assert.notEqual(f.callers[0].issuingTurnId,f.callers[1].issuingTurnId);
 const current=f.bots.read(f.id).ownerTaskReturn;
 assert.equal(current.helperReturn.expiresAt,f.claim.helperReturn.expiresAt);
 assert.equal(current.ownerBatch,undefined,'generic batch authority is unchanged');
 assert.deepEqual(current.questionContinuation.origins.map(o=>o.messageId),[f.original.message.id]);
 assert.equal(current.questionContinuation.answerId,saved.id);
 assert.equal(workflowScopeCurrent(f.callers[1],f.snapshots[1].bot,f.snapshots[1].chat,{ownerWordsBase:f.bots.ownerWordsBase}),true);
 assert.match(f.calls[1],/Prepare an isolated weekly plan/);
 assert.equal(f.bots.send(f.id,'',{owner:true,answerTo:f.card.id,questionAnswer:{kind:'choice',optionId:`${f.card.id}:0`},sendId:'typed-answer'}).repeated,true);
 assert.equal(f.calls.length,2,'receipt replay never executes another turn');
});

for(const mode of ['legacy-unbound','incidental-text','no-original-authority','dismissed','cancelled','expired','provider','session','generation','restart'])
 test(`baseline safety control: ${mode} cannot acquire original task continuation`,async t=>{
  const f=await fixture(t,{genuine:mode!=='no-original-authority'});
  const before=f.bots.read(f.id),claimId=before.ownerTaskReturn?.claimId;
  if(mode==='legacy-unbound'){
   const rows=f.bots.strictTaskChat(f.id).map(row=>{if(row.id!==f.card.id)return row;const {questionTaskBinding,...legacy}=row;return legacy;});
   fs.writeFileSync(path.join(f.bots.folder(f.id),'chat.jsonl'),rows.map(row=>JSON.stringify(row)+'\n').join(''));
   assert.equal(f.bots.messages(f.id).find(row=>row.id===f.card.id).questionTaskBinding,undefined);
  }
  if(mode==='dismissed')assert.equal(f.bots.resolveQuestion(f.id,f.card.id,'dismissed').ok,true);
  if(mode==='cancelled')f.bots.stop(f.id);
  if(mode==='expired'){before.ownerTaskReturn.helperReturn.expiresAt=Date.now()-1;f.bots.writeHelperState(before);}
  if(mode==='provider'){before.active='claude';f.bots.writeHelperState(before);}
  if(mode==='session'){before.sessions.codex='different-parent-session';f.bots.writeHelperState(before);}
  if(mode==='generation')changeGeneration(f.bots,before,'different-generation',{helperState:true});
  if(mode==='restart'){
   let runs=0;const reopened=new Bots({dir:f.bots.dir,run:async()=>{runs++;throw Error('Unexpected replay');}});
   reopened.ownerWordsBase=f.bots.ownerWordsBase;reopened.requirementsDir=f.bots.requirementsDir;
   assert.equal(reopened.resumeInterrupted(),0);assert.equal(runs,0);
   assert.equal(reopened.read(f.id).ownerTaskReturn?.claimId,claimId);return;
  }
  const receipt=mode==='incidental-text'?f.bots.send(f.id,'Breakfast, lunch, dinner and snacks',{owner:true,sendId:'incidental-option'}):f.answer();
  await settled(f.bots,f.id);
  if(mode==='dismissed')assert.equal(receipt.code,'question-closed');else assert.equal(receipt.ok,true);
  assert.equal(f.bots.read(f.id).ownerTaskReturn?.claimId,claimId,'existing authority must not silently be renewed or rebound');
  if(f.callers.length>1)assert.equal(f.callers.at(-1).workflowScope??null,null);
  if(mode==='incidental-text')assert.equal(pendingChatQuestions(f.bots.strictTaskChat(f.id)).includes(f.card.id),false,'what he types is his reply, but it never carries the original task authority');
 });

const rewriteChat=(f,transform)=>fs.writeFileSync(path.join(f.bots.folder(f.id),'chat.jsonl'),transform(f.bots.strictTaskChat(f.id)).map(r=>JSON.stringify(r)+'\n').join(''));

for(const mode of ['binding-digest','question-options','question-text','foreign-origin','source-signature','other-question','intervening-owner','budget-consumed','budget-return-claimed','duplicate-question'])
 test(`valid bound question refuses lineage transfer after ${mode} without blocking ordinary answer delivery`,async t=>{
  const f=await fixture(t);assert.ok(f.card.questionTaskBinding,'this control starts with a real usable host binding');
  const b=f.bots.read(f.id),budget=b.questionTaskBudgets[f.card.questionTaskBinding.budgetId];
  if(mode==='binding-digest')rewriteChat(f,rows=>rows.map(r=>r.id===f.card.id?{...r,questionTaskBinding:{...r.questionTaskBinding,issuingTurnId:'forged-turn'}}:r));
  if(mode==='question-options')rewriteChat(f,rows=>rows.map(r=>r.id===f.card.id?{...r,question:{...r.question,options:['Altered preference','Dinner only']}}:r));
  if(mode==='question-text')rewriteChat(f,rows=>rows.map(r=>r.id===f.card.id?{...r,question:{...r.question,text:'An altered meal preference?'}}:r));
  if(mode==='foreign-origin'){
   budget.origins[0].messageId='foreign-origin';f.bots.writeHelperState(b);
  }
  if(mode==='source-signature')fs.rmSync(f.bots.ownerWordsBase,{recursive:true,force:true});
  if(mode==='other-question')f.bots.append(f.id,{role:'bot',text:'',question:{text:'May I publish the unrelated plan?',options:['Yes','No']}});
  if(mode==='intervening-owner')f.bots.append(f.id,{role:'operator',text:'A separate newer instruction.'});
  if(mode==='budget-consumed'){budget.state='consumed';budget.ownerClaimId=null;f.bots.writeHelperState(b);}
  if(mode==='budget-return-claimed'){b.ownerTaskReturn.helperReturn.state='claimed';f.bots.writeHelperState(b);}
  if(mode==='duplicate-question')rewriteChat(f,rows=>[...rows,{...f.card}]);
  const receipt=f.answer();await settled(f.bots,f.id);
  if(mode==='duplicate-question')assert.equal(receipt.code,'unknown-question');
  else {assert.equal(receipt.ok,true);assert.equal(f.calls.length,2,'parameter delivery remains intact on transfer refusal');}
  assert.equal(f.bots.read(f.id).ownerTaskReturn?.claimId,f.claim.claimId);
  if(f.callers.length>1)assert.equal(f.callers.at(-1).workflowScope??null,null);
 });

test('a genuine bound answer can acquire a fresh claim but cannot adopt any old helper',async t=>{
 const f=await fixture(t),old=f.bots.read(f.id).ownerTaskReturn;
 const helpers=[{paneId:'historical-helper',at:1,provider:'codex',sessionId:'historical-session',parentCaller:{taskClaimId:old.claimId,generationId:old.generationId,issuingTurnId:old.helperReturn.issuingTurnId}}];
 fs.writeFileSync(path.join(f.bots.folder(f.id),'helpers.json'),JSON.stringify(helpers));
 assert.equal(f.answer().ok,true);await settled(f.bots,f.id);
 const bot=f.bots.read(f.id),claim=bot.ownerTaskReturn;
 assert.notEqual(claim.claimId,old.claimId);assert.deepEqual(claim.requestIds,old.requestIds);
 assert.equal(f.bots.manualReturnHelper(helpers,claim.helperReturn,{kind:'completion',provider:'codex',paneId:'historical-helper',incarnation:'1',sessionId:'historical-session'},{claim,bot}),null);
 assert.equal(questionBudgetCurrent(bot,old),false,'old direct grant cannot survive the budget move');
});

test('transferring invalidates a previously sealed original assignment as well as its direct claim',async t=>{
 const f=await fixture(t),bot=f.bots.read(f.id),claim=structuredClone(bot.ownerTaskReturn),g=claim.helperReturn;
 const core={claimId:claim.claimId,messageId:claim.messageId,generationId:claim.generationId,requestIds:claim.requestIds,
  issuingTurnId:g.issuingTurnId,sessionId:g.sessionId,providerSnapshot:g.providerSnapshot,expiresAt:g.expiresAt};
 bot.ownerAssignments={[claim.claimId]:{version:1,core,coreSha256:assignmentDigest(core),claim}};f.bots.writeHelperState(bot);
 assert.ok(assignmentClaim(f.bots.read(f.id),claim.claimId),'private archived choke-point fixture is valid before transfer');
 assert.equal(f.answer().ok,true);await settled(f.bots,f.id);
 assert.equal(assignmentClaim(f.bots.read(f.id),claim.claimId),null);
 assert.equal(questionBudgetCurrent(f.bots.read(f.id),claim),false);
});

test('two questions in a chain share one original budget, scope and expiry without granting answer IDs',async t=>{
 const second='[question]\nWhich meal cadence fits the original weekly plan?\n- Daily\n- Weekdays\n[/question]';
 const f=await fixture(t,{secondResult:second});assert.equal(f.answer().ok,true);await settled(f.bots,f.id);
 const firstClaim=f.bots.read(f.id).ownerTaskReturn,card=f.bots.messages(f.id).findLast(r=>r.question);
 assert.ok(card.questionTaskBinding);assert.notEqual(card.id,f.card.id);
 const receipt=f.bots.send(f.id,'',{owner:true,answerTo:card.id,questionAnswer:{kind:'choice',optionId:`${card.id}:0`},sendId:'second-parameter'});
 assert.equal(receipt.ok,true);await settled(f.bots,f.id);
 const bot=f.bots.read(f.id),current=bot.ownerTaskReturn;
 assert.notEqual(current.claimId,firstClaim.claimId);assert.deepEqual(current.requestIds,f.claim.requestIds);
 assert.equal(current.helperReturn.expiresAt,f.claim.helperReturn.expiresAt);
 assert.equal(Object.keys(bot.questionTaskBudgets).length,1);
 assert.equal(questionBudgetCurrent(bot,firstClaim),false);assert.equal(questionBudgetCurrent(bot,f.claim),false);
 assert.equal(f.callers[2].workflowScope.claimId,current.claimId);
 assert.equal(f.bots.send(f.id,'',{owner:true,answerTo:card.id,questionAnswer:{kind:'choice',optionId:`${card.id}:1`},sendId:'different-send-id'}).code,'question-closed');
 assert.equal(f.calls.length,3);
});

for(const phase of ['consume-before-write','consume-after-write','publish-before-write','publish-after-write'])
 test(`uncertain ${phase} cannot mint/replay a return, while the genuine answer still delivers`,async t=>{
  const f=await fixture(t),write=f.bots.writeHelperState.bind(f.bots);let injected=false;
  f.bots.writeHelperState=bot=>{
   const budget=Object.values(bot.questionTaskBudgets||{})[0],isConsume=budget?.state==='consumed',isPublish=Boolean(bot.ownerTaskReturn?.questionContinuation);
   if(!injected && (phase.startsWith('consume')?isConsume:isPublish)){
    injected=true;if(phase.endsWith('after-write'))write(bot);throw Object.assign(Error('Private synthetic durability refusal'),{code:'EROFS'});
   }
   write(bot);
  };
  const receipt=f.answer();assert.equal(receipt.ok,true);await settled(f.bots,f.id);
  assert.equal(injected,true);assert.equal(f.calls.length,2);assert.equal(f.callers[1].workflowScope??null,null);
  const restored=new Bots({dir:f.bots.dir,run:async()=>{throw Error('Uncertain answer replayed');}});
  restored.ownerWordsBase=f.bots.ownerWordsBase;restored.requirementsDir=f.bots.requirementsDir;
  assert.equal(restored.resumeInterrupted(),0);
  assert.equal(f.answer().repeated,true);assert.equal(f.calls.length,2);
 });

for(const state of ['denied','failed','pending','new-owner'])test(`unclean issuing turn ${state} cannot bind its question`,async t=>{
 const f=await fixture(t,{firstEvent:(options,bots)=>{
  if(state==='new-owner'){bots.append([...bots.running.keys()][0],{role:'operator',text:'New owner input supersedes this turn.'});return;}
  options.onEvent({step:{id:'private-tool',name:'private_fixture'}});
  if(state!=='pending')options.onEvent({outcome:{id:'private-tool',name:'private_fixture',ok:false,...(state==='denied'?{denied:true}:{})}});
 }});
 assert.equal(f.card.questionTaskBinding,undefined);assert.equal(f.bots.read(f.id).questionTaskBudgets,undefined);
});

test('one fresh helper completion returns within the original task; repeated or archived return cannot spend the budget twice',async t=>{
 const f=await fixture(t);assert.equal(f.answer().ok,true);await settled(f.bots,f.id);
 const bot=f.bots.read(f.id),claim=structuredClone(bot.ownerTaskReturn),g=claim.helperReturn;
 const helper={paneId:'fresh-helper',at:10,provider:'codex',sessionId:'fresh-helper-session',parentCaller:{taskClaimId:claim.claimId,generationId:bot.generationId,issuingTurnId:g.issuingTurnId}};
 fs.writeFileSync(path.join(f.bots.folder(f.id),'helpers.json'),JSON.stringify([helper]));
 const identity={botId:f.id,kind:'completion',paneId:helper.paneId,provider:'codex',sessionId:helper.sessionId,incarnation:'10',turnId:'completed-helper-turn'};
 const receipt=f.bots.acceptHelperEvent(f.id,{identity,text:'Private deterministic helper result',enrollmentKey:'private-enrollment',enrollment:{cursor:10}},{observationOnly:true});
 assert.equal(receipt.ok,true);
 const observed={ownerWorkflow:true,draining:false,question:null,activeTurn:null,generationId:bot.generationId,issuingTurnId:g.issuingTurnId,at:Date.now(),identity,eventId:receipt.eventId};
 assert.equal(f.bots.reconcileAgentTaskReturn(f.id,observed),true);await settled(f.bots,f.id);
 assert.equal(f.calls.length,3,'original question, exact answer, one helper return');
 assert.match(f.calls[2],/Prepare an isolated weekly plan/);
 assert.match(f.calls[2],/Which meals should the weekly plan cover/);
 assert.match(f.calls[2],/Breakfast, lunch, dinner and snacks/);
 assert.equal(f.callers[2].workflowScope.requestIds.join(','),f.claim.requestIds.join(','));
 assert.equal(f.bots.reconcileAgentTaskReturn(f.id,{...observed,at:Date.now()}),false);assert.equal(f.calls.length,3);
 const saved=f.bots.read(f.id),root=saved.questionTaskBudgets[f.card.questionTaskBinding.budgetId];
 assert.equal(root.returnEventId,receipt.eventId);
 assert.equal(questionBudgetCurrent(saved,claim),false,'a saved pre-return granted claim cannot be restored to refill the budget');
});

for(const mode of ['new-owner','stop','provider','session','pause','expiry'])test(`changed ${mode} after durable consumption cannot publish a fresh scoped claim`,async t=>{
 const f=await fixture(t),write=f.bots.writeHelperState.bind(f.bots);let injected=false;
 f.bots.writeHelperState=b=>{
  write(b);
  if(!injected && Object.values(b.questionTaskBudgets||{}).some(v=>v.state==='consumed')){
   injected=true;
   if(mode==='new-owner'){f.bots.append(f.id,{role:'operator',text:'Newer exact owner input supersedes the parameter.'});return;}
   const current=f.bots.read(f.id);
   if(mode==='stop')current.coordinationReportStopId='new-stop';
   if(mode==='provider')current.active='claude';
   if(mode==='session')current.sessions.codex='changed-session';
   if(mode==='pause')current.paused=true;
   if(mode==='expiry')for(const budget of Object.values(current.questionTaskBudgets))budget.expiresAt=Date.now()-1;
   write(current);
  }
 };
 assert.equal(f.answer().ok,true);await settled(f.bots,f.id);assert.equal(injected,true);
 assert.equal(f.bots.read(f.id).ownerTaskReturn.claimId,f.claim.claimId);
 assert.equal(f.callers.at(-1).workflowScope??null,null);
});

test('unconfirmed binding durability cannot block the answer or acknowledge a workflow transfer',async t=>{
 const f=await fixture(t),sync=fs.fsyncSync;
 fs.fsyncSync=fd=>{
  if(fs.readlinkSync(`/proc/self/fd/${fd}`)===path.join(f.bots.folder(f.id),'bot.json'))throw Object.assign(Error('Private fsync failure'),{code:'EROFS'});
  return sync(fd);
 };
 try{assert.equal(f.answer().ok,true);await settled(f.bots,f.id);}finally{fs.fsyncSync=sync;}
 assert.equal(f.calls.length,2);assert.equal(f.bots.read(f.id).ownerTaskReturn.claimId,f.claim.claimId);
 assert.equal(f.callers[1].workflowScope??null,null);
});

for(const mode of ['removed','tampered'])test(`revoked ${mode} signed answer invalidates usable direct and caller scope`,async t=>{
 const f=await fixture(t);assert.equal(f.answer().ok,true);await settled(f.bots,f.id);
 const claim=f.bots.read(f.id).ownerTaskReturn,snapshot=f.snapshots[1],record=f.callers[1];
 assert.equal(f.bots.ownerReturnScope(f.id,claim),true);
 assert.equal(workflowScopeCurrent(record,snapshot.bot,snapshot.chat,{ownerWordsBase:f.bots.ownerWordsBase}),true);
 const file=path.join(f.bots.ownerWordsBase,'owner-words.jsonl');
 const rows=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
 const next=rows.flatMap(row=>row.id!==claim.messageId?[row]:mode==='removed'?[]:[{...row,text:'Changed without a signature'}]);
 fs.writeFileSync(file,next.map(row=>JSON.stringify(row)+'\n').join(''));
 assert.equal(f.bots.ownerReturnScope(f.id,claim),false);
 assert.equal(workflowScopeCurrent(record,snapshot.bot,snapshot.chat,{ownerWordsBase:f.bots.ownerWordsBase}),false);
});

test('chained parameter context retains both exact question and answer pairs for helper return',async t=>{
 const second='[question]\nWhich cadence fits the plan?\n- Daily\n- Weekdays\n[/question]';
 const f=await fixture(t,{secondResult:n=>n===2?second:'Both parameters recorded.'});assert.equal(f.answer().ok,true);await settled(f.bots,f.id);
 const card=f.bots.messages(f.id).findLast(r=>r.question);
 assert.equal(f.bots.send(f.id,'',{owner:true,answerTo:card.id,questionAnswer:{kind:'choice',optionId:`${card.id}:0`},sendId:'chain-second'}).ok,true);
 await settled(f.bots,f.id);
 const claim=f.bots.read(f.id).ownerTaskReturn,context=f.bots.questionOriginalTask(f.id,claim);
 assert.equal(claim.questionContinuation.parameters.length,2);
 assert.match(context,/Prepare an isolated weekly plan/);assert.match(context,/Which meals should the weekly plan cover/);
 assert.match(context,/Breakfast, lunch, dinner and snacks/);assert.match(context,/Which cadence fits the plan/);assert.match(context,/Daily/);
 assert.deepEqual(claim.requestIds,f.claim.requestIds);assert.equal(claim.helperReturn.expiresAt,f.claim.helperReturn.expiresAt);
 const b=f.bots.read(f.id),g=claim.helperReturn,helper={paneId:'chain-helper',at:77,provider:'codex',sessionId:'chain-helper-session',parentCaller:{taskClaimId:claim.claimId,generationId:b.generationId,issuingTurnId:g.issuingTurnId}};
 fs.writeFileSync(path.join(f.bots.folder(f.id),'helpers.json'),JSON.stringify([helper]));
 const identity={botId:f.id,kind:'completion',paneId:helper.paneId,provider:'codex',sessionId:helper.sessionId,incarnation:'77',turnId:'chain-helper-completed'};
 const received=f.bots.acceptHelperEvent(f.id,{identity,text:'Both exact meal parameters checked.',enrollmentKey:'chain-enrollment',enrollment:{cursor:77}},{observationOnly:true});
 assert.equal(received.ok,true);
 assert.equal(f.bots.reconcileAgentTaskReturn(f.id,{ownerWorkflow:true,draining:false,question:null,activeTurn:null,generationId:b.generationId,issuingTurnId:g.issuingTurnId,at:Date.now(),identity,eventId:received.eventId}),true);
 await settled(f.bots,f.id);
 for(const text of ['Prepare an isolated weekly plan','Which meals should the weekly plan cover','Breakfast, lunch, dinner and snacks','Which cadence fits the plan','Daily'])assert.ok(f.calls[3].includes(text),`helper return retains ${text}`);
 rewriteChat(f,rows=>rows.map(r=>r.id===f.card.id?{...r,question:{...r.question,text:'Tampered earlier parameter'}}:r));
 assert.equal(f.bots.ownerReturnScope(f.id,claim),false,'prior sealed parameters are checked, not inferred from session history');
});

test('an unrelated ordinary turn retains normal killed-once retry despite an older transferred claim',async t=>{
 const f=await fixture(t);assert.equal(f.answer().ok,true);await settled(f.bots,f.id);
 let runs=0;f.bots.run=async()=>{runs++;return runs===1?{killed:true}:{text:'Unrelated ordinary reply.'};};
 assert.equal(f.bots.send(f.id,'Unrelated agent observation.',{owner:false}).ok,true);
 await settled(f.bots,f.id);assert.equal(runs,2,'the transferred answer policy must not swallow normal retry behavior');
 assert.notEqual(f.bots.read(f.id).ownerTaskReturn.state,'interrupted');
});

test('restart uncertainty applies only to the exact transferred inflight turn, not unrelated saved work',async t=>{
 const f=await fixture(t);assert.equal(f.answer().ok,true);await settled(f.bots,f.id);
 const b=f.bots.read(f.id);b.ownerTaskReturn.state='interrupted';b.inflight={text:'Unrelated saved ordinary work.',at:Date.now()};f.bots.writeHelperState(b);
 let runs=0;const restored=new Bots({dir:f.bots.dir,fill:()=>null,run:async()=>{runs++;return{text:'Ordinary recovery reply.'};}});
 restored.ownerWordsBase=f.bots.ownerWordsBase;restored.requirementsDir=f.bots.requirementsDir;
 restored.preflight=()=>({ok:true});restored.terminalDigest=()=>'';restored.liveNow=()=>null;restored.returnIfReset=()=>{};restored.freshStartIfFull=()=>{};
 assert.equal(restored.resumeInterrupted(),1);await settled(restored,f.id);assert.equal(runs,1);
});

test('a saved bound question may accept a new genuine answer after restart without replaying prior work',async t=>{
 const f=await fixture(t);let runs=0,scope;
 const restored=new Bots({dir:f.bots.dir,fill:()=>null,callerIssuer:input=>{scope=input.workflowScope;return null;},run:async()=>{runs++;return{text:'Original task continues with the supplied parameter.'};}});
 restored.ownerWordsBase=f.bots.ownerWordsBase;restored.requirementsDir=f.bots.requirementsDir;
 restored.preflight=()=>({ok:true});restored.terminalDigest=()=>'';restored.liveNow=()=>null;restored.returnIfReset=()=>{};restored.freshStartIfFull=()=>{};
 assert.equal(restored.resumeInterrupted(),0);assert.equal(runs,0);
 const receipt=restored.send(f.id,'',{owner:true,answerTo:f.card.id,questionAnswer:{kind:'choice',optionId:`${f.card.id}:0`},sendId:'new-answer-after-restart'});
 assert.equal(receipt.ok,true);await settled(restored,f.id);assert.equal(runs,1);assert.deepEqual(scope.requestIds,f.claim.requestIds);
 assert.equal(restored.read(f.id).ownerTaskReturn.helperReturn.expiresAt,f.claim.helperReturn.expiresAt);
});


test('only the exact transferred answer attempt is held after an uncertain execution outcome',async t=>{
 const f=await fixture(t);let attempts=0;f.bots.run=async()=>{attempts++;return{killed:true};};
 assert.equal(f.answer().ok,true);await settled(f.bots,f.id);assert.equal(attempts,1);
 const b=f.bots.read(f.id);assert.equal(b.ownerTaskReturn.state,'interrupted');
 assert.equal(questionTaskDigest(b.blocked.text),b.ownerTaskReturn.questionDispatch.textSha256);
 const restored=new Bots({dir:f.bots.dir,run:async()=>{throw Error('An uncertain transferred answer replayed');}});
 assert.equal(restored.resumeInterrupted(),0);
});


test('an unconfirmed transferred-attempt marker never launches or leaves a running slot stuck',async t=>{
 const f=await fixture(t),write=f.bots.writeHelperState.bind(f.bots);let failed=false;
 f.bots.writeHelperState=bot=>{
  if(bot.inflight?.ownerQuestionClaimId){failed=true;throw Object.assign(Error('Private attempt marker fsync refusal'),{code:'EROFS'});}
  write(bot);
 };
 assert.equal(f.answer().ok,true);await settled(f.bots,f.id);assert.equal(failed,true);assert.equal(f.calls.length,1);
 assert.equal(f.bots.read(f.id).blocked.code,'provider-context');
 const reopened=new Bots({dir:f.bots.dir,run:async()=>{throw Error('An unconfirmed attempt replayed');}});
 assert.equal(reopened.resumeInterrupted(),0);
});


test('bound typed parameters are accounted as context while original task IDs remain executable and unchanged',async t=>{
 const f=await fixture(t),original=structuredClone(loadLedger({dir:f.bots.reqDir()}).items.get(f.claim.requestIds[0]));
 const receipt=f.answer();assert.equal(receipt.ok,true);await settled(f.bots,f.id);
 const ledger=loadLedger({dir:f.bots.reqDir()}),parameters=[...ledger.items.values()].filter(item=>item.msgId===receipt.message.id);
 assert.ok(parameters.length>0,'the actual meal option is captured as a separate item');
 for(const item of parameters){
  assert.equal(item.status,'context');assert.match(item.note,/parameter/);
  const evidence=JSON.parse(item.evidence.at(-1).what);assert.equal(evidence.questionId,f.card.id);assert.equal(evidence.answerId,receipt.message.id);
  assert.deepEqual(evidence.originalRequestIds,f.claim.requestIds);assert.equal(evidence.bindingDigest,f.bots.read(f.id).ownerTaskReturn.questionContinuation.bindingDigest);
  assert.equal(f.bots.openWork(f.id).some(row=>row.id===item.id),false);
 }
 assert.deepEqual(ledger.items.get(original.id),original,'answer accounting cannot close or rewrite the original task');
 assert.deepEqual(f.callers[1].workflowScope.requestIds,f.claim.requestIds);
 assert.equal(stopProblem({source:`bot:${f.id}`,requestIds:parameters.map(item=>item.id)},{dir:f.bots.reqDir()}),null);
 const view=itemsView({source:`bot:${f.id}`,includeClosed:false},{dir:f.bots.reqDir()});
 assert.equal(JSON.stringify(view).includes('nobody has taken'),false);
});

test('parameter ledger fsync uncertainty consumes the old budget but cannot publish a new scope or block ordinary delivery',async t=>{
 const f=await fixture(t),sync=fs.fsyncSync;let failed=false;
 fs.fsyncSync=fd=>{
  if(fs.readlinkSync(`/proc/self/fd/${fd}`)===path.join(f.bots.reqDir(),'ledger.jsonl')){failed=true;throw Object.assign(Error('Private parameter ledger fsync refusal'),{code:'EROFS'});}
  return sync(fd);
 };
 try{assert.equal(f.answer().ok,true);await settled(f.bots,f.id);}finally{fs.fsyncSync=sync;}
 assert.equal(failed,true);assert.equal(f.calls.length,2);assert.equal(f.callers[1].workflowScope??null,null);
 const b=f.bots.read(f.id);assert.equal(b.ownerTaskReturn.claimId,f.claim.claimId);assert.equal(Object.values(b.questionTaskBudgets)[0].state,'consumed');
 assert.ok(f.bots.messages(f.id).some(row=>row.role==='error' && /continuation could not be confirmed/.test(row.text)));
 assert.equal(f.answer().repeated,true);
});
