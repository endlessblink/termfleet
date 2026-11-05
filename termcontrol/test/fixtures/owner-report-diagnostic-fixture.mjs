import {randomUUID} from 'node:crypto';
import {createOwnerReportIntent} from '../../bridge/owner-report-intent.mjs';
import {createReportOnlyGrant} from '../../bridge/owner-report-recovery.mjs';
import {PLAN_PROGRESS_RECIPE,PLAN_PROGRESS_SCOPE} from '../../../scripts/lib/plan-progress-recipe.mjs';

export function diagnosticRecords(bot){
 const policy={version:1,recipe:PLAN_PROGRESS_RECIPE,taskId:'S2.40',assertion:`S2.40: ${PLAN_PROGRESS_SCOPE}`,policyDigest:'a'.repeat(64),policyRevision:1,scopeRevision:1,scopeSha256:'b'.repeat(64)};
 const records={};
 for(const code of ['checker-unsupported','receiver-not-reserved','report-save-unconfirmed','report-authority-paused','report-authority-route-changed','full-result-not-captured','exact-result-unverified','current-admission-unverified']){
  const claimId=randomUUID(),assignment={version:1,kind:'owner-follow-delivery-v1',id:randomUUID(),accepted:true,botId:bot.id,claimId,ownerMessageId:'original',generationId:bot.generationId,issuingTurnId:randomUUID(),requestIds:['R-1'],paneId:'private-worker',provider:'codex',sessionId:'worker-session',deliveryId:'D-123456ab',framedSha256:'a'.repeat(64),checkpoint:{source:'1:2',cursor:100,activeTurn:null,activeStartedAt:null}};
  const checkPolicy=code==='checker-unsupported'?null:policy;
  const reportOnlyGrant=code==='receiver-not-reserved'?null:createReportOnlyGrant(checkPolicy,{configuredProvider:'codex',activeProvider:'codex',fallback:null});
  const reportIntent=createOwnerReportIntent({assignment,runtimeRunId:'private-run',providerLifetime:{rootPid:100,rootStartTime:'1000',pid:101,startTime:'1001'},callerSessionId:'parent-session',ownerSources:[{messageId:'original',sha256:'b'.repeat(64)}],requestSourcesSha256:'c'.repeat(64),checkPolicy,reportOnlyGrant,stop:{report:null,helper:null},at:10});
  const record={reportIntent,report:{version:1,state:'owed'},dispatch:{version:1,state:'submitted-unverified'},reportObservation:{version:1,state:'unresolved',reason:'PRIVATE_RESULT_SOURCE_MARKER'}};
  if(code==='report-save-unconfirmed')record.receiverAttempt={version:1,id:randomUUID(),state:'uncertain',reason:'PRIVATE_ATTEMPT_MARKER'};
  if(code.startsWith('report-authority-'))record.receiverRevocation={version:1,at:20,reason:code.endsWith('paused')?'bot-paused':'provider-route-changed'};
  if(code==='full-result-not-captured')record.reportObservation={version:1,state:'observed',resultCompleteness:'preview-only',resultPreview:'PRIVATE_PREVIEW_MARKER'};
  // A complete-looking record still cannot establish current admission or checker acceptance.
  if(code==='current-admission-unverified')record.reportObservation={version:1,state:'observed',resultCompleteness:'complete',resultCapture:{text:'PRIVATE_CAPTURE_MARKER'}};
  records[claimId]=record;
 }
 return records;
}
