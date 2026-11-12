import { assignmentDigest } from '../../scripts/lib/owner-assignment.mjs';
import { validOwnerFollowAssignment, validOwnerFollowProof, validOwnerFollowResultCapture } from './owner-follow-completion.mjs';
import {validExclusiveLaunchIntent,validExclusiveLaunchObservation,exclusiveLaunchProjection} from './owner-exclusive-launch.mjs';
import {isDeepStrictEqual} from 'node:util';

const text=value=>typeof value==='string' && value.length>0 && value.length<=512;
const sha=value=>typeof value==='string' && /^[0-9a-f]{64}$/.test(value);

/** Protect debt against stale ordinary bot writes without merging any grants. */
export function retainOwnerReportDebt(incoming={},saved={},retirement,receiverAttempt) {
 const next={...incoming};
 for(const [key,old] of Object.entries(saved)){
  if(!old?.reportIntent)continue;
  const candidate=next[key];
  if(!candidate){next[key]=structuredClone(old);continue;}
  if(candidate.reportIntent && assignmentDigest(candidate.reportIntent)!==assignmentDigest(old.reportIntent))throw Error('Immutable report intent conflict.');
  const merged={...old,...candidate,reportIntent:structuredClone(old.reportIntent),report:structuredClone(old.report)};
   if(old.ownerReturnPublication){
    if(candidate.ownerReturnPublication&&!isDeepStrictEqual(candidate.ownerReturnPublication,old.ownerReturnPublication))throw Error('Immutable owner return publication conflict.');
    merged.ownerReturnPublication=structuredClone(old.ownerReturnPublication);
   }
  if(old.launchObservation){
   const proposed=candidate.launchObservation;
   if(!proposed)merged.launchObservation=structuredClone(old.launchObservation);
   else if(!validExclusiveLaunchObservation(old.reportIntent,proposed)
    ||assignmentDigest(proposed.nativeReceipt)!==assignmentDigest(old.launchObservation.nativeReceipt)
    ||old.launchObservation.sessionBinding&&assignmentDigest(proposed.sessionBinding)!==assignmentDigest(old.launchObservation.sessionBinding))throw Error('Immutable launch observation conflict.');
  }else if(candidate.launchObservation&&!validExclusiveLaunchObservation(old.reportIntent,candidate.launchObservation))throw Error('Invalid launch observation.');
  delete merged.receiverAttempt;
  if(old.receiverAttempt)merged.receiverAttempt=structuredClone(old.receiverAttempt);
  if(old.receiverRevocation)merged.receiverRevocation=structuredClone(old.receiverRevocation);
  if(receiverAttempt?.assignmentId===key&&receiverAttempt.intentSha256===old.reportIntent.coreSha256)merged.receiverAttempt=structuredClone(receiverAttempt.attempt);
  if(retirement?.assignmentId===key&&retirement.intentSha256===old.reportIntent.coreSha256)merged.report=structuredClone(retirement.report);
  if(old.core){merged.core=structuredClone(old.core);merged.coreSha256=old.coreSha256;}
  const prior=old.dispatch,current=candidate.dispatch;
  if(!prior)throw Error('Reserved report dispatch state is unavailable.');
  if(!current || prior.state!=='reserved-unsent' && current.state==='reserved-unsent'
    || ['submitted-unverified','uncertain','blocked-unsent'].includes(prior.state))merged.dispatch=structuredClone(prior);
  else if(prior.attemptId){
   if(current.attemptId!==prior.attemptId)throw Error('Report dispatch attempt conflict.');
   const before=prior.effects||[],after=current.effects||[];
   const shorter=before.length<=after.length?before:after,longer=before.length<=after.length?after:before;
   if(assignmentDigest(shorter)!==assignmentDigest(longer.slice(0,shorter.length)))throw Error('Report dispatch effect conflict.');
   merged.dispatch={...current,effects:structuredClone(longer)};
  }else merged.dispatch=structuredClone(current);
  const observation=old.reportObservation;
  if(observation?.state==='observed'){
   const proposed=candidate.reportObservation,proof={...proposed?.proof};
   if(!Object.hasOwn(observation.proof,'completionOffset'))delete proof.completionOffset;
   if(observation.resultCompleteness==='complete' || proposed?.state!=='observed' || proposed.resultCompleteness!=='complete'
    || assignmentDigest(observation.identity)!==assignmentDigest(proposed.identity) || assignmentDigest(observation.proof)!==assignmentDigest(proof)
    || !validOwnerFollowResultCapture(ownerReportProjection(old)?.helper,proposed.proof,proposed.identity,proposed.resultCapture))merged.reportObservation=structuredClone(observation);
  }
  next[key]=merged;
 }
 return next;
}

/** Prospective reporting debt only. This schema deliberately contains no execution grant. */
export function createOwnerReportIntent({assignment,runtimeRunId,providerLifetime,callerSessionId,ownerSources,requestSourcesSha256,requestSourceBinding,checkPolicy,reportOnlyGrant,stop,at}) {
 const core=structuredClone({assignment,runtimeRunId,providerLifetime,callerSessionId,ownerSources,requestSourcesSha256,...(requestSourceBinding?{requestSourceBinding}:{}),...(checkPolicy?{checkPolicy}:{}),...(reportOnlyGrant?{reportOnlyGrant}:{}),stop,at});
 const intent={version:1,kind:'owner-report-intent-v1',core,coreSha256:assignmentDigest(core)};
 if(!validOwnerReportIntent(intent))throw Error('Exact prospective report identity is unavailable.');
 return intent;
}

export function ownerReportHelper(intent) {
 const a=intent?.core?.assignment;
 if(!a)return null;
 return {paneId:a.paneId,provider:a.provider,sessionId:a.sessionId,followed:true,followAssignment:structuredClone(a),
  parentCaller:{generationId:a.generationId,issuingTurnId:a.issuingTurnId,taskClaimId:a.claimId}};
}

export function validOwnerReportIntent(intent) {
 try {
  const c=intent?.core,a=c?.assignment;
  return Boolean(intent.version===1 && intent.kind==='owner-report-intent-v1' && c && intent.coreSha256===assignmentDigest(c)
   && text(c.runtimeRunId) && text(c.callerSessionId) && Number.isSafeInteger(c.at) && c.at>0
   && Number.isSafeInteger(c.providerLifetime?.rootPid) && c.providerLifetime.rootPid>0
   && Number.isSafeInteger(c.providerLifetime?.pid) && c.providerLifetime.pid>0
   && /^\d+$/.test(c.providerLifetime.rootStartTime) && /^\d+$/.test(c.providerLifetime.startTime)
   && c.stop && Object.keys(c.stop).length===2 && Object.hasOwn(c.stop,'report') && Object.hasOwn(c.stop,'helper')
   && (c.stop.report===null || text(c.stop.report)) && (c.stop.helper===null || typeof c.stop.helper==='object')
   && Array.isArray(c.ownerSources) && c.ownerSources.length>0 && c.ownerSources.length<=100
   && c.ownerSources.every(row=>text(row.messageId) && sha(row.sha256) && (row.receiptSha256===undefined || sha(row.receiptSha256)))
   && new Set(c.ownerSources.map(row=>row.messageId)).size===c.ownerSources.length && sha(c.requestSourcesSha256)
   && validOwnerFollowAssignment(ownerReportHelper(intent),{id:a?.paneId,provider:a?.provider,sessionId:a?.sessionId}));
 }catch{return false;}
}

export function ownerReportProjection(record){
 return validOwnerReportIntent(record?.reportIntent)?{assignment:record.reportIntent.core.assignment,helper:ownerReportHelper(record.reportIntent)}:exclusiveLaunchProjection(record);
}

export const validAnyOwnerReportIntent=intent=>validOwnerReportIntent(intent)||validExclusiveLaunchIntent(intent);

/** A saved v2 capture must remain tied to the first input already observed. */
export function validOwnerReportObservation(record,observation){
 const projection=ownerReportProjection(record),proof=observation?.proof,first=projection?.firstInput;
 return Boolean(projection&&observation?.state==='observed'&&observation.resultCompleteness==='complete'
  &&(!first||['source','turnId','inputOffset','inputSha256','startedAt'].every(key=>proof?.[key]===first[key]))
  &&validOwnerFollowResultCapture(projection.helper,proof,observation.identity,observation.resultCapture));
}

/** A passive receipt never retires debt or supplies a runnable helper event. */
export function reportIntentObservation(input,observed) {
 const unresolved=reason=>({version:1,state:'unresolved',reason:String(reason).slice(0,512)});
 const record=input?.reportIntent?input:{reportIntent:input},projection=ownerReportProjection(record);
 if(!projection)return unresolved('Reserved report identity or exact first input is unverified.');
  if(projection.firstInput&&!isDeepStrictEqual(observed?.receipt,projection.firstInput))return unresolved('The saved first input no longer matches the result source.');
 const helper=projection.helper,a=projection.assignment,completion=observed?.completion;
 if(!completion)return unresolved(observed?.unresolved||'Exact reserved input completion is not yet proven.');
 const identity={botId:a.botId,paneId:a.paneId,incarnation:a.id,provider:a.provider,sessionId:a.sessionId,turnId:completion.turnId,kind:'completion'};
 if(!validOwnerFollowProof(helper,observed.proof,identity))return unresolved('Reserved completion proof does not match.');
 const capture=completion.resultCapture;
 if(capture!==undefined && !validOwnerFollowResultCapture(helper,observed.proof,identity,capture))return unresolved('Reserved full result capture does not match its receipt.');
 return {version:1,state:'observed',identity,proof:structuredClone(observed.proof),resultPreview:String(completion.result||'').slice(0,2048),resultCompleteness:capture?'complete':'preview-only',...(capture?{resultCapture:structuredClone(capture)}:{})};
}
