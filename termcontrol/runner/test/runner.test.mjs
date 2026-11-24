import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID as id } from 'node:crypto';
import { call } from '../../core/client.mjs';
import { ChatRunner } from '../runner.mjs';

const delay = ms => new Promise(r => setTimeout(r, ms));
async function until(fn) { for (let n=0;n<300;n++) { const value=await fn(); if(value)return value; await delay(10); } throw Error('condition timed out'); }
async function fixture(t, provider='claude') {
  const directory=mkdtempSync(join(tmpdir(),'tc-chat-')), conversation=id();
  const sources=['owner','bot','agent'].map(role=>({id:id(),conversation,run:id(),sender:role,role,token:id()}));
  writeFileSync(join(directory,'config.json'),JSON.stringify({sources}));
  const bin=join(directory,'bin'); mkdirSync(bin);
  const script=`#!/usr/bin/env node
const fs=require('node:fs');
(async()=>{let input='';for await(const part of process.stdin)input+=part;
const p=JSON.parse(input);fs.appendFileSync(process.env.LAUNCH_LOG,JSON.stringify(p)+'\\n');
const event=(kind,body={})=>{const e={protocol:'tc-run/1',...p.identity,kind,...body};console.log(JSON.stringify(process.env.TC_PROVIDER==='claude'?{type:'assistant',message:{content:[{type:'text',text:JSON.stringify(e)}]}}:{type:'item.completed',item:{type:'agent_message',text:JSON.stringify(e)}}));};
if(process.env.BAD_ID)p.identity.request='wrong';
event('received');
if(p.role==='bot'&&process.env.HANG_BOT==='1')setInterval(()=>{},1000);
else if(p.role==='bot')event('result',{decision:process.env.LOOKUP&&!p.context.lookupResults?{lookup:[p.context.trigger.id]}:p.context.trigger.kind==='owner-message'&&p.context.trigger.payload.text!=='hello'?{helper:{task:'check health plan',acceptance:'checked',build:'private-1'}}:{reply:'Your plan is ready.'}});
else {event('progress',{text:'Checking the plan',step:1,total:1});if(process.env.HANG_HELPER==='1')setInterval(()=>{},1000);else{if(process.env.DELAY_HELPER)await new Promise(r=>setTimeout(r,Number(process.env.DELAY_HELPER)));event('result',{text:'Plan checked',proof:process.env.NO_PROOF?'':{type:'test',evidence:'private receipt',acceptance:'checked',build:'private-1'}});}}
})();`;
  for(const name of ['claude','codex'])writeFileSync(join(bin,name),script,{mode:0o700});
  const env={...process.env,PATH:`${bin}:${process.env.PATH}`,TC_CLAUDE_BIN:join(bin,'claude'),TC_CODEX_BIN:join(bin,'codex'),TC_PROVIDER:provider,LAUNCH_LOG:join(directory,'launches')};
  let core, writer;
  async function start(){core=spawn(process.execPath,[new URL('../../core/service.mjs',import.meta.url).pathname,directory],{env,stdio:['ignore','pipe','pipe']});core.stdout.on('data',p=>{const m=p.toString().match(/"pid":(\d+)/);if(m)writer=Number(m[1]);});core.stderr.resume();await until(async()=>{try{return(await call(directory,sources[0].token,'GET','/view')).status===200;}catch{return false;}});}
  async function stop(){if(core?.exitCode===null){const ended=once(core,'exit');process.kill(writer,'SIGKILL');await ended;}}
  await start();const sent=[];
  const options={directory,sources,provider,model:provider==='claude'?'sonnet':'gpt-6.1',cwd:directory,env,budgetBytes:12000,sendReply:async entry=>{sent.push(entry);return 'delivered';},verifyProof:async proof=>proof.evidence==='private receipt'};
  const runner=new ChatRunner(options);await runner.open();
  t.after(async()=>{await runner.stopProcesses();await stop();rmSync(directory,{recursive:true,force:true});});
  return {runner,options,env,sent,directory,start,stop,view:()=>runner.view(),launches:()=>{try{return readFileSync(env.LAUNCH_LOG,'utf8').trim().split('\n').map(JSON.parse);}catch{return[];}}};
}
for(const provider of ['claude','codex'])test(`${provider}: message to recorded reply`,async t=>{
  const f=await fixture(t,provider);await f.runner.message('hello');await f.runner.drain();
  assert.equal(f.sent.length,1);assert.equal(f.sent[0].payload.text,'Your plan is ready.');assert.equal((await f.view()).entries.find(e=>e.kind==='owner-message').state,'closed');assert.equal(f.launches().length,1);
});
test('proof wakes bot once across core restart and runner reopen',async t=>{
  const f=await fixture(t);await f.runner.message('check');await f.runner.drain();await f.stop();await f.start();await f.runner.drain();
  const reopened=new ChatRunner(f.options);await reopened.open();await reopened.drain();
  const v=await f.view();assert.equal(v.entries.filter(e=>e.kind==='proof').length,1);assert.equal(v.entries.filter(e=>e.payload.wakeFor).length,1);assert.equal(f.launches().length,3);assert.equal(f.sent.length,1);
});
test('unproven finish stays claimed',async t=>{
  const f=await fixture(t);f.env.NO_PROOF='1';await f.runner.message('check');await f.runner.drain();assert.ok((await f.view()).entries.some(e=>e.kind==='agent-hand-off'&&e.state==='finished-claimed'));assert.equal((await f.view()).entries.filter(e=>e.kind==='proof').length,0);
});
test('Stop kills owned helper, holds queue, ignores late results',async t=>{
  const f=await fixture(t);f.env.HANG_HELPER='1';await f.runner.message('check');const draining=f.runner.drain();await until(()=>f.launches().some(e=>e.role==='helper'));await f.runner.message('queued');await f.runner.stop();await draining;
  const v=await f.view();assert.equal(v.stopped,true);assert.equal(f.runner.processes.size,0);assert.ok(v.entries.some(e=>e.payload.text==='queued'&&e.state==='held-after-stop'));const task=v.entries.find(e=>e.kind==='agent-hand-off');assert.equal(await f.runner.helperEvent(task.id,{kind:'result',text:'late'}),false);assert.equal(f.sent.length,0);assert.equal(f.launches().length,2);
});
test('helper result survives core outage',async t=>{
  const f=await fixture(t);f.env.DELAY_HELPER='150';await f.runner.message('check');const draining=f.runner.drain();await until(()=>f.launches().some(e=>e.role==='helper'));await f.stop();await delay(250);await f.start();await draining;await f.runner.drain();assert.equal(f.sent.length,1);assert.equal(f.launches().length,3);
});
test('uncertain send held, never resent',async t=>{
  const f=await fixture(t);let sends=0;f.options.sendReply=async()=>{sends++;throw Error('connection lost');};const r=new ChatRunner(f.options);await r.open();await r.message('hello');await r.drain();await r.drain();const recovered=new ChatRunner(f.options);await recovered.open();await recovered.drain();assert.equal(sends,1);assert.ok((await r.view()).entries.some(e=>e.payload.result==='unsure'));
});
test('one concurrent claimant and model floor',async t=>{
  const f=await fixture(t);const r=new ChatRunner(f.options);await r.open();await f.runner.message('hello');await f.runner.message('hello');await Promise.all([f.runner.drain(),r.drain()]);assert.equal(f.launches().length,2);assert.equal(f.sent.length,2);assert.throws(()=>new ChatRunner({...f.options,model:'haiku'}),/model floor/);
});
test('Stop from another client cancels the exclusive worker',async t=>{
  const f=await fixture(t);f.env.HANG_HELPER='1';await f.runner.message('check');const work=f.runner.drain();await until(()=>f.launches().some(e=>e.role==='helper'));
  const other=new ChatRunner(f.options);await other.open();await other.stop();await work;assert.equal(f.runner.processes.size,0);assert.equal(f.sent.length,0);assert.equal((await f.view()).stopped,true);
});
test('Stop during bot turn records observed process exit',async t=>{
  const f=await fixture(t);f.env.HANG_BOT='1';await f.runner.message('hello');const work=f.runner.drain();await until(()=>f.launches().length);await f.runner.stop();await work;
  assert.equal(f.sent.length,0);assert.equal(f.runner.processes.size,0);
  const exit=(await f.view()).entries.find(e=>e.payload.event==='exit');assert.equal(exit.payload.signal,'SIGKILL');assert.equal(exit.payload.stopped,true);
});
test('wrong structured identity never becomes a receipt',async t=>{
  const f=await fixture(t);f.env.BAD_ID='1';await f.runner.message('hello');await f.runner.drain();const v=await f.view();assert.equal(f.sent.length,0);assert.ok(!v.entries.some(e=>e.payload.state==='received'));assert.equal(v.entries.find(e=>e.kind==='owner-message').state,'failed');
});
test('interrupted claimed turn is held after confirmed worker exit, never repeated',async t=>{
  const f=await fixture(t);const message=await f.runner.message('hello');const target=(await f.view()).entries.find(e=>e.id===message.id);assert.equal(await f.runner.claim(target,f.runner.bot),true);
  const recovered=new ChatRunner(f.options);await recovered.open();await assert.rejects(()=>recovered.recoverInterrupted(),/exit must be confirmed/);await recovered.recoverInterrupted({previousWorkerExited:true});await recovered.drain();assert.equal(f.launches().length,0);assert.equal((await f.view()).entries.find(e=>e.id===message.id).state,'failed');
});
test('wake policy is record data; show-only owner messages cost no turns',async t=>{
  const f=await fixture(t);await f.runner.setWakeRules([{id:'owner-message',event:'owner-message',action:'show'}],1);await f.runner.message('hello');await f.runner.drain();assert.equal(f.launches().length,0);assert.equal(f.sent.length,0);
});
test('context preserves exact owner words within its measured budget',async t=>{
  const f=await fixture(t);await f.runner.message('hello');await f.runner.drain();const input=f.launches()[0];assert.equal(input.context.trigger.payload.text,'hello');assert.ok(Buffer.byteLength(JSON.stringify(input.context))<=f.options.budgetBytes);assert.ok(input.context.rules.length);
});
test('bounded history lookup gets its own durable turn and does not re-run on reopen',async t=>{
  const f=await fixture(t);f.env.LOOKUP='1';await f.runner.message('hello');await f.runner.drain();const inputs=f.launches();assert.equal(inputs.length,2);assert.equal(inputs[1].context.lookupResults[0].payload.text,'hello');assert.equal(f.sent.length,1);await f.runner.drain();assert.equal(f.launches().length,2);
});
test('claimed wake after interrupted worker is failed rather than launched twice',async t=>{
  const f=await fixture(t);const owner=await f.runner.message('hello');
  const wake=await f.runner.write(f.runner.bot,'request',{wakeFor:id(),ownerMessage:owner.id,assignedRun:f.runner.bot.run,reason:'Helper result needs reporting'},null,{recipient:f.runner.bot.sender});
  const entry=(await f.view()).entries.find(e=>e.id===wake.id);await f.runner.claim(entry,f.runner.bot);
  const recovered=new ChatRunner(f.options);await recovered.open();await recovered.recoverInterrupted({previousWorkerExited:true});await recovered.drain();
  assert.equal((await f.view()).entries.find(e=>e.id===wake.id).state,'failed');assert.equal(f.launches().length,1);assert.equal(f.sent.length,1);
});
test('proof checker refusal cannot promote helper evidence',async t=>{
  const f=await fixture(t);f.runner.verifyProof=async()=>false;await f.runner.message('check');await f.runner.drain();assert.ok((await f.view()).entries.some(e=>e.kind==='agent-hand-off'&&e.state==='finished-claimed'));assert.equal((await f.view()).entries.filter(e=>e.kind==='proof').length,0);
});
test('kernel chat ownership survives competing processes and releases after owner crash',async t=>{
  const f=await fixture(t);const moduleUrl=new URL('../ownership.mjs',import.meta.url).href;
  const child=spawn(process.execPath,['--input-type=module','-e',`import {ownChat} from ${JSON.stringify(moduleUrl)};await ownChat(process.env.PRIVATE_CHAT,'fake-private-owner',async()=>{});console.log('ready');process.stdin.resume();`],{env:{...f.env,PRIVATE_CHAT:f.directory},stdio:['pipe','pipe','pipe']});
  child.stderr.resume();t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');});await once(child.stdout,'data');
  await f.runner.message('hello');await f.runner.drain();assert.equal(f.launches().length,0);
  const exited=once(child,'exit');child.kill('SIGKILL');await exited;
  await until(async()=>{await f.runner.drain();return f.launches().length;});assert.equal(f.launches().length,1);assert.equal(f.sent.length,1);
});
test('after Stop the owner can continue: held work stays held, his new message is answered once',async t=>{
  const f=await fixture(t);f.env.HANG_HELPER='1';await f.runner.message('check');const draining=f.runner.drain();await until(()=>f.launches().some(e=>e.role==='helper'));
  const queued=await f.runner.message('queued');await f.runner.stop();await draining;
  const launched=f.launches().length;
  await f.runner.resume();assert.equal((await f.view()).stopped,false);
  await f.runner.drain();assert.equal(f.launches().length,launched,'continuing starts nothing by itself');
  assert.equal((await f.view()).entries.find(e=>e.id===queued.id).state,'held-after-stop');
  const task=(await f.view()).entries.find(e=>e.kind==='agent-hand-off');
  assert.equal(await f.runner.helperEvent(task.id,{kind:'result',text:'late'}),false,'work from before Stop stays ignored');
  await f.runner.message('hello');await f.runner.drain();
  assert.equal(f.sent.length,1);assert.equal(f.launches().length,launched+1);
  // The record, not this instance, decides: a reopened runner sees the same open chat.
  const again=new ChatRunner(f.options);await again.open();await again.message('hello');await again.drain();assert.equal(f.sent.length,2);
});
test('only the owner can continue a stopped chat, and only a stopped one',async t=>{
  const f=await fixture(t);
  const open=await f.view();
  await assert.rejects(()=>f.runner.write(f.runner.owner,'resume',{reason:'nothing stopped'},null,{expected:{revision:open.revision}}),/not stopped/);
  await f.runner.stop();const v=await f.view();
  await assert.rejects(()=>f.runner.write(f.runner.bot,'resume',{reason:'bot'},null,{expected:{revision:v.revision}}),/owner/);
  assert.equal((await f.view()).stopped,true);
});
test('a message accepted while the previous turn is closing is answered, not left waiting',async t=>{
  const f=await fixture(t);
  await f.runner.message('hello');
  const look=f.runner.drainQueue.bind(f.runner);let late=null;
  // Deterministic last look: the new message lands after it, before the drain is over.
  f.runner.drainQueue=async()=>{await look();if(!late){late=await f.runner.message('hello');void f.runner.drain();}};
  await f.runner.drain();
  await until(()=>f.sent.length===2);
  assert.equal((await f.view()).entries.find(e=>e.id===late.id).state,'closed');
});
