import {randomUUID} from 'node:crypto';
import {assignmentDigest} from '../../scripts/lib/owner-assignment.mjs';
import {PLAN_PROGRESS_RECIPE,PLAN_PROGRESS_SCOPE} from '../../scripts/lib/plan-progress-recipe.mjs';
import {validExclusiveLaunchIntent} from './owner-exclusive-launch.mjs';

const attempts=new WeakMap(),receivers=new WeakMap();
export function supportsReportCheckPolicy(policy){
 return policy?.version===1&&policy.recipe===PLAN_PROGRESS_RECIPE
  && /^S2\.\d+$/.test(policy.taskId||'')&&!['S2.38','S2.39'].includes(policy.taskId)&&policy.assertion===`${policy.taskId}: ${PLAN_PROGRESS_SCOPE}`
  && Object.keys(policy).sort().join(',')==='assertion,policyDigest,policyRevision,recipe,scopeRevision,scopeSha256,taskId,version';
}
/** Called only while the host creates a NEW prospective reservation. Never upgrades debt. */
export function createReportOnlyGrant(checkPolicy,providerSnapshot){
 if(!supportsReportCheckPolicy(checkPolicy)||!providerSnapshot)return null;
 return {version:1,kind:'fixed-owner-report-receiver-v1',id:randomUUID(),checkPolicySha256:assignmentDigest(checkPolicy),providerSnapshot:structuredClone(providerSnapshot)};
}
export function validReportOnlyGrant(intent){
 const core=intent?.core,g=core?.reportOnlyGrant;
  return Boolean((intent?.version===1&&intent.kind==='owner-report-intent-v1'&&intent.coreSha256===assignmentDigest(core)||validExclusiveLaunchIntent(intent))&&supportsReportCheckPolicy(core?.checkPolicy)
  &&g?.version===1&&g.kind==='fixed-owner-report-receiver-v1'
  &&Object.keys(g).sort().join(',')==='checkPolicySha256,id,kind,providerSnapshot,version'
  &&/^[0-9a-f-]{36}$/.test(g.id||'')&&g.checkPolicySha256===assignmentDigest(core.checkPolicy)
  &&Object.keys(g.providerSnapshot||{}).sort().join(',')==='activeProvider,configuredProvider,fallback'
  &&['codex','claude'].includes(g.providerSnapshot.configuredProvider)&&g.providerSnapshot.activeProvider==='codex'
  &&(g.providerSnapshot.fallback===null||['codex','claude'].includes(g.providerSnapshot.fallback)&&g.providerSnapshot.fallback!==g.providerSnapshot.configuredProvider));
}
export function takeReportReceiverAttempt(bot){const value=attempts.get(bot);attempts.delete(bot);return value;}
export function saveReportReceiverAttempt(bots,id,assignmentId,intentSha256,attempt){
 const bot=bots.read(id),record=bot?.ownerAssignments?.[assignmentId];
 if(record?.reportIntent?.coreSha256!==intentSha256)throw Error('Report receiver owner changed.');
 const prior=record.receiverAttempt;
 if(prior&&(prior.id!==attempt.id||prior.state!=='claimed'||attempt.state!=='uncertain'))throw Error('Report receiver attempt cannot be replaced or retried.');
 if(prior)attempt={...prior,...attempt};
 attempts.set(bot,{assignmentId,intentSha256,attempt});record.receiverAttempt=attempt;
 if(bots.writeHelperState(bot)!==true||assignmentDigest(bots.read(id)?.ownerAssignments?.[assignmentId]?.receiverAttempt)!==assignmentDigest(attempt))throw Error('Report receiver attempt readback unavailable.');
}
// Process-local objects cannot be supplied by an HTTP client or restored JSON.
export function issueReportReceiver(bots,id,assignmentId){
 const state=bots.ownerReportReceiverState(id,assignmentId);if(!state)return null;
 const capability=Object.freeze({});receivers.set(capability,{bots,id,assignmentId,intentSha256:state.record.reportIntent.coreSha256});return capability;
}
export function consumeReportReceiver(capability,bots){
 const value=receivers.get(capability);receivers.delete(capability);
 if(!value||value.bots!==bots)throw Error('In-process report receiver admission required.');return value;
}
/** Existing observer cadence invokes this through separate execution admission. */
export function createOwnerReportRecoveryObserver({automatic,bots,maintenanceAdmission,withStore,report}){
 let running=false;
 return async()=>{
  if(running||automatic.draining)return;running=true;
  try{for(const {id} of bots.list())for(const assignmentId of Object.keys(bots.read(id)?.ownerAssignments||{})){
   if(!bots.ownerReportReceiverState(id,assignmentId))continue;
   await automatic.run(()=>{
    const req={method:'POST',url:'/internal/fixed-owner-report-recovery'};
    if(!maintenanceAdmission.admit(req))return {ok:false,notSent:true};
    let invoked=false;
    try{
     const capability=issueReportReceiver(bots,id,assignmentId);if(!capability)return {ok:false,notSent:true};
     return withStore(db=>{invoked=true;return report({bots,db,assertAdmission:()=>maintenanceAdmission.assertCurrent(req)})(capability);});
    }catch{return {ok:false,...(invoked?{uncertain:true}:{notSent:true})};}finally{maintenanceAdmission.finish(req);}
   },{kind:'report-recovery',label:'checked original-chat report recovery',reference:{botId:id,assignmentId}});
  }}finally{running=false;}
 };
}
