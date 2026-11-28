import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PRIVATE_CHECK_TESTS, PRIVATE_MOVE_STEPS } from '../scripts/lib/private-check-gate.mjs';

for(const phase of ['unit','move'])test(`private-check drains large ${phase} failure diagnostics before exiting`,t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'private-check-large-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const repo=path.join(root,'repo'),receipts=path.join(root,'receipts');
  const write=(relative,bytes)=>{const file=path.join(repo,relative);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes);};
  for(const file of ['scripts/private-check.mjs','scripts/lib/private-check-gate.mjs','scripts/lib/ship-safe.mjs','scripts/lib/private-process-boundary.mjs','scripts/lib/suite-gate.mjs','scripts/lib/suite-reporter.mjs'])write(file,fs.readFileSync(new URL(`../${file}`,import.meta.url)));
  write('scripts/lib/suite-baseline.json','[]\n');write('scripts/private-send-check.mjs',`for(let i=0;i<13;i++)console.log('ok   fixture send step '+i);`);
  const output=`const flush=(stream,text)=>new Promise((resolve,reject)=>stream.write(text,error=>error?reject(error):resolve()));
    await flush(process.stdout,'x'.repeat(240000)+'\\nFINAL_STDOUT_DIAGNOSTIC\\n');
    await flush(process.stderr,'y'.repeat(240000)+'\\nFINAL_STDERR_DIAGNOSTIC\\n');`;
  const unitOutput=`const flush=(stream,text)=>new Promise((resolve,reject)=>stream.write(text,error=>error?reject(error):resolve()));
    await flush(process.stderr,'FINAL_STDERR_DIAGNOSTIC\\n');
    await flush(process.stdout,'x'.repeat(240000)+'\\nFINAL_STDOUT_DIAGNOSTIC\\n');`;
  for(const [index,file] of PRIVATE_CHECK_TESTS.entries())write(file,phase==='unit'&&index===0
    ? `import test from 'node:test';import assert from 'node:assert/strict';test('large failing child',async()=>{${unitOutput}assert.fail('FINAL_ASSERTION_DIAGNOSTIC');});`
    : `import test from 'node:test';test('passing recipe fixture',()=>{});`);
  write('scripts/private-move-check.mjs',phase==='move'?`${output}process.exitCode=1;`:`throw Error('move must never run after failed units');`);
  for(const args of [['init'],['config','user.email','fixture@example.invalid'],['config','user.name','Fixture'],['add','.'],['commit','-qm','fixture']]){
    const result=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);
  }
  const env={...process.env,TF_GATE_PRESSURE_OFF:'1',TF_PRIVATE_CHECK_DIR:receipts};delete env.NODE_TEST_CONTEXT;
  const result=spawnSync(process.execPath,[path.join(repo,'scripts/private-check.mjs')],{env,encoding:'utf8',maxBuffer:2*1024*1024});
  assert.equal(result.status,1);
  const combined=result.stdout+result.stderr;
  assert.ok(combined.includes('FINAL_STDOUT_DIAGNOSTIC'),'stdout tail must survive parent exit');
  assert.ok(combined.includes('FINAL_STDERR_DIAGNOSTIC'),'stderr tail must survive parent exit '+JSON.stringify({failure:combined.slice(combined.indexOf('not ok'),combined.indexOf('not ok')+1200)}));
  if(phase==='unit')assert.ok(combined.includes('FINAL_ASSERTION_DIAGNOSTIC'),'last failing assertion must survive parent exit');
  assert.match(combined,/FAILED .*nothing recorded/);
  assert.equal(fs.existsSync(receipts),false);
});

test('private-check preserves actionable failed test output, skips moves and records no success receipt', t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'private-check-output-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const repo=path.join(root,'repo'),receipts=path.join(root,'receipts'),moves=path.join(root,'moves');
  const write=(relative,bytes)=>{const file=path.join(repo,relative);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes);};
  for(const file of ['scripts/private-check.mjs','scripts/lib/private-check-gate.mjs','scripts/lib/ship-safe.mjs','scripts/lib/private-process-boundary.mjs','scripts/lib/private-bridge-environment.mjs']) write(file,fs.readFileSync(new URL(`../${file}`,import.meta.url)));
  for(const [index,file] of PRIVATE_CHECK_TESTS.entries()) write(file,index===0
    // TF-205 (known limit, open): under parallel load Node's test runner can drop error output that a test file writes in the last
    // moments before the file finishes (28 Nov: written inside the body and flushed, it still went missing in 2 of 6 parallel runs;
    // with 300 ms between the write and the end, 0 of 24). The gate does not control that; the fixture gives the runner that time,
    // so this still proves what the gate does control: a failing test's own error output, once the runner passes it on, reaches the reader.
    ? `import test from 'node:test'; import assert from 'node:assert/strict'; test('private diagnostic failure',async()=>{await new Promise((resolve,reject)=>process.stderr.write('FIXTURE_STDERR_REASON\\n',error=>error?reject(error):resolve())); await new Promise((resolve)=>setTimeout(resolve,300)); assert.equal('observed','required','FIXTURE_ASSERTION_REASON');});`
    : `import test from 'node:test'; test('isolated passing fixture',()=>{});`);
  write('scripts/private-move-check.mjs',`import fs from 'node:fs'; fs.writeFileSync(process.env.PRIVATE_TEST_MOVES,'called');`);
  for(const args of [['init'],['config','user.email','fixture@example.invalid'],['config','user.name','Fixture'],['add','.'],['commit','-qm','fixture']]) {
    const result=spawnSync('git',['-C',repo,...args],{encoding:'utf8'}); assert.equal(result.status,0,result.stderr);
  }
  const failures=path.join(root,'failures');
  const env={...process.env,TF_GATE_PRESSURE_OFF:'1',TF_PRIVATE_CHECK_DIR:receipts,PRIVATE_TEST_MOVES:moves,TF_PRIVATE_CHECK_FAILURES:failures};
  delete env.NODE_TEST_CONTEXT;
  const startedAt=new Date().toISOString(),loadAtStart=os.loadavg();
  const result=spawnSync(process.execPath,[path.join(repo,'scripts/private-check.mjs')],{env,encoding:'utf8'});
  // TF-205 (lost FIXTURE_STDERR_REASON, 4 occurrences, never reproduced): when this fails, the nested run's raw stdout and stderr
  // come separately, with the time, the load before and after, its own pressure line, and its exit code and signal.
  const evidence=()=>`\nTF-205 evidence: ${JSON.stringify({startedAt,endedAt:new Date().toISOString(),loadAtStart,loadAtEnd:os.loadavg(),
    status:result.status,signal:result.signal,error:result.error?.message||null,stdoutBytes:Buffer.byteLength(result.stdout||''),stderrBytes:Buffer.byteLength(result.stderr||''),
    pressureLine:/Machine pressure[^\n]*/.exec(result.stdout||'')?.[0]||null})}\n--- nested stdout ---\n${result.stdout}\n--- nested stderr ---\n${result.stderr}\n--- end ---`;
  assert.equal(result.status,1,evidence());
  const output=result.stdout+result.stderr;
  assert.match(output,/private diagnostic failure/,evidence());
  assert.match(output,/FIXTURE_ASSERTION_REASON/,evidence());
  assert.match(output,/FIXTURE_STDERR_REASON/,evidence());
  assert.match(output,/nothing recorded/,evidence());
  assert.equal(fs.existsSync(moves),false);
  assert.equal(fs.existsSync(receipts),false);
  // A failing check keeps its stage's raw output in files (stdout, stderr, and when, where, how it ended): evidence, not a verdict.
  const kept=fs.existsSync(failures)?fs.readdirSync(failures):[];
  assert.equal(kept.length,1,'one failure folder');
  const folder=path.join(failures,kept[0]);
  for(const f of ['stdout.txt','stderr.txt','meta.json'])assert.ok(fs.existsSync(path.join(folder,f)),f);
  const meta=JSON.parse(fs.readFileSync(path.join(folder,'meta.json'),'utf8'));
  for(const k of ['label','head','at','status','signal','pressure'])assert.ok(k in meta,k);
  assert.match(fs.readFileSync(path.join(folder,'stdout.txt'),'utf8'),/FIXTURE_ASSERTION_REASON/);
});

test('private-check pins unit and move source to its clean checkout despite an inherited override', t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'private-check-source-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const repo=path.join(root,'repo'),foreign=path.join(root,'foreign'),receipts=path.join(root,'receipts');
  const write=(relative,bytes)=>{const file=path.join(repo,relative);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes);};
  fs.mkdirSync(foreign);fs.writeFileSync(path.join(foreign,'tested-source.txt'),'foreign implementation');
  write('tested-source.txt','canonical implementation');
  for(const file of ['scripts/private-check.mjs','scripts/lib/private-check-gate.mjs','scripts/lib/ship-safe.mjs','scripts/lib/private-process-boundary.mjs','scripts/lib/private-bridge-environment.mjs','scripts/lib/suite-gate.mjs','scripts/lib/suite-reporter.mjs'])
    write(file,fs.readFileSync(new URL(`../${file}`,import.meta.url)));
  write('scripts/lib/suite-baseline.json','[]\n');write('scripts/private-send-check.mjs',`for(let i=0;i<13;i++)console.log('ok   fixture send step '+i);`);
  for(const [index,file] of PRIVATE_CHECK_TESTS.entries()) write(file,index===0
    ? `import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
       test('executes canonical implementation',()=>{assert.equal(process.env.TC_TEST_SOURCE_ROOT,process.cwd());assert.equal(fs.readFileSync(path.join(process.env.TC_TEST_SOURCE_ROOT,'tested-source.txt'),'utf8'),'canonical implementation');});`
    : `import test from 'node:test';test('isolated recipe fixture',()=>{});`);
  write('scripts/private-move-check.mjs',`import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {execFileSync} from 'node:child_process';
    assert.equal(process.env.TC_TEST_SOURCE_ROOT,process.cwd());
    assert.equal(fs.readFileSync(path.join(process.env.TC_TEST_SOURCE_ROOT,'tested-source.txt'),'utf8'),'canonical implementation');
    for(const step of ${JSON.stringify(PRIVATE_MOVE_STEPS)})console.log('ok   '+step);
    console.log('Private move check passed on '+execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim().slice(0,10)+'.');`);
  write('scripts/real-use-rehearsal.mjs',`import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
    assert.equal(fs.readFileSync(path.join(process.cwd(),'tested-source.txt'),'utf8'),'canonical implementation');
    const at=process.argv.indexOf('--json');fs.writeFileSync(process.argv[at+1],JSON.stringify({results:[{fails:[]}]}));
    console.log('rehearsal of fixture: 1 bots, 1 messages, 0 failures, 0 s');`);
  write('scripts/tf-release.mjs','export const currentRelease=()=>null;');
  const live=path.join(root,'live');fs.mkdirSync(path.join(live,'termcontrol/bridge'),{recursive:true});fs.writeFileSync(path.join(live,'termcontrol/bridge/bots.mjs'),'');
  for(const args of [['init'],['config','user.email','fixture@example.invalid'],['config','user.name','Fixture'],['add','.'],['commit','-qm','fixture']]) {
    const result=spawnSync('git',['-C',repo,...args],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);
  }
  const env={...process.env,TF_GATE_PRESSURE_OFF:'1',TC_TEST_SOURCE_ROOT:foreign,TF_PRIVATE_CHECK_DIR:receipts,TF_REHEARSAL_LIVE:path.join(root,'live')};delete env.NODE_TEST_CONTEXT;
  const result=spawnSync(process.execPath,[path.join(repo,'scripts/private-check.mjs')],{env,encoding:'utf8'});
  assert.equal(result.status,0,result.stdout+result.stderr);
  const files=fs.readdirSync(receipts);assert.equal(files.length,1);
  const receipt=JSON.parse(fs.readFileSync(path.join(receipts,files[0]),'utf8'));
  assert.equal(receipt.moves.length,2); assert.equal(receipt.rehearsal.policy,'ratchet-v1'); assert.equal(receipt.suite.ok,true);
  assert.equal(fs.readFileSync(path.join(foreign,'tested-source.txt'),'utf8'),'foreign implementation');
});
