import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const repo=fileURLToPath(new URL('../../',import.meta.url));
const sourceCwd='/media/endlessblink/data/my-projects/ai-development/cc-linux-enhancments';
const session='11111111-1111-4111-8111-111111111111';
const cases=[
 ['restore-live-terminals.mjs',[]],
 ['termfleet-recovery-apply.mjs',['--apply']],
];
function run(script,args,env,preload){return new Promise((resolve,reject)=>{
 const child=spawn(process.execPath,['--import',preload,path.join(repo,'scripts',script),...args],{env,stdio:['ignore','pipe','pipe']});
 let stdout='',stderr='';child.stdout.on('data',data=>stdout+=data);child.stderr.on('data',data=>stderr+=data);child.once('error',reject);
 const timer=setTimeout(()=>child.kill('SIGKILL'),10000);child.once('close',code=>{clearTimeout(timer);resolve({code,stdout,stderr});});
});}
for(const [script,args] of cases)for(const mode of ['held','stale'])test(`${script} refuses ${mode} canonical workspace before saving`,async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-workspace-writer-'));
 const runtime=path.join(root,'runtime'),data=path.join(root,'data'),workspace=path.join(data,'workspace.json');
 fs.mkdirSync(path.join(runtime,'terminal-workspace'),{recursive:true});fs.mkdirSync(data);
 const targetCwd=script==='termfleet-rebind-exact-provider.mjs'?'/media/endlessblink/data/my-projects/ai-development/devops/hermes/lifeboat-live':'/media/endlessblink/data/my-projects/ai-development/productivity/flow-state';
 const initial=JSON.stringify({tabs:[{id:'source-tab',initialCwd:sourceCwd,terminals:[{id:'source-terminal',paneId:'source-pane',providerSessionId:session}],splitLayout:{id:'source-pane'}},{id:'target-tab',initialCwd:targetCwd,terminals:[{id:'target-terminal',paneId:'target-pane'}],splitLayout:{id:'target-pane'}}],groups:[]});
 fs.writeFileSync(workspace,initial,{mode:0o600});
 const newer=JSON.stringify({...JSON.parse(initial),concurrentOwnerChange:'preserve-current-layout'});
 const preload=path.join(root,'preload.mjs');
 // Only this existing maintenance coordinator is substituted. All workspace
 // reads/writes and CLI control flow remain production; no provider is started.
 fs.writeFileSync(preload,`import fs from 'node:fs';import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
const original=cp.execFileSync;cp.execFileSync=function(file,args,options){if(file===process.execPath&&args?.length===1&&args[0]===${JSON.stringify(path.join(repo,'scripts/termfleet-recovery-coordinator.mjs'))})return JSON.stringify({plan:[]});return original.call(this,file,args,options);};
${mode==='stale'?`const read=fs.readFileSync;let changed=false;fs.readFileSync=function(file,...args){const bytes=read.call(this,file,...args);if(file===${JSON.stringify(workspace)}&&!changed){changed=true;fs.writeFileSync(file,${JSON.stringify(newer)});}return bytes;};`:''}
syncBuiltinESMExports();`);
 const calls=[];
 const daemon=net.createServer(connection=>{let raw='';connection.on('data',data=>raw+=data);connection.on('end',()=>{
  const request=JSON.parse(raw);calls.push(request.type);
  assert.ok(['listSessions','killSession','ensureSession'].includes(request.type));
  connection.end(JSON.stringify({type:request.type,ok:true,id:request.id,sessions:[],value:{sessions:[]}}));
 });});
 await new Promise(resolve=>daemon.listen(path.join(runtime,'terminal-workspace','daemon.sock'),resolve));
 t.after(async()=>{await new Promise(resolve=>daemon.close(resolve));fs.rmSync(root,{recursive:true,force:true});});
 const env={...process.env,XDG_RUNTIME_DIR:runtime,TERMFLEET_DATA_DIR:data,TERMFLEET_WORKSPACE_PATH:workspace};
 // The private PID-1 bubblewrap argv contains the checkout's /termfleet path;
 // the existing maintenance desktop probe misclassifies it as a dock. This
 // preexisting explicit option is confined to the disposable process namespace.
 if(script==='termfleet-recovery-apply.mjs')env.TERMFLEET_RECOVERY_ALLOW_LIVE_DOCK='1';
 delete env.TERMFLEET_DAEMON_SOCKET;
 let fd;
 if(mode==='held'){fd=fs.openSync(workspace+'.mutation.lock',fs.constants.O_RDWR|fs.constants.O_CREAT,0o600);execFileSync('/usr/bin/flock',['-n','3'],{stdio:['ignore','pipe','pipe',fd]});}
 let result;try{result=await run(script,args,env,preload);}finally{if(fd!==undefined)fs.closeSync(fd);}
 assert.notEqual(result.code,0,`production maintenance save crossed ${mode} authority: ${result.stdout} ${result.stderr}`);
 assert.equal(fs.readFileSync(workspace,'utf8'),mode==='held'?initial:newer,'current workspace bytes must survive refusal');
 assert.equal(fs.readdirSync(data).some(name=>name.includes('.before-')),false,'refusal must precede the save backup');
 if(mode==='held'){
  const released=await run(script,args,env,preload);assert.equal(released.code,0,released.stderr);
  assert.equal(fs.readdirSync(data).some(name=>name.includes('.before-')),true,'same actual CLI reaches save after lock release');
 }
});
