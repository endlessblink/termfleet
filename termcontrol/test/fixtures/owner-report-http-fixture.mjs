import {readBotState} from '../../bridge/bot-stores.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {openStore} from '../../bridge/task-store.mjs';
import {importTasksMd,registerPlanPolicy} from '../../bridge/task-door.mjs';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

/** Actual server/auth/daemon/provider-lifetime ingress in an already private home.
 * Only the separately mandatory canonical admission adapter is test-intercepted.
 */
export async function ownerReportHttpFixture(t,{source,scope,assertion,endedReceiver=false,exclusiveProbe=false,exclusiveLaunch=false}) {
 const fixtureStarted=Date.now();
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-owner-report-http-')),config=path.join(root,'config'),data=path.join(root,'data'),socket=path.join(root,'daemon.sock');
 fs.mkdirSync(path.join(root,'.codex'),{recursive:true});fs.writeFileSync(path.join(root,'.codex/auth.json'),'{}');
 const canonical=path.join(os.homedir(),'.local/share/termfleet/plan-tasks.db');
 const db=openStore(canonical);importTasksMd(db,`# Tasks\n## Slice 2\n- [ ] S2.40 ${scope}\n`);registerPlanPolicy(db,'S2.40','termfleet-plan-progress-v1');db.close();
 const sessionId=randomUUID(),paneId='terminal-private-worker',transcript=path.join(os.homedir(),'.codex/sessions',`rollout-2026-11-05T00-00-00-${sessionId}.jsonl`);
 fs.mkdirSync(path.dirname(transcript),{recursive:true});fs.writeFileSync(transcript,JSON.stringify({type:'session_meta',payload:{id:sessionId}})+'\n');
 const workerFile=path.join(root,'codex');fs.writeFileSync(workerFile,`const fs=require('node:fs');const fd=fs.openSync(${JSON.stringify(transcript)},'r');process.stdout.write('ready\\n');setInterval(()=>fs.fstatSync(fd),1000);`);
 const worker=spawn(process.execPath,[workerFile],{stdio:['ignore','pipe','pipe']});await once(worker.stdout,'data');
 let draft='',activePaneId=paneId,activeRun='private-http-run';const requests=[];
 const daemon=net.createServer(connection=>{connection.on('error',()=>{});let raw='';connection.on('data',bytes=>raw+=bytes);connection.on('end',()=>{
  const request=JSON.parse(raw);requests.push(request);let answer={ok:true};
  if(request.type==='listSessions')answer={sessions:[{id:activePaneId,pid:worker.pid,lastExit:null,runtimeRunId:activeRun,initialCwd:root,command:'codex',scrollbackBytes:100}]};
  if(request.type==='exclusiveOwnerSnapshot'&&exclusiveLaunch)answer={type:'exclusiveOwnerSnapshot',snapshot:JSON.parse(fs.readFileSync(path.join(root,'snapshot.json')))};
  if(request.type==='snapshotSession')answer={data:`› ${draft}\n100% left`};
  if(request.type==='writeAgentSession'){
   assert.equal(request.runtimeRunId,'private-http-run');assert.equal(request.sessionId,sessionId);
   if(request.data.startsWith('\u001b[200~'))draft=request.data.slice(6,-6);
   if(request.data==='\r'){
    const row=payload=>JSON.stringify({type:'event_msg',timestamp:'2026-11-05T00:00:00Z',payload})+'\n';
    fs.appendFileSync(transcript,row({type:'task_started',turn_id:'http-exact-work'})+row({type:'user_message',message:draft})+row({type:'task_complete',turn_id:'http-exact-work',last_agent_message:assertion}));draft='';
   }
  }
  connection.end(JSON.stringify(answer));
 });});await new Promise(resolve=>daemon.listen(socket,resolve));
 const statusDir=path.join(data,'terminal-workspace/agent-status');fs.mkdirSync(statusDir,{recursive:true});
 const workspacePath=path.join(data,'terminal-workspace/workspace.json');
 fs.writeFileSync(workspacePath,JSON.stringify({groups:[{id:'private-project',name:'Private project',projectRoot:root}],tabs:[{id:'private',terminals:[{id:paneId,paneId:'worker',initialCwd:root}]}]}),{mode:0o600});
 const requestDir=path.join(path.dirname(workspacePath),'child-requests');if(exclusiveLaunch){fs.mkdirSync(requestDir,{mode:0o700});}
 const statusFile=path.join(statusDir,'pane-http.json'),status=()=>{fs.writeFileSync(statusFile,JSON.stringify({paneId:activePaneId,source:'codex',sessionId,cwd:root,turn:'idle',pendingTools:false,updatedAt:Date.now()}));if(exclusiveLaunch){const now=Date.now();fs.writeFileSync(path.join(requestDir,'.listener'),String(now),{mode:0o600});fs.writeFileSync(path.join(requestDir,'.project-launch'),JSON.stringify({version:2,updatedAt:now,ownerExclusiveLaunchVersion:1}),{mode:0o600});}};status();const statusTimer=setInterval(status,100);
 const reservation=net.createServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
 const origin=`http://127.0.0.1:${port}`,resultFile=path.join(root,'http-results.json'),fake=path.join(root,'fake-parent.mjs'),parentRuns=path.join(root,'parent-runs'),endedCaller=path.join(root,'ended-caller.json');
 fs.writeFileSync(fake,`#!/usr/bin/env node
import fs from 'node:fs';
 fs.appendFileSync(${JSON.stringify(parentRuns)},String(process.pid)+'\\n');
const delay=ms=>new Promise(r=>setTimeout(r,ms)),out=e=>console.log(JSON.stringify(e));
const {spawnSync}=await import('node:child_process');
const reportCli=(assignmentId,extra=[])=>{const child=spawnSync(process.execPath,[${JSON.stringify(path.join(source,'scripts/termfleet-team.mjs'))},'report',assignmentId,'--json',...extra],{env:{...process.env,TERMFLEET_BOT_BRIDGE_URL:${JSON.stringify(origin)}},encoding:'utf8',timeout:20000});let receipt;try{receipt=JSON.parse(child.stdout);}catch{receipt={ok:false,message:child.stderr||child.stdout};}return {exit:child.status,...receipt};};
process.stdin.resume();out({type:'thread.started',thread_id:${JSON.stringify(exclusiveLaunch?randomUUID():'private-http-parent')}});await delay(30);
const file=${JSON.stringify(path.join(config,'bots'))}+'/'+process.env.TERMFLEET_BOT_ID+'/bot.json';
const bot=JSON.parse(fs.readFileSync(file)),claim=bot.ownerTaskReturn;
const headers={'content-type':'application/json','x-termfleet-bot-caller':process.env.TERMFLEET_BOT_CALLER_TOKEN};
const dispatchBody={assignmentId:claim.claimId,paneId:${JSON.stringify(paneId)},deliveryId:'D-123456ab',requestIds:claim.requestIds,text:'Return only the exact bounded assertion after checking.'};
const post=async(route,body)=>{const r=await fetch(${JSON.stringify(origin)}+route,{method:'POST',headers,body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
if(${JSON.stringify(exclusiveProbe)}){
 const attributed=await post('/api/bot/assignment/dispatch',{});
 const response=await fetch(${JSON.stringify(origin)}+'/api/bot/assignment/start',{method:'POST',headers,body:JSON.stringify({assignmentId:claim.claimId,projectId:'private-project'})});
 const text=await response.text();let answer;try{answer=JSON.parse(text);}catch{answer={code:'non-json-route',message:text.slice(0,100)};}
 fs.writeFileSync(${JSON.stringify(resultFile)},JSON.stringify({status:response.status,...answer,attributed}));out({type:'turn.completed'});process.exit(0);
}
if(${JSON.stringify(exclusiveLaunch)}){
 const {Bots}=await import(${JSON.stringify(path.join(source,'termcontrol/bridge/bots.mjs'))});const {buildOwnerLaunchSourceProfile}=await import(${JSON.stringify(path.join(source,'termcontrol/bridge/owner-launch-profile.mjs'))});
 const actual=new Bots({dir:${JSON.stringify(path.join(config,'bots'))}}),current=actual.read(bot.id),{createHash,randomUUID}=await import('node:crypto');
 const callerReceiptRef=createHash('sha256').update(process.env.TERMFLEET_BOT_CALLER_TOKEN).digest('hex');
 fs.writeFileSync(${JSON.stringify(path.join(root,'snapshot.json'))},JSON.stringify({version:1,authorityId:randomUUID(),profile:buildOwnerLaunchSourceProfile({bots:actual,workspacePath:${JSON.stringify(workspacePath)}}),capture:{ownerId:bot.id,generationId:bot.generationId,issuingTurnId:claim.helperReturn.issuingTurnId,callerReceiptRef,provider:'codex',sessionId:current.sessions.codex,capturedAtMs:Date.now()}}));
 const dispatch=await post('/api/bot/assignment/start',{assignmentId:claim.claimId,projectId:'private-project'}),retry=await post('/api/bot/assignment/start',{assignmentId:claim.claimId,projectId:'private-project'});
 fs.writeFileSync(${JSON.stringify(endedCaller)},JSON.stringify({headers,assignmentId:claim.claimId,pid:process.pid}));fs.writeFileSync(${JSON.stringify(resultFile)},JSON.stringify({dispatch,retry}));
 out({type:'item.completed',item:{type:'agent_message',text:'The initial launch request is reserved; task receipt remains unverified.'}});out({type:'turn.completed'});process.exit(0);
}
const early=reportCli(claim.claimId),extra=reportCli(claim.claimId,['--proof','checked']);
const dispatch=await post('/api/bot/assignment/dispatch',dispatchBody),retry=await post('/api/bot/assignment/dispatch',dispatchBody);
const forged=await post('/api/bot/assignment/report',{assignmentId:claim.claimId,proof:{checked:true}});
 if(${JSON.stringify(endedReceiver)}){
  fs.writeFileSync(${JSON.stringify(endedCaller)},JSON.stringify({headers,assignmentId:claim.claimId,pid:process.pid}));
  fs.writeFileSync(${JSON.stringify(resultFile)},JSON.stringify({dispatch,retry,forged,early,extra}));
  out({type:'item.completed',item:{type:'agent_message',text:'The synthetic parent turn ended without reporting the worker result.'}});out({type:'turn.completed'});process.exit(0);
 }
let observed=false;for(let n=0;n<400;n++){const b=JSON.parse(fs.readFileSync(file));if(b.ownerAssignments?.[claim.claimId]?.reportObservation?.resultCompleteness==='complete'){observed=true;break;}await delay(100);}
const report=reportCli(claim.claimId),repeated=reportCli(claim.claimId);
fs.writeFileSync(${JSON.stringify(resultFile)},JSON.stringify({dispatch,retry,forged,early,extra,observed,report,repeated}));
out({type:'item.completed',item:{type:'agent_message',text:'Private checked reporting finished.'}});out({type:'turn.completed'});
`,{mode:0o700});
 const loader=path.join(root,'loader.mjs');
 fs.writeFileSync(loader,`import {registerHooks} from 'node:module';import {pathToFileURL} from 'node:url';const target=pathToFileURL(${JSON.stringify(path.join(source,'scripts/lib/plan-progress-recipe.mjs'))}).href;registerHooks({load(url,ctx,next){const loaded=next(url,ctx);if(url!==target)return loaded;return {...loaded,source:String(loaded.source).replace(/function canonicalAdmission\\(candidate\\) \\{[\\s\\S]*?\\n\\}\\nfunction installedArtifact/,"function canonicalAdmission(candidate) { return {regressionSha256:'test-only-canonical-adapter',privateSha256:'test-only-canonical-adapter'}; }\\nfunction installedArtifact")};}});`);
  // Instrument only this private child: retain categorical assignment failures without
  // changing its clock, guards, admission result, ledger writes or retry policy.
  const assignmentInstrumentation=String.raw`const botsURL=pathToFileURL(${JSON.stringify(path.join(source,'termcontrol/bridge/bots.mjs'))}).href;
registerHooks({load(url,ctx,next){const loaded=next(url,ctx);if(url!==botsURL)return loaded;
const text=String(loaded.source),start=text.indexOf('  recordOwnerReportAssignment(caller,binding,attemptId,host) {'),end=text.indexOf('\n  recordOwnerReportEffect(',start);
if(start<0||end<0)throw Error('Private assignment diagnostic boundary changed');
let method=text.slice(start,end).replace('    try {',"    const diagnostic={stage:'authority-before',startedAt:Date.now(),presenceAgeStart:Date.now()-host?.pane?.providerPresence?.observedAt};\n    try {");
method=method.replace('const snapshot=loadStrictRequirementsSnapshot',"diagnostic.stage='snapshot';const snapshot=loadStrictRequirementsSnapshot")
.replace('      recordRequirements(',"      diagnostic.stage='append';recordRequirements(")
.replace('      const {items}=loadStrictRequirementsLedger',"      diagnostic.stage='readback';const {items}=loadStrictRequirementsLedger")
.replace('&& this.ownerReportDispatchCurrent(caller,binding,host);',"&& (diagnostic.stage='authority-after',this.ownerReportDispatchCurrent(caller,binding,host));")
.replace('    }catch{return false;}',"    }catch(error){diagnostic.errorCode=error?.code??null;diagnostic.errorName=error?.name??null;return false;}finally{diagnostic.elapsedMs=Date.now()-diagnostic.startedAt;diagnostic.presenceAgeEnd=Date.now()-host?.pane?.providerPresence?.observedAt;console.error('PRIVATE_ASSIGNMENT_DIAGNOSTIC '+JSON.stringify(diagnostic));}");
return {...loaded,source:text.slice(0,start)+method+text.slice(end)};}});
`;
  fs.appendFileSync(loader,assignmentInstrumentation);
  const child=spawn(process.execPath,['--import',loader,path.join(source,'termcontrol/bridge/server.mjs')],{cwd:source,stdio:['ignore','pipe','pipe'],env:{...process.env,TC_CONFIG_DIR:config,TC_PORT:String(port),TC_HOST:'127.0.0.1',TC_BOT_CHECK_HOME:root,TC_CODEX_HOME:root,TC_CODEX_BIN:fake,TERMFLEET_DAEMON_SOCKET:socket,XDG_DATA_HOME:data,XDG_RUNTIME_DIR:path.join(root,'runtime'),XDG_CACHE_HOME:path.join(root,'cache'),TERMFLEET_GENTLE_BRAINS:'0',TC_PAUSE_AUTOMATIC_ACTIONS:endedReceiver||exclusiveLaunch?'0':'1',TC_NO_AGENT_HEALTH:'1',TC_NO_CANARY:'1',TC_NO_TERMINAL_HEALTH:'1',TC_NO_WATCHDOG:'1',TC_NO_AUTO_CLEANUP:'1',TC_NO_AUTO_SLEEP:'1',TC_NO_DOCK_ICON:'1',TC_NO_WAITING_NOTIFY:'1'}});
 let output='';child.stdout.on('data',bytes=>output+=bytes);child.stderr.on('data',bytes=>output+=bytes);
 t.after(async()=>{clearInterval(statusTimer);for(const process of [child,worker])if(process.exitCode===null){const done=once(process,'exit');process.kill('SIGTERM');await done;}await new Promise(resolve=>daemon.close(resolve));fs.rmSync(root,{recursive:true,force:true});for(const file of [canonical,canonical+'-wal',canonical+'-shm',transcript])try{fs.unlinkSync(file);}catch{}});
 for(let n=0;n<150;n++){try{if((await fetch(origin+'/login')).ok)break;}catch{}if(child.exitCode!==null)break;await delay(25);}assert.equal(child.exitCode,null,output);
 const secret='private-synthetic-fixture',setup=await fetch(origin+'/setup',{method:'POST',redirect:'manual',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:'fixture@example.invalid',password:secret,confirm:secret})});assert.equal(setup.status,302,output);
 const cookie=setup.headers.get('set-cookie').split(';')[0],headers={cookie,origin,'content-type':'application/json'};
 const created=await fetch(origin+'/api/bots',{method:'POST',headers,body:JSON.stringify({name:'Private checked HTTP',cwd:root,provider:'codex',fallback:null})}),creation=await created.json();assert.equal(created.status,200,JSON.stringify(creation));
 const id=creation.bot.id;
 const sent=await fetch(origin+'/api/bot/send',{method:'POST',headers,body:JSON.stringify({id,text:assertion,sendId:'private-http-owner'})});assert.equal(sent.status,200,JSON.stringify(await sent.json()));
 for(let n=0;n<500&&!fs.existsSync(resultFile);n++){if(child.exitCode!==null)break;await delay(100);}
 assert.ok(fs.existsSync(resultFile),output+'\n'+fs.readFileSync(path.join(config,'bots',id,'bot.json'),'utf8'));
 const result=JSON.parse(fs.readFileSync(resultFile));
  t.diagnostic(JSON.stringify({fixture:'owner-report-http',endedReceiver,exclusiveLaunch,elapsedMs:Date.now()-fixtureStarted,dispatchCode:result.dispatch?.code??null,assignment:output.split('\n').filter(line=>line.startsWith('PRIVATE_ASSIGNMENT_DIAGNOSTIC ')).slice(-4)}));
 if(exclusiveLaunch){
  assert.equal(result.dispatch.ok,true,JSON.stringify(result)+'\n'+output);assert.equal(result.dispatch.received,false);assert.equal(result.retry.ok,false);
  const caller=JSON.parse(fs.readFileSync(endedCaller)),botFile=path.join(config,'bots',id,'bot.json'),read=()=>readBotState(path.dirname(botFile)); // S2.24: joined from the bot's stores
  for(let n=0;n<100&&read().inflight;n++)await delay(25);assert.equal(read().inflight,undefined);assert.throws(()=>process.kill(caller.pid,0),/ESRCH|No such process/);
  const request=JSON.parse(fs.readFileSync(path.join(requestDir,result.dispatch.requestId+'.request.json'))),intent=read().ownerAssignments[caller.assignmentId].reportIntent,e=JSON.parse(intent.core.launchEnvelopeJson);
  activePaneId=request.paneId;activeRun=randomUUID();status();
  fs.writeFileSync(workspacePath,JSON.stringify({groups:[{id:'private-project',name:'Private project',projectRoot:root}],tabs:[{id:request.tabId,terminals:[{id:activePaneId,paneId:'worker',initialCwd:root}]}]}));
  const nativeReceipt={version:1,authorityId:e.authorityId,requestId:e.requestId,assignmentId:e.claimId,coreSha256:intent.coreSha256,tabId:e.tabId,paneId:e.paneId,projectId:e.projectId,cwd:e.checkout,runtimeRunId:activeRun,managedAgent:{version:1,provider:'codex',task:e.task},argvSubmitted:true,received:false};
  const row=(type,payload)=>JSON.stringify({type,payload,timestamp:new Date().toISOString()})+'\n';
  fs.writeFileSync(transcript,row('session_meta',{id:sessionId,cli_version:'0.164.0',history_mode:'legacy'})+row('event_msg',{type:'task_started',turn_id:'initial-http-work'})+row('response_item',{type:'message',role:'user',content:[{type:'input_text',text:e.task}]})+row('event_msg',{type:'user_message',message:e.task})+row('event_msg',{type:'task_complete',turn_id:'initial-http-work',last_agent_message:assertion}));
  fs.writeFileSync(path.join(requestDir,e.requestId+'.result.json'),JSON.stringify({requestId:e.requestId,completedAt:Date.now(),ok:true,launched:true,received:false,childPaneId:e.paneId,launchReceipt:nativeReceipt}),{mode:0o600});
  const old=await fetch(origin+'/api/bot/assignment/report',{method:'POST',headers:caller.headers,body:JSON.stringify({assignmentId:caller.assignmentId})});assert([401,409].includes(old.status));
  for(let n=0;n<450&&read().ownerAssignments[caller.assignmentId].report.state!=='delivered';n++)await delay(100);
  const saved=read().ownerAssignments[caller.assignmentId];assert.equal(saved.launchObservation?.sessionBinding?.firstInput.turnId,'initial-http-work',JSON.stringify(saved.reportObservation)+'\n'+output);assert.equal(saved.report.state,'delivered',JSON.stringify({observation:saved.reportObservation,attempt:saved.receiverAttempt,policy:saved.reportIntent.core.checkPolicy,grant:saved.reportIntent.core.reportOnlyGrant,revocation:saved.receiverRevocation,current:((b)=>({paused:b.paused,inflight:b.inflight,blocked:b.blocked,retry:b.retry,provider:b.provider,active:b.active,fallback:b.fallback,sessions:b.sessions,helperStop:b.helperStop,reportStop:b.coordinationReportStopId,claim:b.ownerTaskReturn}))(read())})+'\n'+output);
  const rows=fs.readFileSync(path.join(config,'bots',id,'chat.jsonl'),'utf8').trim().split('\n').map(JSON.parse);assert.equal(rows.filter(row=>row.checkedOwnerReport).length,1);assert.equal(rows.find(row=>row.checkedOwnerReport).text,`Checked: ${assertion}`);
  assert.equal(fs.readFileSync(parentRuns,'utf8').trim().split('\n').length,1);assert.equal(requests.some(request=>['writeSession','writeAgentSession','createSession','ensureSession'].includes(request.type)),false);assert.equal(saved.reportIntent.coreSha256,intent.coreSha256);return result;
 }
 if(exclusiveProbe){
  assert.equal(result.attributed.status,409,JSON.stringify(result));assert.equal(result.attributed.code,'dispatch_invalid',JSON.stringify(result));
  assert.equal(result.status,409,JSON.stringify(result));assert.equal(result.code,'exclusive_launch_snapshot_unavailable',JSON.stringify(result));
  assert.equal(requests.some(request=>['writeSession','writeAgentSession','createSession','ensureSession','exclusiveOwnerLaunch'].includes(request.type)),false,'unsupported keeper cannot cause a launch or input fallback');
  const state=JSON.parse(fs.readFileSync(path.join(config,'bots',id,'bot.json')));assert.equal(Object.keys(state.ownerAssignments||{}).length,0,'no debt is invented without exact native authority');return result;
 }
 assert.equal(result.dispatch.ok,true,JSON.stringify(result));assert.equal(result.retry.ok,false);
 if(endedReceiver){
  const caller=JSON.parse(fs.readFileSync(endedCaller)),botFile=path.join(config,'bots',id,'bot.json'),read=()=>readBotState(path.dirname(botFile)); // S2.24: joined from the bot's stores
  for(let n=0;n<100&&read().inflight;n++)await delay(25);
  assert.equal(read().inflight,undefined,'original parent turn truly ended');
  assert.throws(()=>process.kill(caller.pid,0),/ESRCH|No such process/,'original synthetic parent process exited');
  const old=await fetch(origin+'/api/bot/assignment/report',{method:'POST',headers:caller.headers,body:JSON.stringify({assignmentId:caller.assignmentId})});
  assert([401,409].includes(old.status),'old caller cannot acquire receiver authority');
  assert.equal(read().ownerAssignments[caller.assignmentId].report.state,'owed');
  for(let n=0;n<400&&read().ownerAssignments[caller.assignmentId].report.state!=='delivered';n++)await delay(100);
  const record=read().ownerAssignments[caller.assignmentId];
  assert.equal(record.reportObservation?.resultCompleteness,'complete','passive observation survives the ended original caller');
   // Wait for the actual legacy sweep, not a second event: typed follows have
   // one completion producer. Its diagnostic receipt proves that the competing
   // scheduler ran before checking that it created neither an event nor a wake.
  const completions=()=>Object.values(read().helperEvents||{}).filter(event=>event.identity?.kind==='completion'&&event.identity.turnId==='http-exact-work');
   const helper=JSON.parse(fs.readFileSync(path.join(config,'bots',id,'helpers.json'))).find(row=>row.followAssignment?.claimId===caller.assignmentId);
   assert.ok(helper,'exact typed helper enrollment exists');
   const swept=()=>{
    try{return fs.readFileSync(path.join(config,'followed-trace.jsonl'),'utf8').trim().split('\n').some(line=>{
     const split=line.indexOf(' '),at=Number(line.slice(0,split)),trace=JSON.parse(line.slice(split+1));
     return at>=helper.at&&trace.bot===id&&trace.pane===helper.paneId.slice(-8)&&trace.available===true&&trace.state==='idle';
    });}catch{return false;}
   };
   for(let n=0;n<600&&!swept();n++)await delay(100);
   assert.equal(swept(),true,'legacy scheduler observed this enrolled finished helper');await delay(1500);
   assert.equal(completions().length,1,'one typed completion producer owns the finished turn');
   assert.deepEqual(completions()[0].identity,record.reportObservation.identity,'the receipt is the exact assigned completion, not a timestamp duplicate');
   assert.equal(completions()[0].state,'observed','the checked receiver owns this turn; no parent wake is queued');
  assert.equal(fs.readFileSync(parentRuns,'utf8').trim().split('\n').length,1,'receiver never starts another model');
  assert.equal(requests.filter(request=>request.type==='writeAgentSession').length,2,'receiver never replays terminal input');
  assert.equal(record.report.state,'delivered','prospectively admitted report-only receiver must deliver after original caller exit; '+JSON.stringify({receiverAttempt:record.receiverAttempt,bot:((b)=>({paused:b.paused,inflight:b.inflight,blocked:b.blocked,retry:b.retry,provider:b.provider,active:b.active,sessions:b.sessions}))(read())})+'\n'+output);
  const rows=fs.readFileSync(path.join(config,'bots',id,'chat.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.filter(row=>row.checkedOwnerReport).length,1,'exactly one checked row reaches original chat');
  assert.equal(rows.find(row=>row.checkedOwnerReport).text,`Checked: ${assertion}`);
  return {...result,endedReceiver:true,delivered:true};
 }
 assert.equal(result.observed,true,JSON.stringify(result)+'\n'+output);
 assert.equal(result.forged.status,409);assert.equal(result.forged.ok,false);assert.match(result.forged.message,/Exact assignment identity/);
 assert.equal(result.early.exit,3);assert.equal(result.early.state,'owed');assert.equal(result.extra.exit,3);
 assert.equal(result.report.exit,0);assert.equal(result.repeated.exit,0);
 assert.equal(result.report.ok,true,JSON.stringify(result));assert.equal(result.repeated.messageId,result.report.messageId);
 const rows=fs.readFileSync(path.join(config,'bots',id,'chat.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(rows.filter(row=>row.checkedOwnerReport).length,1);assert.equal(requests.filter(request=>request.type==='writeAgentSession').length,2);
 assert.equal(requests.some(request=>['writeSession','createSession','closeSession'].includes(request.type)),false);
 return result;
}
