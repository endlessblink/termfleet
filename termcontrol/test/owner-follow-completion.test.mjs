import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { helperEventId } from '../bridge/helper-completions.mjs';
import { Bots } from '../bridge/bots.mjs';
import { readOwnerFollowCompletion, readOwnerInitialInput, validOwnerFollowAssignment, validOwnerFollowProof } from '../bridge/owner-follow-completion.mjs';
const sha=text=>crypto.createHash('sha256').update(text).digest('hex');
const row=(type,payload)=>JSON.stringify({type,payload,timestamp:'2026-10-30T17:00:00.000Z'})+'\n';
const event=(type,turn_id)=>row('event_msg',{type,turn_id,last_agent_message:'untrusted result'});
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tf-owner-follow-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'session.jsonl'),sessionId='target-session',framed='[Message from exact parent.] task\n[delivery D-aabbccdd]';
 fs.writeFileSync(file,row('session_meta',{id:sessionId})+event('task_started','old'));
 const stat=fs.statSync(file),assignment={version:1,kind:'owner-follow-delivery-v1',id:crypto.randomUUID(),accepted:true,botId:'aaaaaaaaaaaa',claimId:crypto.randomUUID(),ownerMessageId:'owner',generationId:crypto.randomUUID(),issuingTurnId:crypto.randomUUID(),requestIds:['R-1'],paneId:'pane',provider:'codex',sessionId,deliveryId:'D-aabbccdd',framedSha256:sha(framed),checkpoint:{source:`${stat.dev}:${stat.ino}`,cursor:stat.size,activeTurn:'old',activeStartedAt:'2026-10-30T16:59:00.000Z'}};
 const helper={paneId:'pane',provider:'codex',sessionId,at:1,followed:true,followAssignment:assignment,parentCaller:{generationId:assignment.generationId,issuingTurnId:assignment.issuingTurnId,taskClaimId:assignment.claimId}};
 const pane={id:'pane',provider:'codex',sessionId,alive:true};
 const append=(text=framed)=>fs.appendFileSync(file,event('task_complete','old')+event('task_started','new')+row('event_msg',{type:'user_message',message:text})+event('task_complete','new'));
 return {file,assignment,helper,pane,framed,append,read:()=>readOwnerFollowCompletion(helper,pane,{file})};
}
test('exact follow binds its own input turn, never prior active completion; restart is deterministic',t=>{
 const f=fixture(t);assert.equal(validOwnerFollowAssignment(f.helper,f.pane),true);
 fs.appendFileSync(f.file,event('task_complete','old'));assert.equal(f.read().completion,undefined);
 fs.appendFileSync(f.file,event('task_started','new')+row('event_msg',{type:'user_message',message:f.framed})+event('task_complete','new'));
 const result=f.read();assert.equal(result.completion.turnId,'new');assert.equal(result.proof.assignmentId,f.assignment.id);assert.equal(result.proof.inputSha256,f.assignment.framedSha256);assert.deepEqual(f.read(),result);
});

test('exact follow captures the full bounded UTF-8 result separately from its compatible preview',t=>{
 const f=fixture(t),text='שלום🙂'.repeat(900);
 const prefix=event('task_complete','old')+event('task_started','new')+row('event_msg',{type:'user_message',message:f.framed});
 const completionOffset=fs.statSync(f.file).size+Buffer.byteLength(prefix);
 fs.appendFileSync(f.file,prefix+row('event_msg',{type:'task_complete',turn_id:'new',last_agent_message:text}));
 const observed=f.read(),capture=observed.completion?.resultCapture;
 assert.equal(capture?.text,text);
 assert.equal(observed.completion.result,text.slice(0,2048));
 assert.equal(capture.sha256,sha(text));assert.equal(capture.byteLength,Buffer.byteLength(text));
 assert.equal(capture.completeness,'complete');assert.equal(capture.source,f.assignment.checkpoint.source);
 assert.equal(capture.completionOffset,completionOffset);assert.equal(capture.completionCursor,observed.proof.completionCursor);
 assert.equal(capture.assignmentId,f.assignment.id);assert.equal(capture.sessionId,f.pane.sessionId);assert.equal(capture.turnId,'new');
 assert.deepEqual(f.read().completion.resultCapture,capture,'restart reads exact full evidence');
});
for(const [label,value,reason] of [['missing',undefined,/missing or non-text/],['non-text',{text:'fake'},/missing or non-text/],['oversized','x'.repeat(256*1024+1),/full-result bound/]])test(`exact follow refuses ${label} full result without a truncated success`,t=>{
 const f=fixture(t);
 fs.appendFileSync(f.file,event('task_complete','old')+event('task_started','new')+row('event_msg',{type:'user_message',message:f.framed})+row('event_msg',{type:'task_complete',turn_id:'new',last_agent_message:value}));
 const observed=f.read();assert.equal(observed.completion,undefined);assert.match(observed.unresolved,reason);
});
for(const mode of ['token-only','quoted-frame','wrong-session','replacement-source','duplicate-input','unbound-input','partial-tail','foreign-parent','duplicate-turn','orphan-after-completion','unaccepted','missing-accepted'])test(`exact follow refuses ${mode}`,t=>{
 const f=fixture(t);
 if(mode==='token-only')f.append('[delivery D-aabbccdd] other task');
 else if(mode==='quoted-frame')f.append('quoted '+f.framed);
 else if(mode==='wrong-session'){f.pane.sessionId='other';f.append();}
 else if(mode==='replacement-source'){fs.renameSync(f.file,f.file+'.old');fs.copyFileSync(f.file+'.old',f.file);f.append();}
 else if(mode==='duplicate-input'){f.append();fs.appendFileSync(f.file,event('task_started','second')+row('event_msg',{type:'user_message',message:f.framed})+event('task_complete','second'));}
 else if(mode==='unbound-input')fs.appendFileSync(f.file,event('task_complete','old')+row('event_msg',{type:'user_message',message:f.framed})+event('task_started','new')+event('task_complete','new'));
 else if(mode==='partial-tail'){f.append();fs.appendFileSync(f.file,'{"partial":');}
 else if(mode==='foreign-parent'){f.helper.parentCaller.issuingTurnId=crypto.randomUUID();f.append();}
 else if(mode==='orphan-after-completion'){f.append();fs.appendFileSync(f.file,row('event_msg',{type:'user_message',message:'new unseen instruction'}));}
 else if(mode==='missing-accepted'){delete f.assignment.accepted;f.append();}
 else if(mode==='unaccepted'){f.assignment.accepted=false;f.append();}
 else {f.append();fs.appendFileSync(f.file,event('task_started','new')+event('task_complete','new'));}
 assert.equal(f.read().completion,undefined);
});

test('command receipt plus real structured input produces exactly the prospective follow event across observer restart',async t=>{
 const {createHelperCompletionObserver}=await import('../bridge/helper-completion-observer.mjs');
 const f=fixture(t);fs.appendFileSync(f.file,event('task_complete','old')+event('task_started','new')+row('response_item',{type:'message',role:'user',content:[{type:'input_text',text:f.framed}]})+event('task_complete','new'));
 const a=f.assignment,original={paneId:f.pane.id,provider:'codex',sessionId:f.pane.sessionId,at:1,parentCaller:{generationId:a.generationId,issuingTurnId:'old-parent'}};
 const state={id:a.botId,generationId:a.generationId,ownerTaskReturn:{claimId:a.claimId,messageId:a.ownerMessageId,generationId:a.generationId,requestIds:a.requestIds,taskAssignmentVersion:1,state:'produced-unverified',helperReturn:{issuingTurnId:a.issuingTurnId,state:'granted'}},helperEvents:{},helperEnrollments:{}};
 let accepted=0,saved=0;
 const bots={list:()=>[{id:a.botId}],read:()=>state,writeHelperState:()=>{},saveHelperEnrollment:(_id,key,value)=>{saved++;state.helperEnrollments[key]=value;},acceptHelperEvent:(_id,input)=>{accepted++;assert.equal(input.identity.incarnation,a.id);state.helperEvents[helperEventId(input.identity)]=input;state.helperEnrollments[input.enrollmentKey]=input.enrollment;return {ok:true};}};
 const observe=()=>createHelperCompletionObserver({automatic:{draining:false,observe:fn=>fn()},bots,currentPanes:async()=>({daemon:true,panes:[f.pane]}),readHelpers:()=>[original,f.helper],readLifecycle:()=>{throw Error('Original identity must not be relaxed');},readFollowCompletion:(helper,pane)=>readOwnerFollowCompletion(helper,pane,{file:f.file})})();
 await observe();assert.equal(Object.keys(state.helperEvents).length,1);
 assert.equal(Object.values(state.helperEvents)[0].identity.turnId,'new');
 const first=structuredClone(state);await observe();assert.deepEqual(state,first);assert.equal(accepted,1,'restart does not republish an exact observed receipt');
 fs.appendFileSync(f.file,row('event_msg',{type:'user_message',message:'new unbound input'}));
 await observe();const enrollment=Object.values(state.helperEnrollments)[0];assert.deepEqual(enrollment.followProof,Object.values(first.helperEnrollments)[0].followProof,'uncertainty preserves accepted evidence');assert.ok(enrollment.unresolved);assert.equal(accepted,1);
 const savedOnce=saved;await observe();assert.equal(saved,savedOnce,'unchanged uncertainty does not rewrite on every poll');
});

test('team prepares a distinct exact follow checkpoint from a fresh executing owner claim only',async t=>{
 const {prepareOwnerFollowAssignment}=await import('../../scripts/termfleet-team.mjs');
 const f=fixture(t),a=f.assignment;
 const caller={botId:a.botId,generationId:a.generationId,provider:'codex',sessionId:'parent-session',issuingTurnId:a.issuingTurnId,workflowScope:{kind:'owner-request-v1',claimId:a.claimId,originMessageId:a.ownerMessageId,requestIds:a.requestIds}};
 const bot={id:a.botId,generationId:a.generationId,provider:'codex',active:'codex',fallback:null,sessions:{codex:'parent-session'},inflight:{issuingTurnId:a.issuingTurnId,workflowScope:caller.workflowScope},ownerTaskReturn:{taskAssignmentVersion:1,state:'executing',claimId:a.claimId,messageId:a.ownerMessageId,generationId:a.generationId,requestIds:a.requestIds,helperReturn:{state:'granted',originMessageId:a.ownerMessageId,generationId:a.generationId,expiresAt:Date.now()+60000,provider:'codex',sessionId:'parent-session',providerSnapshot:{configuredProvider:'codex',activeProvider:'codex',fallback:null},issuingTurnId:a.issuingTurnId}}};
 const input={caller,bot,pane:f.pane,requestIds:a.requestIds,framed:f.framed,checkpoint:a.checkpoint};
 const first=prepareOwnerFollowAssignment(input),second=prepareOwnerFollowAssignment(input);
 assert.notEqual(first.id,second.id);assert.equal(first.framedSha256,a.framedSha256);assert.deepEqual(first.checkpoint,a.checkpoint);assert.equal(first.accepted,true);
 for(const changed of [{bot:{...bot,active:'claude'}},{caller:{...caller,sessionId:'changed'}},{bot:{...bot,paused:true}},{requestIds:['R-2']},{checkpoint:{...a.checkpoint,initializing:true}},{checkpoint:{kind:'registered-time',registeredAt:1}},{framed:'[delivery D-aabbccdd] [delivery D-aabbccdd]'},{bot:{...bot,ownerTaskReturn:{...bot.ownerTaskReturn,state:'produced-unverified'}}}])assert.throws(()=>prepareOwnerFollowAssignment({...input,...changed}));
 assert.equal(prepareOwnerFollowAssignment({...input,pane:{...f.pane,provider:'claude'}}),null,'other providers preserve their existing send and observation path');
 assert.equal(prepareOwnerFollowAssignment({...input,caller:{}}),null,'plain observation never creates owner return scope');
});

test('follow checkpoint reaches fixed boundary across lifecycle pages and large valid compactions',async t=>{
 const module=await import('../bridge/owner-follow-completion.mjs');assert.equal(typeof module.captureOwnerFollowCheckpoint,'function');
 const f=fixture(t);fs.writeFileSync(f.file,row('session_meta',{id:f.pane.sessionId})+Array.from({length:7},(_,i)=>event('task_started',`t${i}`)+event('task_complete',`t${i}`)).join('')+row('compacted',{text:'x'.repeat(2_900_000)}).repeat(4)+event('task_started','active'));
 const expected=fs.statSync(f.file).size,result=module.captureOwnerFollowCheckpoint(f.pane,{file:f.file});
 assert.equal(result.cursor,expected);assert.equal(result.activeTurn,'active');assert.equal(result.unresolved,undefined);
});
test('checkpoint retains initial boundary on append and refuses replacement between pages',async t=>{
 const {captureOwnerFollowCheckpoint}=await import('../bridge/owner-follow-completion.mjs');
 const {completionLifecycle}=await import('../bridge/adapters/codex.mjs');const f=fixture(t);
 const original=row('session_meta',{id:f.pane.sessionId})+Array.from({length:7},(_,i)=>event('task_started',`t${i}`)+event('task_complete',`t${i}`)).join('');
 for(const mode of ['append','replace']){
  fs.writeFileSync(f.file,original);let calls=0;
  const result=captureOwnerFollowCheckpoint(f.pane,{file:f.file,readLifecycle:(...args)=>{const found=completionLifecycle(...args);if(calls++===0){if(mode==='append')fs.appendFileSync(f.file,event('task_started','later'));else{fs.renameSync(f.file,f.file+'.old');fs.writeFileSync(f.file,original);}}return found;}});
  if(mode==='append'){assert.equal(result.cursor,Buffer.byteLength(original));assert.equal(result.activeTurn,null);}else assert.ok(result.unresolved);
 }
});
for(const mode of ['truncated-between-pages','partial-boundary','source-budget','page-budget'])test(`follow checkpoint refuses ${mode}`,async t=>{
 const {captureOwnerFollowCheckpoint}=await import('../bridge/owner-follow-completion.mjs');
 const {completionLifecycle}=await import('../bridge/adapters/codex.mjs');const f=fixture(t);
 const count=mode==='page-budget'?1025:7;
 fs.writeFileSync(f.file,row('session_meta',{id:f.pane.sessionId})+Array.from({length:count},(_,i)=>event('task_started',`t${i}`)+event('task_complete',`t${i}`)).join(''));
 if(mode==='partial-boundary')fs.appendFileSync(f.file,'{"partial":');
 if(mode==='source-budget'){const fd=fs.openSync(f.file,'r+');fs.ftruncateSync(fd,65*1024*1024);fs.closeSync(fd);}
 let calls=0;const result=captureOwnerFollowCheckpoint(f.pane,{file:f.file,readLifecycle:(...args)=>{const value=completionLifecycle(...args);if(mode==='truncated-between-pages' && calls++===0)fs.truncateSync(f.file,10);return value;}});
 assert.ok(result.unresolved);assert.equal(result.cursor,undefined);
});

const realInput=text=>row('response_item',{type:'message',role:'user',content:[{type:'input_text',text}]});

// Codex 0.164.0 persists the model response item before its canonical user event.
// These are two representations of one input, not permission to deduplicate text.
function modeFixture(t,mode){
 const f=fixture(t);
 fs.writeFileSync(f.file,row('session_meta',{id:f.pane.sessionId,cli_version:'0.164.0',history_mode:mode}));
 const stat=fs.statSync(f.file);
 f.assignment.checkpoint={source:`${stat.dev}:${stat.ino}`,cursor:stat.size,activeTurn:null};
 f.canonical=(text=f.framed,extra={})=>mode==='paginated'
  ?row('event_msg',{type:'item_completed',thread_id:f.pane.sessionId,turn_id:'new',item:{type:'UserMessage',id:'user-item-1',content:[{type:'text',text,text_elements:[]}]},...extra})
  :row('event_msg',{type:'user_message',message:text,...extra});
 return f;
}
function initialFixture(t,mode='legacy'){
 const f=modeFixture(t,mode),header=fs.readFileSync(f.file);
 f.assignment.checkpoint.activeStartedAt=null;
 f.binding={source:f.assignment.checkpoint.source,cursor:header.length,headerSha256:sha(header),cliVersion:'0.164.0',historyMode:mode};
 f.readInitial=()=>readOwnerInitialInput(f.helper,f.pane,{file:f.file,headerBinding:f.binding});
 return f;
}
for(const size of [24*1024,256*1024])test(`initial paginated receipt keeps a bounded physical header: ${size}`,t=>{
 const f=initialFixture(t,'paginated'),header=row('session_meta',{id:f.pane.sessionId,cli_version:'0.164.0',history_mode:'paginated',base_instructions:{text:'x'.repeat(size)}});
 fs.writeFileSync(f.file,header+event('task_started','new')+realInput(f.framed)+f.canonical());
 f.assignment.checkpoint.cursor=Buffer.byteLength(header);f.binding.cursor=f.assignment.checkpoint.cursor;f.binding.headerSha256=sha(header);
 const result=f.readInitial();
 if(size===24*1024){assert.equal(result.receipt?.turnId,'new',result.unresolved);assert.equal(result.receipt.headerCursor,Buffer.byteLength(header));}
 else{assert.equal(result.receipt,undefined);assert.match(result.unresolved,/header/);}
});
for(const mode of ['legacy','paginated']){
 test(`initial ${mode} receipt proves the first exact input before completion and survives restart`,t=>{
  const f=initialFixture(t,mode);
  fs.appendFileSync(f.file,event('task_started','new')+realInput(f.framed)+f.canonical());
  const found=f.readInitial();
  assert.equal(found.receipt?.inputSha256,sha(f.framed),found.unresolved);
  assert.equal(found.receipt.turnId,'new');assert.equal(found.receipt.headerCursor,f.binding.cursor);
  assert.equal(found.receipt.headerSha256,f.binding.headerSha256);assert.equal(found.completion,undefined);
  assert.deepEqual(f.readInitial(),found);
  fs.appendFileSync(f.file,event('task_complete','new'));
  assert.deepEqual(f.readInitial().receipt,found.receipt);assert.equal(f.readInitial().completion?.turnId,'new');
 });
 test(`initial ${mode} receipt permits attributed setup before its first turn`,t=>{
  const f=initialFixture(t,mode),context=row('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'setup'}],internal_chat_message_metadata_passthrough:{content_item_metadata:[{provenance:{type:'agents_md'}}]}});
  fs.appendFileSync(f.file,context+event('task_started','new')+realInput(f.framed)+f.canonical());
  assert.equal(f.readInitial().receipt?.turnId,'new',f.readInitial().unresolved);
 });
 for(const mutation of ['earlier-input','earlier-turn','compacted-history','duplicate-header','late-header','missing-model','duplicate','partial','wrong-header-hash','wrong-boundary','wrong-producer','missing-mode','wrong-mode','wrong-producer-binding','active-checkpoint','context-after-input'])test(`initial ${mode} receipt refuses ${mutation}`,t=>{
  const f=initialFixture(t,mode);
  if(mutation==='wrong-header-hash')f.binding.headerSha256='0'.repeat(64);
  if(mutation==='wrong-boundary'){f.binding.cursor++;f.assignment.checkpoint.cursor++;}
  if(mutation==='wrong-producer')fs.writeFileSync(f.file,row('session_meta',{id:f.pane.sessionId,cli_version:'0.999.0',history_mode:mode}));
  if(mutation==='missing-mode')fs.writeFileSync(f.file,row('session_meta',{id:f.pane.sessionId,cli_version:'0.164.0'}));
  if(['wrong-producer','missing-mode'].includes(mutation)){
   const header=fs.readFileSync(f.file);f.binding.cursor=header.length;f.binding.headerSha256=sha(header);f.assignment.checkpoint.cursor=header.length;
  }
  if(mutation==='wrong-producer-binding')f.binding.cliVersion='0.999.0';
  if(mutation==='wrong-mode')f.binding.historyMode=mode==='legacy'?'paginated':'legacy';
  if(mutation==='active-checkpoint')f.assignment.checkpoint.activeTurn='old';
  const duplicateHeader=row('session_meta',{id:f.pane.sessionId,cli_version:'0.164.0',history_mode:mode});
  const prior=mutation==='earlier-turn'?event('task_started','old')+event('task_complete','old'):
   mutation==='compacted-history'?row('compacted',{replacement_history:[{type:'message',role:'user',content:[{type:'input_text',text:'prior task'}]}]}):mutation==='duplicate-header'?duplicateHeader:'';
  const earlier=mutation==='earlier-input'?realInput('different task')+f.canonical('different task'):'';
  const body=(mutation==='missing-model'?'':realInput(f.framed))+f.canonical();
  const tail=mutation==='duplicate'?f.canonical():mutation==='partial'?'{':mutation==='context-after-input'?realInput('later input'):mutation==='late-header'?duplicateHeader:'';
  fs.appendFileSync(f.file,prior+event('task_started','new')+earlier+body+tail);
  assert.equal(f.readInitial().receipt,undefined);
 });
}
test('initial receipt never falls back to compatibility without a header binding',t=>{
 const f=initialFixture(t);fs.appendFileSync(f.file,event('task_started','new')+realInput(f.framed)+f.canonical()+event('task_complete','new'));
 for(const headerBinding of [undefined,null,false,[]])assert.equal(readOwnerInitialInput(f.helper,f.pane,{file:f.file,headerBinding}).receipt,undefined);
});
for(const mode of ['legacy','paginated']){
 test(`declared ${mode} history keeps attributed setup context separate from its input receipt`,t=>{
  const f=modeFixture(t,mode),context=row('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'private setup instructions'}],
   internal_chat_message_metadata_passthrough:{content_item_metadata:[{provenance:{type:'agents_md'}}]}});
  fs.appendFileSync(f.file,event('task_started','new')+context+realInput(f.framed)+f.canonical()+event('task_complete','new'));
  assert.equal(f.read().completion?.turnId,'new',f.read().unresolved);
 });
 test(`declared ${mode} history binds one canonical input despite its model representation`,t=>{
  const f=modeFixture(t,mode);
  fs.appendFileSync(f.file,event('task_started','new')+realInput(f.framed)+f.canonical()+event('task_complete','new'));
  const observed=f.read();
  assert.equal(observed.completion?.turnId,'new',observed.unresolved);
  assert.equal(observed.proof.inputOffset,f.assignment.checkpoint.cursor+Buffer.byteLength(event('task_started','new')+realInput(f.framed)));
  assert.deepEqual(f.read(),observed,'restart must preserve canonical input attribution');
 });
 for(const mutation of ['second-same-canonical','later-same-model','later-other-model','wrong-mode','unsupported-media','mismatched-pair','two-model-inputs','missing-canonical','context-without-real-input'])test(`declared ${mode} history refuses ${mutation}`,t=>{
  const f=modeFixture(t,mode);
  let tail='';
  if(mutation==='second-same-canonical')tail=f.canonical();
  if(mutation==='later-same-model')tail=realInput(f.framed);
  if(mutation==='later-other-model')tail=realInput('another actual instruction');
  if(mutation==='wrong-mode')tail=mode==='legacy'
   ?row('event_msg',{type:'item_completed',thread_id:f.pane.sessionId,turn_id:'new',item:{type:'UserMessage',id:'other',content:[{type:'text',text:f.framed,text_elements:[]}]}})
   :row('event_msg',{type:'user_message',message:f.framed});
  let canonical=mutation==='unsupported-media' ? mode==='legacy'
   ?f.canonical(f.framed,{images:['private-fixture-image']})
   :f.canonical(f.framed,{item:{type:'UserMessage',id:'media',content:[{type:'text',text:f.framed,text_elements:[]},{type:'image',image_url:'private-fixture-image'}]}}) : f.canonical();
  if(mutation==='missing-canonical')canonical='';
  const supplemental=mutation==='context-without-real-input'
   ?row('response_item',{type:'message',role:'user',content:[{type:'input_text',text:f.framed}],internal_chat_message_metadata_passthrough:{content_item_metadata:[{provenance:{type:'agents_md'}}]}})
   :mutation==='mismatched-pair'?realInput('different instruction'):realInput(f.framed)+(mutation==='two-model-inputs'?realInput(f.framed):'');
  fs.appendFileSync(f.file,event('task_started','new')+supplemental+canonical+tail+event('task_complete','new'));
  assert.equal(f.read().completion,undefined);
 });
}
for(const field of ['thread_id','turn_id'])test(`paginated input refuses changed ${field}`,t=>{
 const f=modeFixture(t,'paginated');
 fs.appendFileSync(f.file,event('task_started','new')+realInput(f.framed)+f.canonical(f.framed,{[field]:'wrong'})+event('task_complete','new'));
 assert.equal(f.read().completion,undefined);
});
test('unknown declared history mode refuses response-item-only completion',t=>{
 const f=modeFixture(t,'future');
 fs.appendFileSync(f.file,event('task_started','new')+realInput(f.framed)+event('task_complete','new'));
 assert.equal(f.read().completion,undefined);
});
test('saved completion receipt separates exact result boundary from advancing follow scan', t => {
  const f = fixture(t), dir = path.join(path.dirname(f.file), 'bots');
  const bots = new Bots({ dir, fill: () => null });
  const { bot } = bots.create({ name: 'Follow receipt fixture', cwd: path.dirname(f.file) });
  bots.append(bot.id, { id: 'owner', role: 'operator', text: 'Check the exact follow result.' });
  f.append();
  const makeInput = () => {
    const found = f.read(), a = f.assignment;
    return { identity: { botId: bot.id, paneId: a.paneId, incarnation: a.id, provider: 'codex', sessionId: a.sessionId, turnId: found.completion.turnId, kind: 'completion' },
      text: 'Exact result', enrollmentKey: JSON.stringify([a.paneId, a.id, 'codex', a.sessionId]),
      enrollment: { source: found.source, cursor: found.cursor, lastResult: found.completion } };
  };
  fs.appendFileSync(f.file, row('compacted', { text: 'valid trailing metadata' }));
  const first = makeInput();
  assert.ok(first.enrollment.cursor > first.enrollment.lastResult.cursor);
  const accepted = bots.acceptHelperEvent(bot.id, first, { observationOnly: true });
  assert.equal(accepted.receipt.cursor, first.enrollment.lastResult.cursor);
  assert.equal(bots.read(bot.id).helperEnrollments[first.enrollmentKey].cursor, first.enrollment.cursor);
  fs.appendFileSync(f.file, row('compacted', { text: 'another valid trailing record' }));
  const retry = makeInput();
  assert.ok(retry.enrollment.cursor > first.enrollment.cursor);
  assert.deepEqual(bots.acceptHelperEvent(bot.id, retry, { observationOnly: true }).receipt, accepted.receipt);
});
for(const current of [false,true])test(`real provider input binds exact ${current?'checkpoint active':'new'} turn after earlier unrelated inputs`,t=>{
 const f=fixture(t),turn=current?'old':'new';
 fs.appendFileSync(f.file,(current?'':event('task_complete','old')+event('task_started',turn))+realInput('earlier unrelated instruction')+realInput(f.framed)+event('task_complete',turn));
 const found=f.read();assert.equal(found.completion?.turnId,turn);assert.equal(found.proof.inputSha256,sha(f.framed));
 const identity={kind:'completion',botId:f.assignment.botId,paneId:f.pane.id,provider:'codex',sessionId:f.pane.sessionId,incarnation:f.assignment.id,turnId:turn};
 assert.equal(validOwnerFollowProof(f.helper,found.proof,identity),true);assert.deepEqual(f.read(),found);
 if(current){assert.equal(validOwnerFollowProof(f.helper,{...found.proof,startedAt:'2026-10-30T16:58:00.000Z'},identity),false);}
});
for(const mode of ['trimmed','multipart','wrong-role','later-unrelated','later-duplicate','later-unsupported','missing-start-time','wrong-completion','precheckpoint-only'])test(`real provider input refuses ${mode}`,t=>{
 const f=fixture(t);let body=realInput(f.framed);
 if(mode==='trimmed')body=realInput(' '+f.framed+' ');
 if(mode==='multipart')body=row('response_item',{type:'message',role:'user',content:[{type:'input_text',text:f.framed},{type:'input_text',text:''}]});
 if(mode==='wrong-role')body=row('response_item',{type:'message',role:'assistant',content:[{type:'input_text',text:f.framed}]});
 if(mode==='later-unrelated')body+=realInput('later instruction');
 if(mode==='later-duplicate')body+=realInput(f.framed);
 if(mode==='later-unsupported')body+=row('response_item',{type:'message',role:'user',content:[{type:'input_image',image_url:'not-read'}]});
 if(mode==='missing-start-time')f.assignment.checkpoint.activeStartedAt=null;
 if(mode==='precheckpoint-only'){fs.appendFileSync(f.file,body);f.assignment.checkpoint.cursor=fs.statSync(f.file).size;body='';}
 fs.appendFileSync(f.file,body+event('task_complete',mode==='wrong-completion'?'other':'old'));
 assert.equal(f.read().completion,undefined);
});

test('synthetic compatibility input can bind an exact checkpoint active turn with a known start',t=>{
 const f=fixture(t);fs.appendFileSync(f.file,row('event_msg',{type:'user_message',message:f.framed})+event('task_complete','old'));
 assert.equal(f.read().completion?.turnId,'old');
});

for(const mode of ['unbound-exact','late-after-completion','late-next-turn','invalid-checkpoint-start'])test(`real input lifecycle refuses ${mode}`,t=>{
 const f=fixture(t);
 if(mode==='unbound-exact')fs.appendFileSync(f.file,event('task_complete','old')+realInput(f.framed)+event('task_started','next')+event('task_complete','next'));
 else {
  if(mode==='invalid-checkpoint-start')f.assignment.checkpoint.activeStartedAt='invalid';
  fs.appendFileSync(f.file,realInput(f.framed)+event('task_complete','old'));
  if(mode==='late-after-completion')fs.appendFileSync(f.file,realInput('later instruction'));
  if(mode==='late-next-turn')fs.appendFileSync(f.file,event('task_started','next')+realInput('later instruction')+event('task_complete','next'));
 }
 assert.equal(f.read().completion,undefined);
});

for(const replacement of ['regular','symlink'])test(`follow reader refuses ${replacement} path replacement during an open read`,t=>{
 const f=fixture(t);f.append();const originalRead=fs.readSync;let replaced=false,result;
 try{
  fs.readSync=function(fd,buffer,offset,length,position){
   const read=originalRead.call(this,fd,buffer,offset,length,position);
   if(!replaced && position===f.assignment.checkpoint.cursor && length>1){
    replaced=true;const detached=f.file+'.detached';fs.renameSync(f.file,detached);
    if(replacement==='regular')fs.copyFileSync(detached,f.file);else fs.symlinkSync(detached,f.file);
   }
   return read;
  };
  result=f.read();
 }finally{fs.readSync=originalRead;}
 assert.equal(replaced,true);assert.equal(result.completion,undefined);assert.ok(result.unresolved);
});
