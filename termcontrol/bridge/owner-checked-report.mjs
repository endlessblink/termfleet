import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {assignmentDigest} from '../../scripts/lib/owner-assignment.mjs';
import {withFileMutationLock} from '../../scripts/lib/helper-history.mjs';
import {requestOwnerReportAdmission,consumeOwnerReportAdmission} from './plan-completion.mjs';
import {consumeReportReceiver,saveReportReceiverAttempt} from './owner-report-recovery.mjs';

const retirements=new WeakMap();
/** Only an in-process checked append/readback can authorize a debt transition. */
export function takeOwnerReportRetirement(bot) {
 const value=retirements.get(bot);retirements.delete(bot);return value;
}

/** Fixed host composition. Never starts a model, resumes work or marks a plan Done.
 * The full result must be exactly the assertion this registered verifier checks.
 */
export function createOwnerCheckedReporter({bots,db,assertAdmission=()=>{}}) {
 return (caller,body)=>{
  if(!body||Object.keys(body).join(',')!=='assignmentId'||typeof body.assignmentId!=='string')return {ok:false,code:'checked_report_unverified',state:'owed',message:'Exact assignment identity required.'};
  return deliverCheckedReport({bots,db,assertAdmission,id:caller?.id,assignmentId:body.assignmentId,resolve:()=>bots.ownerCheckedReportState(caller,body.assignmentId)});
 };
}

export function createOwnerReportReceiver({bots,db,assertAdmission=()=>{}}){
 return capability=>{
  let value;
  try{value=consumeReportReceiver(capability,bots);}catch(error){return {ok:false,notSent:true,state:'owed',message:error.message};}
  const {id,assignmentId,intentSha256}=value,attemptId=randomUUID();
  return deliverCheckedReport({bots,db,assertAdmission,id,assignmentId,receiver:{attemptId,intentSha256},resolve:()=>{
   const state=bots.ownerReportReceiverState(id,assignmentId,{attemptId});
   return state?.record.reportIntent.coreSha256===intentSha256?state:null;
  }});
 };
}

function deliverCheckedReport({bots,db,assertAdmission,id,assignmentId,resolve,receiver}){
 let attempted=false;
  try {
   assertAdmission();let state=resolve();
   if(!state)throw Error('Current original-chat authority or complete reserved result is unavailable.');
   const policy=state.record.reportIntent.core.checkPolicy,capture=state.record.reportObservation.resultCapture;
   const result={intentSha256:state.record.reportIntent.coreSha256,resultSha256:capture.sha256,resultText:capture.text};
   const admission=requestOwnerReportAdmission(db,policy,result);
   return withFileMutationLock(path.join(bots.folder(id),'owner-report'),()=>{
    let row;
    db.exec('BEGIN IMMEDIATE');
    try {withFileMutationLock(path.join(bots.dir,id+'.bot-write'),()=>bots.withChatMutation(id,()=>
     withFileMutationLock(path.join(bots.reqDir(),'ledger.jsonl'),()=>withFileMutationLock(bots.providerState.file,()=>{
     assertAdmission();state=resolve();
     if(!state||state.record.reportIntent.coreSha256!==result.intentSha256
       ||state.record.reportObservation.resultCapture.sha256!==result.resultSha256)throw Error('Owner authority or exact result changed while checking.');
     const evidence=consumeOwnerReportAdmission(db,policy,result,admission);
     if(!resolve())throw Error('Original owner changed before checked append.');
     const binding={version:1,assignmentId,intentSha256:result.intentSha256,resultSha256:result.resultSha256,
      policy,checker:{recipe:evidence.recipe,checks:evidence.observation.checks,
       sourceSha256:assignmentDigest({candidate:evidence.candidate,artifact:evidence.artifact,releaseAdmission:evidence.releaseAdmission})}};
     row={id:`owner-report-${assignmentDigest({assignmentId,intentSha256:result.intentSha256,resultSha256:result.resultSha256,policy})}`,at:Date.parse(state.record.reportObservation.proof.completedAt),role:'bot',
      text:`Checked: ${policy.assertion}`,from:{kind:'checked-owner-report',name:'TermFleet'},checkedOwnerReport:binding};
     if(!Number.isSafeInteger(row.at))throw Error('Exact completion timestamp unavailable.');
     if(receiver){
      // Once this write is attempted, ambiguity remains owed and cannot replay automatically.
      attempted=true;
      saveReportReceiverAttempt(bots,id,assignmentId,result.intentSha256,{version:1,id:receiver.attemptId,state:'claimed',messageId:row.id,rowSha256:assignmentDigest(row)});
      assertAdmission();if(!resolve())throw Error('Original owner changed after report receiver claim.');
     }
     const existing=bots.strictTaskChat(id).filter(message=>message.id===row.id);
     if(existing.length){
      if(existing.length!==1||JSON.stringify(existing[0])!==JSON.stringify(row))throw Error('Original chat report identity conflicts.');
      bots.confirmReportEvidence(id,row);
     }else bots.appendReportEvidence(id,row);
    }))));}finally{db.exec('ROLLBACK');}
    // A Stop after a confirmed append cannot undo readback or acquire a grant.
    const bot=bots.read(id),record=bot?.ownerAssignments?.[assignmentId];
    if(record?.reportIntent?.coreSha256!==result.intentSha256)throw Error('Durable report owner changed after readback.');
    bots.confirmReportEvidence(id,row);
    const report={version:1,state:'delivered',messageId:row.id,rowSha256:assignmentDigest(row),resultSha256:result.resultSha256};
    retirements.set(bot,{assignmentId,intentSha256:result.intentSha256,report});record.report=report;
    if(bots.writeHelperState(bot)!==true||assignmentDigest(bots.read(id)?.ownerAssignments?.[assignmentId]?.report)!==assignmentDigest(report))throw Error('Checked report saved; debt retirement readback remains uncertain.');
    return {ok:true,assignmentId,state:'delivered',checked:true,messageId:row.id};
   });
  }catch(error){
   if(receiver&&attempted){try{saveReportReceiverAttempt(bots,id,assignmentId,receiver.intentSha256,{version:1,id:receiver.attemptId,state:'uncertain'});}catch{/* retained claimed state also forbids replay */}}
   return {ok:false,code:'checked_report_unverified',state:'owed',...(receiver?attempted?{uncertain:true}:{notSent:true}:{}),message:String(error?.message||error)};
  }
}
