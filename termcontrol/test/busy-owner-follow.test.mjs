import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {Bots} from '../bridge/bots.mjs';
import {ownerFollowEnrollmentKey} from '../bridge/owner-follow-completion.mjs';
const uuid=()=>crypto.randomUUID();
function fixture(){
 const claim={taskAssignmentVersion:1,claimId:uuid(),messageId:'exact-owner',generationId:uuid(),requestIds:['R-42']};
 const grant=claim.helperReturn={generationId:claim.generationId,issuingTurnId:uuid(),originMessageId:claim.messageId};
 const a={version:1,kind:'owner-follow-delivery-v1',accepted:true,id:uuid(),botId:'123456abcdef',claimId:claim.claimId,ownerMessageId:claim.messageId,generationId:claim.generationId,issuingTurnId:grant.issuingTurnId,requestIds:[...claim.requestIds],paneId:'pane-follow',provider:'codex',sessionId:'exact-helper-session',deliveryId:'D-123456ab',framedSha256:'a'.repeat(64),checkpoint:{source:'1:2',cursor:100,activeTurn:'old-turn',activeStartedAt:1}};
 const helper={followed:true,at:123,paneId:a.paneId,provider:'codex',sessionId:a.sessionId,parentCaller:{generationId:a.generationId,issuingTurnId:a.issuingTurnId,taskClaimId:a.claimId},followAssignment:a};
 const identity={kind:'completion',botId:a.botId,paneId:a.paneId,provider:'codex',sessionId:a.sessionId,incarnation:a.id,turnId:'exact-new-turn'};
 const proof={assignmentId:a.id,deliveryId:a.deliveryId,source:'1:2',inputOffset:120,inputSha256:a.framedSha256,turnId:identity.turnId,startedAt:'2026-10-30T12:00:00Z',completedAt:'2026-10-30T12:01:00Z',completionCursor:200};
 const key=ownerFollowEnrollmentKey(a),bot={id:a.botId,helperEnrollments:{[key]:{followProof:proof}}};
 const select=(rows=[helper],event=identity)=>Bots.prototype.manualReturnHelper.call(Bots.prototype,rows,grant,event,{claim,bot,enrollmentKey:key});
 return{claim,grant,a,helper,identity,proof,key,bot,select};
}
test('exact typed follow requires the persisted delivery-input-completion proof',()=>{const f=fixture();assert.equal(f.select(),f.helper);});
for(const mode of ['agent-task','missing-proof','unresolved','invalidated','wrong-proof-turn','wrong-key','foreign-claim','foreign-owner','wrong-requests','not-accepted','old-incarnation','duplicate','original-conflict'])test(`typed follow refuses ${mode}`,()=>{const f=fixture();let rows=[f.helper];
 if(mode==='agent-task')delete f.claim.taskAssignmentVersion;
 if(mode==='missing-proof')f.bot.helperEnrollments={};
 if(mode==='unresolved')f.bot.helperEnrollments[f.key].unresolved='Source changed';
 if(mode==='invalidated')f.bot.helperEnrollments[f.key].invalidated=true;
 if(mode==='wrong-proof-turn')f.proof.turnId='old-turn';
 if(mode==='wrong-key')f.bot.helperEnrollments={other:{followProof:f.proof}};
 if(mode==='foreign-claim')f.a.claimId=uuid();
 if(mode==='foreign-owner')f.a.ownerMessageId='other-owner';
 if(mode==='wrong-requests')f.a.requestIds=['R-43'];
 if(mode==='not-accepted')f.a.accepted=false;
 if(mode==='old-incarnation')f.identity.incarnation=String(f.helper.at);
 if(mode==='duplicate')rows.push(structuredClone(f.helper));
 if(mode==='original-conflict')rows.push({...f.helper,followed:false,followAssignment:undefined});
 assert.equal(f.select(rows),null);
});
test('historical original of another claim does not become follow authority or conflict with exact fresh proof',()=>{const f=fixture(),old={...f.helper,followed:false,parentCaller:{generationId:f.claim.generationId,issuingTurnId:uuid(),taskClaimId:uuid()}};assert.equal(f.select([old,f.helper]),f.helper);});
test('seal selection needs immutable accepted assignment, never premature completion proof',()=>{const f=fixture();assert.equal(Bots.prototype.ownerAssignmentHelper.call({},[f.helper],f.claim),f.helper);f.a.accepted=false;assert.equal(Bots.prototype.ownerAssignmentHelper.call({},[f.helper],f.claim),null);});
test('legacy observation-only follow rows do not invalidate an original owner helper',()=>{const f=fixture(),original={...f.helper,followed:false,followAssignment:undefined},observation={...f.helper,followAssignment:undefined};assert.equal(Bots.prototype.ownerAssignmentHelper.call({},[original,observation],f.claim),original);});

for(const deliveryState of ['received','queued'])test(`team ${deliveryState} enrollment through real structured input seals and spends one fresh owner follow return`,async t=>{
 const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path');
 const {issueBotCaller,resolveBotCaller}=await import('../../scripts/lib/bot-caller.mjs');
 const {recordHelper,prepareOwnerFollowAssignment}=await import('../../scripts/termfleet-team.mjs');
 const {record}=await import('../bridge/requirements.mjs');
 const {readOwnerFollowCompletion}=await import('../bridge/owner-follow-completion.mjs');
 const {createHelperCompletionObserver}=await import('../bridge/helper-completion-observer.mjs');
 const {createManualHelperReturnObserver}=await import('../bridge/helper-manual-return.mjs');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-follow-return-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const file=path.join(root,'session.jsonl'),authority={base:path.join(root,'callers')},pane={id:'helper-pane',provider:'codex',sessionId:'helper-session',alive:true,turn:'idle',producing:false,pendingTools:false};
 const row=(type,payload)=>JSON.stringify({type,payload,timestamp:'2026-10-30T17:00:00Z'})+'\n';
 const ev=(type,turn_id)=>row('event_msg',{type,turn_id,last_agent_message:'Exact private result'});
 fs.writeFileSync(file,row('session_meta',{id:pane.sessionId})+ev('task_started','old-helper-turn'));
 const calls=[];let helper;
 const bots=new Bots({dir:path.join(root,'bots'),fill:()=>null,providerGate:()=>{},callerIssuer:input=>issueBotCaller(input,authority),run:async(runner,text,{onEvent})=>{
  calls.push(text);onEvent({session:'parent-session'});
  if(calls.length===1){const caller=resolveBotCaller({TERMFLEET_BOT_CALLER_TOKEN:runner.callerToken},authority),bot=bots.read(caller.id),stat=fs.statSync(file);
   const a=prepareOwnerFollowAssignment({caller,bot,pane,requestIds:caller.workflowScope.requestIds,framed:'Exact task\n[delivery D-123456ab]',checkpoint:{source:`${stat.dev}:${stat.ino}`,cursor:stat.size,activeTurn:'old-helper-turn',activeStartedAt:'2026-10-30T16:59:00Z'}});
   assert.equal(recordHelper({paneId:pane.id,provider:'codex',sessionId:pane.sessionId,followed:true,followAssignment:a,completionEnrollment:a.checkpoint},{TERMFLEET_BOT_CALLER_TOKEN:runner.callerToken},authority),true);
   record(caller.workflowScope.requestIds.map(id=>({v:1,e:'assign',id,pane:pane.id,delivery:deliveryState==='queued'?`${a.deliveryId}:queued`:a.deliveryId,at:Date.now()})),{dir:bots.reqDir()});
   helper=JSON.parse(fs.readFileSync(path.join(bots.folder(bot.id),'helpers.json')))[0];
  }
  return{text:'The exact isolated result was checked.'};
 }});bots.ownerWordsBase=path.join(root,'owner');bots.requirementsDir=path.join(root,'requests');bots.preflight=()=>({ok:true});bots.terminalDigest=()=>'';bots.liveNow=()=>null;bots.returnIfReset=()=>{};bots.freshStartIfFull=()=>{};
 const {bot}=bots.create({name:'Follow result fixture',cwd:root,provider:'codex',fallback:null});
 const settle=async()=>{for(let n=0;n<200&&bots.running.has(bot.id);n++)await new Promise(r=>setTimeout(r,2));assert.equal(bots.running.has(bot.id),false);};
 bots.send(bot.id,'Use one exact existing helper to verify the private artifact.',{owner:true,sendId:'typed-follow-task'});await settle();assert.ok(helper);
 const claim=bots.read(bot.id).ownerTaskReturn;assert.equal(bots.read(bot.id).ownerAssignments[claim.claimId].core.helper.followAssignment.id,helper.followAssignment.id);
 const passive=createHelperCompletionObserver({automatic:{draining:false,observe:fn=>fn()},bots,currentPanes:async()=>({daemon:true,panes:[pane]}),readHelpers:()=>JSON.parse(fs.readFileSync(path.join(bots.folder(bot.id),'helpers.json'))),readFollowCompletion:(h,p)=>readOwnerFollowCompletion(h,p,{file})});
 await passive();assert.equal(bots.read(bot.id).ownerTaskReturn.helperReturn.eventId,undefined);
 fs.appendFileSync(file,ev('task_complete','old-helper-turn')+ev('task_started','new-helper-turn')+row('event_msg',{type:'user_message',message:'Exact task\n[delivery D-123456ab]'})+ev('task_complete','new-helper-turn'));
 await passive();assert.ok(bots.read(bot.id).ownerTaskReturn.helperReturn.eventId);
 const manual=createManualHelperReturnObserver({automatic:{paused:true,draining:false},bots,currentPanes:async()=>({daemon:true,panes:[pane]}),readQuestion:async()=>null,readLifecycle:()=>({activeTurn:null,unresolved:false,more:false,completions:[{turnId:'new-helper-turn'}]})});
 await manual();await settle();await passive();await manual();await settle();assert.equal(calls.length,2);assert.match(calls[1],/Exact helper return/);assert.equal(bots.read(bot.id).ownerTaskReturn.helperReturn.state,'produced-unverified');
});

test('sealed assignment binds exact batch origin mapping without changing legacy single claims',async()=>{
 const {assignmentClaim,assignmentDigest}=await import('../../scripts/lib/owner-assignment.mjs');
 const f=fixture();Object.assign(f.claim,{version:1});Object.assign(f.grant,{sessionId:'parent-session',expiresAt:Date.now()+60000,providerSnapshot:{configuredProvider:'codex',activeProvider:'codex',fallback:null}});
 const core={claimId:f.claim.claimId,messageId:f.claim.messageId,generationId:f.claim.generationId,requestIds:f.claim.requestIds,issuingTurnId:f.grant.issuingTurnId,sessionId:f.grant.sessionId,expiresAt:f.grant.expiresAt,providerSnapshot:f.grant.providerSnapshot};
 const record={version:1,core,coreSha256:assignmentDigest(core),claim:f.claim},bot={ownerAssignments:{[f.claim.claimId]:record}};
 assert.equal(assignmentClaim(bot,f.claim.claimId),f.claim,'legacy original preserved');
 f.claim.ownerBatch={version:1,anchorMessageId:f.claim.messageId,origins:[{messageId:f.claim.messageId,messageSha256:'a'.repeat(64),requestIds:[...f.claim.requestIds]}]};
 core.ownerBatch=structuredClone(f.claim.ownerBatch);record.coreSha256=assignmentDigest(core);
 assert.equal(assignmentClaim(bot,f.claim.claimId),f.claim,'exact batch mapping sealed');
 f.claim.ownerBatch.origins[0].messageSha256='b'.repeat(64);
 assert.equal(assignmentClaim(bot,f.claim.claimId),null,'changed origin mapping is outside the seal');
});
