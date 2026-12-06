import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {codexTerminalSearchSources as sources} from '../bridge/terminal-search-sources.mjs';
const one='11111111-1111-4111-8111-111111111111', two='22222222-2222-4222-8222-222222222222';
function fixture(t) {const p=mkdtempSync(path.join(os.tmpdir(),'tf-search-sources.'));t.after(()=>rmSync(p,{recursive:true,force:true}));return p;}
function add(root,name,id) {const f=path.join(root,'rollout-'+name+'-'+id+'.jsonl');writeFileSync(f,'');return f;}
test('one exact uniquely bound file, no link or unknown ID',t=>{
 const p=fixture(t), file=add(p,'1',one);
 symlinkSync(file,path.join(p,'rollout-2-'+two+'.jsonl'));
 assert.deepEqual([...sources(p,[one,two])],[[one,file]]);
});
test('duplicate identity is excluded without losing a different unique target',t=>{
 const p=fixture(t);const a=path.join(p,'2026');mkdirSync(a);add(a,'1',one);add(p,'2',one);const file=add(p,'3',two);
 assert.deepEqual([...sources(p,[one,two])],[[two,file]]);
});
test('partial traversal fails closed even if the prefix has a match',t=>{
 const p=fixture(t); add(p,'1',one); mkdirSync(path.join(p,'deep'));
 assert.equal(sources(p,[one],{cap:1}).size,0);
 assert.equal(sources(p,[one],{maxDepth:0}).size,0);
 assert.equal(sources(path.join(p,'missing'),[one]).size,0);
});
