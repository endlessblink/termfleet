import {createHash} from 'node:crypto';
import {framedMessage,delegate,stateOf} from './orchestrate.mjs';
import {captureOwnerFollowCheckpoint} from './owner-follow-completion.mjs';
import {findOwnerWords} from './owner-words.mjs';
import {briefItems,briefBlock} from './requirements.mjs';
import {hasHeld as queueExists} from './held-messages.mjs';
import {agentInputRequest} from './agent-input.mjs';

const hash=text=>createHash('sha256').update(text).digest('hex');
const refused=(code,message,extra={})=>({ok:false,code,message,received:false,notSent:true,...extra});
const badControls=text=>/[\u0000-\u0008\u000b-\u001f\u007f]/.test(text);

/** Fixed host composition supplies these capabilities; none are request parameters.
 * This intentionally supports only awake, idle existing Codex sessions. A claimed
 * attempt never replays, including after zero-write failure or process restart.
 */
export function createOwnerReportDispatcher({bots,currentPanes,readPrompt,write,
 captureCheckpoint=captureOwnerFollowCheckpoint,hasHeld=queueExists,
  sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),assertAdmission=()=>{},reportPolicyFor=()=>null}) {
 const active=new Set();
 return async (caller,body)=>{
  if(!body || Object.keys(body).some(key=>!['assignmentId','paneId','deliveryId','requestIds','text','ownerWordsId'].includes(key))
    || !['assignmentId','paneId','deliveryId','requestIds','text'].every(key=>Object.hasOwn(body,key))
    || typeof body.text!=='string' || !body.text.trim() || Buffer.byteLength(body.text)>48*1024 || badControls(body.text)
    || typeof body.paneId!=='string' || body.paneId.length>256 || !/^D-[0-9a-f]{8}$/.test(body.deliveryId||'')
    || !Array.isArray(body.requestIds))return refused('dispatch_invalid','Invalid bounded assignment dispatch; nothing was sent.');
  const key=`${caller?.id}:${body.assignmentId}`;
  if(active.has(key))return refused('dispatch_busy','This assignment already has a host dispatch in progress. Nothing was replayed.');
  active.add(key);let binding,attemptId=null,writesAttempted=0;
  const finish=(state,reason)=>bots.finishOwnerReportDispatch(caller.id,body.assignmentId,attemptId,{state,reason});
  try {
   assertAdmission();
   const bot=bots.read(caller?.id),claim=bot?.ownerTaskReturn;
   if(!bot || caller.provider!=='codex' || caller.workflowScope?.kind!=='owner-request-v1' || body.assignmentId!==claim?.claimId
     || JSON.stringify(body.requestIds)!==JSON.stringify(claim.requestIds))return refused('dispatch_owner_refused','A current exact owner workflow is required. Nothing was sent.');
   const existing=bot.ownerAssignments?.[body.assignmentId];
   if(existing?.dispatch?.state && existing.dispatch.state!=='reserved-unsent')return refused('dispatch_already_claimed','The existing dispatch attempt is retained; no input was replayed.',{state:existing.dispatch.state,assignmentId:body.assignmentId,reportIntentId:existing.reportIntent?.core?.assignment?.id});
   let ownerWords=null;
   if(Object.hasOwn(body,'ownerWordsId')) {
    if(body.ownerWordsId!==claim.messageId)return refused('dispatch_owner_words_refused','The original owner message does not match this assignment.');
    ownerWords=findOwnerWords(body.ownerWordsId,bots.ownerWordsBase?{base:bots.ownerWordsBase}:{});
    if(!ownerWords || ownerWords.botId!==caller.id)return refused('dispatch_owner_words_refused','Verified original owner words are unavailable.');
   }
   const brief=briefItems(body.requestIds,{dir:bots.reqDir()});
   if(brief.error)return refused('dispatch_requirements_refused','Exact canonical request words are unavailable.');
   const requirements=briefBlock(brief,{delivery:body.deliveryId}),from={id:`bot:${caller.id}`,bot:bot.name};
   const frame=framedMessage(body.text,from,{ownerWords,requirements,delivery:body.deliveryId});
   if(badControls(frame))return refused('dispatch_frame_refused','This frame contains unsupported terminal control characters. Nothing was sent.');
   const freshPane=async()=>{
    assertAdmission();const inventory=await currentPanes({fresh:true});assertAdmission();
    if(!inventory?.daemon || !Array.isArray(inventory.panes))throw Error('Fresh daemon inventory is unavailable.');
    const matches=inventory.panes.filter(p=>p.id===body.paneId);if(matches.length!==1)throw Error('Exact terminal identity is unavailable.');return matches[0];
   };
   const pane=await freshPane(),checkpoint=captureCheckpoint(pane);
   const stop={report:bot.coordinationReportStopId??null,helper:bot.helperStop??null};
    const checkPolicy=reportPolicyFor(brief.named.map(row=>row.words));
    const hostFor=p=>({pane:p,checkpoint,stop,checkPolicy});
   const reserved=bots.reserveOwnerReportIntent(caller,{assignmentId:body.assignmentId,paneId:body.paneId,deliveryId:body.deliveryId,requestIds:body.requestIds,framedSha256:hash(frame)},hostFor(pane));
   if(!reserved.ok)return refused(reserved.code,reserved.message);
   binding={assignmentId:body.assignmentId,reportIntentId:reserved.reportIntentId,framedSha256:hash(frame)};
   const supported=p=>p.provider==='codex' && p.alive===true && !p.sleeping && !p.attention && stateOf(p)==='idle'
    && p.pendingTools===false && !p.producing && !hasHeld(p.id);
   const guard=async phase=>{
    let current=await freshPane();
    if(!supported(current) || !bots.ownerReportDispatchCurrent(caller,binding,hostFor(current)))throw Error('Exact idle target or owner authority changed.');
    const prompt=await readPrompt(current,phase);assertAdmission();
     if(prompt?.clear!==true || prompt.draft!==(phase==='enter'?frame:''))throw Error('The exact reserved draft or clear input prompt is unavailable; no startup or approval prompt was answered.');
    current=await freshPane();
    if(!supported(current) || !bots.ownerReportDispatchCurrent(caller,binding,hostFor(current)))throw Error('Target or owner changed before terminal input.');
    return current;
   };
   try{await guard('paste');}catch(error){finish('blocked-unsent',error.message);return refused('dispatch_target_blocked',error.message,{...binding,state:'blocked-unsent'});}
   if(!bots.enrollOwnerReportDispatch(caller,binding,hostFor(await freshPane()))) {
    finish('blocked-unsent','Exact helper enrollment could not be confirmed.');return refused('dispatch_enrollment_refused','Exact helper enrollment could not be confirmed; nothing was sent.',{...binding,state:'blocked-unsent'});
   }
   attemptId=bots.claimOwnerReportDispatch(caller,binding,hostFor(await freshPane()));
   if(!attemptId)return refused('dispatch_claim_refused','A durable single dispatch attempt could not be confirmed. Nothing was sent.',{...binding});
   if(!bots.recordOwnerReportAssignment(caller,binding,attemptId,hostFor(await freshPane())))throw Error('The exact canonical request assignment could not be confirmed; no terminal input was sent.');
   const send=async(_target,actualFrame)=>{
    if(actualFrame!==frame || hash(actualFrame)!==binding.framedSha256)throw Error('The actual frame differs from its reservation.');
    for(const [phase,data] of [['paste',`\u001b[200~${actualFrame}\u001b[201~`],['enter','\r']]) {
     const current=await guard(phase);
     if(!bots.recordOwnerReportEffect(caller.id,body.assignmentId,attemptId,phase))throw Error('Terminal effect could not be durably recorded.');
     writesAttempted++;const result=await write(agentInputRequest(current,data));
     if(result?.ok!==true || result.error || result.value?.ok!==true || result.value.error)throw Error('Terminal write outcome is uncertain or rejected.');
     if(phase==='paste')await sleep(120);
    }
    return {ok:true,submitted:true};
   };
   const target=await guard('paste');
   const outcome=await delegate(target,body.text,{from,ownerWords,requirements,delivery:body.deliveryId,send,
    heldOpts:{reportIntent:{version:1,assignmentId:body.assignmentId,reportIntentId:binding.reportIntentId}},resolveTarget:async()=>freshPane()});
   if(!outcome?.submitted || outcome.held || outcome.error)throw Error('Dispatch did not produce a verified bounded submission. A held or uncertain attempt must not replay.');
   if(!finish('submitted-unverified','Paste and Enter returned; exact structured receipt and checked report delivery remain owed.'))throw Error('Submission state readback failed.');
   return {ok:true,...binding,state:'submitted-unverified',received:false,message:'Input was submitted once; receipt and checked reporting in the original chat remain unverified.'};
  }catch(error){
   if(binding)finish(attemptId?'uncertain':'blocked-unsent',String(error?.message||error));
   return refused('dispatch_unverified',String(error?.message||error),{...(binding||{}),...(binding?{state:attemptId?'uncertain':'blocked-unsent'}:{}),notSent:writesAttempted===0});
  }finally{active.delete(key);}
 };
}
