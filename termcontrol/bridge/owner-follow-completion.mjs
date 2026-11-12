import fs from 'node:fs';
import crypto from 'node:crypto';
import { transcriptPath, completionLifecycle } from './adapters/codex.mjs';

const uuid=value=>typeof value==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const sha=text=>crypto.createHash('sha256').update(text).digest('hex');
const nonempty=value=>typeof value==='string' && value.length>0;
const modelInputText=p=>p?.type==='message' && Array.isArray(p.content) && p.content.length===1
 && p.content[0]?.type==='input_text' && typeof p.content[0].text==='string' ? p.content[0].text : null;
const contextProvenances=new Set(['developer_instructions','skills','agents_md','harness','tool']);
const attributedContext=p=>{
 const parts=p?.content,metadata=p?.internal_chat_message_metadata_passthrough?.content_item_metadata;
 return Array.isArray(parts) && parts.length>0 && Array.isArray(metadata) && metadata.length===parts.length
  && metadata.every(item=>contextProvenances.has(item?.provenance?.type));
};
const plainLegacyInput=p=>['images','file_ids','local_images','audio','local_audio','image_order']
 .every(key=>p[key]==null || Array.isArray(p[key]) && p[key].length===0) && typeof p.message==='string' ? p.message : null;
const plainPaginatedInput=p=>Array.isArray(p?.item?.content) && p.item.content.length===1
 && p.item.content[0]?.type==='text' && typeof p.item.content[0].text==='string' ? p.item.content[0].text : null;
export const OWNER_FOLLOW_RESULT_MAX_BYTES=256*1024;
// Same physical first-record bound as the exact process/source observer.
export const OWNER_SESSION_HEADER_MAX_BYTES=256*1024;
export const ownerFollowEnrollmentKey=a=>JSON.stringify([a.paneId,a.id,'codex',a.sessionId]);
export function validOwnerFollowAssignment(helper,pane) {
 const a=helper?.followAssignment,c=a?.checkpoint,p=helper?.parentCaller;
 return Boolean(helper?.followed===true && !helper.ended && a?.version===1 && a.kind==='owner-follow-delivery-v1' && a.accepted===true
  && uuid(a.id) && uuid(a.claimId) && uuid(a.generationId) && uuid(a.issuingTurnId)
  && /^[0-9a-f]{12}$/.test(a.botId||'') && nonempty(a.ownerMessageId)
  && Array.isArray(a.requestIds) && a.requestIds.length>0 && a.requestIds.length<=100
  && a.requestIds.every(id=>/^R-\d+$/.test(id)) && new Set(a.requestIds).size===a.requestIds.length
  && /^D-[0-9a-f]{8}$/.test(a.deliveryId||'') && /^[0-9a-f]{64}$/.test(a.framedSha256||'')
  && helper.provider==='codex' && a.provider==='codex' && pane?.provider==='codex'
  && nonempty(a.sessionId) && helper.sessionId===a.sessionId && pane.sessionId===a.sessionId
  && helper.paneId===a.paneId && pane.id===a.paneId
  && p?.generationId===a.generationId && p.issuingTurnId===a.issuingTurnId && p.taskClaimId===a.claimId
  && /^\d+:\d+$/.test(c?.source||'') && Number.isSafeInteger(c.cursor) && c.cursor>0
  && (c.activeTurn===null || nonempty(c.activeTurn)));
}

/** Exact prospective input-to-turn receipt. No text/token/time heuristic grants a return.
 * A post-checkpoint exact input must belong to a known started turn. Earlier
 * unrelated inputs are allowed; any input after the match makes completion unknown.
 */
export function readOwnerFollowCompletion(helper,pane,{file=transcriptPath(pane,{unique:true}),initialInputBinding=null}={}) {
 const refuse=reason=>({unresolved:reason});
 if(!validOwnerFollowAssignment(helper,pane) || !file)return refuse('Exact follow assignment or session is unavailable.');
 const a=helper.followAssignment,c=a.checkpoint;let fd;
 try {
  fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  const stat=fs.fstatSync(fd),source=`${stat.dev}:${stat.ino}`;
  if(!stat.isFile() || source!==c.source || stat.size<c.cursor || stat.size-c.cursor>8*1024*1024)return refuse('Follow lifecycle source changed or exceeds the bounded checkpoint.');
  const head=Buffer.alloc(Math.min(stat.size,OWNER_SESSION_HEADER_MAX_BYTES));if(fs.readSync(fd,head,0,head.length,0)!==head.length)return refuse('Session header read is incomplete.');
  const end=head.indexOf(10);if(end<0)return refuse('Session header is incomplete.');
  const header=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(head.subarray(0,end)));
  if(header.type!=='session_meta' || header.payload?.id!==a.sessionId)return refuse('Exact session header does not match.');
   const mode=header.payload.history_mode;
   if(mode!==undefined && !['legacy','paginated'].includes(mode))return refuse('Follow history mode is unsupported.');
    if(initialInputBinding){
     const binding=initialInputBinding;
     if(c.activeTurn!==null || c.activeStartedAt!==null || c.cursor!==end+1
      || binding.source!==source || binding.cursor!==c.cursor || binding.headerSha256!==sha(head.subarray(0,end+1))
      || binding.cliVersion!=='0.164.0' || header.payload.cli_version!==binding.cliVersion
      || !['legacy','paginated'].includes(binding.historyMode) || mode!==binding.historyMode)
      return refuse('Initial input source or supported producer does not match its physical header binding.');
    }
  const prior=Buffer.alloc(1);if(fs.readSync(fd,prior,0,1,c.cursor-1)!==1)return refuse('Follow boundary read is incomplete.');
  if(prior[0]!==10)return refuse('Follow checkpoint is not a complete record boundary.');
  const bytes=Buffer.alloc(stat.size-c.cursor);if(fs.readSync(fd,bytes,0,bytes.length,c.cursor)!==bytes.length)return refuse('Follow lifecycle read is incomplete.');
   let cursor=0,active=c.activeTurn,started=c.activeStartedAt??null,candidate=null,completion=null,pendingInput=null;
  const seen=new Set(active?[active]:[]);
  while(cursor<bytes.length){
   const newline=bytes.indexOf(10,cursor);if(newline<0)return refuse('Follow lifecycle has a partial record.');
   const length=newline-cursor;if(length>4*1024*1024)return refuse('Follow lifecycle record exceeds the read bound.');
   const offset=c.cursor+cursor,record=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(cursor,newline)));
   cursor=newline+1;if(length>1024*1024 && record?.type!=='compacted')return refuse('Follow lifecycle event exceeds the read bound.');
    if(initialInputBinding && (record?.type==='session_meta' || record?.type==='compacted' && !candidate))
     return refuse('Initial input history was reset or contains another session header.');
   const p=record.payload;
   const syntheticInput=record.type==='event_msg' && p?.type==='user_message';
   const providerInput=record.type==='response_item' && p?.role==='user';
    const paginatedInput=record.type==='event_msg' && p?.type==='item_completed' && p.item?.type==='UserMessage';
    if(mode!==undefined && (syntheticInput || providerInput || paginatedInput)){
      if(initialInputBinding && !active && !candidate && pendingInput===null && providerInput && attributedContext(p))continue;
     if(!active)return refuse('Follow input has no active turn.');
     if(candidate)return refuse('Follow lifecycle contains input after its exact match.');
     if(providerInput){
      // Declared Codex history saves model context before its canonical user
      // event. Explicit non-user attribution cannot create an input receipt.
      if(pendingInput===null && attributedContext(p))continue;
      if(pendingInput!==null)return refuse('Follow lifecycle contains multiple unpaired model inputs.');
      pendingInput=modelInputText(p);
      if(pendingInput===null)return refuse('Follow model input is not supported plain text.');
      continue;
     }
     if(mode==='legacy' && !syntheticInput || mode==='paginated' && !paginatedInput)return refuse('Follow user event contradicts its declared history mode.');
     if(paginatedInput && (p.thread_id!==a.sessionId || p.turn_id!==active || !nonempty(p.item.id)))return refuse('Follow user event belongs to another thread or turn.');
     const text=syntheticInput?plainLegacyInput(p):plainPaginatedInput(p);
     if(text===null || pendingInput===null || text!==pendingInput)return refuse('Follow canonical input does not match its single model input.');
     pendingInput=null;
     if(sha(text)===a.framedSha256){
      if(!Number.isFinite(Date.parse(started)))return refuse('Exact follow input has no known started turn.');
      candidate={turnId:active,inputOffset:offset,inputSha256:a.framedSha256,startedAt:started};
      }else if(initialInputBinding)return refuse('The first actual input is not the reserved task.');
     continue;
    }
   if(syntheticInput || providerInput){
    if(!active)return refuse('Follow input has no active turn.');
    if(candidate)return refuse('Follow lifecycle contains input after its exact match.');
    const text=syntheticInput?p.message:
     p.type==='message' && Array.isArray(p.content) && p.content.length===1
      && p.content[0]?.type==='input_text'?p.content[0].text:null;
    if(typeof text==='string' && sha(text)===a.framedSha256){
     if(!Number.isFinite(Date.parse(started)))return refuse('Exact follow input has no known started turn.');
     candidate={turnId:active,inputOffset:offset,inputSha256:a.framedSha256,startedAt:started};
    }
    continue;
   }
   if(record.type!=='event_msg')continue;
   if(p?.type==='task_started'){
     if(pendingInput!==null)return refuse('Follow turn starts with an unpaired input.');
     if(initialInputBinding && !candidate && seen.size>0)return refuse('The initial input did not belong to the first turn.');
    if(!nonempty(p.turn_id) || active!==null || seen.has(p.turn_id))return refuse('Follow lifecycle has ambiguous turn ordering.');
    active=p.turn_id;started=record.timestamp;seen.add(active);
   }else if(p?.type==='task_complete'){
     if(pendingInput!==null)return refuse('Follow turn completes with an unpaired input.');
     if(initialInputBinding && !candidate)return refuse('The first turn completed without the reserved input.');
    if(!nonempty(p.turn_id) || p.turn_id!==active)return refuse('Follow completion has no matched start.');
    if(candidate?.turnId===active){
     if(completion || !Number.isFinite(Date.parse(record.timestamp)) || Date.parse(record.timestamp)<Date.parse(started))return refuse('Follow completion is ambiguous.');
     if(typeof p.last_agent_message!=='string')return refuse('Exact follow result is missing or non-text.');
     const text=p.last_agent_message,byteLength=Buffer.byteLength(text,'utf8');
     if(byteLength>OWNER_FOLLOW_RESULT_MAX_BYTES)return refuse('Exact follow result exceeds the full-result bound.');
     const resultCapture={version:1,completeness:'complete',text,sha256:sha(text),byteLength,assignmentId:a.id,sessionId:a.sessionId,turnId:active,source,completionOffset:offset,completionCursor:c.cursor+cursor};
     completion={turnId:active,cursor:c.cursor+cursor,source:`${file}:${offset}`,startedAt:started,completedAt:record.timestamp,result:text.slice(0,2048),resultCapture};
    }
    active=null;started=null;
   }
  }
  const after=fs.fstatSync(fd),current=fs.lstatSync(file);
  if(!current.isFile() || current.isSymbolicLink() || current.dev!==stat.dev || current.ino!==stat.ino
    || after.dev!==stat.dev || after.ino!==stat.ino || after.size!==stat.size || after.mtimeMs!==stat.mtimeMs || after.ctimeMs!==stat.ctimeMs)return refuse('Follow lifecycle changed during observation.');
   if(pendingInput!==null)return refuse('Follow lifecycle ends with an unpaired input.');
    const initial=initialInputBinding && candidate ? {receipt:{version:1,source,headerCursor:c.cursor,headerSha256:initialInputBinding.headerSha256,
     cliVersion:initialInputBinding.cliVersion,historyMode:mode,turnId:candidate.turnId,inputOffset:candidate.inputOffset,inputSha256:candidate.inputSha256,startedAt:candidate.startedAt}} : {};
    if(initialInputBinding && candidate && !completion)return {source,cursor:stat.size,activeTurn:active,...initial};
   if(!completion)return {source,cursor:stat.size,activeTurn:active,unresolved:'Exact follow input completion is not yet proven.'};
    return {source,cursor:stat.size,activeTurn:active,...initial,completion,proof:{assignmentId:a.id,deliveryId:a.deliveryId,source,inputOffset:candidate.inputOffset,inputSha256:candidate.inputSha256,turnId:completion.turnId,startedAt:completion.startedAt,completedAt:completion.completedAt,completionOffset:completion.resultCapture.completionOffset,completionCursor:completion.cursor}};
 }catch{return refuse('Follow lifecycle is unreadable or malformed.');}
 finally{if(fd!==undefined)fs.closeSync(fd);}
}

/** Observation only: the caller must independently bind the fresh process and
 * immutable launch. Neither this parser input nor its receipt grants a return. */
export function readOwnerInitialInput(helper,pane,{file,headerBinding}={}){
 if(!headerBinding || typeof headerBinding!=='object' || Array.isArray(headerBinding))return {unresolved:'Exact initial header binding is required.'};
 return readOwnerFollowCompletion(helper,pane,{file,initialInputBinding:headerBinding});
}

/** Content integrity and exact receipt binding only; never a correctness verdict. */
export function validOwnerFollowResultCapture(helper,proof,identity,capture) {
 const a=helper?.followAssignment;
 return Boolean(validOwnerFollowProof(helper,proof,identity) && capture?.version===1 && capture.completeness==='complete'
  && typeof capture.text==='string' && Buffer.byteLength(capture.text,'utf8')<=OWNER_FOLLOW_RESULT_MAX_BYTES
  && capture.byteLength===Buffer.byteLength(capture.text,'utf8') && capture.sha256===sha(capture.text)
  && capture.assignmentId===a.id && capture.sessionId===a.sessionId && capture.turnId===identity.turnId
  && capture.source===proof.source && Number.isSafeInteger(capture.completionOffset)
  && capture.completionOffset>proof.inputOffset && capture.completionOffset===proof.completionOffset
  && capture.completionCursor===proof.completionCursor && capture.completionCursor>capture.completionOffset);
}

/** Validate only host-recorded proof; this does not grant a continuation. */
export function validOwnerFollowProof(helper,proof,identity) {
 const a=helper?.followAssignment;
 return Boolean(validOwnerFollowAssignment(helper,{id:helper?.paneId,provider:helper?.provider,sessionId:helper?.sessionId})
  && identity?.kind==='completion' && identity.botId===a.botId && identity.paneId===a.paneId
  && identity.provider==='codex' && identity.sessionId===a.sessionId && identity.incarnation===a.id
  && nonempty(identity.turnId) && proof?.assignmentId===a.id && proof.deliveryId===a.deliveryId
  && proof.source===a.checkpoint.source && proof.inputSha256===a.framedSha256 && proof.turnId===identity.turnId
  && Number.isSafeInteger(proof.inputOffset) && proof.inputOffset>=a.checkpoint.cursor
  && Number.isSafeInteger(proof.completionCursor) && proof.completionCursor>proof.inputOffset
  && Number.isFinite(Date.parse(proof.startedAt)) && Number.isFinite(Date.parse(proof.completedAt))
  && (identity.turnId!==a.checkpoint.activeTurn || proof.startedAt===a.checkpoint.activeStartedAt)
  && Date.parse(proof.completedAt)>=Date.parse(proof.startedAt));
}

/** Reach a fixed initial EOF using the existing lifecycle parser, never a visible tail. */
export function captureOwnerFollowCheckpoint(pane,{file=transcriptPath(pane,{unique:true}),readLifecycle=completionLifecycle}={}) {
 const refuse=reason=>({unresolved:reason});let fd;
 if(pane?.provider!=='codex' || !pane.sessionId || !file)return refuse('Exact follow session is unavailable.');
 try {
  fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);const initial=fs.fstatSync(fd);
  if(!initial.isFile() || initial.size>64*1024*1024)return refuse('Follow checkpoint exceeds the bounded lifecycle scan.');
  const source=`${initial.dev}:${initial.ino}`,head=Buffer.alloc(Math.min(initial.size,OWNER_SESSION_HEADER_MAX_BYTES));
  if(fs.readSync(fd,head,0,head.length,0)!==head.length)return refuse('Follow session header is incomplete.');
  const newline=head.indexOf(10);if(newline<0)return refuse('Follow session header is incomplete.');
  const first=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(head.subarray(0,newline)));
  if(first.type!=='session_meta' || first.payload?.id!==pane.sessionId)return refuse('Follow session header does not match.');
  let checkpoint={source,cursor:0,activeTurn:null,activeStartedAt:null,initializing:true,enrollmentEnd:initial.size};
  for(let page=0;page<256;page++){
   const observed=readLifecycle(pane,checkpoint,file);
   if(observed.unresolved || observed.source!==source || !Number.isSafeInteger(observed.cursor)
     || observed.cursor<checkpoint.cursor || observed.cursor>initial.size || observed.endBoundary!==initial.size
     || observed.more && observed.cursor===checkpoint.cursor)return refuse(observed.unresolved||'Follow checkpoint source or cursor changed.');
   checkpoint={source,cursor:observed.cursor,activeTurn:observed.activeTurn,activeStartedAt:observed.activeStartedAt,initializing:true,enrollmentEnd:initial.size};
   if(!observed.more){
    const current=fs.lstatSync(file),original=fs.fstatSync(fd);
    if(checkpoint.cursor!==initial.size || current.isSymbolicLink() || current.dev!==initial.dev || current.ino!==initial.ino
      || original.size<initial.size || current.size<initial.size)return refuse('Follow lifecycle changed before its checkpoint was complete.');
    return {source,cursor:checkpoint.cursor,activeTurn:checkpoint.activeTurn,activeStartedAt:checkpoint.activeStartedAt};
   }
  }
  return refuse('Follow checkpoint page budget was exhausted.');
 }catch{return refuse('Follow checkpoint is unreadable or malformed.');}
 finally{if(fd!==undefined)fs.closeSync(fd);}
}
