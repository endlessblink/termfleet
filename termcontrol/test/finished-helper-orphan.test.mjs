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



test('S2.68: a later message from Noam does not orphan a finished helper; its result is still queued for the bot',async t=>{
 const f=fixture(t);await f.observe();
 f.bots.actionEvidence={queryActionEvidence:()=>[]};
 f.bots.completionObservation=createCompletionObservation({bots:f.bots,automatic:{status:()=>({paused:false}),draining:false}});
 f.bots.append(f.bot.id,{id:'later-msg',role:'operator',text:'where does this stand?'});
 f.bots.reconcileHelperEvents(f.bot.id);
 const newest=Object.values(f.bots.read(f.bot.id).helperEvents).at(-1);
 assert.equal(newest.state,'pending','the newest finished helper is queued for the bot, not left unwoken');
});
