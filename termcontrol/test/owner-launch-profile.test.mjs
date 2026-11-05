import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as callers from '../../scripts/lib/bot-caller.mjs';
import {Bots} from '../bridge/bots.mjs';

const moduleUrl=new URL('../bridge/owner-launch-profile.mjs',import.meta.url);
const launch=fs.existsSync(moduleUrl)?await import(moduleUrl):{};
test('trusted launch profile comes from the actual loaded Bots and caller issuer paths',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-owner-launch-profile-'));
 try{
  const dir=path.join(root,'loaded-bots'),bots=new Bots({dir,bins:{},run:()=>{throw Error('no model permitted');}});
  bots.requirementsDir=path.join(root,'selected-requirements');
  const options={base:path.join(root,'actual-receipt-issuer')},workspace=path.join(root,'selected-workspace.json');
  assert.equal(typeof callers.botCallerReceiptDirectory,'function','native source profile needs the same actual path accessor used by the receipt issuer');
  assert.equal(typeof launch.buildOwnerLaunchSourceProfile,'function','a caller-provided path map is not a trusted source producer');
  assert.deepEqual(launch.buildOwnerLaunchSourceProfile({bots,callerOptions:options,workspacePath:workspace}),{
   version:1,kind:'termcontrol',callerReceiptsDir:options.base,botRecordsDir:dir,
   ownerReportLaunch:{version:1,kind:'owner-report-exclusive-launch-v1',requirementsLedgerPath:path.join(bots.reqDir(),'ledger.jsonl'),workspacePath:workspace,providerStatePath:bots.providerState.file},
  });
  assert.throws(()=>launch.buildOwnerLaunchSourceProfile({bots:{dir,reqDir:()=>bots.reqDir(),providerState:bots.providerState},callerOptions:options,workspacePath:workspace}),/loaded Bots/i);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('host first-worker framing preserves exact canonical words and delivery identity',()=>{
 assert.equal(typeof launch.ownerLaunchTask,'function','the host must own the actual initial task frame');
 const words='Check the original scope [without changes].\nKeep the second line verbatim.';
 const brief={named:[{id:'R-1',words,topics:[]}],ids:['R-1'],open:[],locked:[]};
 const frame=launch.ownerLaunchTask({brief,delivery:'D-11223344'});
 assert.ok(frame.startsWith(words+'\n\nEarlier agent sessions in this folder'));
 assert.match(frame,/\[delivery D-11223344\]/);
 assert.ok(frame.includes(words));
 assert.throws(()=>launch.ownerLaunchTask({brief,delivery:'invented'}),/delivery/i);
 assert.throws(()=>launch.ownerLaunchTask({brief:{...brief,error:'canonical ledger unavailable'},delivery:'D-11223344'}),/canonical/i);
});
