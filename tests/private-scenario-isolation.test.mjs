import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';

test('actual scenario CLI passes all six checks using synthetic records and an isolated bridge and browser', {timeout:45000}, async t=>{
  // Chromium's Unix-socket paths also live below TMPDIR; keep the fixture short.
  const root=fs.mkdtempSync('/tmp/tfsc-');
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const host=path.join(root,'synthetic-host'),log=path.join(root,'boundary.jsonl'),guard=path.join(root,'guard.mjs');
  const hostState=['.termfleet-bot-callers','.config/termcontrol','.claude','.codex','.local/share/terminal-workspace','.local/share/opencode'].map(name=>path.join(os.userInfo().homedir,name));
  fs.mkdirSync(host);
  fs.writeFileSync(guard,`import fs from 'node:fs';import net from 'node:net';import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
const host=${JSON.stringify(host)},hostState=${JSON.stringify(hostState)},log=${JSON.stringify(log)},append=fs.appendFileSync.bind(fs),note=row=>append(log,JSON.stringify(row)+'\\n');
const refuse=value=>{if([host,...hostState].some(prefix=>String(value)===prefix||String(value).startsWith(prefix+'/'))){note({kind:'host-read',path:String(value)});throw Error('host state boundary refused');}};
for(const name of ['readFileSync','readdirSync','statSync','lstatSync','existsSync','openSync','mkdirSync','writeFileSync']){const original=fs[name];fs[name]=function(file,...args){refuse(file);return original.call(this,file,...args);};}
const exec=cp.execFileSync;cp.execFileSync=function(command,args,...rest){if(command==='cp')for(const value of args)refuse(value);return exec.call(this,command,args,...rest);};
const spawn=cp.spawn;cp.spawn=function(command,args,options){const bridge=args?.some(value=>String(value).endsWith('/bridge/server.mjs')),browser=args?.includes('--remote-debugging-pipe');if(bridge||browser){const env=options.env;note({kind:bridge?'bridge':'browser',paths:Object.fromEntries(['HOME','XDG_DATA_HOME','XDG_CONFIG_HOME','XDG_CACHE_HOME','XDG_RUNTIME_DIR','TMPDIR','TERMFLEET_REQ_DIR','TERMFLEET_DAEMON_SOCKET','TC_PROVIDER_STATE_FILE','TC_CLAUDE_PROJECTS_DIR','TC_CODEX_HOME','TC_BOTS_HOME','TC_CONFIG_DIR','TC_TRIAL_DIR','TC_UPLOAD_DIR'].map(key=>[key,env[key]])),sentinel:env.PRIVATE_HOST_SENTINEL!==undefined,nodeOptions:env.NODE_OPTIONS!==undefined});if(bridge)args=['--import',${JSON.stringify(guard)},...args];}return spawn.call(this,command,args,options);};
const connect=net.Socket.prototype.connect;net.Socket.prototype.connect=function(...args){const options=Array.isArray(args[0])?args[0][0]:args[0],value=typeof options==='string'?options:options?.path;if(value){note({kind:'socket',path:value});refuse(value);}return connect.apply(this,args);};syncBuiltinESMExports();`);
  const env={...process.env,HOME:host,XDG_DATA_HOME:host+'/data',XDG_CONFIG_HOME:host+'/config',XDG_CACHE_HOME:host+'/cache',XDG_RUNTIME_DIR:host+'/runtime',TERMFLEET_REQ_DIR:host+'/req',TERMFLEET_DAEMON_SOCKET:host+'/daemon.sock',TC_PROVIDER_STATE_FILE:host+'/providers.json',TC_CLAUDE_PROJECTS_DIR:host+'/claude',TC_CODEX_HOME:host+'/codex',PRIVATE_HOST_SENTINEL:'must-not-propagate',NODE_OPTIONS:'--no-warnings',TF_PRIVATE_TMP:root,TF_PRIVATE_PROCESS_ROOT:root,TF_PRIVATE_CHROMIUM_EXECUTABLE:chromium.executablePath()};
  const result=await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['--import',guard,'scripts/scenario-check.mjs','aaaaaaaaaaaa'],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','pipe']});
    let output='';child.stdout.on('data',bytes=>output+=bytes);child.stderr.on('data',bytes=>output+=bytes);child.once('error',reject);child.once('close',status=>resolve({status,output}));
    t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');});
  });
  const notes=fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
  assert.deepEqual(notes.filter(row=>row.kind==='host-read'),[],'scenario must never inspect or copy host records');
  assert.equal(result.status,0,result.output);
  for(const text of ['phone: the bot list shows the bot','phone: a damaged sibling does not hide a healthy bot and recovery needs no reload','phone: opening a bot shows its chat','phone: taps are recorded by the usage trace','phone: a question with answer choices shows its choices and a tap sends the answer','phone: no page errors'])assert.ok(result.output.includes('ok   '+text),result.output);
  assert.match(result.output,/6 of 6 scenarios passed/);
  const bridge=notes.filter(row=>row.kind==='bridge');assert.equal(bridge.length,1);
  const browser=notes.filter(row=>row.kind==='browser');assert.equal(browser.length,1);
  for(const process of [bridge[0],browser[0]]) {
    assert.equal(process.sentinel,false);assert.equal(process.nodeOptions,false);
    for(const [key,value] of Object.entries(process.paths))assert.ok(value===root||value?.startsWith(root+'/'),key+' must belong to the private scenario');
  }
  assert.ok(notes.some(row=>row.kind==='socket'&&row.path===bridge[0].paths.TERMFLEET_DAEMON_SOCKET),'actual waiting refresh exercises only the absent private daemon');
});
