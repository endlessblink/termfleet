import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {loadStrictRequirementsSnapshot} from './bot-requirements-command.mjs';
import {withFileMutationLock} from '../../scripts/lib/helper-history.mjs';
import {ownerReportSourceBinding,ownerReportSourcesDigest} from './owner-report-source.mjs';
import {createReportOnlyGrant} from './owner-report-recovery.mjs';
import {onRecord} from './chat-store.mjs';
import {buildOwnerLaunchSourceProfile,ownerLaunchTask} from './owner-launch-profile.mjs';
import {resolveProject} from './projects.mjs';
import {observeProviderPresence} from './inventory.mjs';
import {readOwnerInitialInput,OWNER_SESSION_HEADER_MAX_BYTES} from './owner-follow-completion.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const digest=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)&&value!=='00000000-0000-0000-0000-000000000000';
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.split(',').sort().join(',');
const ids=value=>Array.isArray(value)&&value.length>0&&value.length<=100&&value.every(id=>/^R-\d+$/.test(id))&&new Set(value).size===value.length;
const hashes=value=>Array.isArray(value)&&value.length<=8192&&value.every(digest);
const envelopeKeys='version,kind,authorityId,callerReceiptRef,botId,generationId,issuingTurnId,callerSessionId,ownerAuthorityRevision,claimId,ownerMessageId,requestIds,requestId,tabId,paneId,projectId,checkout,task,deliveryId,framedSha256,claimJson,helperStopJson,reportStopId,questionRowSha256s,ownerRowSha256,requestEventSha256s,createdAt,expiresAt';

/** Complete immutable bytes, never a cached workspace or a visible tail. */
export function readOwnerLaunchSource(file,{maxBytes=64*1024*1024,jsonl=false}={}){
 let fd;
 try{
  fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);const before=fs.fstatSync(fd);
  if(!before.isFile()||before.size>maxBytes||before.uid!==process.getuid()||before.nlink!==1||(before.mode&0o022)!==0)throw Error('Selected launch source is unavailable.');
  const bytes=fs.readFileSync(fd),text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),after=fs.fstatSync(fd),current=fs.lstatSync(file);
  if(bytes.length!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs
   ||!current.isFile()||current.isSymbolicLink()||current.dev!==before.dev||current.ino!==before.ino||current.uid!==before.uid||current.mode!==before.mode||current.nlink!==1
   ||current.size!==after.size||current.mtimeMs!==after.mtimeMs||current.ctimeMs!==after.ctimeMs||jsonl&&!text.endsWith('\n'))throw Error('Selected launch source changed or is incomplete.');
  return {text,sha256:hash(bytes)};
 }finally{if(fd!==undefined)fs.closeSync(fd);}
}

/** Exact raw-event selector mirrored by native verification. Caller holds the
 * ledger lock. Related scope is the existing non-transitive briefItems relation. */
export function ownerLaunchRequestSources({dir,requestIds,botId,claimId,paneId,deliveryId}){
 if(!ids(requestIds))throw Error('Exact canonical request IDs are required.');
 const raw=readOwnerLaunchSource(path.join(dir,'ledger.jsonl'),{jsonl:true}),snapshot=loadStrictRequirementsSnapshot(dir);
 if(raw.sha256!==snapshot.sha256||requestIds.some(id=>snapshot.quarantine.requestIds.includes(id)))throw Error('Canonical request source changed or is quarantined.');
 const items=snapshot.ledger.items,named=requestIds.map(id=>items.get(id));
 if(named.some(row=>!row||typeof row.project!=='string'||['dropped','context'].includes(row.status)))throw Error('Selected requests are unavailable.');
 const topics=new Set(named.flatMap(row=>row.topics)),projects=new Set(named.map(row=>row.project));
 const related=[...items.values()].filter(row=>!requestIds.includes(row.id)&&projects.has(row.project)&&row.topics.some(topic=>topics.has(topic)));
 const expanded=new Set([...requestIds,...related.map(row=>row.id)]),selectedTopics=new Set([...named,...related].flatMap(row=>row.topics)),requestEventSha256s=[];
 for(const line of raw.text.split('\n').filter(Boolean)){
  const event=JSON.parse(line),own=event.e==='assign'&&requestIds.includes(event.id)&&event.by===`bot:${botId}:owner-dispatch:${claimId}`&&event.pane===paneId&&event.delivery===deliveryId;
  if(!own&&(expanded.has(event.id)||['topic-meta','topic-alias'].includes(event.e)&&selectedTopics.has(event.topic)||event.e==='archive-stale'))requestEventSha256s.push(hash(line));
 }
 if(!requestEventSha256s.length||!hashes(requestEventSha256s))throw Error('Bounded request event coverage is unavailable.');
 return {requestEventSha256s,brief:{named,open:related.filter(row=>!row.locked&&!['done','dropped','context','answered'].includes(row.status)),locked:related.filter(row=>row.locked)}};
}

/** Original raw row hashes. The caller separately verifies signed owner words. */
export function ownerLaunchChatSources(text,ownerMessageId){
 if(typeof text!=='string'||!text.endsWith('\n')||Buffer.byteLength(text)>64*1024*1024)throw Error('Complete owning chat is required.');
 const rows=text.split('\n').filter(Boolean).map(raw=>({raw,row:JSON.parse(raw)}));
 if(rows.some(({row})=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('Invalid owning chat.');
 const owner=rows.filter(({row})=>row.id===ownerMessageId),latest=rows.findLast(({row})=>row.role==='operator');
 if(owner.length!==1||owner[0]!==latest||latest.row.deleted||latest.row.from)throw Error('Unique current original owner row is required.');
 const questions=new Set(rows.filter(({row})=>row.role==='bot'&&row.question&&typeof row.id==='string').map(({row})=>row.id));
 const questionRowSha256s=rows.filter(({row})=>row.role==='bot'&&row.question||row.role==='question-resolution'&&questions.has(row.questionId)||row.role==='operator'&&questions.has(row.answerTo)||row.role==='terminal-ask').map(({raw})=>hash(raw));
 if(!hashes(questionRowSha256s))throw Error('Bounded question coverage is unavailable.');
 return {ownerRowSha256:hash(owner[0].raw),questionRowSha256s};
}

export function createExclusiveLaunchIntent(core){
 const copy=structuredClone(core),coreJson=JSON.stringify(copy),intent={version:2,kind:'owner-report-exclusive-launch-v2',core:copy,coreJson,coreSha256:hash(coreJson)};
 if(!validExclusiveLaunchIntent(intent))throw Error('Exact prospective exclusive launch identity is unavailable.');return intent;
}

/** Raw ordered identity stays immutable; argv ACK is not a first-input receipt. */
export function validExclusiveLaunchIntent(intent){
 try{
  if(!exact(intent,'version,kind,core,coreJson,coreSha256')||intent.version!==2||intent.kind!=='owner-report-exclusive-launch-v2'||typeof intent.coreJson!=='string'||Buffer.byteLength(intent.coreJson)>512*1024||JSON.stringify(intent.core)!==intent.coreJson||hash(intent.coreJson)!==intent.coreSha256)return false;
  const c=intent.core,a=c.assignment,e=JSON.parse(c.launchEnvelopeJson);
  if(!exact(c,'assignment,callerSessionId,ownerSources,requestSourcesSha256,requestSourceBinding,checkPolicy,reportOnlyGrant,stop,at,launchEnvelopeJson,launchEnvelopeSha256')
   ||!exact(a,'version,kind,id,botId,claimId,ownerMessageId,generationId,issuingTurnId,requestIds,paneId,provider,deliveryId,framedSha256')
   ||a.version!==1||a.kind!=='owner-exclusive-assignment-v1'||a.provider!=='codex'||!uuid(a.id)||!uuid(a.claimId)||!uuid(a.generationId)||!uuid(a.issuingTurnId)||!ids(a.requestIds)||!/^D-[0-9a-f]{8}$/.test(a.deliveryId)||!digest(a.framedSha256)||!/^[0-9a-f]{12}$/.test(a.botId)
   ||!exact(e,envelopeKeys)||JSON.stringify(e)!==c.launchEnvelopeJson||hash(c.launchEnvelopeJson)!==c.launchEnvelopeSha256||e.version!==1||e.kind!=='owner-report-exclusive-launch-v1'||!uuid(e.authorityId)||!uuid(e.requestId)||!uuid(e.tabId)||!digest(e.callerReceiptRef)
   ||e.paneId!==a.paneId||!new RegExp(`^terminal-${e.tabId}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$`).test(e.paneId)
   ||['botId','claimId','ownerMessageId','generationId','issuingTurnId','deliveryId','framedSha256'].some(key=>e[key]!==a[key])||!isDeepStrictEqual(e.requestIds,a.requestIds)||e.callerSessionId!==c.callerSessionId||!uuid(c.callerSessionId)
   ||!Number.isSafeInteger(e.ownerAuthorityRevision)||e.ownerAuthorityRevision<0||!Number.isSafeInteger(c.at)||c.at<=0||e.createdAt!==c.at||!Number.isSafeInteger(e.expiresAt)||e.expiresAt<=e.createdAt
   ||!hashes(e.questionRowSha256s)||!digest(e.ownerRowSha256)||!hashes(e.requestEventSha256s)||!e.requestEventSha256s.length||typeof e.task!=='string'||!e.task.trim()||e.task.startsWith('-')||e.task.includes('\0')||Buffer.byteLength(e.task)>128*1024||hash(e.task)!==a.framedSha256
   ||!exact(c.stop,'report,helper')||c.stop.report!==e.reportStopId||JSON.stringify(c.stop.helper)!==e.helperStopJson||!Array.isArray(c.ownerSources)||c.ownerSources.length!==1||c.ownerSources[0].messageId!==a.ownerMessageId||!digest(c.ownerSources[0].sha256)||!digest(c.ownerSources[0].receiptSha256)||!digest(c.requestSourcesSha256))return false;
  const claim=JSON.parse(e.claimJson);return claim?.claimId===a.claimId&&claim.messageId===a.ownerMessageId&&isDeepStrictEqual(claim.requestIds,a.requestIds)&&!claim.ownerBatch&&!claim.questionContinuation;
 }catch{return false;}
}

export function validExclusiveLaunchReceipt(intent,receipt){
 if(!validExclusiveLaunchIntent(intent)||!exact(receipt,'version,authorityId,requestId,assignmentId,coreSha256,tabId,paneId,projectId,cwd,runtimeRunId,managedAgent,argvSubmitted,received'))return false;
 const e=JSON.parse(intent.core.launchEnvelopeJson);
 return receipt.version===1&&receipt.authorityId===e.authorityId&&receipt.requestId===e.requestId&&receipt.assignmentId===e.claimId&&receipt.coreSha256===intent.coreSha256&&receipt.tabId===e.tabId&&receipt.paneId===e.paneId&&receipt.projectId===e.projectId&&receipt.cwd===e.checkout&&uuid(receipt.runtimeRunId)&&isDeepStrictEqual(receipt.managedAgent,{version:1,provider:'codex',task:e.task})&&receipt.argvSubmitted===true&&receipt.received===false;
}

/** Fixed desktop result only. It proves a fresh runtime launch, never input receipt. */
export function readExclusiveLaunchResult(intent,workspacePath,{now=Date.now()}={}){
 try{
  if(!validExclusiveLaunchIntent(intent))return null;
  const e=JSON.parse(intent.core.launchEnvelopeJson),dir=path.join(path.dirname(workspacePath),'child-requests'),stat=fs.lstatSync(dir);
  if(!stat.isDirectory()||stat.isSymbolicLink()||stat.uid!==process.getuid()||(stat.mode&0o022)!==0||fs.realpathSync(dir)!==path.resolve(dir))return null;
  const result=JSON.parse(readOwnerLaunchSource(path.join(dir,e.requestId+'.result.json'),{maxBytes:512*1024}).text);
  if(!exact(result,'requestId,completedAt,ok,launched,received,childPaneId,launchReceipt')||result.requestId!==e.requestId||result.ok!==true||result.launched!==true||result.received!==false||result.childPaneId!==e.paneId
   ||!Number.isSafeInteger(result.completedAt)||result.completedAt<e.createdAt||result.completedAt>now||!validExclusiveLaunchReceipt(intent,result.launchReceipt))return null;
  return structuredClone(result.launchReceipt);
 }catch{return null;}
}

/** Reobserve this native runtime's exact provider. No cwd/path discovery fallback. */
export function captureExclusiveLaunchSource(intent,nativeReceipt,pane,{observe=observeProviderPresence,now=Date.now()}={}){
 if(!validExclusiveLaunchReceipt(intent,nativeReceipt)||pane?.id!==nativeReceipt.paneId||pane.provider!=='codex'||pane.runtimeRunId!==nativeReceipt.runtimeRunId||!uuid(pane.sessionId))return null;
 const p=pane.providerPresence;
 if(!['running','unknown'].includes(p?.state)||p.runtimeRunId!==nativeReceipt.runtimeRunId||p.provider!=='codex'||p.sessionId!==pane.sessionId||!Number.isSafeInteger(p.rootPid)||p.rootPid<=0||!Number.isSafeInteger(p.observedAt)||p.observedAt>now||now-p.observedAt>3000)return null;
 // The fleet-wide scan may exhaust its shared budget before this exact pane.
 // Recheck only its native-receipt-bound root with a fresh bounded observation;
 // unknown is never itself a source receipt or permission to send input.
 let source=null;
 const observed=observe(pane,{pid:p.rootPid,runtimeRunId:p.runtimeRunId,alive:true},{now,onBoundSource:value=>{source=value;}});
 if(observed?.state!=='running'||!source||['rootPid','runtimeRunId','sessionId'].some(key=>observed[key]!==p[key])
  ||['rootPid','rootStartTime','pid','startTime','runtimeRunId','sessionId'].some(key=>source[key]!==observed[key]||p.state==='running'&&observed[key]!==p[key])
  ||source.cliVersion!=='0.164.0'||!['legacy','paginated'].includes(source.historyMode))return null;
 return source;
}

/** Saved observation is append-only evidence; the immutable core remains the
 * prospective report capability identity. A native argv ACK alone never projects. */
export function validExclusiveLaunchObservation(intent,observation){
 if(!validExclusiveLaunchIntent(intent)||!exact(observation,'version,nativeReceipt,sessionBinding')||observation.version!==1||!validExclusiveLaunchReceipt(intent,observation.nativeReceipt))return false;
 const b=observation.sessionBinding;if(b===null)return true;
 const p=b?.providerLifetime,c=b?.checkpoint,r=b?.firstInput;
 return Boolean(exact(b,'version,runtimeRunId,provider,sessionId,sourcePath,providerLifetime,checkpoint,firstInput')&&b.version===1&&b.runtimeRunId===observation.nativeReceipt.runtimeRunId&&b.provider==='codex'&&uuid(b.sessionId)
  &&typeof b.sourcePath==='string'&&path.isAbsolute(b.sourcePath)&&path.resolve(b.sourcePath)===b.sourcePath&&!b.sourcePath.includes('\0')&&!b.sourcePath.startsWith('/proc/')
  &&exact(p,'rootPid,rootStartTime,pid,startTime')&&[p.rootPid,p.pid].every(value=>Number.isSafeInteger(value)&&value>0)&&[p.rootStartTime,p.startTime].every(value=>/^\d+$/.test(value))
  &&exact(c,'source,cursor,activeTurn,activeStartedAt')&&/^\d+:\d+$/.test(c.source)&&Number.isSafeInteger(c.cursor)&&c.cursor>0&&c.cursor<=OWNER_SESSION_HEADER_MAX_BYTES&&c.activeTurn===null&&c.activeStartedAt===null
  &&exact(r,'version,source,headerCursor,headerSha256,cliVersion,historyMode,turnId,inputOffset,inputSha256,startedAt')&&r.version===1&&r.source===c.source&&r.headerCursor===c.cursor&&digest(r.headerSha256)&&r.cliVersion==='0.164.0'&&['legacy','paginated'].includes(r.historyMode)
  &&typeof r.turnId==='string'&&r.turnId.length>0&&r.turnId.length<=512&&Number.isSafeInteger(r.inputOffset)&&r.inputOffset>c.cursor&&r.inputSha256===intent.core.assignment.framedSha256&&Number.isFinite(Date.parse(r.startedAt)));
}

export function exclusiveLaunchProjection(record){
 const intent=record?.reportIntent,o=record?.launchObservation;
 if(!validExclusiveLaunchObservation(intent,o)||!o.sessionBinding)return null;
 const b=o.sessionBinding,a={...intent.core.assignment,kind:'owner-follow-delivery-v1',accepted:true,sessionId:b.sessionId,checkpoint:structuredClone(b.checkpoint)};
 const helper={paneId:a.paneId,provider:a.provider,sessionId:a.sessionId,followed:true,followAssignment:a,parentCaller:{generationId:a.generationId,issuingTurnId:a.issuingTurnId,taskClaimId:a.claimId}};
 return {assignment:a,helper,runtimeRunId:b.runtimeRunId,providerLifetime:structuredClone(b.providerLifetime),sourcePath:b.sourcePath,firstInput:structuredClone(b.firstInput)};
}

/** Existing passive cadence only: no input, launch, wake, report or retry effect. */
export function observeExclusiveLaunch(record,pane,{workspacePath,observe=observeProviderPresence,readInitial=readOwnerInitialInput,now=Date.now()}={}){
 const intent=record?.reportIntent;
 if(!validExclusiveLaunchIntent(intent))return {unresolved:'Saved exclusive launch identity is unverified.'};
 const prior=record.launchObservation;
 if(prior&&!validExclusiveLaunchObservation(intent,prior))return {unresolved:'Saved exclusive launch observation is unverified.'};
 if(prior?.sessionBinding)return {launchObservation:prior};
 const nativeReceipt=prior?.nativeReceipt??readExclusiveLaunchResult(intent,workspacePath,{now});
 if(!nativeReceipt)return {unresolved:'The exact native launch result is not available; task receipt remains unverified.'};
 const launchObservation={version:1,nativeReceipt,sessionBinding:null};
 const source=captureExclusiveLaunchSource(intent,nativeReceipt,pane,{observe,now});
 if(!source)return {launchObservation,unresolved:'The exact fresh provider process and supported session source are not verified.'};
 const a={...intent.core.assignment,kind:'owner-follow-delivery-v1',accepted:true,sessionId:pane.sessionId,checkpoint:{source:source.source,cursor:source.cursor,activeTurn:null,activeStartedAt:null}};
 const helper={paneId:a.paneId,provider:a.provider,sessionId:a.sessionId,followed:true,followAssignment:a,parentCaller:{generationId:a.generationId,issuingTurnId:a.issuingTurnId,taskClaimId:a.claimId}};
 const observed=readInitial(helper,pane,{file:source.target,headerBinding:{source:source.source,cursor:source.cursor,headerSha256:source.headerSha256,cliVersion:source.cliVersion,historyMode:source.historyMode}});
 const after=captureExclusiveLaunchSource(intent,nativeReceipt,pane,{observe,now});
 if(!observed?.receipt||!after||!isDeepStrictEqual(source,after))return {launchObservation,unresolved:observed?.unresolved||'The exact first input or source identity is not verified.'};
 launchObservation.sessionBinding={version:1,runtimeRunId:nativeReceipt.runtimeRunId,provider:'codex',sessionId:pane.sessionId,sourcePath:source.target,providerLifetime:{rootPid:source.rootPid,rootStartTime:source.rootStartTime,pid:source.pid,startTime:source.startTime},checkpoint:a.checkpoint,firstInput:observed.receipt};
 if(!validExclusiveLaunchObservation(intent,launchObservation))return {launchObservation:{version:1,nativeReceipt,sessionBinding:null},unresolved:'The exact first-input observation is unverified.'};
 return {launchObservation};
}

const refused=(code,message)=>({ok:false,code,message,received:false,notSent:true});
export function exclusiveLaunchListenerReady(workspacePath,now=Date.now()){
 try{
  const dir=path.join(path.dirname(workspacePath),'child-requests'),stat=fs.lstatSync(dir);
  if(!stat.isDirectory()||stat.isSymbolicLink()||stat.uid!==process.getuid()||(stat.mode&0o022)!==0||fs.realpathSync(dir)!==path.resolve(dir))return false;
  const listener=Number(readOwnerLaunchSource(path.join(dir,'.listener'),{maxBytes:128}).text.trim());
  const capability=JSON.parse(readOwnerLaunchSource(path.join(dir,'.project-launch'),{maxBytes:2048}).text);
  return capability.version===2&&capability.ownerExclusiveLaunchVersion===1&&[listener,capability.updatedAt].every(at=>Number.isSafeInteger(at)&&at>0&&at<=now&&now-at<=10000);
 }catch{return false;}
}
const syncFolder=dir=>{const fd=fs.openSync(dir,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}};
function publishOnce(dir,request){
 const destination=path.join(dir,request.requestId+'.request.json'),temporary=destination+'.'+randomUUID()+'.tmp';let fd;
 try{
  fd=fs.openSync(temporary,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);
  fs.writeFileSync(fd,JSON.stringify(request));fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
  // A hard link publishes a complete file without replacing any prior request.
  fs.linkSync(temporary,destination);fs.unlinkSync(temporary);syncFolder(dir);
 }finally{if(fd!==undefined)fs.closeSync(fd);try{fs.unlinkSync(temporary);}catch{}}
}

/** Host creates one prospective request; native independently rechecks current
 * canonical sources before consuming execution authority. No launch retry. */
export function createExclusiveOwnerLauncher({bots,workspacePath,callerOptions={},requestSnapshot,assertAdmission=()=>{},reportPolicyFor=()=>null,listenerReady=()=>false}){
 const active=new Set();
 return async(caller,body)=>{
  if(!exact(body,'assignmentId,projectId')||!uuid(body.assignmentId)||typeof body.projectId!=='string'||!body.projectId.trim()||body.projectId.length>512)return refused('exclusive_launch_invalid','Choose the exact current assignment and saved project.');
  const key=`${caller?.id}:${body.assignmentId}`;if(active.has(key))return refused('exclusive_launch_busy','This assignment already has a launch request. Nothing was replayed.');active.add(key);
  try{
   assertAdmission();
   // The keeper (desktop) reads the owner's words from the old chat file itself, so it cannot verify a bot whose chat is on the record.
   if(caller?.id&&onRecord(bots.folder(caller.id)))return refused('exclusive_launch_chat_on_record','This bot\'s chat is on the record, which the keeper cannot read yet. Nothing was started. Do not retry; tell Noam the helper could not be started and why.');
   const profile=buildOwnerLaunchSourceProfile({bots,callerOptions,workspacePath});
   const response=await requestSnapshot({type:'exclusiveOwnerSnapshot',version:1,callerReceiptRef:caller?.callerReceiptRef});assertAdmission();
   // 7 Nov: the keeper answers exclusive_source_unconfigured when this install never gave it the trusted launch source (config helperOwnerSource). That is a
   // different problem from a snapshot that does not match, and the bot must be able to say so instead of "could not verify" with the request left open.
   if(response?.ok===true&&response.value?.type==='error'&&response.value.message==='exclusive_source_unconfigured')
    return refused('exclusive_launch_not_configured','Starting a helper for an owner request is not switched on in this install: the keeper has no trusted launch source configured. Nothing was started. Do not retry; tell Noam the helper could not be started and why.');
   const snapshot=response?.ok===true&&response.value?.type==='exclusiveOwnerSnapshot'?response.value.snapshot:null,capture=snapshot?.capture;
   if(snapshot?.version!==1||!uuid(snapshot.authorityId)||!isDeepStrictEqual(snapshot.profile,profile)||capture?.ownerId!==caller?.id||capture.generationId!==caller.generationId
    ||capture.issuingTurnId!==caller.issuingTurnId||capture.callerReceiptRef!==caller.callerReceiptRef||capture.provider!=='codex'||capture.sessionId!==caller.sessionId
    ||!Number.isSafeInteger(capture.capturedAtMs)||capture.capturedAtMs>bots.now()||bots.now()-capture.capturedAtMs>3000)return refused('exclusive_launch_snapshot_unavailable','The keeper cannot verify this exact launch authority. Nothing was started.');
   const id=caller.id,chatFile=path.join(bots.folder(id),'chat.jsonl'),ledgerFile=path.join(bots.reqDir(),'ledger.jsonl');
   return withFileMutationLock(path.join(bots.dir,id+'.bot-write'),()=>bots.withChatMutation(id,()=>withFileMutationLock(ledgerFile,()=>withFileMutationLock(workspacePath,()=>withFileMutationLock(bots.providerState.file,()=>{
    assertAdmission();const admitted=bots.exclusiveOwnerLaunchCurrent(caller,body.assignmentId);
    if(!admitted)return refused('exclusive_launch_owner_refused','The exact original owner assignment is no longer available. Nothing was started.');
    const {bot,claim,grant,ownerSources}=admitted;
    if(bot.ownerAssignments?.[claim.claimId])return refused('exclusive_launch_already_reserved','The saved launch attempt is retained. Nothing was replayed.');
    if(!listenerReady())return refused('exclusive_launch_listener_unavailable','A compatible visible workspace is not ready. Nothing was started.');
    const workspace=JSON.parse(readOwnerLaunchSource(workspacePath,{maxBytes:8*1024*1024}).text),project=resolveProject(workspace,body.projectId);
    const requestId=randomUUID(),tabId=randomUUID(),paneId=`terminal-${tabId}-${randomUUID()}`,deliveryId=`D-${randomBytes(4).toString('hex')}`;
    const sources=ownerLaunchRequestSources({dir:bots.reqDir(),requestIds:claim.requestIds,botId:id,claimId:claim.claimId,paneId,deliveryId});
    const task=ownerLaunchTask({brief:sources.brief,delivery:deliveryId}),framedSha256=hash(task),at=bots.now();
    const chatSources=ownerLaunchChatSources(readOwnerLaunchSource(chatFile,{jsonl:true}).text,claim.messageId),stop={report:bot.coordinationReportStopId??null,helper:bot.helperStop??null};
    const envelope={version:1,kind:'owner-report-exclusive-launch-v1',authorityId:snapshot.authorityId,callerReceiptRef:caller.callerReceiptRef,botId:id,generationId:caller.generationId,issuingTurnId:caller.issuingTurnId,callerSessionId:caller.sessionId,
     ownerAuthorityRevision:bot.ownerAuthorityRevision??0,claimId:claim.claimId,ownerMessageId:claim.messageId,requestIds:[...claim.requestIds],requestId,tabId,paneId,projectId:project.id,checkout:project.cwd,task,deliveryId,framedSha256,claimJson:JSON.stringify(claim),helperStopJson:JSON.stringify(stop.helper),reportStopId:stop.report,...chatSources,requestEventSha256s:sources.requestEventSha256s,createdAt:at,expiresAt:Math.min(grant.expiresAt,at+30000)};
    // Keep the native schema's frozen order, including question rows before owner.
    const {questionRowSha256s,ownerRowSha256}=chatSources;
    const ordered={...envelope};delete ordered.ownerRowSha256;delete ordered.questionRowSha256s;delete ordered.requestEventSha256s;delete ordered.createdAt;delete ordered.expiresAt;
    Object.assign(ordered,{questionRowSha256s,ownerRowSha256,requestEventSha256s:sources.requestEventSha256s,createdAt:at,expiresAt:envelope.expiresAt});
    const assignment={version:1,kind:'owner-exclusive-assignment-v1',id:randomUUID(),botId:id,claimId:claim.claimId,ownerMessageId:claim.messageId,generationId:caller.generationId,issuingTurnId:caller.issuingTurnId,requestIds:[...claim.requestIds],paneId,provider:'codex',deliveryId,framedSha256};
    const items=new Map(sources.brief.named.map(row=>[row.id,row])),requestSourceBinding=ownerReportSourceBinding(items,claim.requestIds),checkPolicy=reportPolicyFor(sources.brief.named.map(row=>row.words))??null,launchEnvelopeJson=JSON.stringify(ordered);
    const reportIntent=createExclusiveLaunchIntent({assignment,callerSessionId:caller.sessionId,ownerSources,requestSourcesSha256:ownerReportSourcesDigest(items,claim.requestIds,requestSourceBinding,assignment),requestSourceBinding,checkPolicy,reportOnlyGrant:createReportOnlyGrant(checkPolicy,grant.providerSnapshot),stop,at,launchEnvelopeJson,launchEnvelopeSha256:hash(launchEnvelopeJson)});
    bot.ownerAssignments={...bot.ownerAssignments,[claim.claimId]:{version:1,reportIntent,dispatch:{version:1,state:'launch-attempted',attemptId:requestId},report:{version:1,state:'owed'}}};
    if(bots.writeHelperState(bot)!==true||!isDeepStrictEqual(bots.read(id)?.ownerAssignments?.[claim.claimId]?.reportIntent,reportIntent))throw Error('Prospective report reservation readback failed.');
    assertAdmission();if(!bots.exclusiveOwnerLaunchCurrent(caller,body.assignmentId)||!listenerReady())throw Error('Launch authority changed after reservation. The saved attempt remains owed.');
    const request={version:5,kind:'owner-exclusive-launch-v1',requestId,botId:id,assignmentId:claim.claimId,callerReceiptRef:caller.callerReceiptRef,coreSha256:reportIntent.coreSha256,tabId,paneId,projectId:project.id,cwd:project.cwd,createdAt:at};
    publishOnce(path.join(path.dirname(workspacePath),'child-requests'),request);
    return {ok:true,assignmentId:claim.claimId,reportIntentId:assignment.id,requestId,paneId,state:'reserved-unsent',received:false,message:'Reporting ownership and one visible launch request are saved. Task receipt and checked reporting remain unverified.'};
   })))));
  }catch{return refused('exclusive_launch_unverified','The launch could not be confirmed. Any saved attempt remains owed and must not be replayed.');}
  finally{active.delete(key);}
 };
}
