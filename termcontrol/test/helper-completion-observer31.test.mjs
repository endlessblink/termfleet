import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { createHelperCompletionObserver } from '../bridge/helper-completion-observer.mjs';

function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tf-passive-helper-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const flags={paused:true,draining:false,cancelled:false};
  const open=()=>{const bots=new Bots({dir,fill:()=>null});bots.drain=()=>{};return bots;};
  let bots=open();const {bot}=bots.create({name:'Private parent',cwd:dir});
  bots.append(bot.id,{id:'owner-exact',role:'operator',text:'Review the helper result.'});
  const helper={paneId:'worker',at:1,task:'fixture',completionEnrollment:{source:'fixture-source',cursor:0}};
  const pane={id:'worker',provider:'codex',sessionId:'worker-session',alive:true};
  const lifecycle={source:'fixture-source',cursor:20,activeTurn:null,completions:[{turnId:'turn-1',cursor:10,source:'fixture:10',result:'first'},{turnId:'turn-2',cursor:20,source:'fixture:20',result:'second'}]};
  let helperRows=[helper];
 const observe=()=>createHelperCompletionObserver({automatic:{get draining(){return flags.draining;},observe:fn=>fn()},bots,currentPanes:async()=>({daemon:true,panes:[pane]}),readHelpers:()=>helperRows,readLifecycle:(_pane,enrolled)=>({...lifecycle,completions:lifecycle.completions.filter(row=>row.cursor>(enrolled?.cursor||0))})})();
  const authorize=()=>{bots.completionObservation=(_id,event)=>({ ...flags,botGeneration:bots.read(bot.id).generationId,ownerMessageId:'owner-exact',identity:event.identity,activeTurn:null,sourceRevision:'private-known-complete-fixture',observedAt:Date.now(),executionBlockers:Object.fromEntries(['questions','denials','deliveries'].map(kind=>[kind,{state:'clear',refs:[]}]))});};
  return {dir,bot,helper,pane,flags,lifecycle,observe,authorize,open,setHelpers(rows){helperRows=rows;},get bots(){return bots;},restart(){bots=open();}};
}

test('paused passive completion stores ordered exact receipts once across restart, without queue or dispatch',async t=>{
 const f=fixture(t);await f.observe();
 let events=Object.values(f.bots.read(f.bot.id).helperEvents);
 assert.deepEqual(events.map(e=>[e.identity.turnId,e.state]),[['turn-1','observed'],['turn-2','observed']]);
 assert.equal(f.bots.read(f.bot.id).queued,undefined);assert.equal(f.bots.queues.get(f.bot.id),undefined);
 f.restart();await f.observe();events=Object.values(f.bots.read(f.bot.id).helperEvents);
 assert.equal(events.length,2);f.bots.reconcileHelperEvents(f.bot.id);assert.equal(f.bots.read(f.bot.id).queued,undefined);
});

// 10 Nov, Noam by button ('Report right away'): a question still open for him no longer holds a finished result back
// (a result finished at 01:12 was hidden for 7 hours behind one). Denials and uncertain deliveries still hold it.
test('unknown blockers, pause, cancellation and a new owner never dispatch observed results; an open question no longer holds a finished result',async t=>{
 const f=fixture(t);await f.observe();f.authorize();
 const event=Object.values(f.bots.read(f.bot.id).helperEvents)[0];
 assert.equal(f.bots.completionEventPermitted(f.bot.id,event),false);
 f.flags.paused=false;assert.equal(f.bots.completionEventPermitted(f.bot.id,event),true);
 const valid=f.bots.completionObservation;
 for(const kind of ['denials','deliveries']){f.bots.completionObservation=(...args)=>{const value=valid(...args);value.executionBlockers[kind].state='unknown';return value;};assert.equal(f.bots.completionEventPermitted(f.bot.id,event),false);}
 f.bots.completionObservation=valid;f.flags.cancelled=true;assert.equal(f.bots.completionEventPermitted(f.bot.id,event),false);f.flags.cancelled=false;
 const saved=f.bots.read(f.bot.id);saved.helperEvents[Object.keys(saved.helperEvents)[0]].state='cancelled';f.bots.writeHelperState(saved);
 assert.equal(f.bots.completionEventPermitted(f.bot.id,event),false,'stale event cannot revive cancelled durable receipt');
 f.bots.append(f.bot.id,{id:'question',role:'bot',text:'',question:{text:'Real approval?',options:['One','Two']}});
 const next=Object.values(f.bots.read(f.bot.id).helperEvents)[1];assert.equal(f.bots.completionEventPermitted(f.bot.id,next),true,'an open question does not hide a finished result');
 // The old last line expected a later message of his to hold the result; it only passed because the question above was open.
 // A later message must never orphan a finished result (S2.68); stopping work is the cancelled flag, checked above.
 f.bots.append(f.bot.id,{id:'new-owner',role:'operator',text:'And one more thing.'});assert.equal(f.bots.completionEventPermitted(f.bot.id,next),true);
});

test('exact known private admission preserves order and rechecks cancellation after preflight',async t=>{
 const f=fixture(t);await f.observe();f.authorize();f.flags.paused=false;f.bots.reconcileHelperEvents(f.bot.id);
 assert.equal(f.bots.read(f.bot.id).queued.length,2);
 let calls=0;f.bots.terminalDigest=()=>'';f.bots.liveNow=()=>null;f.bots.withSideNotes=(_id,text)=>text;f.bots.returnIfReset=()=>{};f.bots.freshStartIfFull=()=>{};
 f.bots.preflight=()=>{f.flags.paused=true;return {ok:true};};f.bots.turn=async()=>{calls++;return {text:'unexpected'};};
 await Bots.prototype.drain.call(f.bots,f.bot.id);assert.equal(calls,0);assert.equal(f.bots.read(f.bot.id).queued.length,2);
 assert.ok(Object.values(f.bots.read(f.bot.id).helperEvents).every(e=>e.state==='pending'));
});

test('passive producer preserves original enrollment through duplicate follow observations across restart',async t=>{
 const f=fixture(t);Object.assign(f.helper,{provider:'codex',sessionId:f.pane.sessionId,parentCaller:{generationId:f.bot.generationId,issuingTurnId:'original-parent-turn'}});
 const follow={...f.helper,followed:true,at:f.helper.at+1,completionEnrollment:{source:'fixture-source',cursor:15}};
 f.setHelpers([f.helper,follow]);const original=structuredClone(f.helper),followBefore=structuredClone(follow);
 await f.observe();let events=Object.values(f.bots.read(f.bot.id).helperEvents||{});
 assert.equal(events.length,2,'original observation emits both actual lifecycle completions');
 assert.ok(events.every(e=>e.identity.incarnation===String(original.at)&&e.state==='observed'));
 assert.deepEqual(f.helper,original);assert.deepEqual(follow,followBefore);
 assert.equal(f.bots.read(f.bot.id).queued,undefined);assert.equal(f.bots.queues.get(f.bot.id),undefined);
 f.restart();await f.observe();events=Object.values(f.bots.read(f.bot.id).helperEvents||{});assert.equal(events.length,2);
 assert.equal(f.bots.read(f.bot.id).queued,undefined);
});
for(const mode of ['duplicate-original','replacement-original','changed-original-session','changed-follow-session','foreign-follow-generation','follow-only-duplicates'])test(`passive duplicate normalization refuses ${mode}`,async t=>{
 const f=fixture(t);Object.assign(f.helper,{provider:'codex',sessionId:f.pane.sessionId,parentCaller:{generationId:f.bot.generationId,issuingTurnId:'original-parent-turn'}});
 const follow={...f.helper,followed:true,at:f.helper.at+1};
 let rows=[f.helper,follow];
 if(mode==='duplicate-original')rows.push({...f.helper});
 if(mode==='replacement-original')rows.push({...f.helper,at:f.helper.at+2,parentCaller:{...f.helper.parentCaller,issuingTurnId:'replacement-parent-turn'}});
 if(mode==='changed-original-session')f.helper.sessionId='old-worker-session';
 if(mode==='changed-follow-session')follow.sessionId='replacement-worker-session';
 if(mode==='foreign-follow-generation')follow.parentCaller={...follow.parentCaller,generationId:'foreign-generation'};
 if(mode==='follow-only-duplicates')rows=[follow,{...follow,at:follow.at+1}];
 f.setHelpers(rows);await f.observe();assert.equal(Object.keys(f.bots.read(f.bot.id).helperEvents||{}).length,0);
 assert.equal(f.bots.read(f.bot.id).queued,undefined);
});

test('later exact legacy follow completion is observed across parent turns without execution authority',async t=>{
 const f=fixture(t);Object.assign(f.helper,{provider:'codex',sessionId:f.pane.sessionId,parentCaller:{generationId:f.bot.generationId,issuingTurnId:'old-parent-turn'}});
 const follow={...f.helper,followed:true,at:2,parentCaller:{...f.helper.parentCaller,issuingTurnId:'later-parent-turn'}};
 const before=structuredClone([f.helper,follow]);f.setHelpers([f.helper,follow]);
 const staleClaim={claimId:'old-claim',messageId:'old-owner',generationId:f.bot.generationId,requestIds:['R-20682'],state:'produced-unverified',helperReturn:{version:1,state:'granted',eventId:'old-initial-event',generationId:f.bot.generationId,issuingTurnId:'old-parent-turn',sessionId:'parent-session',expiresAt:Date.now()+60000}};
 const saved=f.bots.read(f.bot.id);saved.ownerTaskReturn=structuredClone(staleClaim);f.bots.writeHelperState(saved);
 fs.writeFileSync(path.join(f.dir,f.bot.id,'helpers.json'),JSON.stringify([f.helper,follow]));
 let dispatches=0;f.bots.drain=()=>{dispatches++;};f.bots.drainAgentTask=()=>{dispatches++;};
 await f.observe();const events=Object.values(f.bots.read(f.bot.id).helperEvents||{});
 assert.equal(events.length,2,'latest lifecycle completion must be recorded even when legacy follow parent differs');
 assert.equal(events.at(-1).identity.turnId,'turn-2');assert.equal(events.at(-1).identity.incarnation,'1');
 assert.ok(events.every(e=>e.state==='observed'));assert.deepEqual([f.helper,follow],before);
 assert.equal(f.bots.read(f.bot.id).queued,undefined);assert.equal(f.bots.queues.get(f.bot.id),undefined);
 assert.deepEqual(f.bots.read(f.bot.id).ownerTaskReturn,staleClaim,'passive observation cannot repin or renew the historical grant');
 assert.equal(f.bots.ownerReturnScope(f.bot.id,staleClaim),false);
 assert.equal(f.bots.reconcileAgentTaskReturn(f.bot.id,{ownerWorkflow:true,eventId:Object.keys(f.bots.read(f.bot.id).helperEvents).at(-1)}),false);
 assert.equal(dispatches,0);
 f.restart();await f.observe();assert.equal(Object.values(f.bots.read(f.bot.id).helperEvents).length,2);
});

for(const mode of ['changed-follow-provider','malformed-follow-parent','uncertain-lifecycle'])test(`mixed-parent receipt refuses ${mode}`,async t=>{
 const f=fixture(t);Object.assign(f.helper,{provider:'codex',sessionId:f.pane.sessionId,parentCaller:{generationId:f.bot.generationId,issuingTurnId:'old-parent-turn'}});
 const follow={...f.helper,followed:true,at:2,parentCaller:{...f.helper.parentCaller,issuingTurnId:'later-parent-turn'}};
 if(mode==='changed-follow-provider')follow.provider='claude';
 if(mode==='malformed-follow-parent')follow.parentCaller.issuingTurnId=null;
 if(mode==='uncertain-lifecycle')f.lifecycle.unresolved='Source replaced';
 f.setHelpers([f.helper,follow]);await f.observe();
 assert.equal(Object.keys(f.bots.read(f.bot.id).helperEvents||{}).length,0);
 assert.equal(f.bots.read(f.bot.id).queued,undefined);
});
