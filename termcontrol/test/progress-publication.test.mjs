import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {visibleFeed} from '../bridge/feed.mjs';
import {readFeed} from '../bridge/feed.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {progressTarget,saveProgress,withProgress} from '../bridge/progress-publication.mjs';
import {publishProgress} from '../../scripts/termfleet-say.mjs';
import {PATHS,claudeSlug} from '../bridge/paths.mjs';

const sessionId = '11111111-1111-4111-8111-111111111111';
const pane = {id:'terminal-progress-fixture',provider:'codex',sessionId,alive:true};
const temporary = t => {const dir=fs.mkdtempSync(path.join(os.tmpdir(),'progress-publication-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};

test('progress command cannot claim display without an identified conversation', () => {
  const env = {...process.env};
  for (const key of ['CODEX_THREAD_ID','CODEX_SESSION_ID','CLAUDE_SESSION_ID','TERMFLEET_PANE_ID','TERMFLEET_BOT_ID','TERMFLEET_BOT_NAME','TERMFLEET_BOT_CALLER_TOKEN']) delete env[key];
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('../../scripts/termfleet-say.mjs',import.meta.url)), 'A complete progress message.'], {env,encoding:'utf8',timeout:5000});
  assert.notEqual(result.status,0,'unverified publication must fail');
  assert.doesNotMatch(result.stdout,/Shown to Noam/);
});

test('tool input alone is not a progress publication receipt', () => {
  const feed = visibleFeed({events:[{kind:'tool',summary:'termfleet-say "This call may fail."'}]});
  assert.deepEqual(feed.events,[]);
});

test('full nested/batched message has an exact durable receipt, independent of tool summaries', async t => {
  const dir=temporary(t), text='בודק הודעה מלאה בתוך קריאה מקוננת.\n'.repeat(80);
  const receipt=await publishProgress([text],{env:{CODEX_THREAD_ID:sessionId},panes:[pane],store:(p,s)=>saveProgress(p,s,{dir,now:1000})});
  assert.equal(receipt.status,'saved');
  const feed=withProgress({events:[{kind:'assistant',at:new Date(2000).toISOString(),text:'Final result.'}]},pane,{progressDir:dir});
  assert.equal(feed.events[0].text,text.trim());
  assert.deepEqual(feed.events[0].progressReceipt,{id:receipt.id,paneId:pane.id,sessionId,sha256:receipt.sha256});
  assert.equal(withProgress(feed,pane,{progressDir:dir}).events.length,2,'repeat reads must not append duplicate progress or final');
  assert.deepEqual(withProgress({events:[]},{...pane,sessionId:'22222222-2222-4222-8222-222222222222'},{progressDir:dir}).events,[],'reused pane must not receive prior conversation progress');
  const file=fs.readdirSync(dir)[0];
  assert.equal(fs.statSync(path.join(dir,file)).mode & 0o777,0o600);
});

test('Codex feed keeps complete saved progress despite a truncated nested tool summary', t => {
  const dir=temporary(t), old=PATHS.codexSessions;
  PATHS.codexSessions=path.join(dir,'codex');t.after(()=>{PATHS.codexSessions=old;});
  fs.mkdirSync(PATHS.codexSessions,{recursive:true});
  const record=(timestamp,payload)=>JSON.stringify({timestamp:new Date(timestamp).toISOString(),type:'response_item',payload});
  fs.writeFileSync(path.join(PATHS.codexSessions,`rollout-${sessionId}.jsonl`),[
    record(1000,{type:'custom_tool_call',name:'functions.exec',input:'await tools.exec_command({cmd: "termfleet-say long message"})'}),
    record(3000,{type:'message',role:'assistant',channel:'final',content:[{type:'output_text',text:'Final Codex result.'}]}),
  ].join('\n')+'\n');
  const text='Complete progress inside a batched call.\n'.repeat(100), progressDir=path.join(dir,'saved');
  const receipt=saveProgress(pane,text,{dir:progressDir,now:2000});
  const feed=readFeed(pane,{progressDir});
  assert.equal(feed.events.length,2);
  assert.equal(feed.events[0].text,text);
  assert.equal(feed.events[0].progressReceipt.id,receipt.id);
  assert.equal(feed.events[1].text,'Final Codex result.');
});

test('unknown, contradictory, dead or ambiguous conversation fails before any write', async () => {
  const cases=[
    [{},[pane]],
    [{CODEX_THREAD_ID:sessionId},[{...pane,alive:false}]],
    [{CODEX_THREAD_ID:sessionId},[pane,{...pane,id:'other'}]],
    [{CODEX_THREAD_ID:sessionId,TERMFLEET_PANE_ID:'other'},[pane]],
    [{CODEX_THREAD_ID:sessionId,CODEX_SESSION_ID:'22222222-2222-4222-8222-222222222222'},[pane]],
    [{CODEX_THREAD_ID:sessionId,TERMFLEET_BOT_ID:'aaaaaaaaaaaa'},[pane]],
  ];
  for(const [env,panes] of cases)await assert.rejects(publishProgress(['Not published'],{env,panes,store:()=>assert.fail('must not write')}));
  assert.equal(progressTarget({CLAUDE_SESSION_ID:sessionId},[{...pane,provider:'claude'}]).id,pane.id);
});

test('storage failures, lock contention and damaged state never yield a receipt', async t => {
  const dir=temporary(t);
  await assert.rejects(publishProgress(['Not published'],{env:{CODEX_THREAD_ID:sessionId},panes:[pane],store:()=>{throw Error('write failed');}}),/write failed/);
  saveProgress(pane,'First',{dir});
  const file=path.join(dir,fs.readdirSync(dir)[0]);
  fs.writeFileSync(`${file}.lock`,'');
  assert.throws(()=>saveProgress(pane,'Second',{dir}),/EEXIST/);
  fs.unlinkSync(`${file}.lock`);
  fs.writeFileSync(file,'invalid');
  assert.throws(()=>saveProgress(pane,'Second',{dir}));
  assert.deepEqual(fs.readdirSync(dir),[path.basename(file)],'owned temporary/lock files cleaned after failure');
  assert.deepEqual(withProgress({events:[]},pane,{progressDir:dir}).events,[]);
});

test('progress storage and input are bounded', t => {
  const dir=temporary(t);
  assert.throws(()=>saveProgress(pane,'א'.repeat(4097),{dir}),/8192/);
  for(let i=0;i<70;i++)saveProgress(pane,`Progress ${i}`,{dir,now:1000+i});
  const feed=withProgress({events:[]},pane,{progressDir:dir,limit:100});
  assert.equal(feed.events.length,64);
  assert.equal(feed.events[0].text,'Progress 6');
  assert.equal(fs.readdirSync(dir).length,1);
});

test('actual conversation feed merges durable progress and invalidates its cache', t => {
  const dir=temporary(t), old=PATHS.claudeProjects;
  PATHS.claudeProjects=path.join(dir,'transcripts');t.after(()=>{PATHS.claudeProjects=old;});
  const target={...pane,provider:'claude',cwd:'/progress-fixture'};
  const folder=path.join(PATHS.claudeProjects,claudeSlug(target.cwd));fs.mkdirSync(folder,{recursive:true});
  fs.writeFileSync(path.join(folder,`${sessionId}.jsonl`),JSON.stringify({type:'assistant',timestamp:new Date(3000).toISOString(),message:{role:'assistant',content:[{type:'text',text:'One final reply.'}]}})+'\n');
  const opts={progressDir:path.join(dir,'saved')};
  assert.equal(readFeed(target,opts).events.length,1);
  const first=saveProgress(target,'Full progress',{dir:opts.progressDir,now:1000});
  const published=readFeed(target,opts);
  assert.equal(published.events[0].text,'Full progress');
  assert.equal(published.events[0].progressReceipt.id,first.id);
  assert.equal(published.events.filter(e=>e.text==='One final reply.').length,1);
  saveProgress(target,'Next progress',{dir:opts.progressDir,now:2000});
  assert.equal(readFeed(target,opts).events.length,3);
  assert.equal(readFeed(target,opts).events.filter(e=>e.text==='One final reply.').length,1);
});
