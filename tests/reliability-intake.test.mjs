import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { captureItems } from '../scripts/termfleet-asks.mjs';
import { loadLedger, record, captureMessage } from '../termcontrol/bridge/requirements.mjs';
import { recordOwnerWords } from '../termcontrol/bridge/owner-words.mjs';
import { readRepairScope, digest } from '../scripts/lib/reliability-gate.mjs';
import { filterRepairCompletions, registerCauseRepair, updateRepairEvidence, repairRequestCompletion, recordCanonicalTranscriptIntake } from '../scripts/lib/reliability-intake.mjs';
import { openBoard } from '../tools/master-plan-board/board.mjs';

// The cause command reads the worktree's board, not the retired active.json.
// Fence both repository lookup and storage so a caller's real task cannot enter this fixture.
function seedActiveTask(root, env) {
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  env.HOME = path.join(root, 'home');
  const installed = path.join(env.HOME, '.local/share/master-plan/board');
  fs.mkdirSync(installed, { recursive: true });
  fs.copyFileSync(new URL('../tools/master-plan-board/board.mjs', import.meta.url), path.join(installed, 'board.mjs'));
  env.TERMFLEET_PLAN_REPO = root;
  env.MASTER_PLAN_BOARD = path.join(root, 'fixture-board.db');
  env.MASTER_PLAN_HOME = path.join(root, 'board-home');
  const board = openBoard({ cwd: root, file: env.MASTER_PLAN_BOARD });
  try { board.setRecord('active', fs.realpathSync(root), { id: 'E-1', at: Date.now(), text: 'Repair a broken rule' }); }
  finally { board.close(); }
}

test('canonical owner capture and existing cause command automatically register exact repair ownership', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'repair-intake-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, CODEX_THREAD_ID: 'session-one', CLAUDE_SESSION_ID: '', TERMFLEET_PANE_ID: '', TERMFLEET_BOT_ID: '', TERMFLEET_REQ_DIR: path.join(root, 'requirements'), TERMFLEET_RELIABILITY_DIR: path.join(root, 'reliability'), TERMFLEET_PLAN_ACTIVE: path.join(root, 'active.json'), TERMFLEET_CAUSE_FILE: path.join(root, 'cause.json'), TERMFLEET_PLAN_DIR: path.join(root, 'plan') };
  fs.mkdirSync(env.TERMFLEET_PLAN_DIR);
  seedActiveTask(root, env);
  fs.writeFileSync(path.join(env.TERMFLEET_PLAN_DIR, 'exceptions.md'), '- E-1: Repair a broken rule (Noam R-1)\n');
  captureItems({ session_id: 'session-one', cwd: root }, 'Repair the broken behavior.', 1, env);
  const command = fileURLToPath(new URL('../scripts/termfleet-plan.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [command, 'cause', 'The original rule accepted absence as positive evidence.', 'The new rule requires a matching independent observation.'], { cwd: root, env, encoding: 'utf8' });
  assert.match(output, /Repair completion scope registered for R-1/);
  const scope = readRepairScope({ sessionId: 'session-one', repo: root }, { directory: env.TERMFLEET_RELIABILITY_DIR });
  assert.equal(scope.context.requestId, 'R-1');
  assert.equal(scope.context.producer.kind, 'termfleet-plan-cause');
  assert.equal(updateRepairEvidence({ ...scope.context, revision: 'a'.repeat(40) }, { env }).updated, true);
  const updated = repairRequestCompletion('R-1', { repo: root, env, evaluate: context => ({ allow: context.revision === 'a'.repeat(40) }) });
  assert.equal(updated.allow, true, 'evidence updates reach the actual request closure reader');
  assert.equal(updateRepairEvidence({ ...scope.context, sessionId: 'other-session' }, { env }).updated, false);
  const closure = filterRepairCompletions(['R-1', 'R-2'], { repo: root, env });
  assert.deepEqual(closure.allowed, ['R-2']);
  assert.equal(closure.unverified[0].id, 'R-1');
  assert.equal(registerCauseRepair({ task: 'E-1', cause: {}, requestId: 'R-1', repo: root }, { env: { ...env, CODEX_THREAD_ID: 'other-session' } }).registered, false);
});

test('absent or ambiguous canonical intake never guesses a request or uses another conversation', () => {
  const result = registerCauseRepair({ task: 'E-1', cause: {}, repo: '/repo' }, { env: { CODEX_THREAD_ID: 'missing', TERMFLEET_RELIABILITY_DIR: '/tmp/no-existing-repair-intake-test' } });
  assert.equal(result.registered, false);
});

test('durable session admissions cannot lose an older repair when its request record is missing or malformed', t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'repair-index-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const env={...process.env,CODEX_THREAD_ID:'index-session',TERMFLEET_REQ_DIR:path.join(root,'requirements'),TERMFLEET_RELIABILITY_DIR:path.join(root,'reliability'),TERMFLEET_BOT_ID:''};
  const cause={rule:'The old aggregate silently ignored unreadable repair records.',change:'The durable admission list requires each referenced repair record.',at:Date.now()};
  for(const [requestId,prompt] of [['R-1','Repair the first failure.'],['R-2','Repair the second failure.']]) {
    captureItems({session_id:'index-session',cwd:root},prompt,1,env);
    assert.equal(registerCauseRepair({task:requestId,requestId,repo:root,cause},{env}).registered,true);
  }
  const inspect=()=>readRepairScope({sessionId:'index-session',repo:root},{directory:env.TERMFLEET_RELIABILITY_DIR});
  assert.deepEqual(inspect().context.registeredRequestIds,['R-1','R-2']);
  const latest=inspect().context;
  updateRepairEvidence({...latest,revision:'a'.repeat(40)},{env});
  assert.deepEqual(inspect().context.registeredRequestIds,['R-1','R-2'],'evidence updates retain prior admissions');
  const adapter=fileURLToPath(new URL('../scripts/termfleet-reliability-gate.mjs',import.meta.url));
  const replaced=spawnSync(process.execPath,[adapter,'--register'],{env,input:JSON.stringify({version:1,kind:'repair',requestId:'fake',sessionId:'index-session',repo:root}),encoding:'utf8'});
  assert.equal(replaced.status,1);
  assert.match(replaced.stderr,/Canonical repair admission cannot be replaced/);
  assert.deepEqual(inspect().context.registeredRequestIds,['R-1','R-2']);
  const oldFile=path.join(env.TERMFLEET_RELIABILITY_DIR,`request-${digest('R-1')}.json`);
  const saved=fs.readFileSync(oldFile);
  fs.writeFileSync(oldFile,'broken JSON');
  assert.match(inspect().error,/R-1.*unreadable/);
  fs.rmSync(oldFile);
  assert.match(inspect().error,/R-1.*missing/);
  fs.writeFileSync(oldFile,saved);
  fs.writeFileSync(path.join(env.TERMFLEET_RELIABILITY_DIR,`request-${digest('unrelated')}.json`),'broken unrelated record');
  assert.equal(inspect().contexts.length,2,'unknown corrupt files cannot block an unrelated session');
});

test('desktop cause command recovers only verified canonical session metadata with explicit request', t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'repair-desktop-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const id='01a1a55b-2d73-7b40-8946-a6a1b45cc9f4';
  const home=path.join(root,'home');
  const sessions=path.join(home,'.codex/sessions'); fs.mkdirSync(sessions,{recursive:true});
  const source=path.join(sessions,`rollout-2026-11-04T08-59-38-${id}.jsonl`);
  fs.writeFileSync(source,JSON.stringify({type:'session_meta',payload:{id,cwd:root}})+'\nPRIVATE TRANSCRIPT MUST NOT BE PARSED\n');
  const env={...process.env,HOME:home,CODEX_HOME:path.join(home,'.codex'),CODEX_THREAD_ID:'',CODEX_SESSION_ID:'',CLAUDE_SESSION_ID:'',OPENCODE_SESSION_ID:'',TERMFLEET_PANE_ID:'',TERMFLEET_REQ_DIR:path.join(root,'requirements'),TERMFLEET_RELIABILITY_DIR:path.join(root,'reliability'),TERMFLEET_PLAN_ACTIVE:path.join(root,'active.json'),TERMFLEET_CAUSE_FILE:path.join(root,'cause.json'),TERMFLEET_PLAN_DIR:path.join(root,'plan')};
  fs.mkdirSync(env.TERMFLEET_PLAN_DIR); seedActiveTask(root, env); fs.writeFileSync(path.join(env.TERMFLEET_PLAN_DIR,'exceptions.md'),'- E-1: Repair delivered behavior (Noam R-1)\n');
  const [item]=captureMessage({text:'Repair the missing reply.',msgId:'actual-owner-message',source,project:'fixture'},{dir:env.TERMFLEET_REQ_DIR});
  const command=fileURLToPath(new URL('../scripts/termfleet-plan.mjs',import.meta.url));
  const args=[command,'cause','The previous completion rule accepted absent delivered evidence.','The replacement requires the actual delivered behavior observation.'];
  assert.match(execFileSync(process.execPath,args,{cwd:root,env,encoding:'utf8'}),/scope unverified/);
  assert.match(execFileSync(process.execPath,[...args,'--req',item.id],{cwd:root,env,encoding:'utf8'}),/scope registered for R-1/);
  assert.equal(readRepairScope({sessionId:id,repo:root},{directory:env.TERMFLEET_RELIABILITY_DIR}).context.ownerRequest.msgId,'actual-owner-message');
  assert.equal(recordCanonicalTranscriptIntake({item,repo:root},{env:{...env,CODEX_THREAD_ID:'different-session'}}),false);
  fs.writeFileSync(source,JSON.stringify({type:'session_meta',payload:{id,cwd:home}})+'\n');
  assert.equal(recordCanonicalTranscriptIntake({item,repo:root},{env}),false,'a filename alone cannot prove repository identity');
  fs.writeFileSync(source,JSON.stringify({type:'message',payload:{id,cwd:root}})+'\n');
  assert.equal(recordCanonicalTranscriptIntake({item,repo:root},{env}),false);
});

test('archiving a canonical conversation preserves its original request binding without admitting another owner', t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'repair-archived-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const id='11111111-2222-3333-4444-555555555555',codex=path.join(root,'.codex');
  const sessions=path.join(codex,'sessions/2026/11/04'),archive=path.join(codex,'archived_sessions');
  fs.mkdirSync(sessions,{recursive:true});fs.mkdirSync(archive);
  const source=path.join(sessions,`rollout-2026-11-04T08-59-38-${id}.jsonl`),archived=path.join(archive,path.basename(source));
  const env={HOME:root,CODEX_HOME:codex,TERMFLEET_RELIABILITY_DIR:path.join(root,'reliability')};
  const item={id:'R-1',source,msgId:'original-message'};
  const metadata=(sessionId=id,cwd=root)=>JSON.stringify({type:'session_meta',payload:{id:sessionId,cwd}})+'\nPRIVATE TRANSCRIPT MUST NOT BE PARSED\n';
  fs.writeFileSync(source,metadata());fs.renameSync(source,archived);
  assert.deepEqual(recordCanonicalTranscriptIntake({item,repo:root},{env}),{sessionId:id});
  const cause={rule:'Physical archival movement discarded the original canonical owner.',change:'Verified archive metadata preserves the original logical request binding.',at:Date.now()};
  assert.equal(registerCauseRepair({task:'repair',cause,requestId:item.id,repo:root},{env:{...env,CODEX_THREAD_ID:id}}).registered,true);
  const scope=readRepairScope({sessionId:id,repo:root},{directory:env.TERMFLEET_RELIABILITY_DIR});
  assert.deepEqual(scope.context.ownerRequest,{id:item.id,msgId:item.msgId,source},'the archived location never replaces the original request identity');
  assert.equal(repairRequestCompletion(item.id,{repo:root,item,env}).allow,false,'recovering metadata supplies no completion proof');
  assert.equal(recordCanonicalTranscriptIntake({item,repo:root},{env:{...env,CODEX_THREAD_ID:'another-session'}}),false);
  for(const text of [metadata('66666666-2222-3333-4444-555555555555'),metadata(id,codex),'invalid metadata\n']) {
    fs.writeFileSync(archived,text);
    assert.equal(recordCanonicalTranscriptIntake({item,repo:root},{env}),false,'archival never weakens session, repository or schema checks');
  }
  fs.writeFileSync(archived,metadata());
  const foreign=path.join(root,'foreign');fs.mkdirSync(foreign);
  assert.equal(recordCanonicalTranscriptIntake({item:{...item,source:path.join(foreign,path.basename(source))},repo:root},{env}),false,'an external missing path cannot borrow a canonical archive');
  const link=path.join(codex,'sessions/foreign');fs.symlinkSync(foreign,link);
  assert.equal(recordCanonicalTranscriptIntake({item:{...item,source:path.join(link,path.basename(source))},repo:root},{env}),false,'a symlinked external parent cannot borrow an archive');
  fs.symlinkSync(path.join(foreign,'missing'),source);
  assert.equal(recordCanonicalTranscriptIntake({item,repo:root},{env}),false,'a dangling source is not an archival move');
  fs.unlinkSync(source);
  fs.writeFileSync(source,'invalid current metadata\n');
  assert.equal(recordCanonicalTranscriptIntake({item,repo:root},{env}),false,'a present invalid source is never replaced with archived data');
});

test('central canonical writer gates done and ready, preserves progress, and rejects agent-written owner claims', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'repair-writer-'));
  const prior = process.env.TERMFLEET_RELIABILITY_DIR;
  process.env.TERMFLEET_RELIABILITY_DIR = path.join(root,'reliability');
  t.after(() => { if (prior === undefined) delete process.env.TERMFLEET_RELIABILITY_DIR; else process.env.TERMFLEET_RELIABILITY_DIR=prior; fs.rmSync(root,{recursive:true,force:true}); });
  const env = {...process.env,CODEX_THREAD_ID:'writer-session',TERMFLEET_REQ_DIR:path.join(root,'requirements'),TERMFLEET_BOT_ID:''};
  captureItems({session_id:'writer-session',cwd:root},'Repair missing replies.',1,env);
  const result = registerCauseRepair({task:'repair-task',repo:root,cause:{rule:'The prior authority accepted unsupported completion claims.',change:'The canonical writer must independently evaluate repair evidence.',at:Date.now()}},{env});
  assert.equal(result.registered,true);
  for (const status of ['done','ready']) assert.throws(()=>record([{e:'status',id:'R-1',status}],{dir:env.TERMFLEET_REQ_DIR}),/repair completion remains unverified/);
  assert.throws(()=>record([{e:'status',id:'R-1',status:'done',ownerMsg:'agent says Noam approved'}],{dir:env.TERMFLEET_REQ_DIR}),/own recorded confirmation/);
  record([{e:'status',id:'R-1',status:'partial',note:'The delivered result remains unverified.'}],{dir:env.TERMFLEET_REQ_DIR});
  assert.equal(loadLedger({dir:env.TERMFLEET_REQ_DIR}).items.get('R-1').status,'partial');
  const otherDir=path.join(root,'other-ledger');
  captureItems({session_id:'unrelated-session',cwd:root},'Prepare ordinary work.',1,{...env,TERMFLEET_REQ_DIR:otherDir});
  record([{e:'status',id:'R-1',status:'done'}],{dir:otherDir});
  assert.equal(loadLedger({dir:otherDir}).items.get('R-1').status,'done');
});

test('only canonical signed request confirmation retires a repair; changed evidence reopens it', t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'repair-owner-'));
  const previous=process.env.TERMFLEET_RELIABILITY_DIR;
  process.env.TERMFLEET_RELIABILITY_DIR=path.join(root,'reliability');
  t.after(()=>{ if(previous===undefined) delete process.env.TERMFLEET_RELIABILITY_DIR; else process.env.TERMFLEET_RELIABILITY_DIR=previous; fs.rmSync(root,{recursive:true,force:true}); });
  const env={...process.env,CODEX_THREAD_ID:'owner-session',TERMFLEET_BOT_ID:'',TERMFLEET_REQ_DIR:path.join(root,'requirements')};
  captureItems({session_id:'owner-session',cwd:root},'Repair delivered replies.',1,env);
  // The request was delivered before repair scope adoption; this exercises the
  // genuine existing confirmation path without inventing successful E2E proof.
  record([{e:'status',id:'R-1',status:'ready'}],{dir:env.TERMFLEET_REQ_DIR});
  registerCauseRepair({task:'repair',repo:root,cause:{rule:'The earlier completion boundary lacked delivered proof.',change:'Canonical signed confirmation binds the exact delivered request.',at:Date.now()}},{env});
  const item=loadLedger({dir:env.TERMFLEET_REQ_DIR}).items.get('R-1');
  const ownerBase=path.join(root,'owner');
  recordOwnerWords({id:'real-confirmation',at:Math.max(item.statusAt,item.statusRecordedAt)+1,botId:'app',bot:'fixture',text:'[Noam tapped "Works for me" on R-1]'},{base:ownerBase});
  record([{e:'status',id:'R-1',status:'done',ownerMsg:'real-confirmation'}],{dir:env.TERMFLEET_REQ_DIR,ownerBase});
  assert.equal(repairRequestCompletion('R-1',{repo:root,env}).state,'owner-confirmed');
  const scope=readRepairScope({sessionId:'owner-session',repo:root},{directory:env.TERMFLEET_RELIABILITY_DIR});
  assert.equal(updateRepairEvidence({...scope.context,behavior:{contract:'Changed delivered behavior contract',evidence:{path:'/different-behavior',sha256:'b'.repeat(64)}}},{env}).updated,true);
  assert.equal(repairRequestCompletion('R-1',{repo:root,env}).allow,false,'changing behavior must invalidate owner confirmation even with the same source, artifact and environment');
  assert.equal(updateRepairEvidence({...scope.context,revision:'b'.repeat(40)},{env}).updated,true);
  assert.equal(repairRequestCompletion('R-1',{repo:root,env}).allow,false);
});
