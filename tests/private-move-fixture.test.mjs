import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
import {seedPrivateMoveFixture,privateMoveEnvironment,PLAIN_BOT} from '../scripts/lib/private-move-fixture.mjs';
import {PRIVATE_MOVE_STEPS} from '../scripts/lib/private-check-gate.mjs';
import {copyTrackedSource} from '../scripts/lib/private-source.mjs';

test('both private move checks work with an empty isolated HOME and synthetic records only',{timeout:150000},async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-private-move-empty-'));
  try{
    for(const bot of ['92e6640f5c55','6986898abbcb']){
      const home=path.join(root,bot);fs.mkdirSync(home);
      const output=await new Promise((resolve,reject)=>{
        const env={...process.env,HOME:home,XDG_DATA_HOME:path.join(home,'data'),XDG_CONFIG_HOME:path.join(home,'config'),TC_CONFIG_DIR:'',TF_PRIVATE_TMP:'/tmp',TF_PRIVATE_CHECK_DIR:path.join(root,'receipts'),TF_PRIVATE_CHROMIUM_EXECUTABLE:chromium.executablePath()};
        const child=spawn(process.execPath,['scripts/private-move-check.mjs',bot],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','pipe']});
        let text='';child.stdout.on('data',bytes=>text+=bytes);child.stderr.on('data',bytes=>text+=bytes);
        child.once('error',reject);child.once('close',status=>resolve({status,text}));
      });
      assert.equal(output.status,0,output.text);
      assert.ok(output.text.includes('Private check runs from tracked source in the disposable directory.'),output.text);
      assert.deepEqual(output.text.split('\n').filter(line=>line.startsWith('ok   ')).map(line=>line.slice(5)),PRIVATE_MOVE_STEPS,'the gate asks for exactly the steps the check proves');
      assert.ok(output.text.includes('synthetic-fixture'),output.text);
    }
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});


test('synthetic move fixtures fence every persistent surface and discard inherited authority',()=>{
  const root=fs.mkdtempSync('/tmp/tfmc-unit-');
  const before=process.env.TC_SECRET_TEST_SENTINEL;process.env.TC_SECRET_TEST_SENTINEL='must-not-propagate';
  try{
    const fixture=seedPrivateMoveFixture(root,'92e6640f5c55');
    const env=privateMoveEnvironment(root,12345);
    assert.equal(env.TC_SECRET_TEST_SENTINEL,undefined);
    for(const key of ['HOME','XDG_DATA_HOME','XDG_CONFIG_HOME','XDG_RUNTIME_DIR','TMPDIR','TC_CONFIG_DIR','TERMFLEET_REQ_DIR','TC_BOTS_HOME','TERMFLEET_DAEMON_SOCKET','TC_CLAUDE_PROJECTS_DIR','TC_CLAUDE_BIN','TC_CODEX_BIN','TC_PROVIDER_STATE_FILE'])assert.ok(env[key].startsWith(root+'/')||env[key]===root,key);
    assert.equal(env.TC_PAUSE_AUTOMATIC_ACTIONS,'1');
    assert.equal(fs.existsSync(env.TERMFLEET_DAEMON_SOCKET),false);
    assert.equal(fs.readFileSync(path.join(fixture.req,'ledger.jsonl'),'utf8'),'');
    assert.equal(fs.readFileSync(path.join(fixture.config,'owner-words.jsonl'),'utf8'),'');
    assert.equal(fs.existsSync(path.join(fixture.config,'owner-words.key')),false);
    for(const id of ['92e6640f5c55',PLAIN_BOT]){
      const bot=JSON.parse(fs.readFileSync(path.join(fixture.config,'bots',id,'bot.json'),'utf8'));
      assert.match(bot.generationId,/^[0-9a-f-]{36}$/);
      assert.equal(bot.cwd,fixture.cwd);
      assert.equal(fs.existsSync(path.join(fixture.config,'bots',id,'chat-store.json')),false,'no bot starts on the record');
    }
    assert.throws(()=>seedPrivateMoveFixture(root,'aaaaaaaaaaaa'),/two synthetic fixture identities/);
  }finally{if(before===undefined)delete process.env.TC_SECRET_TEST_SENTINEL;else process.env.TC_SECRET_TEST_SENTINEL=before;fs.rmSync(root,{recursive:true,force:true});}
});

function sourceFixture(t) {
  const root=fs.mkdtempSync('/tmp/tf-chat-source-'),repo=path.join(root,'repo');
  fs.mkdirSync(repo);fs.mkdirSync(path.join(repo,'node_modules'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-C',repo,...args],{stdio:'pipe'});
  git('init','-q');
  const write=(name,text)=>{const file=path.join(repo,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};
  write('.gitignore','termcontrol/app/dist/\ntermcontrol/data/\n');
  write('termcontrol/bridge/server.mjs','export const fixture = true;');
  git('add','.');
  return {root,repo,git,write};
}

test('private source snapshot carries tracked source and excludes poisoned ignored assets and records',t=>{
  const f=sourceFixture(t);
  f.write('termcontrol/app/dist/index.html','POISON ignored asset');
  f.write('termcontrol/data/private-record.json','must never copy');
  const destination=path.join(f.root,'source');
  copyTrackedSource(f.repo,destination);
  assert.equal(fs.readFileSync(path.join(destination,'termcontrol/bridge/server.mjs'),'utf8'),'export const fixture = true;');
  assert.equal(fs.existsSync(path.join(destination,'termcontrol/app/dist')),false);
  assert.equal(fs.existsSync(path.join(destination,'termcontrol/data')),false);
  assert.equal(fs.readFileSync(path.join(f.repo,'termcontrol/app/dist/index.html'),'utf8'),'POISON ignored asset','source tree stays untouched');
  assert.equal(fs.readlinkSync(path.join(destination,'node_modules')),path.join(f.repo,'node_modules'));
  assert.throws(()=>copyTrackedSource(f.repo,destination),/must be new/);
});

test('private source snapshot refuses a tracked symlink before copying source',t=>{
  const f=sourceFixture(t);
  fs.symlinkSync('/etc/passwd',path.join(f.repo,'termcontrol','unsafe-link'));f.git('add','termcontrol/unsafe-link');
  const destination=path.join(f.root,'source');
  assert.throws(()=>copyTrackedSource(f.repo,destination),/ordinary tracked files/);
  assert.equal(fs.existsSync(destination),false);
});
