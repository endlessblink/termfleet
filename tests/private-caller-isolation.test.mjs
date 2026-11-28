import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';

test('actual private move fake reply never touches the OS-user caller authority', {timeout:90000}, async t=>{
  const root=fs.mkdtempSync('/tmp/tfci-');
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  // Today's engine issues a caller for every reply. The forbidden boundary is derived without inspecting it: an
  // operation is admitted only while the OS home is the exact private home (same inode), and refused before any effect otherwise.
  const osHome=os.userInfo().homedir,authority=path.join(osHome,'.termfleet-bot-callers');
  const guard=path.join(root,'guard.mjs'),log=path.join(root,'attempts.jsonl'),home=path.join(root,'home');
  fs.mkdirSync(home);
  fs.writeFileSync(guard,`import fs from 'node:fs';import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
const authority=${JSON.stringify(authority)},log=${JSON.stringify(log)},append=fs.appendFileSync.bind(fs),stat=fs.statSync.bind(fs),note=row=>append(log,JSON.stringify(row)+'\\n');
for(const name of ['mkdirSync','lstatSync','statSync','existsSync','openSync','readFileSync','writeFileSync','readdirSync','unlinkSync','rmSync','renameSync']){const original=fs[name];fs[name]=function(file,...args){for(const value of [file,...(name==='renameSync'?[args[0]]:[])]){const target=String(value);if(target===authority||target.startsWith(authority+'/')){const a=stat(${JSON.stringify(osHome)}),b=stat(${JSON.stringify(home)}),privateHome=a.dev===b.dev&&a.ino===b.ino;note({kind:'authority',operation:name,privateHome});if(!privateHome)throw Error('real caller authority refused before filesystem effect');}}return original.call(this,file,...args);};}
const spawn=cp.spawn;cp.spawn=function(command,args,options){if(args?.some(value=>String(value).endsWith('/bridge/server.mjs'))){note({kind:'guarded-bridge'});args=['--import',${JSON.stringify(guard)},...args];}return spawn.call(this,command,args,options);};syncBuiltinESMExports();`);
  const result=await new Promise((resolve,reject)=>{
    const env={...process.env,HOME:home,XDG_DATA_HOME:path.join(home,'data'),XDG_CONFIG_HOME:path.join(home,'config'),TF_PRIVATE_TMP:root,TF_PRIVATE_PROCESS_ROOT:root,TF_PRIVATE_CHECK_DIR:path.join(root,'receipts'),TF_PRIVATE_CHROMIUM_EXECUTABLE:chromium.executablePath()};
    const child=spawn(process.execPath,['--import',guard,'scripts/private-move-check.mjs','92e6640f5c55'],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','pipe']});
    let output='';child.stdout.on('data',bytes=>output+=bytes);child.stderr.on('data',bytes=>output+=bytes);
    child.once('error',reject);child.once('close',status=>resolve({status,output}));
    t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');});
  });
  const notes=fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
  assert.equal(notes.filter(row=>row.kind==='guarded-bridge').length,2,'the private bridge, and its restart after the hard kill, must receive the deny-before-effect guard');
  const touched=notes.filter(row=>row.kind==='authority');
  assert.ok(touched.length>0&&touched.every(row=>row.privateHome),'every caller operation must observe the exact private home, never the real caller authority');
  assert.equal(result.status,0,result.output);
  assert.ok(result.output.includes('ok   a sent message gets the (fake) answer on the same screen'),result.output);
  assert.ok(result.output.includes('Private move check passed'),result.output);
});
