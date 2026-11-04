import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {validateInstalledPaneObservation,inspectInstalledStatusSource,validateProductionStatusPaths,processOwnsExactConversation} from '../scripts/lib/proven-status-observer.mjs';

function observation() {
  const now=1000000,paneIds=['terminal-first','terminal-second'];
  return {now,paneIds,daemon:paneIds.map(id=>({id,lastExit:null,pid:100,runtimeRunId:`run-${id}`})),
    rows:[{id:paneIds[0],goal:'Keep first goal',task:'Checking first work'},{id:paneIds[1],goal:'Keep second goal',task:'Checking second work'}],
    sides:paneIds.map((paneId,index)=>({paneId,sessionId:`session-${index}`,cwd:'/same-folder',updatedAt:now-10,declaredGoal:`Keep ${index?'second':'first'} goal`,statedTask:`Checking ${index?'second':'first'} work`})),
    expectedItems:[['R-1'],['R-2']],actualItems:[['R-1'],['R-2']]};
}
test('private observation fixture verifies independent natural populated per-pane fields and unfinished items without exposing words',()=>{
  const result=validateInstalledPaneObservation(observation());
  assert.equal(result.length,2);
  assert.match(result[0].sessionSha256,/^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(result).includes('Keep first goal'));
  assert.ok(!JSON.stringify(result).includes('R-1'));
});
test('absence, stale or crossed sessions, unpopulated fields and borrowed unfinished items cannot prove installed behavior',()=>{
  const mutations=[
    value=>value.daemon=[],
    value=>value.rows.push({...value.rows[0]}),
    value=>value.sides[0].updatedAt=value.now+1,
    value=>value.sides[0].updatedAt=0,
    value=>value.sides[0].paneId=value.paneIds[1],
    value=>value.sides[1].sessionId=value.sides[0].sessionId,
    value=>value.sides[0].statedTask='',
    value=>value.rows[0].goal=value.rows[1].goal,
    value=>value.actualItems[0]=['R-2'],
    value=>value.expectedItems[0]=[],
    value=>value.sides[1].cwd='/other-folder',
  ];
  for(const mutate of mutations){const value=observation();mutate(value);assert.throws(()=>validateInstalledPaneObservation(value));}
});
test('private fixture roots and caller supplied runtime endpoints never count as production installation',()=>{
  const user={homedir:'/home/fixture-owner',uid:1234};
  assert.equal(validateProductionStatusPaths({HOME:user.homedir,XDG_RUNTIME_DIR:'/run/user/1234'},user).command,'/home/fixture-owner/.local/bin/termfleet-team');
  for(const key of ['HOME','XDG_DATA_HOME','XDG_CONFIG_HOME','XDG_RUNTIME_DIR','TC_CONFIG_DIR','TERMFLEET_REQ_DIR','TERMFLEET_DAEMON_SOCKET','TERMFLEET_DATA_DIR'])assert.throws(()=>validateProductionStatusPaths({[key]:'/tmp/private-fixture'},user),/private or overridden/);
});
test('canonical conversation FD metadata must belong unambiguously to exact terminal process descendants',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-status-proc-'));
  const one='00000000-0000-4000-8000-000000000001',two='00000000-0000-4000-8000-000000000002';
  const process=(pid,parent)=>{fs.mkdirSync(path.join(root,String(pid),'fd'),{recursive:true});fs.writeFileSync(path.join(root,String(pid),'stat'),`${pid} (private fixture) S ${parent} 0 0`);};
  const fd=(pid,number,id)=>fs.symlinkSync(`/not-readable/rollout-2026-11-04T10-20-30-${id}.jsonl`,path.join(root,String(pid),'fd',String(number)));
  try{
    process(100,1);process(101,100);process(200,1);fd(101,7,one);fd(200,7,two);
    assert.equal(processOwnsExactConversation(100,one,root),true);
    assert.equal(processOwnsExactConversation(100,two,root),false);
    assert.equal(processOwnsExactConversation(999,one,root),false);
    fd(101,8,two);
    assert.equal(processOwnsExactConversation(100,one,root),false);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('realistic shipped closure excludes root tests while checking every installed runtime dependency',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-status-source-'));
  const installed=fs.mkdtempSync(path.join(os.tmpdir(),'tf-status-release-'));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8'}).trim();
  try{
    fs.mkdirSync(path.join(root,'scripts/lib'),{recursive:true});
    fs.mkdirSync(path.join(root,'termcontrol/test'),{recursive:true});
    fs.mkdirSync(path.join(root,'tests'),{recursive:true});
    fs.writeFileSync(path.join(root,'tests/own-test.test.mjs'),'// deliberately unshipped own test\n');
    fs.writeFileSync(path.join(root,'scripts/termfleet-team.mjs'),"import './lib/agent-status-paths.mjs';\n");
    fs.writeFileSync(path.join(root,'scripts/lib/agent-status-paths.mjs'),'// exact dependency\n');
    fs.writeFileSync(path.join(root,'termcontrol/test/pane-sidecar-readers.test.mjs'),'// private fixture scenario\n');
    git('init','-q');git('add','.');git('-c','user.name=Fixture','-c','user.email=fixture@example.test','commit','-qm','fixture');
    for(const name of ['scripts/termfleet-team.mjs','scripts/lib/agent-status-paths.mjs','termcontrol/test/pane-sidecar-readers.test.mjs']){
      fs.mkdirSync(path.dirname(path.join(installed,name)),{recursive:true});fs.copyFileSync(path.join(root,name),path.join(installed,name));
    }
    const revision=git('rev-parse','HEAD'),command=path.join(installed,'scripts/termfleet-team.mjs');
    assert.equal(fs.existsSync(path.join(installed,'tests')),false);
    assert.match(inspectInstalledStatusSource({repo:root,revision,command}).sourceSha256,/^[a-f0-9]{64}$/);
    fs.appendFileSync(path.join(installed,'scripts/lib/agent-status-paths.mjs'),'// mutated\n');
    assert.throws(()=>inspectInstalledStatusSource({repo:root,revision,command}),/differs/);
    fs.unlinkSync(path.join(installed,'scripts/lib/agent-status-paths.mjs'));
    assert.throws(()=>inspectInstalledStatusSource({repo:root,revision,command}),/ENOENT/);
  }finally{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(installed,{recursive:true,force:true});}
});
