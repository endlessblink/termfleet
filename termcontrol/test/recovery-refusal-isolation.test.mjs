import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createAutomaticActionBarrier} from '../bridge/automation-pause.mjs';
import {createTerminalHealth, recoverTerminal} from '../bridge/terminal-health.mjs';

const pane = {id:'recovery-pane', provider:'codex', sessionId:'exact-chat', cwd:'/project', task:'Finish request', turn:'working', updatedAt:1};
function fixture(t, mode) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-recovery-refusal-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const sessions=path.join(root,'sessions'); fs.mkdirSync(sessions);
  if(mode!=='missing') {
    const stem=path.join(sessions,Buffer.from(pane.id).toString('hex'));
    fs.writeFileSync(stem+'.meta.json',JSON.stringify({recoveryKind:mode==='shell'?'shell':'agent-terminal',provider:pane.provider,providerSessionId:pane.sessionId,cwd:pane.cwd}));
    fs.writeFileSync(stem+'.lifecycle.json',JSON.stringify('recoverable'));
    fs.writeFileSync(stem+'.scrollback','');
  }
  let now=1_000_000, asks=0, attempts=0;
  const operationsDir=path.join(root,'operations'), file=path.join(root,'health.json');
  const start=()=>{
    const barrier=createAutomaticActionBarrier({operationsDir,env:{}});
    const health=createTerminalHealth({file,now:()=>now,activity:()=>1,commits:()=>[],
      snapshot:async()=>({reachable:true,panes:[pane],byId:new Map(),agents:new Map()}),
      recover:barrier.guard(p=>{attempts++;return recoverTerminal(p,{dir:sessions,ask:async()=>{asks++;return {ok:false};}});}),
      retire:()=>assert.fail('must not retire unfinished work')});
    return {barrier,health};
  };
  return {start,advance:()=>{now+=300_001;},counts:()=>({asks,attempts}),file,operationsDir};
}

for(const mode of ['missing','shell']) test(`preflight ${mode} refusal keeps unrelated automatic work admitted, including after restart`,async t=>{
  const f=fixture(t,mode), first=f.start();
  await first.health.sweep({repair:true});f.advance();
  assert.equal((await first.health.sweep({repair:true})).terminals[0].status,'blocked');
  assert.deepEqual(f.counts(),{asks:0,attempts:1});
  assert.equal(first.barrier.paused,false,'a known pre-effect refusal must not globally pause result delivery');
  assert.equal(first.barrier.status().retained.length,0);
  assert.equal(JSON.parse(fs.readFileSync(f.file))[pane.id].action,'recover');
  assert.deepEqual(fs.readdirSync(f.operationsDir),[]);
  let reports=0;
  assert.equal(first.barrier.guard(()=>++reports)(),1);
  const restarted=f.start();await restarted.health.sweep({repair:true});
  assert.deepEqual(f.counts(),{asks:0,attempts:1},'restarting must not retry refused recovery');
  assert.equal(restarted.barrier.paused,false);
  assert.equal(restarted.barrier.guard(()=>++reports)(),2);
});

test('failure after daemon dispatch remains uncertain and blocks another effect',async t=>{
  const f=fixture(t,'valid'),{barrier,health}=f.start();
  await health.sweep({repair:true});f.advance();await health.sweep({repair:true});
  assert.deepEqual(f.counts(),{asks:1,attempts:1});
  assert.equal(barrier.paused,true);
  assert.equal(barrier.status().retained.length,1);
  assert.equal(barrier.guard(()=>assert.fail('must not repeat uncertain effects'))().notSent,true);
  await health.sweep({repair:true});assert.deepEqual(f.counts(),{asks:1,attempts:1});
  const pending=fs.readdirSync(f.operationsDir).filter(name=>name.endsWith('.pending.json'));
  assert.equal(pending.length,1);
  const marker=path.join(f.operationsDir,pending[0]),before=fs.readFileSync(marker);
  const restarted=f.start();
  assert.equal(restarted.barrier.paused,true,'restart must not erase an unknown post-dispatch outcome');
  assert.deepEqual(fs.readFileSync(marker),before);
  assert.equal(restarted.barrier.status().retained.length,1);
  assert.equal(restarted.barrier.guard(()=>assert.fail('restart cannot authorize another effect'))().notSent,true);
  await restarted.health.sweep({repair:true});
  assert.deepEqual(f.counts(),{asks:1,attempts:1});
});
