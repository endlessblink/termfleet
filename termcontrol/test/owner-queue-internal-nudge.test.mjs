import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Bots} from '../bridge/bots.mjs';
import {workflowScopeCurrent,ownerBatchCurrent} from '../../scripts/lib/bot-caller.mjs';

async function fixture(t,{session="known-parent-session",nextResult={text:'The exact new request was examined.'}}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-busy-owner-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const calls=[],callers=[],snapshots=[];let release,event;
 const bots=new Bots({dir:path.join(root,'bots'),fill:()=>null,callerIssuer:input=>{callers.push(input);snapshots.push({bot:bots.read(input.id),chat:bots.strictTaskChat(input.id)});return null;},run:async(runner,text,options)=>{event=options.onEvent;calls.push({runner,text});if(calls.length===1)return new Promise(r=>{release=r;});return nextResult;}});
 bots.ownerWordsBase=path.join(root,'owner');bots.requirementsDir=path.join(root,'requirements');bots.preflight=()=>({ok:true});bots.terminalDigest=()=>'';bots.liveNow=()=>null;bots.returnIfReset=()=>{};bots.freshStartIfFull=()=>{};
 const {bot}=bots.create({name:'Busy request fixture',cwd:root,provider:'codex',fallback:null});const saved=bots.read(bot.id);saved.sessions.codex=session;bots.write(saved);
 const initial=bots.send(bot.id,'Inspect the existing isolated project task.',{owner:true,sendId:'initial-owner-task'});assert.equal(initial.ok,true);
 for(let n=0;n<50&&!release;n++)await new Promise(r=>setTimeout(r,1));assert.equal(typeof release,'function');
 const send=()=>bots.send(bot.id,'Create and verify a separate isolated report with a helper.',{owner:true,sendId:'busy-owner-task-once'});
 const settle=async()=>{for(let n=0;n<200&&bots.running.has(bot.id);n++)await new Promise(r=>setTimeout(r,2));};
 return{root,bots,id:bot.id,calls,callers,snapshots,send,settle,event:ev=>event(ev),release:()=>release({text:'The original inspection finished.'})};
}

test('an internal nudge in the queue does not keep the owner message waiting for ever (Noam 9 Nov, R-25871)',async t=>{
 const f=await fixture(t);f.send();
 f.bots.queues.get(f.id).unshift('[Closing reply needed] Your last turn ended without any written reply.');
 f.release();await f.settle();assert.equal(f.calls.length,2,'the owner request must run');
});

test('the real shape: the owner message queued twice plus a nudge still runs (Income-Zen 9 Nov)',async t=>{
 const f=await fixture(t);const r=f.send();const msg=f.bots.queues.get(f.id)[0];
 f.bots.queues.get(f.id).unshift('[Closing reply needed] Your last turn ended without any written reply.');
 f.bots.queues.get(f.id).push(msg);
 f.release();await f.settle();assert.equal(f.calls.length,2,'the owner request must run');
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
