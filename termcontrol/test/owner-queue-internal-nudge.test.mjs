import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Bots} from '../bridge/bots.mjs';
import {workflowScopeCurrent,ownerBatchCurrent} from '../../scripts/lib/bot-caller.mjs';

async function fixture(t,{session="known-parent-session",nextResult={text:'The exact new request was examined.'},firstResult={text:'The original inspection finished.'}}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-busy-owner-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const calls=[],callers=[],snapshots=[];let release,event;
 const bots=new Bots({dir:path.join(root,'bots'),fill:()=>null,callerIssuer:input=>{callers.push(input);snapshots.push({bot:bots.read(input.id),chat:bots.strictTaskChat(input.id)});return null;},run:async(runner,text,options)=>{event=options.onEvent;calls.push({runner,text,entries:structuredClone(bots.queues.inHand(runner.id)),waiting:structuredClone(bots.queues.entries(runner.id)),requestIds:[...bots.running.get(runner.id).requestIds],scope:structuredClone(bots.read(runner.id).inflight?.workflowScope)});if(calls.length===1)return new Promise(r=>{release=r;});return calls.length===2?nextResult:{text:'The earlier private reply is now recorded.'};}});
 bots.ownerWordsBase=path.join(root,'owner');bots.requirementsDir=path.join(root,'requirements');bots.preflight=()=>({ok:true});bots.terminalDigest=()=>'';bots.liveNow=()=>null;bots.returnIfReset=()=>{};bots.freshStartIfFull=()=>{};
 const {bot}=bots.create({name:'Busy request fixture',cwd:root,provider:'codex',fallback:null});const saved=bots.read(bot.id);saved.sessions.codex=session;bots.write(saved);
 const initial=bots.send(bot.id,'Inspect the existing isolated project task.',{owner:true,sendId:'initial-owner-task'});assert.equal(initial.ok,true);
 for(let n=0;n<50&&!release;n++)await new Promise(r=>setTimeout(r,1));assert.equal(typeof release,'function');
 const send=()=>bots.send(bot.id,'Create and verify a separate isolated report with a helper.',{owner:true,sendId:'busy-owner-task-once'});
 const settle=async()=>{for(let n=0;n<200&&bots.running.has(bot.id);n++)await new Promise(r=>setTimeout(r,2));};
 return{root,bots,id:bot.id,calls,callers,snapshots,send,settle,event:ev=>event(ev),release:()=>release(firstResult)};
}

for(const duplicate of [false,true])test(`a note-shaped row never blocks or borrows the queued owner's grant${duplicate?' with duplicate owner rows':''} (R-25871)`,async t=>{
 const f=await fixture(t),r=f.send(),words=f.bots.queues.get(f.id)[0];
 const nudge='[Closing reply needed] Your last turn ended without any written reply.';
 f.bots.queues.get(f.id).unshift(nudge);if(duplicate)f.bots.queues.get(f.id).push(words);
 const saved=structuredClone(f.bots.queues.entries(f.id).find(row=>row.words===nudge));
 const ownerRows=f.bots.queues.entries(f.id).filter(row=>row.of===r.message.id).map(row=>row.id);
 assert.equal(saved.owes,'reply');assert.equal(saved.cause.kind,'message');assert.notEqual(saved.cause.of,r.message.id);
 f.release();await f.settle();
 const owner=f.calls[1],separate=f.calls[2];
 assert.equal(owner.scope?.kind,'owner-request-v1');assert.equal(owner.scope.originMessageId,r.message.id);
 assert.equal(f.calls.length,3);
 assert.deepEqual(owner.requestIds,f.bots.handed.get(r.message.id).items);
 assert.deepEqual(owner.entries.map(row=>row.id),ownerRows);assert.equal(owner.text.includes(nudge),false);
 const stillWaiting=owner.waiting.find(row=>row.id===saved.id);assert.ok(stillWaiting);
 for(const key of ['id','words','state','cause','owes'])assert.deepEqual(stillWaiting[key],saved[key]);
 assert.deepEqual(separate.entries.map(row=>row.id),[saved.id]);assert.equal(separate.scope,undefined);
 assert.equal(f.callers[2].workflowScope,undefined);assert.equal(separate.text.includes(nudge),true);
 assert.equal(f.bots.queues.get(f.id).length,0);
 assert.equal(f.bots.messages(f.id).filter(row=>row.role==='bot'&&row.text==='The exact new request was examined.').length,1);
});

test('a supported empty-reply correction keeps its original debt outside the queued owner grant',async t=>{
 const f=await fixture(t,{firstResult:{text:''}}),r=f.send();
 f.release();await f.settle();assert.equal(f.calls.length,3);
 const owner=f.calls[1],correction=f.calls[2],entry=correction.entries[0];
 assert.equal(owner.scope.originMessageId,r.message.id);
 assert.ok(entry.correctionOf?.length);assert.equal(entry.owes,'reply');assert.equal(entry.cause.kind,'message');
 assert.notEqual(entry.cause.of,r.message.id);assert.equal(correction.scope,undefined);
 assert.equal(owner.entries.some(row=>row.id===entry.id),false);assert.equal(f.bots.queues.get(f.id).length,0);
});

test('a message that waits over 3 minutes without starting is said out loud, once',async t=>{
 const f=await fixture(t);f.release();await f.settle();
 f.bots.queues.set(f.id,['waiting for ever']);f.bots.drain=()=>{};let clock=Date.now();f.bots.now=()=>clock;
 f.bots.kick(f.id);clock+=4*60_000;f.bots.kick(f.id);f.bots.kick(f.id);
 assert.equal(f.bots.messages(f.id).filter(m=>m.role==='error'&&/waiting more than 3 minutes/.test(m.text)).length,1);
});

test('a held helper result or an internal nudge waiting in line never raises the waiting-message alarm (pc-helper 9 Nov 23:18)',async t=>{
 const f=await fixture(t);f.release();await f.settle();
 f.bots.queues.set(f.id,['[Event, not from Noam; helper event 2f729ba81943a8d8394a9993abbe3f2ce2c87f1d700d18b8c6c8d7fec0bc1fb2] The Codex terminal agent ended its turn.','[Closing reply needed] Your last turn ended without any written reply.']);
 f.bots.drain=()=>{};let clock=Date.now();f.bots.now=()=>clock;
 f.bots.kick(f.id);clock+=10*60_000;f.bots.kick(f.id);
 assert.equal(f.bots.messages(f.id).filter(m=>m.role==='error'&&/waiting more than 3 minutes/.test(m.text)).length,0);
 f.bots.queues.get(f.id).push('his own words');f.bots.kick(f.id);clock+=4*60_000;f.bots.kick(f.id);
 assert.equal(f.bots.messages(f.id).filter(m=>m.role==='error'&&/waiting more than 3 minutes/.test(m.text)).length,1,'his own message still raises it');
});

test('an ordinary busy turn never upgrades incoming conversational messages into a helper grant', async t=>{
 const f=await fixture(t);
 const slot=f.bots.running.get(f.id), state=f.bots.read(f.id);
 delete slot.ownerReturnClaimId; delete state.inflight.workflowScope;
 f.bots.write(state);
 const a=f.send();
 const b=f.bots.send(f.id,'Another ordinary follow-up.',{owner:true,sendId:'ordinary-follow-up'});
 const waiting=f.bots.queues.entries(f.id).filter(r=>[a.message.id,b.message.id].includes(r.of));
 assert.equal(waiting.length,2);
 assert.ok(waiting.every(r=>!r.ownerAdmission&&r.ordinaryArrival?.messageId===r.of));
 f.release();await f.settle();
 assert.equal(f.calls.length,2);
 assert.deepEqual(f.calls[1].entries.map(r=>r.of),[a.message.id,b.message.id]);
 assert.equal(f.calls[1].scope,undefined);
 assert.equal(f.bots.queues.get(f.id).length,0);
});
