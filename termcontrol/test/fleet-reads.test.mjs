import test from 'node:test';
import assert from 'node:assert/strict';
import { botListReader } from '../app/fleet-reads.mjs';
import { createBotInventory } from '../bridge/bot-inventory.mjs';

const ok = bots => ({ ok:true, status:200, json:async()=>({bots}) });
test('concurrent refreshes share a bounded GET and later refresh sees authoritative empty data', async()=>{
  let calls=0;
  const read=botListReader(async (url,opts)=>{
    assert.equal(url,'/api/bots');
    assert.equal(opts.method,undefined);
    if (++calls===1) throw Error('offline');
    return ok(calls===2?[{id:'one'}]:[]);
  },async()=>{});
  const rows=await Promise.all(Array.from({length:8},()=>read()));
  assert.equal(calls,2);
  assert.ok(rows.every(x=>x.data.bots.length===1));
  assert.deepEqual((await read()).data.bots,[]);
});
test('access denial, redirect and rate limits never retry',async()=>{
  for(const res of [{status:401},{status:403},{redirected:true},{status:429}]){
    let calls=0;
    const result=await botListReader(async()=>{calls++;return res})();
    assert.equal(calls,1);
    assert.equal(result.data,undefined);
    if(res.status!==429) assert.equal(result.denied,res);
  }
});
test('persistent outage stops after two attempts',async()=>{
  let calls=0;
  await botListReader(async()=>{calls++;return {status:503}},async()=>{})();
  assert.equal(calls,2);
});
function fixture(overrides={}) {
  return {bots:{list:()=>[{id:'one'}],groups:{list:()=>[]},archived:()=>[]},
    currentPanes:async()=>({panes:[]}), helperState:()=>({waitingOn:2}),
    minutes:()=>1, models:()=>({}), skills:()=>0, timeout:10,...overrides};
}
test('cold read enumerates once and a stuck terminal never blocks the list',async()=>{
  const opts=fixture({currentPanes:()=>new Promise(()=>{})});
  let count=0;
  opts.bots.list=()=>{count++;return [{id:'one'}]};
  const result=await createBotInventory(opts)();
  assert.equal(count,1);
  assert.equal(result.bots[0].id,'one');
  assert.equal(result.bots[0].waitingOn,undefined);
});
test('broken optional summaries cannot hide bots or prevent future recovery',async()=>{
  const fail=()=>{throw Error('broken')};
  const opts=fixture({minutes:fail,models:fail,skills:fail,helperState:fail});
  const read=createBotInventory(opts);
  const result=await read();
  assert.deepEqual(result.bots.map(b=>b.id),['one']);
  assert.equal(result.models,undefined);
  assert.equal(result.skillsWaiting,undefined);
});
test('primary inventory failure is not converted into an empty account',async()=>{
  const opts=fixture();
  opts.bots.list=()=>{throw Error('disk error')};
  await assert.rejects(createBotInventory(opts)(),/disk error/);
});

import { sortedBots } from '../bridge/bot-inventory.mjs';
import { fleetReads } from '../app/fleet-reads.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

test('one unreadable record cannot hide healthy bots or masquerade as an empty directory',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tf-read-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const ids=['111111111111','222222222222','333333333333'];
  for(const id of ids) fs.mkdirSync(path.join(dir,id));
  const opts=fixture();
  Object.assign(opts.bots,{dir,list({onUnavailable}){return sortedBots(this,onUnavailable)},
    summary(id){if(id===ids[1])throw Error('bad record');return {id,pinned:id===ids[2]}}});
  const read=createBotInventory(opts);
  const partial=await read();
  assert.deepEqual(partial.bots.map(b=>b.id),[ids[2],ids[0]]);
  assert.ok(partial.unavailable.includes('bots'));
  opts.bots.summary=()=>null;
  await assert.rejects(read(),/unavailable/);
  opts.bots.dir=path.join(dir,'new');
  assert.deepEqual((await read()).bots,[]);
  fs.writeFileSync(opts.bots.dir,'not a folder');
  await assert.rejects(read(),{code:'ENOTDIR'});
});

test('late waiting data arrives after usable bots without forgetting earlier questions',async t=>{
  const original=global.fetch;
  t.after(()=>{global.fetch=original});
  let finish;
  global.fetch=async url=>url==='/api/waiting'?new Promise(resolve=>{finish=resolve}):
    {ok:true,json:async()=>({bots:[{id:'one'}],panes:[]})};
  const late=Promise.withResolvers();
  const first=await fleetReads({previous:{waiting:{items:[1]}},botsTab:()=>true,onLate:late.resolve});
  assert.deepEqual(first.waiting.items,[1]);
  assert.equal(first.bots.bots[0].id,'one');
  finish({ok:true,json:async()=>({items:[]})});
  assert.deepEqual((await late.promise).waiting.items,[]);
});

test('only a transient outage preserves previous bots, never empty or denied reads',async t=>{
  const original=global.fetch;
  t.after(()=>{global.fetch=original});
  let response={status:503};
  global.fetch=async url=>url==='/api/bots'?response:{ok:true,json:async()=>({panes:[]})};
  const previous={bots:{bots:[{id:'one'}]}};
  const read=()=>fleetReads({previous,botsTab:()=>true,failedRead:r=>Error(String(r.status))});
  assert.deepEqual((await read()).bots,previous.bots);
  response=ok([]);
  assert.deepEqual((await read()).bots.bots,[]);
  response={status:403};
  await assert.rejects(read(),/403/);
});
