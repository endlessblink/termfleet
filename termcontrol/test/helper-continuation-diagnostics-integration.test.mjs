import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';

test('summary exposes content-free diagnostic without attention, mutation or execution',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'continuation-diagnostic-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const bots=new Bots({dir,fill:()=>null,now:()=>1000});
  const {bot}=bots.create({name:'Isolated diagnostic',cwd:dir});
  bot.helperEvents={fixture:{identity:{paneId:'fixture-pane',sessionId:'fixture-session'},continuation:{state:'unknown',observedAt:999,attempts:0,reason:'PRIVATE_FIXTURE_NOTE'}}};
  bots.write(bot);
  const file=path.join(bots.folder(bot.id),'bot.json'),before=fs.readFileSync(file,'utf8');
  const result=bots.summary(bot.id),diagnostic=result.helperDelivery.continuations[0].authorityDiagnostic;
  assert.equal(diagnostic?.code,'authority-unverified');assert.equal(diagnostic.observation,'recorded');
  assert.ok(!JSON.stringify(result).includes('PRIVATE_FIXTURE_NOTE'));
  assert.notEqual(result.state,'needs-you');assert.deepEqual(result.pendingQuestions,[]);
  assert.equal(fs.readFileSync(file,'utf8'),before);assert.equal(bots.running.size,0);assert.equal(bots.queues.size,0);
  assert.equal(bots.continuationObservation(bot.id,{}),null);
});
