import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import * as exclusive from '../bridge/owner-exclusive-launch.mjs';
const {readOwnerLaunchSource,exclusiveLaunchListenerReady,createExclusiveOwnerLauncher,validExclusiveLaunchIntent}=exclusive;
import {Bots} from '../bridge/bots.mjs';
import {buildOwnerLaunchSourceProfile} from '../bridge/owner-launch-profile.mjs';
import {issueBotCaller,resolveBotCaller} from '../../scripts/lib/bot-caller.mjs';
import {ownerReportProjection,retainOwnerReportDebt} from '../bridge/owner-report-intent.mjs';
import {observeProviderPresence} from '../bridge/inventory.mjs';
import {createHelperCompletionObserver} from '../bridge/helper-completion-observer.mjs';
import {PLAN_PROGRESS_RECIPE,PLAN_PROGRESS_SCOPE} from '../../scripts/lib/plan-progress-recipe.mjs';
import {validReportOnlyGrant} from '../bridge/owner-report-recovery.mjs';
import {createManualHelperReturnObserver} from '../bridge/helper-manual-return.mjs';
import {checkStalledBots,STALL_AFTER_MS} from '../bridge/stall-wake.mjs';
import {checkBotEvents} from '../bridge/bot-events.mjs';
import {observeCodexCompletion} from '../bridge/helper-completions.mjs';

const source=fileURLToPath(new URL('../bridge/owner-exclusive-launch.mjs',import.meta.url));
const fixture=t=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-owner-exclusive-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return root;};
test('a FIFO source is refused promptly before any blocking read',t=>{
 const root=fixture(t),fifo=path.join(root,'source');assert.equal(spawnSync('mkfifo',[fifo]).status,0);
 const child=spawnSync(process.execPath,['--input-type=module','-e',`import {readOwnerLaunchSource} from ${JSON.stringify(source)};try{readOwnerLaunchSource(${JSON.stringify(fifo)});process.exit(2);}catch{process.exit(0);}`],{encoding:'utf8',timeout:1500});
 assert.equal(child.error,undefined,'a replaced FIFO must never block the host');assert.equal(child.status,0,child.stderr);
});
test('visible launch capability requires fresh exact owned regular files and a canonical directory',t=>{
 const root=fixture(t),workspace=path.join(root,'workspace.json'),dir=path.join(root,'child-requests');fs.mkdirSync(dir,{mode:0o700});
 const now=Date.now(),listener=path.join(dir,'.listener'),cap=path.join(dir,'.project-launch');
 const save=()=>{fs.writeFileSync(listener,String(now),{mode:0o600});fs.writeFileSync(cap,JSON.stringify({version:2,updatedAt:now,ownerExclusiveLaunchVersion:1}),{mode:0o600});};save();
 assert.equal(exclusiveLaunchListenerReady(workspace,now),true,JSON.stringify({dir,real:fs.realpathSync(dir),mode:fs.statSync(dir).mode&0o777,uid:fs.statSync(dir).uid,self:process.getuid(),listener:fs.statSync(listener).mode&0o777,cap:fs.statSync(cap).mode&0o777}));
 for(const value of [{version:2,updatedAt:now},{version:2,updatedAt:now+1,ownerExclusiveLaunchVersion:1},{version:2,updatedAt:now-10001,ownerExclusiveLaunchVersion:1}]){fs.writeFileSync(cap,JSON.stringify(value));assert.equal(exclusiveLaunchListenerReady(workspace,now),false);}save();
 fs.chmodSync(cap,0o666);assert.equal(exclusiveLaunchListenerReady(workspace,now),false);fs.chmodSync(cap,0o600);
 fs.linkSync(cap,path.join(root,'second-link'));assert.equal(exclusiveLaunchListenerReady(workspace,now),false);fs.unlinkSync(path.join(root,'second-link'));
 fs.renameSync(dir,dir+'-real');fs.symlinkSync(dir+'-real',dir);assert.equal(exclusiveLaunchListenerReady(workspace,now),false);
 assert.throws(()=>readOwnerLaunchSource(dir));
});

async function launchFixture(t,change=()=>{},reportPolicyFor=()=>null){
 const root=fixture(t),authority={base:path.join(root,'callers')},workspacePath=path.join(root,'workspace.json'),requestDir=path.join(root,'child-requests');
 fs.mkdirSync(requestDir,{mode:0o700});fs.writeFileSync(workspacePath,JSON.stringify({groups:[{id:'private-project',name:'Private project',projectRoot:root}],tabs:[]}),{mode:0o600});
 let result,duplicate,caller,body,reportIntent;
 const bots=new Bots({dir:path.join(root,'bots'),fill:()=>null,providerGate:()=>{},callerIssuer:input=>issueBotCaller(input,authority),run:async(runner,_text,{onEvent})=>{
  onEvent({session:randomUUID()});if(result!==undefined)return {text:'No further work was requested.'};
  assert.match(_text,/termfleet-team start --provider codex --project-id <saved-project-id>/);assert.match(_text,/reserved visible card is not task receipt/);
  caller=resolveBotCaller({TERMFLEET_BOT_CALLER_TOKEN:runner.callerToken},authority);body={assignmentId:bots.read(caller.id).ownerTaskReturn.claimId,projectId:'private-project'};
  const now=Date.now();fs.writeFileSync(path.join(requestDir,'.listener'),String(now),{mode:0o600});fs.writeFileSync(path.join(requestDir,'.project-launch'),JSON.stringify({version:2,updatedAt:now,ownerExclusiveLaunchVersion:1}),{mode:0o600});
  const launch=createExclusiveOwnerLauncher({bots,workspacePath,callerOptions:authority,reportPolicyFor,listenerReady:()=>exclusiveLaunchListenerReady(workspacePath),requestSnapshot:async request=>{
   assert.deepEqual(request,{type:'exclusiveOwnerSnapshot',version:1,callerReceiptRef:caller.callerReceiptRef});return {ok:true,value:{type:'exclusiveOwnerSnapshot',snapshot:{version:1,authorityId:randomUUID(),profile:buildOwnerLaunchSourceProfile({bots,workspacePath,callerOptions:authority}),capture:{ownerId:caller.id,generationId:caller.generationId,issuingTurnId:caller.issuingTurnId,callerReceiptRef:caller.callerReceiptRef,provider:'codex',sessionId:caller.sessionId,capturedAtMs:Date.now()}}}};
  }});
  change({bots,caller,body,root,requestDir});result=await launch(caller,body);reportIntent=bots.read(caller.id)?.ownerAssignments?.[body.assignmentId]?.reportIntent;duplicate=await launch(caller,body);
  return {text:'The launch request is saved; receipt is unverified.'};
 }});
 bots.ownerWordsBase=path.join(root,'owner');bots.requirementsDir=path.join(root,'requests');bots.preflight=()=>({ok:true});bots.terminalDigest=()=>'';bots.liveNow=()=>null;bots.returnIfReset=()=>{};bots.freshStartIfFull=()=>{};
 const {bot}=bots.create({name:'Private exclusive parent',cwd:root,provider:'codex',fallback:null});
 // The same cases for a bot whose chat is on the record (moved-bot-exclusive-launch.test.mjs).
 if(process.env.TC_TEST_CHAT_ON_RECORD==='1'){const{moveToRecord,RecordKeeper}=await import('../bridge/chat-record.mjs');await moveToRecord(bots.folder(bot.id),{approved:true});const keeper=bots.recordKeeper=new RecordKeeper({retryMs:100});t.after(()=>keeper.close());}
 bots.send(bot.id,'Check the isolated helper and report the verified result here.',{owner:true,sendId:'original'});
 for(let n=0;n<400&&bots.running.has(bot.id);n++)await new Promise(r=>setTimeout(r,5));
 assert.equal(bots.running.has(bot.id),false);return {root,bots,id:bot.id,body,result,duplicate,reportIntent,requestDir};
}
test('initial helper request publishes the canonical consumed suffix only after immutable owed ownership',async t=>{
 const f=await launchFixture(t);assert.equal(f.result?.ok,true,JSON.stringify(f.result));assert.equal(f.result.received,false);assert.equal(validExclusiveLaunchIntent(f.reportIntent),true);
 assert.equal(f.reportIntent.core.assignment.accepted,undefined);assert.equal(f.reportIntent.core.assignment.sessionId,undefined);assert.equal(f.reportIntent.core.assignment.checkpoint,undefined);
 const files=fs.readdirSync(f.requestDir).filter(file=>file.endsWith('.request.json'));assert.deepEqual(files,[f.result.requestId+'.request.json'],'native child_requests_take only consumes the canonical request suffix');
 const request=JSON.parse(fs.readFileSync(path.join(f.requestDir,files[0]))),saved=f.bots.read(f.id).ownerAssignments[f.body.assignmentId];
 assert.equal(request.version,5);assert.equal(request.coreSha256,f.reportIntent.coreSha256);assert.equal(request.paneId,f.result.paneId);assert.equal(saved.dispatch.attemptId,request.requestId);assert.equal(saved.report.state,'owed');assert.equal(saved.launchObservation,undefined);
 assert.equal(f.duplicate.ok,false);assert.equal(fs.readdirSync(f.requestDir).filter(file=>file.endsWith('.request.json')).length,1);assert.equal(f.bots.messages(f.id).some(row=>row.checkedOwnerReport),false);
});
test('a native argv receipt is read only from its fixed exact result and remains distinct from task receipt',async t=>{
 const f=await launchFixture(t),intent=f.reportIntent,e=JSON.parse(intent.core.launchEnvelopeJson);
 const receipt={version:1,authorityId:e.authorityId,requestId:e.requestId,assignmentId:e.claimId,coreSha256:intent.coreSha256,tabId:e.tabId,paneId:e.paneId,projectId:e.projectId,cwd:e.checkout,runtimeRunId:randomUUID(),managedAgent:{version:1,provider:'codex',task:e.task},argvSubmitted:true,received:false};
 const file=path.join(f.requestDir,e.requestId+'.result.json');
 fs.writeFileSync(file,JSON.stringify({requestId:e.requestId,completedAt:Date.now(),ok:true,launched:true,received:false,childPaneId:e.paneId,launchReceipt:receipt}),{mode:0o600});
 assert.equal(typeof exclusive.readExclusiveLaunchResult,'function','the fixed native result must be consumed by the host');
 assert.deepEqual(exclusive.readExclusiveLaunchResult(intent,path.join(f.root,'workspace.json')),receipt);
 fs.writeFileSync(file,JSON.stringify({requestId:e.requestId,completedAt:Date.now(),ok:true,launched:true,received:true,childPaneId:e.paneId,launchReceipt:receipt}));
 assert.equal(exclusive.readExclusiveLaunchResult(intent,path.join(f.root,'workspace.json')),null);
 fs.writeFileSync(file,JSON.stringify({requestId:e.requestId,completedAt:Date.now(),ok:true,launched:true,received:false,childPaneId:e.paneId,launchReceipt:{...receipt,coreSha256:'0'.repeat(64)}}));
 assert.equal(exclusive.readExclusiveLaunchResult(intent,path.join(f.root,'workspace.json')),null);
});
test('v2 projection requires append-only exact native and first-input observations without replacing the core',async t=>{
 const f=await launchFixture(t),intent=f.reportIntent,e=JSON.parse(intent.core.launchEnvelopeJson),runtimeRunId=randomUUID();
 const nativeReceipt={version:1,authorityId:e.authorityId,requestId:e.requestId,assignmentId:e.claimId,coreSha256:intent.coreSha256,tabId:e.tabId,paneId:e.paneId,projectId:e.projectId,cwd:e.checkout,runtimeRunId,managedAgent:{version:1,provider:'codex',task:e.task},argvSubmitted:true,received:false};
 const record={...f.bots.read(f.id).ownerAssignments[f.body.assignmentId],launchObservation:{version:1,nativeReceipt,sessionBinding:null}};
 assert.equal(ownerReportProjection(record),null,'argv submission alone is not task receipt');
 record.launchObservation.sessionBinding={version:1,runtimeRunId,provider:'codex',sessionId:randomUUID(),sourcePath:'/private/rollout-session.jsonl',providerLifetime:{rootPid:100,rootStartTime:'1000',pid:101,startTime:'1001'},checkpoint:{source:'1:2',cursor:180,activeTurn:null,activeStartedAt:null},firstInput:{version:1,source:'1:2',headerCursor:180,headerSha256:'a'.repeat(64),cliVersion:'0.164.0',historyMode:'legacy',turnId:'first-turn',inputOffset:300,inputSha256:intent.core.assignment.framedSha256,startedAt:new Date().toISOString()}};
 const projected=ownerReportProjection(record);assert.equal(projected?.assignment.accepted,true);assert.equal(projected.assignment.kind,'owner-follow-delivery-v1');assert.equal(projected.assignment.sessionId,record.launchObservation.sessionBinding.sessionId);
 assert.equal(record.reportIntent.coreSha256,intent.coreSha256);assert.equal(record.reportIntent.core.assignment.sessionId,undefined);
 const key=f.body.assignmentId,saved={[key]:record},stale={[key]:{...record,launchObservation:undefined}};
 assert.deepEqual(retainOwnerReportDebt(stale,saved)[key].launchObservation,record.launchObservation,'ordinary stale writes cannot erase observed launch identity');
 for(const mutate of [o=>{o.nativeReceipt.runtimeRunId=randomUUID();},o=>{o.sessionBinding.firstInput.historyMode=null;},o=>{o.sessionBinding.firstInput.inputSha256='b'.repeat(64);},o=>{o.sessionBinding.checkpoint.cursor=0;}]){const corrupt=structuredClone(record);mutate(corrupt.launchObservation);assert.equal(ownerReportProjection(corrupt),null);}
});
for(const variant of ['ordinary','large paginated header','exhausted fleet scan'])test(`actual open source first pair binds a new launch: ${variant}`,async t=>{
 const policy={version:1,recipe:PLAN_PROGRESS_RECIPE,taskId:'S2.40',scopeRevision:1,scopeSha256:'a'.repeat(64),policyRevision:1,policyDigest:'b'.repeat(64),assertion:`S2.40: ${PLAN_PROGRESS_SCOPE}`};
 const f=await launchFixture(t,()=>{},()=>policy),intent=f.reportIntent,e=JSON.parse(intent.core.launchEnvelopeJson),runtimeRunId=randomUUID(),sessionId=randomUUID(),procRoot=path.join(f.root,'proc');
 assert.equal(validReportOnlyGrant(intent),true);
 const record=structuredClone(f.bots.read(f.id).ownerAssignments[f.body.assignmentId]);
 const nativeReceipt={version:1,authorityId:e.authorityId,requestId:e.requestId,assignmentId:e.claimId,coreSha256:intent.coreSha256,tabId:e.tabId,paneId:e.paneId,projectId:e.projectId,cwd:e.checkout,runtimeRunId,managedAgent:{version:1,provider:'codex',task:e.task},argvSubmitted:true,received:false};
 fs.writeFileSync(path.join(f.requestDir,e.requestId+'.result.json'),JSON.stringify({requestId:e.requestId,completedAt:Date.now(),ok:true,launched:true,received:false,childPaneId:e.paneId,launchReceipt:nativeReceipt}),{mode:0o600});
 for(const [pid,ppid,name,children] of [[100,1,'bash','101'],[101,100,'codex','']]){
  const dir=path.join(procRoot,String(pid));fs.mkdirSync(path.join(dir,'task',String(pid)),{recursive:true});fs.mkdirSync(path.join(dir,'fd'));
  fs.writeFileSync(path.join(dir,'stat'),`${pid} (${name}) S ${ppid} ${Array(17).fill('0').join(' ')} ${pid}\n`);fs.writeFileSync(path.join(dir,'cmdline'),`/private/${name}\0`);fs.writeFileSync(path.join(dir,'task',String(pid),'children'),children);
 }
 const file=path.join(f.root,`rollout-2026-11-04T00-00-00-${sessionId}.jsonl`),row=(type,payload)=>JSON.stringify({type,payload,timestamp:new Date().toISOString()})+'\n';
 const large=variant==='large paginated header',header=row('session_meta',{id:sessionId,cli_version:'0.164.0',history_mode:large?'paginated':'legacy',...(large?{base_instructions:{text:'x'.repeat(24*1024)}}:{})}),start=row('event_msg',{type:'task_started',turn_id:'first'}),pair=row('response_item',{type:'message',role:'user',content:[{type:'input_text',text:e.task}]})+(large?row('event_msg',{type:'item_completed',thread_id:sessionId,turn_id:'first',item:{type:'UserMessage',id:'input-1',content:[{type:'text',text:e.task,text_elements:[]}]}}):row('event_msg',{type:'user_message',message:e.task}));
 fs.writeFileSync(file,header+start+pair,{mode:0o600});fs.symlinkSync(file,path.join(procRoot,'101','fd','8'));
 const observe=(p,l,options)=>observeProviderPresence(p,l,{...options,procRoot}),pane={id:e.paneId,provider:'codex',sessionId,runtimeRunId};
 const now=Date.now();pane.providerPresence=observe(pane,{pid:100,runtimeRunId,alive:true},{now});assert.equal(pane.providerPresence.state,'running');
 if(variant==='exhausted fleet scan'){
  pane.providerPresence=observe(pane,{pid:100,runtimeRunId,alive:true},{now,budget:{deadline:now-1,remaining:0}});
  assert.equal(pane.providerPresence.state,'unknown');
  for(const patch of [{state:'hosted'},{state:'absent'},{state:'replaced'},{observedAt:now-3001},{rootPid:999},{runtimeRunId:randomUUID()},{sessionId:randomUUID()}]){
   const refused=exclusive.observeExclusiveLaunch(record,{...pane,providerPresence:{...pane.providerPresence,...patch}},{workspacePath:path.join(f.root,'workspace.json'),observe,now});
   assert.equal(refused.launchObservation?.sessionBinding,null,JSON.stringify(patch));
  }
  const rootStat=path.join(procRoot,'100','stat'),original=fs.readFileSync(rootStat,'utf8');let samples=0;
  const reusedRoot=(p,l,options)=>{const found=observe(p,l,options);if(++samples===1)fs.writeFileSync(rootStat,original.replace(/100\n$/,'200\n'));return found;};
  try{assert.equal(exclusive.observeExclusiveLaunch(record,pane,{workspacePath:path.join(f.root,'workspace.json'),observe:reusedRoot,now}).launchObservation?.sessionBinding,null,'root lifetime changing between exact observations cannot bind');}finally{fs.writeFileSync(rootStat,original);}
  const mismatchedSource=(p,l,options)=>observe(p,l,{...options,onBoundSource:s=>options.onBoundSource({...s,rootStartTime:'foreign'})});
  assert.equal(exclusive.observeExclusiveLaunch(record,pane,{workspacePath:path.join(f.root,'workspace.json'),observe:mismatchedSource,now}).launchObservation?.sessionBinding,null,'source and observed root lifetime must match');
 }
 const found=exclusive.observeExclusiveLaunch(record,pane,{workspacePath:path.join(f.root,'workspace.json'),observe,now});
 assert.equal(found.launchObservation?.sessionBinding?.firstInput.turnId,'first',JSON.stringify(found));assert.equal(found.launchObservation.sessionBinding.checkpoint.cursor,Buffer.byteLength(header));assert.equal(found.launchObservation.sessionBinding.sourcePath,file);
 record.launchObservation=found.launchObservation;assert.equal(ownerReportProjection(record).assignment.accepted,true);
 let inventory={panes:[pane]},effects=0;
 const passive=createHelperCompletionObserver({automatic:{draining:false,observe:fn=>fn()},bots:f.bots,currentPanes:async()=>inventory,readHelpers:()=>[],readLifecycle:()=>{effects++;throw Error('no helper event path');},workspacePath:path.join(f.root,'workspace.json'),observeLaunch:(record,pane)=>exclusive.observeExclusiveLaunch(record,pane,{workspacePath:path.join(f.root,'workspace.json'),observe,now})});
 await passive();assert.equal(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].launchObservation?.sessionBinding?.firstInput.turnId,'first','existing passive cadence must save the exact first input');
 const complete=row('event_msg',{type:'task_complete',turn_id:'first',last_agent_message:'A bounded complete result from the initial task.'});
  fs.writeFileSync(file,header+start.replace('first','other')+pair+row('event_msg',{type:'task_complete',turn_id:'other',last_agent_message:'A different turn must not replace the saved first input.'}));await passive();assert.notEqual(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].reportObservation?.state,'observed','same inode and header cannot shift the saved receipt to another turn');fs.writeFileSync(file,header+start+pair);
 fs.renameSync(file,file+'.original');fs.writeFileSync(file,header+start+pair+complete);await passive();assert.notEqual(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].reportObservation?.state,'observed','replacement source cannot supply an old task result');fs.unlinkSync(file);fs.renameSync(file+'.original',file);
  fs.writeFileSync(file,header.replace(large?'paginated':'legacy',large?'legacy':'paginated')+start+pair+complete);await passive();assert.notEqual(f.bots.read(f.id).ownerAssignments[f.body.assignmentId].reportObservation?.state,'observed','changed producer header cannot supply an old task result');fs.writeFileSync(file,header+start+pair);
 fs.appendFileSync(file,complete);
 fs.writeFileSync(path.join(procRoot,'100','task','100','children'),'');inventory={panes:[]};
 await passive();const completed=f.bots.read(f.id).ownerAssignments[f.body.assignmentId];assert.equal(completed.reportObservation?.state,'observed');assert.equal(completed.reportObservation.resultCapture.text,'A bounded complete result from the initial task.');assert.equal(completed.report.state,'owed');assert.equal(effects,0);assert.equal(Object.keys(f.bots.read(f.id).helperEvents||{}).length,0);assert.ok(f.bots.ownerReportReceiverState(f.id,f.body.assignmentId),'prospective v2 fixed receiver is admitted only after exact complete capture');
  const botFile=path.join(f.bots.folder(f.id),'bot.json'),savedBot=fs.readFileSync(botFile),changed=JSON.parse(savedBot),capture=changed.ownerAssignments[f.body.assignmentId].reportObservation;
  capture.identity.turnId=capture.proof.turnId=capture.resultCapture.turnId='other';
  try{fs.writeFileSync(botFile,JSON.stringify(changed));assert.equal(f.bots.ownerReportReceiverState(f.id,f.body.assignmentId),null,'a coherently reframed saved capture cannot replace the first input receipt');}finally{fs.writeFileSync(botFile,savedBot);}
 const unbound={...record,launchObservation:{...record.launchObservation,sessionBinding:null}};
 fs.writeFileSync(path.join(procRoot,'100','task','100','children'),'101');
 fs.writeFileSync(file,header.replace('0.164.0','0.163.0')+start+pair);assert.equal(exclusive.observeExclusiveLaunch(unbound,pane,{workspacePath:path.join(f.root,'workspace.json'),observe,now}).launchObservation.sessionBinding,null);
 fs.renameSync(file,file+'.old');fs.writeFileSync(file,header+start+pair);let reads=0;
 const replacingObserve=(p,l,options)=>{const result=observe(p,l,options);if(++reads===1){fs.renameSync(file,file+'.replaced');fs.writeFileSync(file,header+start+pair);}return result;};
 assert.equal(exclusive.observeExclusiveLaunch(unbound,pane,{workspacePath:path.join(f.root,'workspace.json'),observe:replacingObserve,now}).launchObservation.sessionBinding,null);
});

// 7 Nov (Income-Zen bot): a real launch is requested BY the running "termfleet-team start" command, which is itself the one tool in flight.
// The check used to refuse whenever any tool was in flight, so no real launch could ever pass ("original owner assignment no longer available").
const inFlight=command=>({bots,caller})=>{const slot=bots.running.get(caller.id);(slot.pendingTools ||= new Set()).add('cmd-1');(slot.toolCommands ||= new Map()).set('cmd-1',command);};
test('the launch passes while its own start command is the only tool in flight',async t=>{
 const f=await launchFixture(t,inFlight("/bin/bash -lc 'termfleet-team start --provider codex --project-id private-project --json'"));
 assert.equal(f.result?.ok,true,JSON.stringify(f.result));assert.equal(f.result.received,false);
});
test('the launch is still refused while any other tool is in flight',async t=>{
 const f=await launchFixture(t,inFlight('rg -n something /tmp'));
 assert.equal(f.result?.ok,false);assert.equal(f.result.code,'exclusive_launch_owner_refused');
});

async function ordinaryReturnFixture(t,{completed=true,returnResult={text:'The file matches. Verified.'}}={}){
 const f=await launchFixture(t),intent=f.reportIntent,e=JSON.parse(intent.core.launchEnvelopeJson),runtimeRunId=randomUUID(),sessionId=randomUUID();
 const row=(type,payload)=>JSON.stringify({type,payload,timestamp:new Date().toISOString()})+'\n';
 const header=row('session_meta',{id:sessionId,cli_version:'0.164.0',history_mode:'legacy'}),start=row('event_msg',{type:'task_started',turn_id:'first'});
 const input=row('response_item',{type:'message',role:'user',content:[{type:'input_text',text:e.task}]})+row('event_msg',{type:'user_message',message:e.task});
 const file=path.join(f.root,`rollout-${sessionId}.jsonl`);fs.writeFileSync(file,header+start+input+(completed?row('event_msg',{type:'task_complete',turn_id:'first',last_agent_message:'The isolated artifact is ready.'}):''));
 const stat=fs.statSync(file),source=`${stat.dev}:${stat.ino}`;
 const nativeReceipt={version:1,authorityId:e.authorityId,requestId:e.requestId,assignmentId:e.claimId,coreSha256:intent.coreSha256,tabId:e.tabId,paneId:e.paneId,projectId:e.projectId,cwd:e.checkout,runtimeRunId,managedAgent:{version:1,provider:'codex',task:e.task},argvSubmitted:true,received:false};
 const binding={version:1,runtimeRunId,provider:'codex',sessionId,sourcePath:file,providerLifetime:{rootPid:100,rootStartTime:'1000',pid:101,startTime:'1001'},checkpoint:{source,cursor:Buffer.byteLength(header),activeTurn:null,activeStartedAt:null},firstInput:{version:1,source,headerCursor:Buffer.byteLength(header),headerSha256:createHash('sha256').update(header).digest('hex'),cliVersion:'0.164.0',historyMode:'legacy',turnId:'first',inputOffset:Buffer.byteLength(header+start),inputSha256:intent.core.assignment.framedSha256,startedAt:JSON.parse(start).timestamp}};
 binding.firstInput.inputOffset=Buffer.byteLength(header+start+input.slice(0,input.indexOf('\n')+1));
 const launchObservation={version:1,nativeReceipt,sessionBinding:binding};
 const pane={id:e.paneId,provider:'codex',sessionId,runtimeRunId,alive:true,turn:'idle',producing:false,pendingTools:false};
 const automatic={paused:true,draining:false,observe:fn=>fn()},state={question:null,activeTurn:null};
 const observe=bots=>createHelperCompletionObserver({automatic,bots,currentPanes:async()=>({daemon:true,panes:[pane]}),readHelpers:()=>bots.helpers(f.id),readLifecycle:()=>{throw Error('initial source must use its exact first-input binding');},observeLaunch:()=>({launchObservation})});
 const returning=bots=>createManualHelperReturnObserver({automatic,bots,currentPanes:async()=>({daemon:true,panes:[pane]}),readQuestion:async()=>state.question,readLifecycle:()=>({source,cursor:stat.size,activeTurn:state.activeTurn,more:false,completions:[{turnId:'first'}]})});
 const artifact=path.join(f.root,'artifact');fs.writeFileSync(artifact,'verified fixture');let returns=0;
  const reopen=()=>{const bots=new Bots({dir:path.join(f.root,'bots'),fill:()=>null,providerGate:()=>{},run:async()=>{returns++;assert.equal(fs.readFileSync(artifact,'utf8'),'verified fixture');return returnResult;}});bots.ownerWordsBase=f.bots.ownerWordsBase;bots.requirementsDir=f.bots.requirementsDir;bots.preflight=()=>({ok:true});bots.terminalDigest=()=>'';bots.liveNow=()=>null;return bots;};
 return {...f,observe,returning,reopen,state,pane,sourcePath:file,returns:()=>returns};
}
for(const mode of ['held','question','error','append-failed','readback-failed'])test(`ordinary publication refuses ${mode}`,async t=>{
 const returnResult=mode==='held'?{text:'I deployed the update to production.'}:mode==='question'?{text:'[question]\nWhich file?\n- First\n- Second\n[/question]'}:mode==='error'?{error:'fixture failure'}:{text:'The file matches. Verified.'};
 const f=await ordinaryReturnFixture(t,{returnResult});await f.observe(f.bots)();const bots=f.reopen();
 if(mode==='append-failed'){const append=bots.append.bind(bots);bots.append=(id,row)=>{if(row.role==='bot')throw Error('fixture append failure');return append(id,row);};}
 if(mode==='readback-failed')bots.confirmReportEvidence=()=>{throw Error('fixture readback failure');};
 await f.returning(bots)();for(let n=0;n<300&&bots.running.has(f.id);n++)await new Promise(r=>setTimeout(r,5));
 assert.deepEqual(bots.verifiedOwnerReturnPublications?.(f.id)||{},{});
 assert.equal(bots.read(f.id).ownerAssignments[f.body.assignmentId].ownerReturnPublication,undefined);
 assert.equal(bots.read(f.id).ownerAssignments[f.body.assignmentId].report.state,'owed');
});
test('ordinary answer publication is read back against its original assignment across restart',{skip:process.env.TC_TEST_CHAT_ON_RECORD==='1'&&'this case tampers with the old file itself'},async t=>{
 const f=await ordinaryReturnFixture(t);await f.observe(f.bots)();const bots=f.reopen();await f.returning(bots)();
 for(let n=0;n<300&&bots.running.has(f.id);n++)await new Promise(r=>setTimeout(r,5));
 const receipt=bots.verifiedOwnerReturnPublications?.(f.id)?.[f.body.assignmentId];
 assert.ok(receipt,'a durable original-chat answer needs a verified publication receipt');
 assert.equal(bots.read(f.id).ownerAssignments[f.body.assignmentId].report.state,'owed','publication never claims artifact verification');
 assert.deepEqual(f.reopen().verifiedOwnerReturnPublications(f.id)[f.body.assignmentId],receipt);
 assert.equal(bots.summary(f.id).helperDelivery.reports.find(row=>row.assignmentId===f.body.assignmentId)?.code,'ordinary-answer-returned');
 const saved=bots.read(f.id);saved.paused=true;saved.active='claude';bots.writeHelperState(saved);
 assert.deepEqual(bots.verifiedOwnerReturnPublications(f.id)[f.body.assignmentId],receipt,'later routing changes do not erase publication');
 const file=path.join(bots.folder(f.id),'chat.jsonl'),original=fs.readFileSync(file,'utf8');
 const rows=original.trim().split('\n').map(JSON.parse);const answer=rows.find(row=>row.id===receipt.replyRowId);
 assert.ok(answer);answer.text='Changed answer';fs.writeFileSync(file,rows.map(JSON.stringify).join('\n')+'\n');
 assert.deepEqual(bots.verifiedOwnerReturnPublications(f.id),{},'changed rows cannot prove publication');
 assert.notEqual(bots.summary(f.id).helperDelivery.reports.find(row=>row.assignmentId===f.body.assignmentId)?.code,'ordinary-answer-returned');
 fs.writeFileSync(file,original+original.trim().split('\n').find(line=>JSON.parse(line).id===receipt.replyRowId)+'\n');
 assert.deepEqual(bots.verifiedOwnerReturnPublications(f.id),{},'duplicate row identity is ambiguous');
 fs.writeFileSync(file,original.trim().split('\n').filter(line=>JSON.parse(line).id!==receipt.replyRowId).join('\n')+'\n');
 assert.deepEqual(bots.verifiedOwnerReturnPublications(f.id),{},'missing row cannot prove publication');
 fs.writeFileSync(file,original);
 const interleaved=original.trim().split('\n');interleaved.splice(interleaved.findIndex(line=>JSON.parse(line).id===receipt.replyRowId),0,JSON.stringify({id:'new-owner',role:'operator',text:'Different request'}));
 fs.writeFileSync(file,interleaved.join('\n')+'\n');
 assert.deepEqual(bots.verifiedOwnerReturnPublications(f.id),{},'a different owner message before the reply breaks its original request binding');
 fs.writeFileSync(file,original);
 for(const field of ['generationId','claimId','eventId','ownerMessageId','assignmentSha256','sourceReceiptSha256']){
  const changed=bots.read(f.id);changed.ownerAssignments[f.body.assignmentId].ownerReturnPublication.binding[field]='different';
  const read=bots.read.bind(bots);bots.read=()=>changed;
  assert.deepEqual(bots.verifiedOwnerReturnPublications(f.id),{},`changed ${field} is rejected`);bots.read=read;
 }
 const stale=bots.read(f.id);delete stale.ownerAssignments[f.body.assignmentId].ownerReturnPublication;bots.writeHelperState(stale);
 assert.deepEqual(bots.verifiedOwnerReturnPublications(f.id)[f.body.assignmentId],receipt,'stale ordinary writes retain immutable publication');
});
test('ordinary exclusive completion enrolls its original owner return once across interruption',async t=>{
 const f=await ordinaryReturnFixture(t);assert.equal(validReportOnlyGrant(f.reportIntent),false);
 await f.observe(f.bots)();const saved=f.bots.read(f.id);assert.equal(saved.ownerAssignments[f.body.assignmentId].reportObservation.state,'observed');
 assert.equal(Object.keys(saved.helperEvents||{}).length,1,'verified ordinary completion must enroll the existing owner return');
 const event=Object.values(saved.helperEvents)[0];assert.deepEqual(saved.helperEnrollments[event.enrollmentKey].lastResult.resultCapture,saved.ownerAssignments[f.body.assignmentId].reportObservation.resultCapture,'completeness evidence is unchanged');
 assert.equal(f.returns(),0,'observation never starts a model');
 const reopened=f.reopen();reopened.resumeInterrupted();await f.observe(reopened)();await f.returning(reopened)();
 for(let n=0;n<300&&reopened.running.has(f.id);n++)await new Promise(r=>setTimeout(r,5));
 await f.observe(reopened)();await f.returning(reopened)();
 assert.equal(f.returns(),1);assert.equal(reopened.messages(f.id).filter(m=>m.text==='The file matches. Verified.').length,1);
 assert.equal(reopened.messages(f.id).filter(m=>m.role==='operator').length,1);assert.equal(Object.keys(reopened.read(f.id).helperEvents).length,1);
 assert.equal(fs.readdirSync(f.requestDir).filter(name=>name.endsWith('.request.json')).length,1,'no repeated terminal input or launch');
 const after=f.reopen();after.resumeInterrupted();await f.observe(after)();await f.returning(after)();assert.equal(f.returns(),1,'restart after publication cannot repeat the return');
});

test('ordinary exclusive completion has one producer across the legacy sweep',async t=>{
 const f=await ordinaryReturnFixture(t);await f.observe(f.bots)();
 const record=f.bots.read(f.id).ownerAssignments[f.body.assignmentId],o=record.reportObservation;
 const lifecycle={source:o.proof.source,cursor:o.proof.completionCursor,activeTurn:null,more:false,completions:[{turnId:o.identity.turnId,cursor:o.proof.completionCursor,source:`${f.sourcePath}:${o.proof.completionOffset}`,startedAt:o.proof.startedAt,completedAt:o.proof.completedAt,result:o.resultPreview}]};
 await checkBotEvents({bots:f.bots,panes:[f.pane],seen:new Map(),readAsk:async()=>null,readCompletion:()=>lifecycle,closeCheck:()=>[],head:()=>null});
 assert.equal(Object.keys(f.bots.read(f.id).helperEvents).length,1,'legacy sweep must not mint a timestamp incarnation for the typed completion');
 assert.equal(f.bots.helpers(f.id)[0].ended,undefined,'legacy sweep cannot retire the manual return helper');
});

for(const state of ['granted','claimed','cancelled','revoked','superseded'])test(`ordinary exclusive completion stays owned by manual return when ${state}`,async t=>{
 const f=await ordinaryReturnFixture(t);await f.observe(f.bots)();
 const b=f.bots.read(f.id);
 if(state==='revoked')b.ownerAssignments[f.body.assignmentId].receiverRevocation={at:Date.now(),reason:'fixture'};
 else if(state==='superseded')b.ownerTaskReturn.claimId=randomUUID();
 else b.ownerTaskReturn.helperReturn.state=state;
 f.bots.writeHelperState(b);
 const event=Object.values(f.bots.read(f.id).helperEvents)[0];
 f.bots.completionObservation=()=>({paused:false,draining:false,cancelled:false,botGeneration:event.parentIdentity.generationId,ownerMessageId:event.parentIdentity.ownerMessageId,activeTurn:null,sourceRevision:'fixture',observedAt:Date.now(),identity:event.identity,executionBlockers:{denials:{state:'clear',refs:[]},deliveries:{state:'clear',refs:[]}}});
 assert.equal(f.bots.completionWakeVerdict(f.id,event),'owner-return-owns-completion','generic automation cannot replace a spent or unavailable manual grant');
});

test('persisted legacy duplicate remains passive after upgrade and grant revocation',async t=>{
 const f=await ordinaryReturnFixture(t);await f.observe(f.bots)();
 const b=f.bots.read(f.id),o=b.ownerAssignments[f.body.assignmentId].reportObservation,helper=f.bots.helpers(f.id)[0];
 // Reproduce the previous producer directly, then reconstruct the host from disk.
 observeCodexCompletion({bots:f.bots,bot:b,helper,pane:f.pane,now:Date.now(),safeToClose:false,closeCheck:()=>[],snapshot:()=>'',lifecycle:()=>({source:o.proof.source,cursor:o.proof.completionCursor,activeTurn:null,more:false,completions:[{turnId:o.identity.turnId,cursor:o.proof.completionCursor,source:`${f.sourcePath}:${o.proof.completionOffset}`,startedAt:o.proof.startedAt,completedAt:o.proof.completedAt,result:o.resultPreview}]})});
 const saved=f.bots.read(f.id);assert.equal(Object.keys(saved.helperEvents).length,2);saved.ownerTaskReturn.helperReturn.state='cancelled';saved.ownerAssignments[f.body.assignmentId].receiverRevocation={at:Date.now()};f.bots.writeHelperState(saved);
 const reopened=f.reopen();reopened.resumeInterrupted();
 const legacy=Object.values(reopened.read(f.id).helperEvents).find(event=>event.identity.incarnation===String(helper.at));
 assert.ok(legacy);assert.equal(reopened.completionWakeVerdict(f.id,legacy),'owner-return-owns-completion');
 await f.returning(reopened)();assert.equal(f.returns(),0);
 const rows=reopened.helpers(f.id);rows[0].parentCaller.taskClaimId=randomUUID();fs.writeFileSync(path.join(reopened.folder(f.id),'helpers.json'),JSON.stringify(rows));
 assert.notEqual(reopened.completionWakeVerdict(f.id,legacy),'owner-return-owns-completion','shared session and turn do not prove historical typed ownership');
});

test('ordinary exclusive return remains once with both schedulers across restart',async t=>{
 const f=await ordinaryReturnFixture(t);await f.observe(f.bots)();
 const sweep=async bots=>{
  bots.completionObservation=(_id,event)=>({paused:false,draining:false,cancelled:false,botGeneration:event.parentIdentity.generationId,ownerMessageId:event.parentIdentity.ownerMessageId,activeTurn:null,sourceRevision:'fixture',observedAt:Date.now(),identity:event.identity,executionBlockers:{denials:{state:'clear',refs:[]},deliveries:{state:'clear',refs:[]}}});
  const o=bots.read(f.id).ownerAssignments[f.body.assignmentId].reportObservation;
  await checkBotEvents({bots,panes:[f.pane],seen:new Map(),readAsk:async()=>null,readCompletion:()=>({source:o.proof.source,cursor:o.proof.completionCursor,activeTurn:null,more:false,completions:[{turnId:o.identity.turnId,cursor:o.proof.completionCursor,source:`${f.sourcePath}:${o.proof.completionOffset}`,startedAt:o.proof.startedAt,completedAt:o.proof.completedAt,result:o.resultPreview}]}),closeCheck:()=>[],head:()=>null});
 };
 const reopened=f.reopen();reopened.resumeInterrupted();await sweep(reopened);await f.returning(reopened)();
 for(let n=0;n<300&&reopened.running.has(f.id);n++)await new Promise(r=>setTimeout(r,5));
 await sweep(reopened);await f.returning(reopened)();
 assert.equal(f.returns(),1);assert.equal(Object.keys(reopened.read(f.id).helperEvents).length,1);
 assert.equal(reopened.messages(f.id).filter(m=>m.text==='The file matches. Verified.').length,1);
 const after=f.reopen();after.resumeInterrupted();await sweep(after);await f.returning(after)();assert.equal(f.returns(),1);
 assert.equal(fs.readdirSync(f.requestDir).filter(name=>name.endsWith('.request.json')).length,1);
});

for(const malformed of [false,true])test(`typed completion cannot use screen or silent fallback (malformed ${malformed})`,async t=>{
 const f=await ordinaryReturnFixture(t);await f.observe(f.bots)();
 const b=f.bots.read(f.id);b.helperEvents={};b.helperEnrollments={};f.bots.writeHelperState(b);
 if(malformed){const rows=f.bots.helpers(f.id);rows[0].followAssignment={kind:'owner-follow-delivery-v1'};fs.writeFileSync(path.join(f.bots.folder(f.id),'helpers.json'),JSON.stringify(rows));}
 let wakes=0;f.bots.wake=()=>{wakes++;};
 const now=Date.now()+180000,seen=new Map([[`${f.id}|${f.pane.id}`,{state:'working',idleSince:now-180000}]]);
 await checkBotEvents({bots:f.bots,panes:[f.pane],now,seen,readAsk:async()=>null,readCompletion:()=>({unresolved:'unavailable'}),closeCheck:()=>[],head:()=>null});
 assert.equal(wakes,0);assert.equal(Object.keys(f.bots.read(f.id).helperEvents).length,0);
});

test('typed helper still exposes its unanswered terminal prompt once',async t=>{
 const f=await ordinaryReturnFixture(t);await f.observe(f.bots)();let wakes=0;f.bots.wake=()=>{wakes++;};
 const ask={id:'fixture-question',kind:'question',title:'Allow the next step?',options:[{key:'1',label:'Yes'},{key:'2',label:'No'}]};
 for(let n=0;n<2;n++)await checkBotEvents({bots:f.bots,panes:[{...f.pane,turn:'waiting'}],seen:new Map(),readAsk:async()=>ask,readCompletion:()=>({unresolved:'pending question'}),head:()=>null});
 assert.equal(f.bots.messages(f.id).filter(row=>row.role==='terminal-ask').length,1);assert.equal(wakes,1);
});

for(const mode of ['new-owner','expired','missing-expiry','invalid-expiry','foreign-grant','stop','wrong-scope','changed-provider','conflicting-helper','incomplete-result'])test(`ordinary exclusive return refuses ${mode}`,async t=>{
 const f=await ordinaryReturnFixture(t);
 if(mode==='new-owner')f.bots.append(f.id,{role:'operator',text:'A newer unrelated request'});
 else if(mode==='conflicting-helper')fs.writeFileSync(path.join(f.bots.folder(f.id),'helpers.json'),JSON.stringify([{paneId:'other',parentCaller:{taskClaimId:f.body.assignmentId}}]));
 else {
  const b=f.bots.read(f.id),grant=b.ownerTaskReturn.helperReturn;
  if(mode==='expired')grant.expiresAt=1;
  if(mode==='missing-expiry')delete grant.expiresAt;
  if(mode==='invalid-expiry')grant.expiresAt='future';
  if(mode==='foreign-grant')grant.generationId=randomUUID();
  if(mode==='stop')b.coordinationReportStopId=randomUUID();
  if(mode==='wrong-scope')b.ownerTaskReturn.requestIds=['R-999'];
  if(mode==='changed-provider')b.active='claude';
  f.bots.writeHelperState(b);
 }
 if(mode==='incomplete-result'){
  // Keep passive observation separate: remove its full capture before attempting enrollment.
  const enroll=f.bots.observeExclusiveOwnerReturn;f.bots.observeExclusiveOwnerReturn=()=>false;await f.observe(f.bots)();f.bots.observeExclusiveOwnerReturn=enroll;
  const b=f.bots.read(f.id),o=b.ownerAssignments[f.body.assignmentId].reportObservation;delete o.resultCapture;o.resultCompleteness='preview-only';fs.writeFileSync(path.join(f.bots.folder(f.id),'bot.json'),JSON.stringify(b));
  f.bots.observeExclusiveOwnerReturn?.(f.id);
 }else await f.observe(f.bots)();
 assert.equal(Object.keys(f.bots.read(f.id).helperEvents||{}).length,0);
 if(mode!=='conflicting-helper')assert.equal(f.bots.helpers(f.id).length,0,'refusal cannot enroll helper authority');
 await f.returning(f.bots)();assert.equal(f.returns(),0);
});
for(const mode of ['question','active-turn'])test(`ordinary exclusive return waits for fresh clear ${mode}`,async t=>{
 const f=await ordinaryReturnFixture(t);await f.observe(f.bots)();const reopened=f.reopen();reopened.resumeInterrupted();
 if(mode==='question')f.state.question={text:'Need approval'};else f.state.activeTurn='new-turn';
 await f.returning(reopened)();assert.equal(f.returns(),0);assert.equal(reopened.read(f.id).ownerTaskReturn.helperReturn.state,'granted');
 f.state.question=null;f.state.activeTurn=null;await f.returning(reopened)();
 for(let n=0;n<300&&reopened.running.has(f.id);n++)await new Promise(r=>setTimeout(r,5));
 assert.equal(f.returns(),1);
});

for(const mode of ['verified-busy','native-only','stale-presence','wrong-session','wrong-runtime','wrong-lifetime','unknown-presence','idle','dead','superseded','completed','partial-source'])test(`stall detection keeps exact exclusive work: ${mode}`,async t=>{
 const f=await ordinaryReturnFixture(t,{completed:mode==='completed'});await f.observe(f.bots)();
 const now=Date.now()+STALL_AFTER_MS+1000,b=f.bots.read(f.id),record=b.ownerAssignments[f.body.assignmentId],binding=record.launchObservation.sessionBinding;
 const pane={...f.pane,turn:'working',producing:true,providerPresence:{state:'running',provider:'codex',sessionId:f.pane.sessionId,runtimeRunId:f.pane.runtimeRunId,observedAt:now,...binding.providerLifetime}};
 f.bots.openWork=()=>[{id:b.ownerTaskReturn.requestIds[0],status:'new',at:1}];let wakes=0;f.bots.wake=()=>{wakes++;};
 if(mode==='native-only'){record.launchObservation.sessionBinding=null;fs.writeFileSync(path.join(f.bots.folder(f.id),'bot.json'),JSON.stringify(b));}
 if(mode==='stale-presence')pane.providerPresence.observedAt=now-1001;
 if(mode==='wrong-session')pane.sessionId=randomUUID();
 if(mode==='wrong-runtime')pane.runtimeRunId=randomUUID();
 if(mode==='wrong-lifetime')pane.providerPresence.rootStartTime='999';
 if(mode==='unknown-presence')pane.providerPresence.state='unknown';
 if(mode==='idle'){pane.turn='idle';pane.producing=false;}
 if(mode==='dead')pane.alive=false;
 if(mode==='superseded'){b.ownerTaskReturn.claimId=randomUUID();f.bots.writeHelperState(b);}
 if(mode==='partial-source')fs.appendFileSync(f.sourcePath,'{');
 // No legacy helper row can explain the suppression under test.
 fs.writeFileSync(path.join(f.bots.folder(f.id),'helpers.json'),'[]');
 checkStalledBots({bots:f.bots,panes:[pane],now});assert.equal(wakes,mode==='verified-busy'?0:1);
});
