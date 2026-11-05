import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {withFileMutationLock} from '../../scripts/lib/helper-history.mjs';
import {createProviderState} from '../bridge/provider-state.mjs';

const requirements=fileURLToPath(new URL('../bridge/requirements.mjs',import.meta.url));
const providers=fileURLToPath(new URL('../bridge/provider-state.mjs',import.meta.url));
const mutations=fileURLToPath(new URL('../../scripts/lib/helper-history.mjs',import.meta.url));
function isolated(action){const root=fs.mkdtempSync(path.join(os.tmpdir(),'owner-launch-sources-'));try{return action(root);}finally{fs.rmSync(root,{recursive:true,force:true});}}
function child(code){return spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',timeout:10000});}
function held(file,action){
 const fd=fs.openSync(file+'.mutation.lock',fs.constants.O_RDWR|fs.constants.O_CREAT|fs.constants.O_NOFOLLOW,0o600);
 try{execFileSync('/usr/bin/flock',['-n','3'],{stdio:['ignore','pipe','pipe',fd]});return action();}finally{fs.closeSync(fd);}
}

test('canonical requirement mutation cannot cross a native launch source lock',()=>isolated(root=>{
 const ledger=path.join(root,'ledger.jsonl');
 const initial=JSON.stringify({v:1,e:'capture',id:'R-1',n:1,msgId:'owner-1',source:'bot:aaaaaaaaaaaa',words:'Keep this original request open',at:1,topics:[]})+'\n';
 fs.writeFileSync(ledger,initial,{mode:0o600});
 const code=`import {record} from ${JSON.stringify(requirements)}; record([{e:'status',id:'R-1',status:'dropped',note:'Concurrent revocation'}],{dir:${JSON.stringify(root)}});`;
 held(ledger,()=>{const result=child(code);assert.notEqual(result.status,0,'request revocation must refuse while native validates and launches');assert.equal(fs.readFileSync(ledger,'utf8'),initial);});
 const result=child(code);assert.equal(result.status,0,result.stderr);assert.match(fs.readFileSync(ledger,'utf8'),/Concurrent revocation/);
}));

test('canonical provider usage writer cannot replace selected identity under a native source lock',()=>isolated(root=>{
 const file=path.join(root,'provider-state.json');
 const selected={provider:'codex',active:'codex',fallback:null,sessions:{codex:'11111111-1111-4111-8111-111111111111'}};
 const initial=JSON.stringify({version:1,bots:{aaaaaaaaaaaa:selected},usage:{}});fs.writeFileSync(file,initial,{mode:0o600});
 const code=`import {createProviderState} from ${JSON.stringify(providers)};createProviderState({file:${JSON.stringify(file)}}).setUsage('codex',{observedAt:42});`;
 held(file,()=>{const result=child(code);assert.notEqual(result.status,0,'usage rewrite must refuse while native reads selected identity');assert.equal(fs.readFileSync(file,'utf8'),initial);});
 const result=child(code);assert.equal(result.status,0,result.stderr);
 const saved=JSON.parse(fs.readFileSync(file,'utf8'));assert.deepEqual(saved.bots.aaaaaaaaaaaa,selected);assert.equal(saved.usage.codex.observedAt,42);
}));

for(const unsafe of ['permissions','hardlink'])test(`shared native-compatible source lock refuses ${unsafe} before mutation`,()=>isolated(root=>{
 const file=path.join(root,'source'),lock=file+'.mutation.lock';fs.writeFileSync(lock,'',{mode:0o600});
 if(unsafe==='permissions')fs.chmodSync(lock,0o644);else fs.linkSync(lock,path.join(root,'alias'));
 const marker=path.join(root,'effect');
 const result=child(`import fs from 'node:fs';import {withFileMutationLock} from ${JSON.stringify(mutations)};withFileMutationLock(${JSON.stringify(file)},()=>fs.writeFileSync(${JSON.stringify(marker)},'effect'));`);
 assert.notEqual(result.status,0,'unsafe lock must refuse before any effect');assert.equal(fs.existsSync(marker),false);
}));

test('a synchronous nested canonical provider writer reuses only the actually held source lock',()=>isolated(root=>{
 const file=path.join(root,'provider-state.json');
 const code=`import {createProviderState} from ${JSON.stringify(providers)};createProviderState({file:${JSON.stringify(file)}}).setUsage('codex',{observedAt:7});`;
 withFileMutationLock(file,()=>{
  assert.notEqual(child(code).status,0,'a foreign process must remain excluded');
  const result=withFileMutationLock(file,()=>42);assert.equal(result,42,'same-stack nested acquisition must not self-contend');
  createProviderState({file}).setUsage('codex',{observedAt:6});
  assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).usage.codex.observedAt,6,'actual nested canonical writer must retain its update');
 });
 assert.equal(child(code).status,0,'the actual source writer must succeed after release');
}));

for(const tamper of ['replace','permissions'])test(`nested source lock refuses ${tamper} and clears the private held context`,()=>isolated(root=>{
 const file=path.join(root,'source'),lock=file+'.mutation.lock';let effect=false;
 withFileMutationLock(file,()=>{
  if(tamper==='replace'){fs.renameSync(lock,lock+'.old');fs.writeFileSync(lock,'',{mode:0o600});}
  else fs.chmodSync(lock,0o644);
  assert.throws(()=>withFileMutationLock(file,()=>{effect=true;}));
 });
 assert.equal(effect,false);fs.chmodSync(lock,0o600);
 assert.equal(withFileMutationLock(file,()=>19),19,'a later fresh acquisition must not retain a stale held context');
}));

test('source locks reject asynchronous and thenable callbacks and release after failure',()=>isolated(root=>{
 const file=path.join(root,'source');let effect=false;
 assert.throws(()=>withFileMutationLock(file,async()=>{effect=true;}),/synchronous/i);
 assert.equal(effect,false,'declared async action must not be invoked');
 assert.throws(()=>withFileMutationLock(file,()=>({then(){}})),/synchronous/i);
 assert.equal(withFileMutationLock(file,()=>21),21);
}));
