import {validAnyOwnerReportIntent} from './owner-report-intent.mjs';
import {supportsReportCheckPolicy,validReportOnlyGrant} from './owner-report-recovery.mjs';

// Presentation only. These saved facts never establish current delivery authority,
// a checked result, or a debt for historical work without an immutable intent.
// Publications must come from Bots.verifiedOwnerReturnPublications: exact chat
// readback proves answer transport only, never the machine-checked report debt.
export function ownerReportDiagnostics(bot,publications={}){
 return Object.entries(bot?.ownerAssignments||{}).flatMap(([assignmentId,record])=>{
  const intent=record?.reportIntent,a=intent?.core?.assignment;
  if(record?.report?.state!=='owed')return [];
   if(!validAnyOwnerReportIntent(intent)||a.botId!==bot.id||a.claimId!==assignmentId)return [{assignmentId,state:'unverified',code:'saved-report-unverified'}];
  if(!supportsReportCheckPolicy(intent.core.checkPolicy)&&Object.hasOwn(publications,assignmentId))return [{assignmentId,state:'returned',code:'ordinary-answer-returned'}];
  let code;
  if(['claimed','uncertain'].includes(record.receiverAttempt?.state))code='report-save-unconfirmed';
  else if(record.receiverRevocation)code=record.receiverRevocation.reason==='bot-paused'?'report-authority-paused':record.receiverRevocation.reason==='provider-route-changed'?'report-authority-route-changed':'report-authority-unverified';
  else if(!supportsReportCheckPolicy(intent.core.checkPolicy))code='checker-unsupported';
  else if(!intent.core.reportOnlyGrant)code='receiver-not-reserved';
  else if(!validReportOnlyGrant(intent))code='report-authority-unverified';
  else if(record.reportObservation?.state!=='observed')code='exact-result-unverified';
  else if(record.reportObservation.resultCompleteness!=='complete')code='full-result-not-captured';
  else code='current-admission-unverified';
  return [{assignmentId,state:'owed',code}];
 });
}
