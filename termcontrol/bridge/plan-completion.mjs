/** Agent verification and registered behavior-specific checks; report admissions stay separate. */
import {PLAN_PROGRESS_RECIPE,PLAN_PROGRESS_SCOPE,PLAN_PROGRESS_POLICY,planProofDigest,collectInstalledPlanProgress,inspectPlanProgressEvidence} from '../../scripts/lib/plan-progress-recipe.mjs';
import {AUTOMATION_PAUSE_RECIPE,AUTOMATION_PAUSE_SCOPE,AUTOMATION_PAUSE_POLICY,collectAutomationPause,inspectAutomationPause} from '../../scripts/lib/automation-pause-recipe.mjs';
import {RESTART_WAKE_RECIPE,RESTART_WAKE_SCOPE,RESTART_WAKE_POLICY,collectRestartWake,inspectRestartWake} from '../../scripts/lib/restart-wake-recipe.mjs';
import {FOLLOW_RESERVATION_RECIPE,FOLLOW_RESERVATION_SCOPE,FOLLOW_RESERVATION_POLICY,collectFollowReservation,inspectFollowReservation} from '../../scripts/lib/follow-reservation-recipe.mjs';
import {COMPACTION_REINJECT_RECIPE,COMPACTION_REINJECT_SCOPE,COMPACTION_REINJECT_POLICY,collectCompactionReinject,inspectCompactionReinject} from '../../scripts/lib/compaction-reinject-recipe.mjs';
import {BUSY_BOT_RECIPE,BUSY_BOT_SCOPE,BUSY_BOT_POLICY,collectBusyBot,inspectBusyBot} from '../../scripts/lib/busy-bot-evidence-recipe.mjs';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const admissions=new WeakMap();
const lifespan=5000;
const need=(condition,message)=>{if(!condition)throw Error(message);};
// S2.37: every behavior-specific checker is one entry here. A task can carry a policy only for a registered recipe, and its evidence
// is collected and inspected by that recipe alone. `excluded` are parent contracts that may never carry a bounded policy.
const RECIPES=new Map([[PLAN_PROGRESS_RECIPE,Object.freeze({scope:PLAN_PROGRESS_SCOPE,policy:PLAN_PROGRESS_POLICY,excluded:Object.freeze(['S2.38','S2.39']),
  collect:collectInstalledPlanProgress,inspect:inspectPlanProgressEvidence})],
  [AUTOMATION_PAUSE_RECIPE,Object.freeze({scope:AUTOMATION_PAUSE_SCOPE,policy:AUTOMATION_PAUSE_POLICY,excluded:Object.freeze(['S2.35']),
  collect:collectAutomationPause,inspect:inspectAutomationPause})],
  [RESTART_WAKE_RECIPE,Object.freeze({scope:RESTART_WAKE_SCOPE,policy:RESTART_WAKE_POLICY,excluded:Object.freeze(['S2.25']),
  collect:collectRestartWake,inspect:inspectRestartWake})],
  [FOLLOW_RESERVATION_RECIPE,Object.freeze({scope:FOLLOW_RESERVATION_SCOPE,policy:FOLLOW_RESERVATION_POLICY,excluded:Object.freeze(['S2.39']),
  collect:collectFollowReservation,inspect:inspectFollowReservation})],
  [COMPACTION_REINJECT_RECIPE,Object.freeze({scope:COMPACTION_REINJECT_SCOPE,policy:COMPACTION_REINJECT_POLICY,excluded:Object.freeze(['S2.40']),
  collect:collectCompactionReinject,inspect:inspectCompactionReinject})],
  [BUSY_BOT_RECIPE,Object.freeze({scope:BUSY_BOT_SCOPE,policy:BUSY_BOT_POLICY,excluded:Object.freeze(['S2.24']),
  collect:collectBusyBot,inspect:inspectBusyBot})]]);
const recipeEntry=id=>{const entry=RECIPES.get(id);need(entry,'No registered verifier supports this policy');return entry;};
const recipeOfPolicy=row=>{let id;try{id=JSON.parse(row.policy_json).recipe;}catch{id=null;}return recipeEntry(id);};
/** Fixed host read-only canonical authority; never creates or migrates a plan. */
export function withOwnerReportPlanStore(action) {
  const file=path.join(os.homedir(),'.local/share/termfleet/plan-tasks.db');
  need(fs.lstatSync(file).isFile(),'Canonical plan authority must be a regular file');
  const require=createRequire(import.meta.url),emit=process.emitWarning;let DatabaseSync;
  process.emitWarning=(warning,...rest)=>(/SQLite/i.test(String(warning?.message||warning))?undefined:emit.call(process,warning,...rest));
  try{({DatabaseSync}=require('node:sqlite'));}finally{process.emitWarning=emit;}
  const db=new DatabaseSync(file,{readOnly:true});
  try{return action(db);}finally{db.close();}
}
export function fixedPlanPolicy(authority,raw,recipe) {
  const entry=recipeEntry(recipe);
  need(/^S2\.\d+$/.test(authority.task_id)&&!entry.excluded.includes(authority.task_id)&&raw.replace(/^- \[( |x)\] \S+\s*/,'')===entry.scope,'Fixed policy only supports its exact bounded task scope, never the parent contract');
  return {...entry.policy,taskId:authority.task_id,scopeSha256:authority.scope_sha256,scopeRevision:authority.scope_revision};
}
function policyFor(db,authority) {
  const row=db?.prepare('SELECT * FROM plan_policy_revisions WHERE task_id=? AND revision=?').get(authority.task_id,authority.policy_revision);
  need(row,'No registered task policy revision');
  const raw=db.prepare("SELECT raw FROM plan_lines WHERE kind='task' AND task_id=?").get(authority.task_id)?.raw;
  const expected=fixedPlanPolicy(authority,raw||'',JSON.parse(row.policy_json).recipe);
  need(row.digest===planProofDigest(expected)&&row.policy_json===JSON.stringify(expected),'Policy or scope differs from the registered fixed contract');
  return row;
}
const binding=(authority,policy)=>({taskId:authority.task_id,rowRevision:authority.row_revision,scopeRevision:authority.scope_revision,scopeSha256:authority.scope_sha256,policyRevision:authority.policy_revision,policyDigest:policy.digest});
export function requestCompletionAdmission(db,id) {
  const authority=db.prepare('SELECT * FROM plan_authority WHERE task_id=? AND active=1').get(id);
  need(authority,'Unknown active task');
  const policy=policyFor(db,authority),receipt={...recipeOfPolicy(policy).collect(id),...binding(authority,policy)};
  const admission=Object.freeze({});
  admissions.set(admission,{db,at:performance.now(),receipt,purpose:'plan-completion'});
  return admission;
}
export function consumeCompletionAdmission(db,authority,admission) {
  const grant=admission&&typeof admission==='object'?admissions.get(admission):null;
  if(grant)admissions.delete(admission);
  need(grant&&grant.purpose==='plan-completion'&&grant.db===db&&performance.now()-grant.at<=lifespan,'Completion requires fresh one-use registered verifier evidence admission for its exact purpose');
  const policy=policyFor(db,authority);
  need(Object.entries(binding(authority,policy)).every(([key,value])=>grant.receipt[key]===value),'Task, scope or policy changed during evidence observation');
  recipeOfPolicy(policy).inspect(grant.receipt);
  return grant.receipt;
}

/** A prospective check contract, selected only from the exact canonical request.
 * Generic prose, multiple requests and historical reservations have no verifier.
 */
export function ownerReportPlanPolicy(db,words) {
  try {
    if(!Array.isArray(words)||words.length!==1||typeof words[0]!=='string')return null;
    const match=/^(S2\.\d+): (.+)$/.exec(words[0]);
    if(!match||match[2]!==PLAN_PROGRESS_SCOPE)return null;
    const authority=db.prepare('SELECT * FROM plan_authority WHERE task_id=? AND active=1').get(match[1]);
    need(authority,'Unknown active task');const policy=policyFor(db,authority);
    return {version:1,recipe:PLAN_PROGRESS_RECIPE,taskId:authority.task_id,scopeRevision:authority.scope_revision,
      scopeSha256:authority.scope_sha256,policyRevision:authority.policy_revision,policyDigest:policy.digest,
      assertion:words[0]};
  }catch{return null;}
}
function checkedReportBinding(db,policy,result) {
  need(policy&&JSON.stringify(ownerReportPlanPolicy(db,[policy.assertion]))===JSON.stringify(policy),'Prospective report policy or exact scope changed');
  need(result&&Object.keys(result).sort().join(',')==='intentSha256,resultSha256,resultText'
    && /^[0-9a-f]{64}$/.test(result.intentSha256||'')&&/^[0-9a-f]{64}$/.test(result.resultSha256||'')
    && result.resultText===policy.assertion
    && createHash('sha256').update(result.resultText).digest('hex')===result.resultSha256,
    'Full result must be the exact supported assertion; arbitrary narrative has no independent verifier');
  return planProofDigest({policy,result});
}
export function requestOwnerReportAdmission(db,policy,result) {
  const reportBinding=checkedReportBinding(db,policy,result),admission=requestCompletionAdmission(db,policy.taskId);
  const grant=admissions.get(admission);grant.purpose='owner-report';grant.reportBinding=reportBinding;
  return admission;
}
export function consumeOwnerReportAdmission(db,policy,result,admission) {
  const grant=admission&&typeof admission==='object'?admissions.get(admission):null;
  if(grant)admissions.delete(admission);
  need(grant&&grant.purpose==='owner-report'&&grant.db===db&&performance.now()-grant.at<=lifespan,
    'Checked report requires fresh one-use registered verifier admission');
  need(grant.reportBinding===checkedReportBinding(db,policy,result),'Report assignment or full result changed during verification');
  const authority=db.prepare('SELECT * FROM plan_authority WHERE task_id=? AND active=1').get(policy.taskId);
  need(authority,'Unknown active task');const current=policyFor(db,authority);
  need(Object.entries(binding(authority,current)).every(([key,value])=>grant.receipt[key]===value),'Task, scope or policy changed during evidence observation');
  recipeOfPolicy(current).inspect(grant.receipt);
  return grant.receipt;
}
export function completionDecision(authority,db) {
  if(!authority)return {done:false,state:'Review',gap:'Authority migration required; historical claim only.'};
  if(authority.completion_json!==null) {
    try {
      const receipt=JSON.parse(authority.completion_json);
      if(receipt.kind==='agent-verification') {
        checkAgentVerification(receipt);
        need(authority.lifecycle==='done'&&receipt.taskId===authority.task_id&&receipt.scopeRevision===authority.scope_revision&&receipt.scopeSha256===authority.scope_sha256,'Current scope differs from agent verification');
        return {done:true,state:'Done',gap:null};
      }
      const policy=policyFor(db,authority);
      need(receipt.taskId===authority.task_id&&receipt.scopeRevision===authority.scope_revision&&receipt.scopeSha256===authority.scope_sha256&&receipt.policyRevision===authority.policy_revision&&receipt.policyDigest===policy.digest,'Current task/policy differs from delivered evidence');
      recipeOfPolicy(policy).inspect(receipt);
      return {done:true,state:'Done',gap:null};
    } catch(error) {return {done:false,state:'Verifying',gap:error.message};}
  }
  if(authority.policy_revision!==null&&!['working','reopened'].includes(authority.lifecycle)) {
    try {policyFor(db,authority);}catch(error){return {done:false,state:'Verifying',gap:error.message};}
  }
  return {done:false,state:({working:'Working',verifying:'Verifying',reopened:'Planned'}[authority.lifecycle]||(authority.legacy_checked?'Review':'Planned')),gap:'Record agent verification and its commit, or use the registered verifier. Real-use and owner acceptance remain separate evidence.'};
}

// R-37695: agent-verified task completion is distinct from registered live/report
// admission. This receipt is audit evidence and can never be consumed as a grant.
function checkAgentVerification(receipt) {
  const line=value=>typeof value==='string'&&value.trim()&&value.length<=4000&&!/[\r\n]/.test(value);
  need(receipt.version===1&&line(receipt.verification),'Completion requires a one-line verification note describing checks and results');
  need(/^[a-f0-9]{7,40}$/i.test(receipt.commit||''),'Completion requires the verified commit');
  need(line(receipt.actor)&&Number.isFinite(receipt.verifiedAt)&&receipt.verifiedAt>0,'Verification actor and time are required');
}
export function agentVerificationReceipt(authority,{verification,commit,actor}) {
  const receipt={version:1,kind:'agent-verification',taskId:authority.task_id,scopeRevision:authority.scope_revision,
    scopeSha256:authority.scope_sha256,verification,commit,actor,verifiedAt:Date.now()};
  checkAgentVerification(receipt); return receipt;
}
