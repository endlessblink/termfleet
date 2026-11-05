import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mutateCarried} from '../../scripts/lib/carried-store.mjs';
import {withFileMutationLock} from '../../scripts/lib/helper-history.mjs';
const repo=fileURLToPath(new URL('../../',import.meta.url));

function fixture(action){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'carried-store-')),file=path.join(root,'carried.json');
 fs.writeFileSync(file,JSON.stringify([{id:'A',proof:{receipt:'unchanged'}},{id:'B',state:'Review'}]));
 try{return action(file,root);}finally{fs.rmSync(root,{recursive:true,force:true});}
}
test('stale archive snapshot refuses before consuming its admission callback',()=>fixture(file=>{
 const snapshot=fs.readFileSync(file,'utf8');
 mutateCarried(file,rows=>{rows[1].note='fresh';return {changed:true};});
 const current=fs.readFileSync(file,'utf8');let consumed=false;
 assert.throws(()=>mutateCarried(file,()=>{consumed=true;return {changed:true};},{expectedBytes:snapshot}),/changed during verification/);
 assert.equal(consumed,false);assert.equal(fs.readFileSync(file,'utf8'),current);
}));
test('actual child writer refuses held lock without touching data, then succeeds after release',()=>fixture((file,root)=>{
 const child=path.join(root,'writer.mjs');
 fs.writeFileSync(child,`import {mutateCarried} from ${JSON.stringify(path.join(repo,'scripts/lib/carried-store.mjs'))};mutateCarried(process.argv[2],rows=>{rows[1].note='child';return {changed:true};});`);
 const before=fs.readFileSync(file,'utf8');
 withFileMutationLock(file,()=>{
  const refused=spawnSync(process.execPath,[child,file],{encoding:'utf8'});
  assert.notEqual(refused.status,0);assert.match(refused.stderr,/flock/);assert.equal(fs.readFileSync(file,'utf8'),before);
 });
 assert.equal(spawnSync(process.execPath,[child,file],{encoding:'utf8'}).status,0);
 const rows=JSON.parse(fs.readFileSync(file,'utf8'));assert.equal(rows[1].note,'child');assert.deepEqual(rows[0].proof,{receipt:'unchanged'});
 const lock=fs.lstatSync(file+'.mutation.lock');assert.equal(lock.mode&0o777,0o600);assert.equal(lock.nlink,1);
 assert.equal(fs.statSync(file).mode&0o777,0o600);
}));
test('no-op preserves bytes and inode; a changed source during transform is never overwritten',()=>fixture((file,root)=>{
 const before=fs.readFileSync(file,'utf8'),ino=fs.statSync(file).ino;
 assert.equal(mutateCarried(file,()=>({changed:false,value:'unchanged'})),'unchanged');
 assert.equal(fs.statSync(file).ino,ino);assert.equal(fs.readFileSync(file,'utf8'),before);
 assert.throws(()=>mutateCarried(file,rows=>{rows[0].state='Done';fs.writeFileSync(file,before+'\n');return {changed:true};}),/changed during mutation/);
 assert.equal(fs.readFileSync(file,'utf8'),before+'\n');
 assert.deepEqual(fs.readdirSync(root).sort(),['carried.json','carried.json.mutation.lock']);
}));
test('symlink source and asynchronous transform cannot acquire persistence authority',()=>fixture((file,root)=>{
 const before=fs.readFileSync(file,'utf8'),link=path.join(root,'linked.json');fs.symlinkSync(file,link);
 assert.throws(()=>mutateCarried(link,()=>({changed:true})),/ELOOP/);
 assert.throws(()=>mutateCarried(file,()=>Promise.resolve({changed:true})),/synchronous/);
 assert.equal(fs.readFileSync(file,'utf8'),before);
}));

test('two successful child mutations serialize and preserve both records',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'carried-parallel-')),file=path.join(root,'carried.json');
 try{
  fs.writeFileSync(file,JSON.stringify([{id:'A'},{id:'B',proof:'keep'}]));
  const writer=path.join(root,'writer.mjs');
  fs.writeFileSync(writer,`import fs from 'node:fs';import {mutateCarried} from ${JSON.stringify(path.join(repo,'scripts/lib/carried-store.mjs'))};mutateCarried(process.argv[2],rows=>{if(process.argv[3]==='0'){fs.writeFileSync(process.argv[2]+'.ready','');const end=Date.now()+5000;while(!fs.existsSync(process.argv[2]+'.release')){if(Date.now()>end)throw Error('fixture barrier expired');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);}}rows[Number(process.argv[3])].note=process.argv[3];return {changed:true};});`);
  const run=index=>{const child=spawn(process.execPath,[writer,file,String(index)],{stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',data=>stderr+=data);return new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',code=>resolve({code,stderr}));});};
  const first=run(0),end=Date.now()+5000;
  while(!fs.existsSync(file+'.ready')){assert.ok(Date.now()<end,'first writer reaches held-lock barrier');await new Promise(resolve=>setTimeout(resolve,10));}
  const second=run(1);await new Promise(resolve=>setTimeout(resolve,100));fs.writeFileSync(file+'.release','');
  for(const result of await Promise.all([first,second]))assert.equal(result.code,0,result.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),[{id:'A',note:'0'},{id:'B',proof:'keep',note:'1'}]);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
