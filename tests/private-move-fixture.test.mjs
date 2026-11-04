import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
import {seedPrivateMoveFixture,privateMoveEnvironment} from '../scripts/lib/private-move-fixture.mjs';
import {buildPrivateChatSource} from '../scripts/lib/private-chat-source.mjs';

test('both private move checks work with an empty isolated HOME and synthetic records only',{timeout:150000},async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-private-move-empty-'));
  try{
    for(const bot of ['92e6640f5c55','6986898abbcb']){
      const home=path.join(root,bot);fs.mkdirSync(home);
      const output=await new Promise((resolve,reject)=>{
        const env={...process.env,HOME:home,XDG_DATA_HOME:path.join(home,'data'),XDG_CONFIG_HOME:path.join(home,'config'),TC_CONFIG_DIR:'',TC_TRIAL_DIR:'',TF_PRIVATE_TMP:'/tmp',TF_PRIVATE_CHECK_DIR:path.join(root,'receipts'),TF_PRIVATE_CHROMIUM_EXECUTABLE:chromium.executablePath()};
        const child=spawn(process.execPath,['scripts/private-move-check.mjs',bot],{cwd:new URL('..',import.meta.url),env,stdio:['ignore','pipe','pipe']});
        let text='';child.stdout.on('data',bytes=>text+=bytes);child.stderr.on('data',bytes=>text+=bytes);
        child.once('error',reject);child.once('close',status=>resolve({status,text}));
      });
      assert.equal(output.status,0,output.text);
      assert.ok(output.text.includes('Private chat assets built from tracked source in the disposable directory.'),output.text);
      for(const step of ['without Noam\'s approval the switch refuses and nothing changes','a sent message gets the (fake) answer on the new screen','at desktop width the moved bot also opens the new screen','switch off returns the old chat','no page errors'])assert.ok(output.text.includes(`ok   ${step}`),output.text);
      assert.ok(output.text.includes('synthetic-fixture'),output.text);
    }
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});


test('synthetic move fixtures fence every persistent surface and discard inherited authority',()=>{
  const root=fs.mkdtempSync('/tmp/tfmc-unit-');
  const before=process.env.TC_SECRET_TEST_SENTINEL;process.env.TC_SECRET_TEST_SENTINEL='must-not-propagate';
  try{
    const fixture=seedPrivateMoveFixture(root,'92e6640f5c55');
    const env=privateMoveEnvironment(root,fixture,'92e6640f5c55',12345);
    assert.equal(env.TC_SECRET_TEST_SENTINEL,undefined);
    for(const key of ['HOME','XDG_DATA_HOME','XDG_CONFIG_HOME','XDG_RUNTIME_DIR','TMPDIR','TC_CONFIG_DIR','TC_TRIAL_DIR','TERMFLEET_REQ_DIR','TC_BOTS_HOME','TERMFLEET_DAEMON_SOCKET','TC_CLAUDE_PROJECTS_DIR','TC_CLAUDE_BIN','TC_CODEX_BIN','TC_PROVIDER_STATE_FILE'])assert.ok(env[key].startsWith(root+'/')||env[key]===root,key);
    assert.equal(env.TC_PAUSE_AUTOMATIC_ACTIONS,'1');
    assert.equal(fs.existsSync(env.TERMFLEET_DAEMON_SOCKET),false);
    assert.equal(fs.readFileSync(path.join(fixture.req,'ledger.jsonl'),'utf8'),'');
    assert.equal(fs.readFileSync(path.join(fixture.config,'owner-words.jsonl'),'utf8'),'');
    assert.equal(fs.existsSync(path.join(fixture.config,'owner-words.key')),false);
    const bot=JSON.parse(fs.readFileSync(path.join(fixture.config,'bots','92e6640f5c55','bot.json'),'utf8'));
    assert.match(bot.generationId,/^[0-9a-f-]{36}$/);
    assert.equal(bot.cwd,fixture.cwd);
    assert.equal(fs.existsSync(path.join(fixture.trial,'runtime.json')),true);
  }finally{if(before===undefined)delete process.env.TC_SECRET_TEST_SENTINEL;else process.env.TC_SECRET_TEST_SENTINEL=before;fs.rmSync(root,{recursive:true,force:true});}
});

function sourceFixture(t) {
  const root=fs.mkdtempSync('/tmp/tf-chat-source-'),repo=path.join(root,'repo');
  fs.mkdirSync(repo);fs.mkdirSync(path.join(repo,'node_modules'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-C',repo,...args],{stdio:'pipe'});
  git('init','-q');
  const write=(name,text)=>{const file=path.join(repo,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};
  write('.gitignore','termcontrol/trial-chat/dist/\ntermcontrol/data/\n');
  write('termcontrol/trial-chat/build.mjs',`import fs from 'node:fs';export async function buildChat(){const directory=new URL('./dist/',import.meta.url);fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(new URL('index.html',directory),'built from exact tracked source');}`);
  write('termcontrol/bridge/server.mjs','export const fixture = true;');
  git('add','.');
  return {root,repo,git,write};
}

test('private chat snapshot starts without dist, builds tracked source and excludes poisoned ignored assets and records',async t=>{
  const f=sourceFixture(t);
  f.write('termcontrol/trial-chat/dist/index.html','POISON ignored asset');
  f.write('termcontrol/data/private-record.json','must never copy');
  const destination=path.join(f.root,'source');
  await buildPrivateChatSource(f.repo,destination);
  assert.equal(fs.readFileSync(path.join(destination,'termcontrol/trial-chat/dist/index.html'),'utf8'),'built from exact tracked source');
  assert.equal(fs.existsSync(path.join(destination,'termcontrol/data')),false);
  assert.equal(fs.readFileSync(path.join(f.repo,'termcontrol/trial-chat/dist/index.html'),'utf8'),'POISON ignored asset','source tree stays untouched');
  assert.equal(fs.readlinkSync(path.join(destination,'node_modules')),path.join(f.repo,'node_modules'));
});

test('private chat snapshot refuses a tracked symlink before copying source',async t=>{
  const f=sourceFixture(t);
  fs.symlinkSync('/etc/passwd',path.join(f.repo,'termcontrol','unsafe-link'));f.git('add','termcontrol/unsafe-link');
  const destination=path.join(f.root,'source');
  await assert.rejects(buildPrivateChatSource(f.repo,destination),/ordinary tracked files/);
  assert.equal(fs.existsSync(destination),false);
});
