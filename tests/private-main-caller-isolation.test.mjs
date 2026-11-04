import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {privateBridgeEnvironment} from '../scripts/lib/private-bridge-environment.mjs';
import {privateProcessSpec,privateHomeMounted} from '../scripts/lib/private-process-boundary.mjs';

const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const innerRoot=process.env.TF_CALLER_TEST_ROOT;
if(!innerRoot || !privateHomeMounted(path.join(innerRoot,'home'))) {
  test('ordinary private server answers with its exact mounted private caller authority', {timeout:30000},()=>{
    const root=fs.mkdtempSync('/tmp/tfmci-');
    try {
      const spec=privateProcessSpec(process.execPath,[new URL(import.meta.url).pathname],{root,env:{PATH:'/usr/local/bin:/usr/bin:/bin',HOME:path.join(root,'home'),TF_CALLER_TEST_ROOT:root}});
      const result=spawnSync(spec.command,spec.args,{...spec.options,stdio:'pipe',encoding:'utf8',timeout:25000});
      assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
      assert.match(result.stdout,/ordinary private server bot reply/);
    } finally { fs.rmSync(root,{recursive:true,force:true}); }
  });
} else test('ordinary private server bot reply uses only the exact private home', {timeout:20000}, async t=>{
  const root=innerRoot;
  const authority=path.join(os.userInfo().homedir,'.termfleet-bot-callers'),log=path.join(root,'attempts.jsonl'),guard=path.join(root,'guard.mjs');
  fs.writeFileSync(guard,`import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';
const authority=${JSON.stringify(authority)},log=${JSON.stringify(log)},append=fs.appendFileSync.bind(fs),stat=fs.statSync.bind(fs),home=${JSON.stringify(os.userInfo().homedir)},expected=${JSON.stringify(path.join(root,'home'))};
for(const name of ['mkdirSync','lstatSync','statSync','existsSync','openSync','readFileSync','writeFileSync','readdirSync','unlinkSync','rmSync','renameSync']){const original=fs[name];fs[name]=function(file,...args){for(const value of [file,...(name==='renameSync'?[args[0]]:[])]){const target=String(value);if(target===authority||target.startsWith(authority+'/')){const a=stat(home),b=stat(expected),privateHome=a.dev===b.dev&&a.ino===b.ino;append(log,JSON.stringify({operation:name,privateHome})+'\\n');if(!privateHome)throw Error('real caller authority refused before filesystem effect');}}return original.call(this,file,...args);};}syncBuiltinESMExports();`);
  const reservation=net.createServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));
  const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
  const env=privateBridgeEnvironment(root,{port}),provider=path.join(root,'bin','codex');
  const requests=[],daemon=net.createServer(connection=>{
    let raw='';connection.on('data',bytes=>raw+=bytes);connection.on('end',()=>{const request=JSON.parse(raw);requests.push(request.type);connection.end(JSON.stringify({type:request.type,sessions:[],reachable:true}));});
  });
  env.TERMFLEET_DAEMON_SOCKET=path.join(root,'fixture-daemon.sock');
  await new Promise(resolve=>daemon.listen(env.TERMFLEET_DAEMON_SOCKET,resolve));
  fs.mkdirSync(path.join(env.HOME,'.codex'),{recursive:true});
  fs.writeFileSync(path.join(env.HOME,'.codex','auth.json'),'{}');
  fs.writeFileSync(provider,`#!/usr/bin/env node
console.log(JSON.stringify({type:'thread.started',thread_id:'11111111-1111-4111-8111-111111111111'}));
console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'A synthetic ordinary answer.'}}));
console.log(JSON.stringify({type:'turn.completed'}));`,{mode:0o700});
  env.TC_CODEX_BIN=provider;env.TC_BOT_CHECK_HOME=env.HOME;
  // The fixture executes its fake provider directly; no host service manager is available.
  fs.writeFileSync(path.join(root,'bin','systemd-run'),'#!/bin/sh\nwhile [ "$#" -gt 0 ]; do if [ "$1" = "--" ]; then shift; exec "$@"; fi; shift; done\nexit 2\n',{mode:0o700});
  const child=spawn(process.execPath,['--import',guard,'termcontrol/bridge/server.mjs'],{cwd:new URL('..',import.meta.url),env,stdio:'ignore'});
  t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill('SIGTERM');const timer=setTimeout(()=>child.kill('SIGKILL'),1500);await exited;clearTimeout(timer);}await new Promise(resolve=>daemon.close(resolve));});
  const origin=`http://127.0.0.1:${port}`;
  let ready=false;for(let n=0;n<100;n++){try{if((await fetch(origin+'/login')).ok){ready=true;break;}}catch{}await delay(30);}assert.ok(ready,'private server started');
  const setup=await fetch(origin+'/setup',{method:'POST',redirect:'manual',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:'fixture@example.test',password:'synthetic-password',confirm:'synthetic-password'})});
  assert.equal(setup.status,302);const cookie=setup.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie);
  const headers={cookie,origin,'content-type':'application/json'};
  const creation=await fetch(origin+'/api/bots',{method:'POST',headers,body:JSON.stringify({name:'Synthetic ordinary caller',provider:'codex',cwd:root})});
  assert.equal(creation.status,200);const created=await creation.json();assert.ok(created.bot?.generationId);
  const sent=await fetch(origin+'/api/bot/send',{method:'POST',headers,body:JSON.stringify({id:created.bot.id,text:'Please give an ordinary synthetic answer.'})});
  assert.equal(sent.status,200,JSON.stringify(await sent.json()));
  let data;
  for(let n=0;n<100;n++){
    data=await (await fetch(origin+'/api/bot?id='+created.bot.id,{headers:{cookie}})).json();
    if(data.messages.some(row=>row.role==='bot'&&row.text==='A synthetic ordinary answer.'))break;
    await delay(30);
  }
  const attempts=fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
  assert.ok(requests.length>0&&requests.every(type=>['listSessions','status','getSnapshot','readSession'].includes(type)),'the disposable daemon only supplies read-only preflight facts');
  assert.ok(attempts.length>0&&attempts.every(row=>row.privateHome),'every caller authority operation must observe the exact fixture home inode');
  assert.ok(data.messages.some(row=>row.role==='bot'&&row.text==='A synthetic ordinary answer.'),'actual main bot must reach the fake provider and publish its ordinary answer: '+JSON.stringify({state:data.bot?.state,messages:data.messages.map(row=>({role:row.role,text:row.text}))}));
});
