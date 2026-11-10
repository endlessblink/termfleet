import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { createHelperCompletionObserver } from '../bridge/helper-completion-observer.mjs';
import { createCompletionObservation } from '../bridge/completion-observation.mjs';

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
  return {dir,bot,helper,pane,flags,observe,authorize,open,setHelpers(rows){helperRows=rows;},get bots(){return bots;},restart(){bots=open();}};
}


test('D102: a finished helper is followed up on RECORDED evidence, and a refused tool or missing store keeps it held',async t=>{
 const f=fixture(t);await f.observe();
 let rows=[];const store={queryActionEvidence:()=>rows};
 f.bots.actionEvidence=store;
 f.bots.completionObservation=createCompletionObservation({bots:f.bots,automatic:{status:()=>({paused:false}),draining:false}});
 const events=Object.values(f.bots.read(f.bot.id).helperEvents);
 const last=events[events.length-1];
 const o=f.bots.completionObservation(f.bot.id,last);
 assert.ok(o,'an observation exists for the finished helper');
 assert.deepEqual(Object.values(o.executionBlockers).map(v=>v.state),['clear','clear','clear']);
 assert.equal(f.bots.completionEventPermitted(f.bot.id,last),true,'recorded evidence is clear, so the follow-up is allowed');
 rows=[{created_at:new Date().toISOString(),kind:'tool',state:'failed',action_id:'x',result_code:'tool_permission_declined'}];
 assert.equal(f.bots.completionEventPermitted(f.bot.id,last),false,'a refused tool keeps it held');
 rows=[];f.bots.actionEvidence=null;
 assert.equal(f.bots.completionEventPermitted(f.bot.id,last),false,'no evidence store means unknown, never clear');
});

test('S2.67: an unwoken finished helper records WHICH condition held it',async t=>{
 const f=fixture(t);await f.observe();
 let rows=[];f.bots.actionEvidence={queryActionEvidence:()=>rows};
 f.bots.completionObservation=createCompletionObservation({bots:f.bots,automatic:{status:()=>({paused:false}),draining:false}});
 const last=()=>Object.values(f.bots.read(f.bot.id).helperEvents).at(-1);
 assert.equal(f.bots.completionWakeVerdict(f.bot.id,last()),null,'clear evidence: no failing condition');
 rows=[{created_at:new Date().toISOString(),kind:'tool',state:'failed',action_id:'x',result_code:'tool_permission_declined'}];
 assert.equal(f.bots.completionWakeVerdict(f.bot.id,last()),'blocker-denials-blocked');
 rows=[];
 f.bots.completionObservation=()=>null;
 assert.equal(f.bots.completionWakeVerdict(f.bot.id,last()),'no-observation');
 f.bots.reconcileHelperEvents(f.bot.id);
 assert.equal(last().wakeVerdict?.failed,'no-observation','the reason is saved on the event, not lost');
});

// Noam 10 Nov (button: 'Report right away'): pc-helper's helper finished at 01:12; the result was still hidden 7 hours later
// because the bot had asked him a question at 01:08. A finished result no longer waits behind an open question.
test('a finished helper is reported even while a question to Noam is open, and the turn is told the question stays open',async t=>{
 const f=fixture(t);await f.observe();
 f.bots.actionEvidence={queryActionEvidence:()=>[]};
 f.bots.completionObservation=createCompletionObservation({bots:f.bots,automatic:{status:()=>({paused:false}),draining:false}});
 f.bots.append(f.bot.id,{id:'q-open',role:'bot',text:'Coverage is open.',question:{text:'May the combined measurements count as full coverage?',options:['Accept','Keep open']}});
 const last=Object.values(f.bots.read(f.bot.id).helperEvents).at(-1);
 assert.equal(f.bots.completionObservation(f.bot.id,last).executionBlockers.questions.state,'blocked','the question is really open');
 assert.equal(f.bots.completionWakeVerdict(f.bot.id,last),null,'the finished result may wake the bot');
 assert.match(f.bots.openQuestionNote(f.bot.id),/still open[\s\S]*May the combined measurements count as full coverage\?[\s\S]*Do not ask it again/);
 f.bots.append(f.bot.id,{id:'a1',role:'operator',text:'Accept',answerTo:'q-open',questionAnswer:{kind:'choice',optionId:'q-open:0'}});
 assert.equal(f.bots.openQuestionNote(f.bot.id),'','no note once he answered');
});
