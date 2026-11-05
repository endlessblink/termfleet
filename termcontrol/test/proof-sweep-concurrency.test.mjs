import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const repo=fileURLToPath(new URL('../../',import.meta.url));
test('actual proof sweep cannot overwrite a concurrent carried-record update',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'carried-writers-'));
 try{
  fs.mkdirSync(path.join(root,'scripts/lib'),{recursive:true});fs.mkdirSync(path.join(root,'docs/plan-review'),{recursive:true});
  fs.copyFileSync(path.join(repo,'scripts/proof-sweep.mjs'),path.join(root,'scripts/proof-sweep.mjs'));
  // Isolate scorecard/rendering effects; run the shipped sweep and persistence code.
  for(const name of ['proven-signals.mjs','helper-history.mjs','carried-store.mjs']){
   const source=path.join(repo,'scripts/lib',name);if(fs.existsSync(source))fs.copyFileSync(source,path.join(root,'scripts/lib',name));
  }
  fs.writeFileSync(path.join(root,'scripts/lib/proven-items.mjs'),`export {reopenFailing} from ${JSON.stringify(path.join(repo,'scripts/lib/proven-items.mjs'))};`);
  fs.writeFileSync(path.join(root,'scripts/real-reply-quality.mjs'),`console.log('bot\\treplies\\tfailures\\nTOTAL\\t10\\t1');`);
  fs.writeFileSync(path.join(root,'scripts/plan-door.mjs'),'');fs.writeFileSync(path.join(root,'MASTER_PLAN.md'),'');
  fs.writeFileSync(path.join(root,'docs/plan-review/proof-signals.json'),JSON.stringify({minReplies:1,signals:{A:['failures']}}));
  const file=path.join(root,'docs/plan-review/carried.json');
  fs.writeFileSync(file,JSON.stringify([{id:'A',archived:true,state:'Done'},{id:'B',title:'before',proof:{source:'preserved'}}]));
  const competitor=path.join(root,'competitor.mjs');
  fs.writeFileSync(competitor,`import fs from 'node:fs';import {withFileMutationLock} from ${JSON.stringify(path.join(repo,'scripts/lib/helper-history.mjs'))};try{withFileMutationLock(process.argv[2],()=>{const rows=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));rows[1].title='concurrent';fs.writeFileSync(process.argv[2],JSON.stringify(rows));});}catch{process.exit(75);}`);
  const preload=path.join(root,'preload.mjs');
  fs.writeFileSync(preload,`import fs from 'node:fs';import {spawnSync} from 'node:child_process';let once=false;function compete(file){const target=typeof file==='number'?fs.readlinkSync('/proc/self/fd/'+file):String(file);if(target===${JSON.stringify(file)}&&!once){once=true;const run=spawnSync(process.execPath,[${JSON.stringify(competitor)},target],{encoding:'utf8'});fs.writeFileSync(${JSON.stringify(path.join(root,'competitor-status'))},String(run.status));}}for(const name of ['readFileSync','readSync']){const read=fs[name];fs[name]=function(file,...args){const value=read.call(this,file,...args);compete(file);return value;};}`);
  const run=spawnSync(process.execPath,['--import',preload,path.join(root,'scripts/proof-sweep.mjs'),'--apply'],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  const status=fs.readFileSync(path.join(root,'competitor-status'),'utf8');
  if(status==='75')assert.equal(spawnSync(process.execPath,[competitor,file]).status,0,'writer succeeds after release');else assert.equal(status,'0');
  const rows=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal(rows[0].state,'Review');assert.equal(rows[0].archived,false);
  assert.equal(rows[1].title,'concurrent','sweep must retain the competing writer update');
  assert.deepEqual(rows[1].proof,{source:'preserved'});
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
