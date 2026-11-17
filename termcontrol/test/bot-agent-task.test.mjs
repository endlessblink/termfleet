import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { Bots } = await import(process.env.TC_TEST_SOURCE_ROOT
  ? pathToFileURL(path.join(process.env.TC_TEST_SOURCE_ROOT,'termcontrol/bridge/bots.mjs')).href
  : new URL('../bridge/bots.mjs',import.meta.url).href);
import { captureMessage } from '../bridge/requirements.mjs';
import { changeGeneration } from './fixtures/change-generation.mjs';

const generationId='1183882e-d03f-4014-ac5a-35e37703e27b';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function fixture(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-agent-task-')),dir=path.join(root,'bots'),id='aaaaaaaaaaaa',folder=path.join(dir,id);
  fs.mkdirSync(folder,{recursive:true});
  fs.writeFileSync(path.join(folder,'bot.json'),JSON.stringify({id,generationId,name:'Private fixture',provider:'codex',active:'codex',fallback:null,cwd:root,createdAt:Date.now(),sessions:{claude:{id:'unused',started:false},codex:null}}));
  fs.writeFileSync(path.join(folder,'chat.jsonl'),JSON.stringify({id:'created',at:Date.now(),role:'system',text:'Private fixture was created.'})+'\n');
  const bots=new Bots({dir}),runs=[];
  bots.requirementsDir=path.join(root,'requirements');
  bots.preflight=()=>({ok:true});bots.fill=()=>0;
  bots.turn=async(id,text)=>{runs.push({id,text,slot:bots.running.get(id)});return{text:'Observed private fixture result.'};};
  const input={id,text:'Carry out the authorized private fixture check.',sendId:'agent-task-once',expected:{generationId,ownerMessageId:null,provider:'codex',requireIdle:true,requireEmpty:true}};
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return{root,dir,id,folder,bots,runs,input,write:change=>{const b=bots.read(id),previousGeneration=b.generationId;change(b);if(b.generationId!==previousGeneration)changeGeneration(bots,b,b.generationId,{helperState:true});else bots.writeHelperState(b);}};
}
async function settle(f){for(let n=0;n<200&&f.bots.running.has(f.id);n++)await delay(5);assert.equal(f.bots.running.has(f.id),false);}

test('fresh explicit agent task uses one normal-tool attempt and durable origin receipt',async t=>{
  const f=fixture(t),result=f.bots.agentTask(f.input);
  assert.equal(result.ok,true);assert.equal(result.repeated,false);
  await settle(f);assert.equal(f.runs.length,1);
  assert.match(f.runs[0].text,/\[Message from the agent TermFleet repair\]/);
  assert.match(f.runs[0].text,/not Noam/);
  assert.equal(f.runs[0].slot.agentTask,true);assert.equal(f.runs[0].slot.coordination,undefined);
  const rows=f.bots.messages(f.id);
  assert.equal(rows.filter(r=>r.role==='operator').length,0);
  assert.equal(rows.find(r=>r.agentTask)?.from.kind,'agent');
  assert.equal(fs.existsSync(path.join(f.root,'requirements')),false);
  assert.equal(f.bots.read(f.id).agentTask.state,'produced-unverified');
  assert.equal(f.bots.agentTask(f.input).repeated,true);
  assert.equal(f.runs.length,1);
  const reopened=new Bots({dir:f.dir});reopened.requirementsDir=f.bots.reqDir();
  reopened.drain=()=>{throw Error('Never replay accepted agent task');};
  assert.equal(reopened.agentTask(f.input).repeated,true);
  assert.equal(reopened.agentTask({...f.input,sendId:'different-once'}).ok,false);
});

for(const conflict of ['text','generation','expected','legacy-claim','current-owner','current-provider'])test(`same send ID refuses conflicting ${conflict} without publication or execution`,async t=>{
  const f=fixture(t);assert.equal(f.bots.agentTask(f.input).ok,true);await settle(f);
  const input=structuredClone(f.input);
  if(conflict==='text')input.text='Different replay text';
  if(conflict==='generation')f.write(b=>b.generationId='replacement-generation');
  if(conflict==='expected')input.expected.ownerMessageId='new-owner';
  if(conflict==='legacy-claim')f.write(b=>delete b.agentTask.commandSha256);
  if(conflict==='current-owner')f.bots.append(f.id,{role:'operator',text:'New genuine owner input'});
  if(conflict==='current-provider')f.write(b=>b.active='claude');
  const before=fs.readFileSync(path.join(f.folder,'bot.json')),chat=fs.readFileSync(path.join(f.folder,'chat.jsonl'));
  const reopened=new Bots({dir:f.dir});reopened.requirementsDir=f.bots.reqDir();
  assert.equal(reopened.agentTask(input).ok,false);
  assert.equal(f.runs.length,1);
  assert.deepEqual(fs.readFileSync(path.join(f.folder,'bot.json')),before);
  assert.deepEqual(fs.readFileSync(path.join(f.folder,'chat.jsonl')),chat);
});

for(const [name,change]of[
  ['owner history',f=>f.bots.append(f.id,{role:'operator',text:'Actual owner input'})],
  ['other event history',f=>f.bots.append(f.id,{role:'event',text:'Existing task'})],
  ['malformed history',f=>fs.appendFileSync(path.join(f.folder,'chat.jsonl'),'{broken}\n')],
  ['missing history',f=>fs.unlinkSync(path.join(f.folder,'chat.jsonl'))],
  ['old creation',f=>f.write(b=>b.createdAt=Date.now()-11*60*1000)],
  ['used session',f=>f.write(b=>b.sessions.codex='old-session')],
  ['fallback enabled',f=>f.write(b=>b.fallback='claude')],
  ['configured Claude',f=>f.write(b=>b.provider='claude')],
  ['changed generation',f=>f.write(b=>b.generationId='new-generation')],
  ['durable queue',f=>f.write(b=>b.queued=['unrelated'])],
  ['memory queue',f=>f.bots.queues.set(f.id,['unrelated'])],
  ['running turn',f=>f.bots.running.set(f.id,{task:'unrelated'})],
  ['inflight work',f=>f.write(b=>b.inflight={text:'unrelated'})],
  ['retry work',f=>f.write(b=>b.retry={text:'unrelated'})],
  ['blocked work',f=>f.write(b=>b.blocked={code:'stopped'})],
  ['helper enrollment',f=>f.write(b=>b.helperEnrollments={one:{}})],
  ['scope intake',f=>f.write(b=>b.scopeIntakes={one:{state:'accepted'}})],
  ['helper ownership file',f=>fs.writeFileSync(path.join(f.folder,'helpers.json'),'[{"pane":"old"}]')],
  ['own canonical request',f=>captureMessage({source:`bot:${f.id}`,project:'fixture',msgId:'owner',text:'Genuine work'},{dir:f.bots.reqDir()})],
  ['unknown supplied authority',f=>f.input.ownerWords='fake'],
])test(`fresh agent task refuses ${name} before write or dispatch`,async t=>{
  const f=fixture(t);change(f);const before=fs.readFileSync(path.join(f.folder,'bot.json'));
  assert.equal(f.bots.agentTask(f.input).ok,false);assert.equal(f.runs.length,0);
  assert.deepEqual(fs.readFileSync(path.join(f.folder,'bot.json')),before);
});

for(const outcome of[{killed:true},{limit:{text:'limit'}},{error:'failed'}, {stopped:true}])test(`one attempt cannot reset, switch, retry or self-wake after ${Object.keys(outcome)[0]}`,async t=>{
  const f=fixture(t);let count=0;f.bots.turn=async()=>{count++;return outcome;};
  f.bots.switchTo=()=>{throw Error('No switch');};f.bots.wake=()=>{throw Error('No automatic wake');};
  assert.equal(f.bots.agentTask(f.input).ok,true);await settle(f);
  assert.equal(count,1);assert.equal(f.bots.read(f.id).retry,undefined);assert.equal(f.bots.read(f.id).inflight,undefined);
});

test('failed claim storage cannot dispatch; persisted uncertain acceptance never replays',async t=>{
  const f=fixture(t),write=f.bots.writeHelperState.bind(f.bots);
  f.bots.writeHelperState=()=>{throw Object.assign(Error('Read only'),{code:'EROFS'});};
  assert.equal(f.bots.agentTask(f.input).ok,false);assert.equal(f.runs.length,0);
  f.bots.writeHelperState=write;
  f.bots.append=()=>{throw Error('Unconfirmed event publication');};
  assert.equal(f.bots.agentTask(f.input).ok,false);assert.equal(f.runs.length,0);
  assert.equal(f.bots.agentTask(f.input).repeated,true);assert.equal(f.runs.length,0);
});

for(const kind of['stop','generation','replacement','new-owner'])test(`stale ${kind} task cannot publish or clear a replacement slot`,async t=>{
  const f=fixture(t);let finish;f.bots.turn=()=>new Promise(resolve=>{finish=resolve;});
  assert.equal(f.bots.agentTask(f.input).ok,true);
  const slot=f.bots.running.get(f.id);slot.stop=()=>{slot.cancelled=true;};
  if(kind==='stop')f.bots.stop(f.id);
  if(kind==='generation')f.write(b=>b.generationId='replacement-generation');
  if(kind==='replacement')f.bots.running.set(f.id,{task:'replacement'});
  if(kind==='new-owner')f.bots.append(f.id,{role:'operator',text:'New authorized owner input'});
  finish({text:'Stale result must not publish'});await delay(20);
  assert.equal(f.bots.messages(f.id).some(r=>r.text==='Stale result must not publish'),false);
  if(kind==='replacement')assert.equal(f.bots.running.get(f.id).task,'replacement');
});

test('default fill selects active Codex session instead of unrelated configured Claude',t=>{
  const f=fixture(t),bot={provider:'claude',active:'codex',cwd:f.root,sessions:{codex:'codex-current',claude:{id:'claude-unrelated',started:false}}},reads=[];
  // Exercise the actual constructor default, not the fixture override.
  const normal=new Bots({dir:f.dir});
  assert.equal(normal.fill(bot,query=>{reads.push(query);return{percent:27};}),27);
  assert.deepEqual(reads,[{provider:'codex',cwd:f.root,sessionId:'codex-current'}]);
  assert.equal(normal.fill({...bot,active:'claude',sessions:{claude:{id:'claude-current',started:true}}},query=>{assert.equal(query.provider,'claude');assert.equal(query.sessionId,'claude-current');return{percent:43};}),43);
  assert.equal(normal.fill({...bot,sessions:{codex:'unknown'}},()=>null),null);
});

test('readiness reports only codes and question identities and refuses before acceptance',t=>{
  const f=fixture(t);f.write(b=>{b.provider='claude';b.active='codex';});
  f.bots.append(f.id,{id:'real-owner',role:'operator',text:'Private original'});
  f.bots.append(f.id,{id:'real-question',role:'bot',question:{text:'Private approval question',options:['Yes','No']}});
  f.bots.preflight=()=>({ok:false,problems:[{code:'terminals-down',ask:'private error details'}]});
  f.bots.fill=()=>null;
  const readiness=f.bots.coordinationReadiness(f.id);
  assert.equal(readiness.ready,false);assert.equal(readiness.fill,null);assert.equal(readiness.fillProvider,'codex');
  assert.deepEqual(readiness.pendingQuestionIds,['real-question']);assert.equal(readiness.pendingQuestionCount,1);
  assert.ok(readiness.guardCodes.includes('terminals-down'));assert.ok(readiness.guardCodes.includes('pending-question'));
  assert.doesNotMatch(JSON.stringify(readiness),/Private|private error/);
  const [item]=captureMessage({source:`bot:${f.id}`,project:'fixture',msgId:'real-owner',text:'Existing request'},{dir:f.bots.reqDir()});
  const before=f.bots.messages(f.id);
  const result=f.bots.send(f.id,'read-only coordination',{from:{kind:'agent',id:'termfleet-repair',name:'TermFleet repair'},requestIds:[item.id],sendId:'not-ready-once',expected:{generationId,ownerMessageId:'real-owner',provider:'codex',requireIdle:true}});
  assert.equal(result.code,'coordination-not-ready');assert.deepEqual(f.bots.messages(f.id),before);
});

test('restart consumes an uncertain agent task without reexecuting it',t=>{
  const f=fixture(t);f.write(b=>{b.agentTask={claimId:'prior',state:'accepted'};b.inflight={agentTask:true,agentTaskClaimId:'prior',text:'Uncertain prior task'};b.queued=['unrelated work'];});
  f.bots.list=()=>[{id:f.id}];f.bots.drain=()=>{throw Error('No replay');};
  assert.equal(f.bots.resumeInterrupted(),0);
  assert.equal(f.bots.read(f.id).agentTask.state,'interrupted');assert.equal(f.bots.read(f.id).inflight,undefined);
  assert.deepEqual(f.bots.read(f.id).queued,['unrelated work']);
});

test('new authenticated owner input is durably retained and continues after the single agent attempt',async t=>{
  const f=fixture(t);let finish;f.bots.turn=()=>new Promise(resolve=>{finish=resolve;});
  f.bots.ownerWordsBase=path.join(f.root,'private-owner-words');
  assert.equal(f.bots.agentTask(f.input).ok,true);
  let drains=0;f.bots.drain=()=>{drains++;};
  const sent=f.bots.send(f.id,'Read the new authorized owner fixture.',{owner:true,sendId:'new-owner-fixture'});
  assert.equal(sent.ok,true);assert.equal(sent.queued,true);
  assert.equal(f.bots.read(f.id).queued.length,1);
  finish({text:'Old agent result'});await settle(f);
  assert.equal(drains,1);assert.equal(f.bots.messages(f.id).some(row=>row.text==='Old agent result'),false);
  assert.equal(f.bots.read(f.id).agentTask.state,'cancelled');
});

test('ordinary turn callbacks cannot publish progress or change sessions after explicit task Stop',async t=>{
  const f=fixture(t);f.bots.turn=Bots.prototype.turn.bind(f.bots);
  f.bots.run=async(bot,text,callbacks)=>{
    callbacks.onStart(()=>{});f.bots.stop(f.id);
    callbacks.onEvent({session:'stale-session'});callbacks.onEvent({activity:'Stale progress'});
    callbacks.onEvent({said:'Stale statement',progress:true});return{text:'Stale final'};
  };
  assert.equal(f.bots.agentTask(f.input).ok,true);await settle(f);
  assert.equal(f.bots.read(f.id).sessions.codex,null);
  assert.equal(f.bots.messages(f.id).some(row=>/Stale/.test(row.text||'')),false);
});
