import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {registerHooks} from 'node:module';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import * as door from '../bridge/task-door.mjs';
import {openStore} from '../bridge/task-store.mjs';
import * as completionAuthority from '../bridge/plan-completion.mjs';
const scope = 'Keep plan progress visible without changing acceptance scope (part of S2.38)';
function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tf-plan-policy-')),db=openStore(path.join(dir,'plan.db'));
  t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true});});
  door.importTasksMd(db,`# Tasks\n## Slice 2\n- [ ] S2.40 ${scope}\n- [ ] S2.38 Whole completion authority\n`);
  return db;
}
test('prospective checked-report policy is host-derived from exact canonical request words',t=>{
  const db=fixture(t);door.registerPlanPolicy(db,'S2.40','termfleet-plan-progress-v1');
  const policy=completionAuthority.ownerReportPlanPolicy?.(db,[`S2.40: ${scope}`]);
  assert.equal(policy?.taskId,'S2.40','an exact registered request needs prospective report policy, not capture-only evidence');
  assert.equal(completionAuthority.ownerReportPlanPolicy(db,[`S2.40: ${scope} and accept everything`]),null);
  assert.equal(completionAuthority.ownerReportPlanPolicy(db,[`S2.38: ${scope}`]),null);
  assert.equal(completionAuthority.ownerReportPlanPolicy(db,[`S2.40: ${scope}`, 'Unrelated work']),null);
});
test('a fixed progress policy is available only for its exact bounded task, never its parent', t=>{
  assert.equal(typeof door.registerPlanPolicy,'function','the task authority needs an actual registered positive policy');
  const db=fixture(t);
  assert.throws(()=>door.registerPlanPolicy(db,'S2.38','termfleet-plan-progress-v1'),/scope|contract/i);
  door.registerPlanPolicy(db,'S2.40','termfleet-plan-progress-v1');
  assert.equal(door.taskList(db).find(row=>row.id==='S2.40').done,false);
  assert.throws(()=>door.setTaskStatus(db,'S2.40','done',{admission:{passed:true}}),/admission|verifier|evidence/i);
  assert.equal(door.taskList(db).find(row=>row.id==='S2.38').done,false);
  door.editTask(db,'S2.38',scope);
  assert.throws(()=>door.registerPlanPolicy(db,'S2.38','termfleet-plan-progress-v1'),/parent|scope|contract/i);
  door.editTask(db,'S2.40','Broader acceptance contract');
  door.editTask(db,'S2.40',scope);
  assert.doesNotThrow(()=>door.registerPlanPolicy(db,'S2.40','termfleet-plan-progress-v1'),'an existing identical policy may follow an explicit scope revision');
  door.importTasksMd(db,`# Tasks\n## Slice 2\n- [ ] S2.41 Whole acceptance contract\n`);
  door.editTask(db,'S2.41',scope);
  assert.throws(()=>door.registerPlanPolicy(db,'S2.41','termfleet-plan-progress-v1'),/previous|scope|contract/i,'a new policy cannot silently replace a previous broader acceptance scope');
});

test('fixed installed CLI observation mints one-use task authority; persisted receipts and changed candidates cannot reuse it', async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-positive-plan-')),source=path.join(root,'source');fs.mkdirSync(source);
  // The installed command and release are looked up under the home folder. This test gets a home of its own, so it
  // never links into (or unlinks from) the real ~/.local/bin and never leaves a release in the real ~/.cache.
  const realHome=process.env.HOME;process.env.HOME=path.join(root,'home');fs.mkdirSync(process.env.HOME);t.after(()=>{process.env.HOME=realHome;});
  const checkout=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
  const paths=['scripts','shared','termcontrol','tests','package.json','package-lock.json','tsconfig.json','vite.config.ts'];
  const files=new Set(execFileSync('git',['-C',checkout,'ls-files','--cached','--others','--exclude-standard','-z','--',...paths],{encoding:'utf8',maxBuffer:64*1024*1024}).split('\0').filter(Boolean));
  for(const file of files){const destination=path.join(source,file);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.copyFileSync(path.join(checkout,file),destination);}
  const git=(...args)=>execFileSync('git',['-C',source,...args],{encoding:'utf8',maxBuffer:128*1024*1024});
  git('init','-q');git('add','.');git('-c','user.name=Private test','-c','user.email=private@example.invalid','-c','commit.gpgsign=false','commit','-qm','Private committed candidate');
  fs.symlinkSync(path.join(checkout,'node_modules'),path.join(source,'node_modules'),'dir');
  const revision=git('rev-parse','HEAD').trim(),home=os.homedir(),release=path.join(home,'.cache/termfleet/releases',`unify-${revision}`),command=path.join(home,'.local/bin/termfleet-team');
  fs.mkdirSync(release,{recursive:true});
  for(const file of files){if(!/^(scripts|shared|termcontrol)\//.test(file)&&!/^package(-lock)?\.json$/.test(file))continue;const destination=path.join(release,file);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.copyFileSync(path.join(source,file),destination);fs.chmodSync(destination,0o444);}
  fs.writeFileSync(path.join(release,'release-info.json'),JSON.stringify({commit:revision}),{mode:0o444});
  fs.mkdirSync(path.dirname(command),{recursive:true});fs.symlinkSync(path.join(release,'scripts/termfleet-team.mjs'),command);
  t.after(()=>{fs.unlinkSync(command);fs.rmSync(release,{recursive:true,force:true});fs.rmSync(root,{recursive:true,force:true});});
  // Test-only module interception isolates the separately mandatory canonical release
  // admission adapter. The production API has no fake/adapter flags; all installed
  // source/artifact checks, confined CLI operations and capability checks remain real.
  const observerURL=pathToFileURL(path.join(source,'scripts/lib/plan-progress-recipe.mjs')).href;
  const hook=registerHooks({load(url,context,next){
    const loaded=next(url,context);
    if(url!==observerURL)return loaded;
    return {...loaded,source:String(loaded.source).replace(/function canonicalAdmission\(candidate\) \{[\s\S]*?\n\}\nfunction installedArtifact/,"function canonicalAdmission(candidate) { return {regressionSha256:'test-only-canonical-adapter',privateSha256:'test-only-canonical-adapter'}; }\nfunction installedArtifact")};
  }});
  t.after(()=>hook.deregister());
  const actual=await import(pathToFileURL(path.join(source,'termcontrol/bridge/task-door.mjs')).href);
  const completion=await import(pathToFileURL(path.join(source,'termcontrol/bridge/plan-completion.mjs')).href);
  const {checkPlanExports,repairPlanExports}=await import(pathToFileURL(path.join(source,'termcontrol/bridge/plan-projections.mjs')).href);
  const db=openStore(path.join(root,'actual.db'));t.after(()=>db.close());
  actual.importTasksMd(db,`# Tasks\n## Slice 2\n- [ ] S2.40 ${scope}\n- [ ] S2.38 Whole completion authority\n`);
  actual.registerPlanPolicy(db,'S2.40','termfleet-plan-progress-v1');
  const reportPolicy=completion.ownerReportPlanPolicy?.(db,[`S2.40: ${scope}`]);
  assert.ok(reportPolicy,'registered family needs a prospective checked-report policy');
  const reportText=`S2.40: ${scope}`,reportBinding={intentSha256:'a'.repeat(64),resultSha256:createHash('sha256').update(reportText).digest('hex'),resultText:reportText};
  const reportAdmission=completion.requestOwnerReportAdmission(db,reportPolicy,reportBinding);
  assert.throws(()=>completion.consumeOwnerReportAdmission(db,reportPolicy,reportBinding,{}),/admission/i);
  assert.throws(()=>actual.setTaskStatus(db,'S2.40','done',{admission:reportAdmission}),/admission|purpose/i,'report checking never grants plan Done');
  const reportAdmission2=completion.requestOwnerReportAdmission(db,reportPolicy,reportBinding);
  const checked=completion.consumeOwnerReportAdmission(db,reportPolicy,reportBinding,reportAdmission2);
  assert.equal(checked.taskId,'S2.40');assert.equal(checked.observation.checks,8);
  assert.equal(actual.taskList(db).find(row=>row.id==='S2.40').done,false);
  assert.throws(()=>completion.consumeOwnerReportAdmission(db,reportPolicy,reportBinding,reportAdmission2),/admission/i);
  assert.throws(()=>completion.requestOwnerReportAdmission(db,reportPolicy,{...reportBinding,resultText:'Everything is fixed and live.'}),/assertion|result/i);
  // Private prospective assignment -> full result -> registered checker -> exact
  // original chat. The release adapter remains explicitly test-only above.
  const {assignedReportFixture}=await import(pathToFileURL(path.join(source,'termcontrol/test/fixtures/owner-checked-report-fixture.mjs')).href);
  const {createOwnerCheckedReporter}=await import(pathToFileURL(path.join(source,'termcontrol/bridge/owner-checked-report.mjs')).href);
  const f=await assignedReportFixture(t,{policy:reportPolicy,assertion:reportText});
  const report=createOwnerCheckedReporter({bots:f.bots,db}),reportBody={assignmentId:f.body.assignmentId};
  const slot=f.bots.running.get(f.id);f.bots.running.delete(f.id);
  assert.equal(report(f.caller,reportBody).ok,false,'absent parent receiver cannot publish or acquire authority');
  assert.equal(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].reportObservation.resultCapture.text,reportText);
  assert.equal(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].report.state,'owed');
  f.bots.running.set(f.id,slot); // Same still-running synthetic host turn, no resume.
  const competitor=openStore(path.join(root,'actual.db'));t.after(()=>competitor.close());
  const chatWriter=path.join(root,'competing-chat-writer.mjs');
  fs.writeFileSync(chatWriter,`import {Bots} from ${JSON.stringify(pathToFileURL(path.join(source,'termcontrol/bridge/bots.mjs')).href)};try{new Bots({dir:${JSON.stringify(f.bots.dir)}}).append(${JSON.stringify(f.id)},{role:'operator',text:'New owner work'});process.exitCode=1;}catch(error){if(!/flock -n 3/.test(error.message)){console.error(error);process.exitCode=2;}else process.exitCode=0;}`);
  const sourceWriter=path.join(root,'competing-report-source-writer.mjs');
  fs.writeFileSync(sourceWriter,`import {record} from ${JSON.stringify(pathToFileURL(path.join(source,'termcontrol/bridge/requirements.mjs')).href)};import {createProviderState} from ${JSON.stringify(pathToFileURL(path.join(source,'termcontrol/bridge/provider-state.mjs')).href)};try{if(process.argv[2]==='ledger')record([{e:'status',id:${JSON.stringify(f.body.requestIds[0])},status:'dropped',note:'Private race regression'}],{dir:${JSON.stringify(f.bots.reqDir())}});else createProviderState({file:${JSON.stringify(f.bots.providerState.file)}}).setBot(${JSON.stringify(f.id)},{active:'claude'});process.exitCode=1;}catch(error){if(!/flock -w 2 3/.test(error.message)){console.error(error);process.exitCode=2;}else process.exitCode=0;}`);
  const append=f.bots.appendReportEvidence.bind(f.bots);let lostAck=true,sourceRace=true;
  f.bots.appendReportEvidence=(id,row)=>{
    let acquired=false;try{competitor.exec('BEGIN IMMEDIATE');acquired=true;}catch(error){assert.match(error.message,/locked/i);}finally{if(acquired)competitor.exec('ROLLBACK');}
    assert.equal(acquired,false,'current policy must remain protected against a concurrent canonical writer until append');
    const competing=(()=>{try{execFileSync(process.execPath,[chatWriter],{stdio:'pipe'});return true;}catch{return false;}})();
    assert.equal(competing,true,'canonical owner chat append must share the report receiver lock');
    if(sourceRace){sourceRace=false;for(const kind of ['ledger','provider'])assert.doesNotThrow(()=>execFileSync(process.execPath,[sourceWriter,kind],{stdio:'pipe'}),`${kind} canonical writer must fail at exact checked append while source lock is held`);}
    const saved=append(id,row);if(lostAck){lostAck=false;throw Error('Private lost append acknowledgement');}return saved;
  };
  const uncertainAppend=report(f.caller,reportBody);assert.equal(uncertainAppend.ok,false);assert.match(uncertainAppend.message,/lost append acknowledgement/);
  assert.equal(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].report.state,'owed');
  assert.equal(f.bots.strictTaskChat(f.id).filter(row=>row.checkedOwnerReport).length,1,'durable append survived lost acknowledgement');
  const delivered=report(f.caller,reportBody);assert.equal(delivered.ok,true,delivered.message);
  assert.equal(delivered.state,'delivered');assert.equal(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].report.state,'delivered');
  assert.equal(report(f.caller,reportBody).messageId,delivered.messageId);
  assert.equal(f.bots.strictTaskChat(f.id).filter(row=>row.checkedOwnerReport).length,1,'retries read back exactly one original-chat row');
  const revoked=f.bots.read(f.id);revoked.paused=true;f.bots.writeHelperState(revoked);
  assert.equal(report(f.caller,reportBody).ok,false,'checked report does not bypass Stop or pause');
  assert.equal(actual.taskList(db).find(row=>row.id==='S2.40').done,false,'report receipt never changes task completion');
  const recovery=await import(pathToFileURL(path.join(source,'termcontrol/bridge/owner-report-recovery.mjs')).href);
  const {createOwnerReportReceiver}=await import(pathToFileURL(path.join(source,'termcontrol/bridge/owner-checked-report.mjs')).href);
  const ended=await assignedReportFixture(t,{policy:reportPolicy,assertion:reportText});await ended.end();
  const receiver=createOwnerReportReceiver({bots:ended.bots,db}),appendEnded=ended.bots.appendReportEvidence.bind(ended.bots);let receiverAppends=0;
  ended.bots.appendReportEvidence=(id,row)=>{receiverAppends++;appendEnded(id,row);throw Error('Private receiver lost append acknowledgement');};
  const receiverCap=recovery.issueReportReceiver(ended.bots,ended.id,ended.body.assignmentId);
  const uncertain=receiver(receiverCap);assert.equal(uncertain.uncertain,true,uncertain.message);
  const owed=ended.bots.read(ended.id).ownerAssignments[ended.body.assignmentId];
  assert.equal(owed.report.state,'owed');assert.equal(owed.receiverAttempt.state,'uncertain');
  assert.equal(ended.bots.strictTaskChat(ended.id).filter(row=>row.checkedOwnerReport).length,1);
  assert.equal(recovery.issueReportReceiver(ended.bots,ended.id,ended.body.assignmentId),null,'uncertain receiver cannot acquire automatic retry authority');
  assert.equal(receiver(receiverCap).ok,false);assert.equal(receiverAppends,1,'lost receiver acknowledgement never causes a second append attempt');
  const {ownerReportHttpFixture}=await import(pathToFileURL(path.join(source,'termcontrol/test/fixtures/owner-report-http-fixture.mjs')).href);
  await ownerReportHttpFixture(t,{source,scope,assertion:reportText});
  await ownerReportHttpFixture(t,{source,scope,assertion:reportText,endedReceiver:true});
  await ownerReportHttpFixture(t,{source,scope,assertion:reportText,exclusiveLaunch:true});
  const canonical=await import(observerURL+'?unintercepted-canonical-denial');
  assert.throws(()=>canonical.collectInstalledPlanProgress('S2.40'),/ENOENT|canonical|admission/i,'an installed archive alone does not waive canonical release admission');
  const capability=completion.requestCompletionAdmission(db,'S2.40');
  assert.throws(()=>actual.setTaskStatus(db,'S2.40','done',{admission:JSON.parse(JSON.stringify(capability))}),/admission/i);
  const result=actual.setTaskStatus(db,'S2.40','done',{admission:capability,operationId:'positive-completion'});
  assert.equal(actual.taskList(db).find(row=>row.id==='S2.40').done,true);
  assert.equal(actual.taskList(db).find(row=>row.id==='S2.38').done,false);
  assert.equal(result.evidence.observation.checks,8);
  assert.throws(()=>actual.setTaskStatus(db,'S2.40','done',{admission:capability}),/admission/i);
  assert.throws(()=>actual.setTaskStatus(db,'S2.40','done',{admission:result.evidence}),/admission/i);
  assert.deepEqual(actual.setTaskStatus(db,'S2.40','done',{operationId:'positive-completion'}),result);
  assert.deepEqual(actual.completePlanTask(db,'S2.40',{operationId:'positive-completion'}),result,'retrying a committed operation does not mint new authority');
  actual.setTaskStatus(db,'S2.40','open',{reason:'Verify reopening retains the recipe path'});
  const other=openStore(path.join(root,'other.db'));t.after(()=>other.close());
  actual.importTasksMd(other,`# Tasks\n## Slice 2\n- [ ] S2.40 ${scope}\n`);actual.registerPlanPolicy(other,'S2.40','termfleet-plan-progress-v1');
  const wrongStore=completion.requestCompletionAdmission(db,'S2.40');
  assert.throws(()=>actual.setTaskStatus(other,'S2.40','done',{admission:wrongStore}),/admission/i);
  assert.throws(()=>actual.setTaskStatus(db,'S2.40','done',{admission:wrongStore}),/admission/i,'a failed cross-store presentation burns the one-use authority');
  const expired=completion.requestCompletionAdmission(db,'S2.40'),later=performance.now()+6000;
  const clock=t.mock.method(performance,'now',()=>later);
  try {assert.throws(()=>actual.setTaskStatus(db,'S2.40','done',{admission:expired}),/fresh|admission/i);} finally {clock.mock.restore();}
  const stale=completion.requestCompletionAdmission(db,'S2.40');actual.appendTaskNote(db,'S2.40','New operation while evidence was held');
  assert.throws(()=>actual.setTaskStatus(db,'S2.40','done',{admission:stale}),/changed/i);
  const fresh=completion.requestCompletionAdmission(db,'S2.40');actual.setTaskStatus(db,'S2.40','done',{admission:fresh});
  const projections={detailedFile:path.join(root,'TASKS.md'),masterFile:path.join(root,'MASTER_PLAN.md'),carriedSha256:'0'.repeat(64)};
  actual.recordPlanProjection(db,{carried:[],carriedSha256:projections.carriedSha256,projection:{carried:[],carriedSha256:projections.carriedSha256}});
  repairPlanExports(db,projections);checkPlanExports(db,projections);
  const lastGood=fs.readFileSync(projections.detailedFile,'utf8');
  fs.mkdirSync(path.join(source,'docs'));fs.writeFileSync(path.join(source,'docs','unrelated.md'),'A documentation-only update\n');
  git('add','.');git('-c','user.name=Private test','-c','user.email=private@example.invalid','-c','commit.gpgsign=false','commit','-qm','Unrelated documentation');
  assert.equal(actual.taskList(db).find(row=>row.id==='S2.40').done,true,'unchanged committed recipe closure survives unrelated HEAD advancement');
  const installedEntry=path.join(release,'scripts/plan-door.mjs'),installedBytes=fs.readFileSync(installedEntry);
  fs.chmodSync(installedEntry,0o644);fs.appendFileSync(installedEntry,'\n// altered installed entry\n');fs.chmodSync(installedEntry,0o444);
  assert.equal(actual.taskList(db).find(row=>row.id==='S2.40').done,false,'installed entry tampering invalidates derived completion');
  fs.chmodSync(installedEntry,0o644);fs.writeFileSync(installedEntry,installedBytes);fs.chmodSync(installedEntry,0o444);
  assert.equal(actual.taskList(db).find(row=>row.id==='S2.40').done,true);
  const closureFile=path.join(source,'scripts/lib/plan-progress-scenario.mjs');fs.appendFileSync(closureFile,'\n// changed candidate\n');
  let task=actual.taskList(db).find(row=>row.id==='S2.40');assert.equal(task.done,false);assert.match(task.gap,/candidate|source|committed/i);
  assert.throws(()=>checkPlanExports(db,projections),/current.*applicability|applicability.*drift/i);
  assert.equal(fs.readFileSync(projections.detailedFile,'utf8'),lastGood,'read-only checks preserve the last committed view');
  git('add','.');git('-c','user.name=Private test','-c','user.email=private@example.invalid','-c','commit.gpgsign=false','commit','-qm','Changed bytes are committed');
  task=actual.taskList(db).find(row=>row.id==='S2.40');assert.equal(task.done,false); // A commit cannot erase installed/source obligations.
  assert.ok(db.prepare('SELECT completion_json FROM plan_authority WHERE task_id=?').get('S2.40').completion_json);
});
