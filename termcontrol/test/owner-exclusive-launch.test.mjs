import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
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
 const {bot}=bots.create({name:'Private exclusive parent',cwd:root,provider:'codex',fallback:null});bots.send(bot.id,'Check the isolated helper and report the verified result here.',{owner:true,sendId:'original'});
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
