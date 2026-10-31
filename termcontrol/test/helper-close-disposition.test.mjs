import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordHelperClosure, hasVerifiedHelperClosure } from '../../scripts/lib/helper-close-disposition.mjs';
import {createBotBatchSnapshot} from '../bridge/bot-batch-snapshot.mjs';

test('closure is durable and bound to the exact owned enrollment, never a follow or replacement', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-closure-'));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const helper = {paneId:'terminal-one', at:100, task:'work', parentCaller:{generationId:'g',issuingTurnId:'t'}};
  fs.writeFileSync(path.join(dir,'helpers.json'), JSON.stringify([helper]));
  const receipt = {version:1,paneId:helper.paneId,requestId:'a7fac53b-d752-4ded-b278-e447038e1c75',closedAt:200,daemonAbsent:true};
  assert.equal(recordHelperClosure(dir,helper,receipt),true);
  assert.equal(hasVerifiedHelperClosure(dir,helper),true);
  assert.equal(hasVerifiedHelperClosure(dir,{...helper,at:101}),false);
  assert.equal(hasVerifiedHelperClosure(dir,{...helper,followed:true}),false);
  assert.equal(recordHelperClosure(dir,{...helper,at:101},receipt),false);
  assert.equal(recordHelperClosure(dir,helper,{...receipt,daemonAbsent:false}),false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'helpers.json'))),[helper]);
});

test('a supported close removes only its planned activity while enrollment and archive config stay stable',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'helper-archive-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const helper={paneId:'terminal-owned',at:10,task:'Finished work'};
 fs.writeFileSync(path.join(dir,'helpers.json'),JSON.stringify([helper]));
 const bot={id:'aaaaaaaaaaaa',name:'Own fixture',state:'idle',helpers:[helper]},raw={name:'Own fixture'};
 let panes=[{id:helper.paneId,alive:true,turn:'idle',cwd:'/fixture',pid:1,startedAt:10}];
 const bots={folder:()=>dir,summary:()=>bot,read:()=>raw,watches:()=>[],messages:()=>[],running:new Map(),queues:new Map(),sides:new Map()};
 const snapshot=createBotBatchSnapshot({bots,routines:{forPane:()=>[]},currentPanes:async()=>({daemon:true,panes}),runGit:()=>({status:0,stdout:''}),unsavedWork:()=>[],filesTheAgentChanged:()=>[]});
 const before=await snapshot(bot.id);
 assert.equal(before.blocked,null);assert.equal(before.plan.items.length,1);
 recordHelperClosure(dir,helper,{version:1,paneId:helper.paneId,requestId:'a7fac53b-d752-4ded-b278-e447038e1c75',closedAt:20,daemonAbsent:true});
 panes=[];
 const after=await snapshot(bot.id);
 assert.equal(after.blocked,null);assert.deepEqual(after.plan.items,[]);
 assert.equal(after.identity.config,before.identity.config,'own closure must not invalidate the archive configuration');
 assert.notDeepEqual(after.identity.closures,before.identity.closures,'a new preview must see proof changes');
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'helpers.json'))),[helper]);
});

test('follow-up records on the same pane do not block closing the owned helper; two owning records still do', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-closure-follow-'));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const owned = {paneId:'terminal-one', at:100, task:'work'};
  const follow = {paneId:'terminal-one', at:200, task:'follow-up', followed:true};
  const receipt = {version:1,paneId:'terminal-one',requestId:'a7fac53b-d752-4ded-b278-e447038e1c75',closedAt:300,daemonAbsent:true};
  fs.writeFileSync(path.join(dir,'helpers.json'), JSON.stringify([owned, follow, {...follow, at:201}]));
  assert.equal(recordHelperClosure(dir, owned, receipt), true);
  fs.writeFileSync(path.join(dir,'helpers.json'), JSON.stringify([owned, {...owned, at:101}]));
  assert.equal(recordHelperClosure(dir, owned, receipt), false);
});
