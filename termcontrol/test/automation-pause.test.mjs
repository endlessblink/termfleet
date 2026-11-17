import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import {autoCloseFinished} from '../bridge/idle-cleanup.mjs';
const source=fs.readFileSync(new URL('../bridge/server.mjs',import.meta.url),'utf8');
const extract=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
const paused=createAutomaticActionBarrier({env:{TC_PAUSE_AUTOMATIC_ACTIONS:'1'}});
test('paused actual cleanup entry cannot call close or inspect real terminal screens',async()=>{
  let closed=0,planned=0;const offer={id:'synthetic',startedBy:'fixture',provider:'codex',sessionId:'fixture',pid:1,completionToken:'saved-turn'};const plan={offer:[offer],starters:new Map()};
 const context={automatic:paused,autoCloseFinished,idleCleanupPlan:async()=>{planned++;return plan;},requestClose:async()=>{closed++;return{ok:true};},appendAction:()=>{},paneLogFile:()=>'/unused',console:{log(){}}};
 await vm.runInNewContext(extract('async function sweepFinishedHelpers()','if (!process.env.TC_CONFIG_DIR && !process.env.TC_NO_AUTO_CLEANUP)')+'\nsweepFinishedHelpers()',context);
 assert.equal(closed,0);assert.equal(planned,0,'pause must precede screen inspection');
});
test('paused actual bot-events entry cannot nudge, wake or read terminal prompts',async()=>{
 let inputs=0,reads=0;const bots={list:()=>[{}]};
 const context={automatic:paused,bots,automaticBots:bots,currentPanes:async()=>{reads++;return{daemon:true,panes:[]};},reconcileDeliveries(){},helperRecoveryRunning:false,process:{env:{}},recoverBotHelpers:async({nudge})=>nudge({},'fixture',{name:'fixture'}),itemsView:()=>({items:[]}),sendToPane:()=>{inputs++;return{};},checkBotEvents:async()=>{},checkStalledBots(){},console};
 await vm.runInNewContext(extract('async function botEvents()','automaticInterval(() => botEvents()')+'\nbotEvents()',context);
 assert.equal(inputs,0);assert.equal(reads,0);
});

import os from 'node:os';import path from 'node:path';
import {createAutomaticActionBarrier} from '../bridge/automation-pause.mjs';
const temporary=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-auto-pause-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
test('marker pause is reversible, unreadable state fails closed, drain cannot be unpaused',t=>{
 const file=path.join(temporary(t),'paused');const barrier=createAutomaticActionBarrier({file,env:{}});let effects=0;
 const effect=barrier.guard(()=>++effects);assert.equal(effect(),1);
 fs.writeFileSync(file,'maintenance');assert.equal(effect().notSent,true);assert.equal(effects,1);
 fs.unlinkSync(file);assert.equal(effect(),2);
 barrier.beginDrain();assert.equal(effect().paused,true);assert.equal(effects,2);
 assert.equal(createAutomaticActionBarrier({file,env:{},stat:()=>{throw Object.assign(new Error('unreadable'),{code:'EACCES'});}}).paused,true);
 assert.equal(createAutomaticActionBarrier({env:{TC_PAUSE_AUTOMATIC_ACTIONS:'1'}}).paused,true);
});
test('guard rechecks after an await and preserves unpaused positive control',async()=>{
 const env={};const barrier=createAutomaticActionBarrier({env});let input=0;
 const run=async()=>{await Promise.resolve();return barrier.guard(()=>++input)();};
 const pending=run();env.TC_PAUSE_AUTOMATIC_ACTIONS='1';assert.equal((await pending).notSent,true);assert.equal(input,0);
 delete env.TC_PAUSE_AUTOMATIC_ACTIONS;assert.equal(await run(),1);
});
test('actual cleanup sink refuses a pause that arrives during the async plan',async()=>{
 const env={},automatic=createAutomaticActionBarrier({env});let closed=0,planned=0;
  const offer={id:'synthetic',startedBy:'fixture',provider:'codex',sessionId:'fixture',pid:1,completionToken:'saved-turn'};const plan={offer:[offer],starters:new Map()};
 const context={automatic,autoCloseFinished,idleCleanupPlan:async()=>{planned++;env.TC_PAUSE_AUTOMATIC_ACTIONS='1';return plan;},requestClose:async()=>{closed++;return{ok:true};},appendAction:()=>{},paneLogFile:()=>'/unused',console:{log(){}}};
 await vm.runInNewContext(extract('async function sweepFinishedHelpers()','if (!process.env.TC_CONFIG_DIR && !process.env.TC_NO_AUTO_CLEANUP)')+'\nsweepFinishedHelpers()',context);
 assert.equal(closed,0);assert.ok(planned>0,'fixture entered the asynchronous plan before pausing');
});
test('actual cleanup still reaches its ordinary guarded close when not paused',async()=>{
 const automatic=createAutomaticActionBarrier({env:{}});let closed=0;
  const offer={id:'synthetic',startedBy:'fixture',provider:'codex',sessionId:'fixture',pid:1,completionToken:'saved-turn'};const plan={offer:[offer],starters:new Map()};
 const context={automatic,autoCloseFinished,idleCleanupPlan:async()=>plan,requestClose:async()=>{closed++;return{ok:true};},appendAction:()=>{},paneLogFile:()=>'/unused',console:{log(){}}};
 await vm.runInNewContext(extract('async function sweepFinishedHelpers()','if (!process.env.TC_CONFIG_DIR && !process.env.TC_NO_AUTO_CLEANUP)')+'\nsweepFinishedHelpers()',context);
 assert.equal(closed,1);
});
test('paused actual sleep entry cannot inspect or kill a terminal',async()=>{
 let effects=0;const context={automatic:paused,currentPanes:async()=>{effects++;throw Error('must not read');},processTable:()=>{effects++;},sweepSleep:()=>{effects++;},sleepPane:()=>{effects++;}};
 await vm.runInNewContext(extract('export async function sweepIdleAgents()','if (!process.env.TC_CONFIG_DIR && !process.env.TC_NO_AUTO_SLEEP)').replace('export async','async')+'\nsweepIdleAgents()',context);
 assert.equal(effects,0);
});

test('an interrupted read-only poll settles itself at start and no longer freezes every automatic action (31 Oct 18:08)', t => {
  const dir = temporary(t);
  const write = (name, row) => fs.writeFileSync(path.join(dir, name), JSON.stringify(row));
  write('11111111-1111-4111-8111-111111111111.pending.json', { version: 1, id: '11111111-1111-4111-8111-111111111111', label: 'terminal-health', reference: null, at: 1 });
  const ok = createAutomaticActionBarrier({ env: {}, operationsDir: dir });
  assert.equal(ok.paused, false, 'a leftover poll does not pause anything');
  assert.equal(fs.readdirSync(dir).length, 0, 'its marker is gone');
  write('22222222-2222-4222-8222-222222222222.pending.json', { version: 1, id: '22222222-2222-4222-8222-222222222222', label: 'routine-poll', reference: null, at: 1 });
  const kept = createAutomaticActionBarrier({ env: {}, operationsDir: dir });
  assert.equal(kept.status().retained.length, 1, 'anything that might have sent something is still retained');
  assert.equal(kept.paused, false, 'and it pauses nothing else');
  assert.equal(kept.run(() => 'ran', { label: 'unrelated' }), 'ran');
  assert.equal(kept.run(() => assert.fail('never repeated'), { label: 'routine-poll' }).notSent, true, 'only the same operation is refused');
  assert.equal(fs.readdirSync(dir).length, 1, 'its marker is kept');
});

// 7 Nov: two sweeps interrupted by a restart on 4 Nov kept ALL automation refused for 2.5 days.
test('an interrupted scheduled sweep left on disk never pauses other automation; an interrupted delivery still stays unsettled', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-sweep-pause-'));
  const row = (id, label, extra = {}) => fs.writeFileSync(path.join(dir, `${id}.pending.json`), JSON.stringify({ version: 1, id, label, reference: null, at: 1, ...extra }));
  row('a1', 'bot-events'); row('a2', 'held-delivery'); row('a3', 'some-future-sweep', { scheduled: true });
  row('d1', 'automatic delivery', { kind: 'delivery', state: 'uncertain', receipt: null, reference: { kind: 'held', source_id: 'x', pane_id: 'p' } });
  const barrier = createAutomaticActionBarrier({ operationsDir: dir });
  assert.equal(barrier.paused, false, 'old sweep markers do not pause unrelated automation');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['d1.pending.json'], 'only the unsettled delivery record is kept');
  assert.equal(barrier.status().retained.length, 1);
  assert.equal(await barrier.run(() => 'ran', { label: 'unrelated' }), 'ran');
  // A tick made by schedule() leaves a marker that the next start forgets.
  const seen = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-sweep-mark-'));
  const live = createAutomaticActionBarrier({ operationsDir: seen });
  let release; const hold = new Promise(r => { release = r; });
  live.run(() => hold, { label: 'a-sweep', scheduled: true });
  assert.equal(JSON.parse(fs.readFileSync(path.join(seen, fs.readdirSync(seen)[0]), 'utf8')).scheduled, true);
  release();
});

// 16 Nov: one failed tick of the five-minute usage check kept ALL automation refused for about 11 hours, until the bridge was restarted.
import {failOneScheduledTick} from './fixtures/failed-scheduled-tick.mjs';
test('a scheduled check that fails while the bridge runs is settled when it finishes and pauses nothing (16 Nov)', async t => {
  const dir = temporary(t), barrier = createAutomaticActionBarrier({ env: {}, operationsDir: dir });
  failOneScheduledTick(barrier, 'usage-alerts');
  assert.equal(barrier.paused, false, 'one failed check does not pause automatic work');
  assert.equal(await barrier.run(() => 'ran', { label: 'unrelated' }), 'ran');
  assert.deepEqual(fs.readdirSync(dir), [], 'the failed check leaves nothing behind');
});
test('an unsettled operation refuses only the same label and reference, before and after a restart', async t => {
  const dir = temporary(t), same = { label: 'close', reference: { pane_id: 'p1' } };
  const first = createAutomaticActionBarrier({ env: {}, operationsDir: dir });
  await first.run(() => ({ error: 'x' }), same);
  for (const barrier of [first, createAutomaticActionBarrier({ env: {}, operationsDir: dir })]) {
    assert.equal(barrier.paused, false, 'one unsettled operation does not pause automatic work');
    assert.equal(await barrier.run(() => 'ran', { label: 'unrelated' }), 'ran');
    assert.equal(await barrier.run(() => 'ran', { label: 'close', reference: { pane_id: 'p2' } }), 'ran', 'the same action on another terminal runs');
    assert.equal((await barrier.run(() => assert.fail('must not repeat an unsettled operation'), same)).notSent, true);
  }
});
