import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { createAutomaticActionBarrier } from '../bridge/automation-pause.mjs';
import { createHelperCompletionPublisher } from '../bridge/helper-completion-publication.mjs';

function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tf-passive-publication-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const operationsDir=path.join(dir,'operations');fs.mkdirSync(operationsDir);
  const pending=path.join(operationsDir,'old.pending.json');
  const bytes=JSON.stringify({version:1,id:'old',label:'unknown-interrupted-operation',at:1});fs.writeFileSync(pending,bytes);
  const automatic=createAutomaticActionBarrier({operationsDir,env:{}});
  let bots;
  const open=()=>{
    bots=new Bots({dir:path.join(dir,'bots'),fill:()=>null});
    for(const method of ['wake','drain','reconcileHelperEvents','endFollow'])bots[method]=()=>{throw Error('Publication cannot execute '+method);};
    return createHelperCompletionPublisher({automatic,bots});
  };
  let publish=open();
  const {bot}=bots.create({name:'Publication fixture',cwd:dir});
  bots.append(bot.id,{id:'owner',role:'operator',text:'Check the result.'});
  const identity={botId:bot.id,paneId:'worker',incarnation:'1',provider:'codex',sessionId:'session',turnId:'turn',kind:'completion'};
  const key=JSON.stringify(['worker','1','codex','session']);
  bots.acceptHelperEvent(bot.id,{identity,enrollmentKey:key,enrollment:{source:'fixture',cursor:10},text:'Synthetic turn ended.'},{observationOnly:true});
  return {automatic,bot,pending,bytes,get bots(){return bots;},publish:()=>publish(),restart(){publish=open();},rows:()=>bots.messages(bot.id).filter(row=>row.system==='finished')};
}

test('passive publication retries a failed append and deduplicates after restart without releasing interrupted work',async t=>{
  const f=fixture(t),append=f.bots.append.bind(f.bots);
  f.bots.append=(id,row)=>{if(row.system==='finished')throw Error('Synthetic unavailable chat');return append(id,row);};
  await assert.rejects(f.publish(),/publication unavailable/);assert.equal(f.rows().length,0);
  f.restart();await f.publish();await f.publish();f.restart();await f.publish();
  assert.equal(f.rows().length,1);assert.equal(f.rows()[0].text,'Agent · turn ended; result unverified.');
  assert.equal(f.automatic.paused,false);assert.equal(f.automatic.status().retained.length,1);assert.equal(fs.readFileSync(f.pending,'utf8'),f.bytes);
  assert.equal(f.bots.read(f.bot.id).queued,undefined);assert.equal(f.bots.queues.get(f.bot.id),undefined);
  assert.equal(Object.values(f.bots.read(f.bot.id).helperEvents)[0].state,'observed');
});

for(const mode of ['draining','new-owner','foreign-generation','unresolved-source'])test(`passive publication refuses ${mode}`,async t=>{
  const f=fixture(t);
  if(mode==='draining')f.automatic.beginDrain();
  if(mode==='new-owner')f.bots.append(f.bot.id,{id:'new-owner',role:'operator',text:'Stop that work.'});
  const bot=f.bots.read(f.bot.id);
  if(mode==='foreign-generation')Object.values(bot.helperEvents)[0].parentIdentity.generationId='older-generation';
  if(mode==='unresolved-source')Object.values(bot.helperEnrollments)[0].unresolved='Source replaced';
  f.bots.writeHelperState(bot);
  await f.publish();assert.equal(f.rows().length,0);assert.equal(fs.readFileSync(f.pending,'utf8'),f.bytes);
});
