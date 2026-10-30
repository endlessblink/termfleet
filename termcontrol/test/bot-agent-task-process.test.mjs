import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

test('authenticated paused host accepts a fresh explicit agent task once with normal attributed caller context', {timeout:20000}, async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-agent-task-process-')),cfg=path.join(root,'config');fs.mkdirSync(cfg);
  fs.writeFileSync(path.join(cfg,'automatic-actions.paused'),'Keep automatic actions paused.');
  const source=process.env.TC_TEST_SOURCE_ROOT||path.resolve(new URL('../..',import.meta.url).pathname);
  const botsUrl=pathToFileURL(path.join(source,'termcontrol/bridge/bots.mjs')).href;
  const callerUrl=pathToFileURL(path.join(source,'scripts/lib/bot-caller.mjs')).href;
  const wrapper=path.join(root,'private-bots.mjs'),loader=path.join(root,'private-loader.mjs'),effects=path.join(root,'effects.jsonl'),base=path.join(root,'private-caller-authority');
  fs.writeFileSync(wrapper,`import fs from 'node:fs';
import {Bots as Original} from ${JSON.stringify(botsUrl+'?agent-task-fixture')};
import {issueBotCaller,resolveBotCaller} from ${JSON.stringify(callerUrl)};
export * from ${JSON.stringify(botsUrl+'?agent-task-fixture')};
export class Bots extends Original {
 constructor(options){super({...options,callerIssuer:input=>issueBotCaller(input,{base:${JSON.stringify(base)}}),run:async(bot,text,callbacks)=>{
  const caller=resolveBotCaller({TERMFLEET_BOT_CALLER_TOKEN:bot.callerToken,TERMFLEET_BOT_ID:bot.id,TERMFLEET_BOT_NAME:bot.name},{base:${JSON.stringify(base)}});
  fs.appendFileSync(${JSON.stringify(effects)},JSON.stringify({kind:caller.kind,provider:caller.provider,generationId:caller.generationId,issuingTurnId:caller.issuingTurnId,coordination:!!caller.coordinationScope,context:!!bot.requirementsContext,envelope:text.startsWith('[Message from the agent TermFleet repair]')})+'\\n');
  callbacks.onEvent({session:'private-fixture-session'});return{text:'Observed private fixture data.'};
 }});this.fill=()=>null;}
 preflight(){return{ok:true};}
 captureRequirements(){throw Error('Agent task cannot capture human requests');}
}
`);
  fs.writeFileSync(loader,`import{registerHooks}from'node:module';registerHooks({resolve(s,c,next){const r=next(s,c);return r.url===${JSON.stringify(botsUrl)}?{url:${JSON.stringify(pathToFileURL(wrapper).href)},shortCircuit:true}:r;}});`);
  const reservation=net.createServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
  const child=spawn(process.execPath,['--import',loader,'termcontrol/bridge/server.mjs'],{cwd:source,stdio:['ignore','pipe','pipe'],env:{...process.env,TC_CONFIG_DIR:cfg,TC_HOST:'127.0.0.1',TC_PORT:String(port),XDG_DATA_HOME:path.join(root,'data'),XDG_RUNTIME_DIR:path.join(root,'runtime'),TERMFLEET_REQ_DIR:path.join(root,'requirements'),TC_PAUSE_AUTOMATIC_ACTIONS:'1',TC_NO_AGENT_HEALTH:'1',TC_NO_CANARY:'1',TC_NO_TERMINAL_HEALTH:'1',TC_NO_WATCHDOG:'1',TC_NO_AUTO_CLEANUP:'1',TC_NO_AUTO_SLEEP:'1',TC_NO_DOCK_ICON:'1',TC_NO_WAITING_NOTIFY:'1'}});
  let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){const done=new Promise(resolve=>child.once('exit',resolve));child.kill('SIGTERM');await done;}fs.rmSync(root,{recursive:true,force:true});});
  for(let n=0;n<160&&!output.includes('TermControl bridge on');n++){if(child.exitCode!==null)throw Error('Private bridge startup failed');await new Promise(resolve=>setTimeout(resolve,25));}
  assert.match(output,/TermControl bridge on/);
  const origin=`http://127.0.0.1:${port}`;
  const request=(route,body,cookie='',requestOrigin=origin)=>fetch(origin+route,{method:'POST',headers:{origin:requestOrigin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
  assert.equal((await request('/api/bot/agent-task',{})).status,401);
  assert.equal((await fetch(origin+'/api/bot/readiness?id=aaaaaaaaaaaa')).status,401);
  const password='private-fixture-passphrase-42';
  const setup=await fetch(origin+'/setup',{method:'POST',redirect:'manual',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:'fixture@example.test',password,confirm:password})});
  assert.equal(setup.status,302);const cookie=setup.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie);
  const created=await request('/api/bots',{name:'Disposable fixture',job:'Private isolated test',provider:'codex',fallback:'none',cwd:root},cookie);assert.equal(created.status,200);
  const {bot}=await created.json(),id=bot.id;
  const input={id,text:'Read the private fixture and report observed data.',sendId:'agent-process-once',expected:{generationId:bot.generationId,ownerMessageId:null,provider:'codex',requireIdle:true,requireEmpty:true}};
  assert.equal((await request('/api/bot/agent-task',input,cookie,'https://foreign.example')).status,403);
  for(const field of['owner','ownerWords','from','scopeIntent','answerTo','requestIds'])assert.equal((await request('/api/bot/agent-task',{...input,[field]:true},cookie)).status,409);
  const accepted=await request('/api/bot/agent-task',input,cookie);assert.equal(accepted.status,200);const receipt=await accepted.json();
  assert.deepEqual(Object.keys(receipt).sort(),['ok','botId','messageId','sendId','repeated'].sort());assert.equal(receipt.repeated,false);
  for(let n=0;n<100&&!fs.existsSync(effects);n++)await new Promise(resolve=>setTimeout(resolve,10));
  const runs=fs.readFileSync(effects,'utf8').trim().split('\n').map(JSON.parse);assert.equal(runs.length,1);
  assert.equal(runs[0].provider,'codex');assert.equal(runs[0].coordination,false);assert.equal(runs[0].context,true);assert.equal(runs[0].envelope,true);
  assert.equal(runs[0].generationId,bot.generationId);assert.match(runs[0].issuingTurnId,/^[a-f0-9-]{36}$/);
  const replay=await(await request('/api/bot/agent-task',input,cookie)).json();assert.equal(replay.repeated,true);assert.equal(replay.messageId,receipt.messageId);
  assert.equal(fs.readFileSync(effects,'utf8').trim().split('\n').length,1);
  const rows=fs.readFileSync(path.join(cfg,'bots',id,'chat.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.some(row=>row.role==='operator'),false);assert.equal(rows.filter(row=>row.agentTask).length,1);
  assert.equal(fs.existsSync(path.join(cfg,'owner-words.jsonl')),false);assert.equal(fs.existsSync(path.join(root,'requirements','ledger.jsonl')),false);
  assert.equal(fs.readFileSync(path.join(cfg,'automatic-actions.paused'),'utf8'),'Keep automatic actions paused.');
  assert.equal(fs.readdirSync(base).length,0,'issuer receipt is retired after the one attempt');
  const readiness=await(await fetch(origin+`/api/bot/readiness?id=${id}`,{headers:{cookie}})).json();
  assert.equal(readiness.activeProvider,'codex');assert.equal(readiness.fill,null);assert.doesNotMatch(JSON.stringify(readiness),/fixture data|Read the private/);
});
