import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {record as recordRequirements} from '../bridge/requirements.mjs';
import {Bots,runBrain} from '../bridge/bots.mjs';
import {issueBotCaller} from '../../scripts/lib/bot-caller.mjs';
import {createHelperCompletionObserver} from '../bridge/helper-completion-observer.mjs';
import {createManualHelperReturnObserver} from '../bridge/helper-manual-return.mjs';
const settle=async(bots,id)=>{for(let n=0;n<300&&bots.running.has(id);n++)await new Promise(r=>setTimeout(r,5));assert.equal(bots.running.has(id),false);};
async function fixture(t,{toolState='completed',genuine=true,configuredProvider='codex',fallback=null,parentSession=null,emittedSession='offline-parent-session',helperRows=null,passive=false}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-owner-return-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const authority={base:path.join(root,'callers')},config=path.join(root,'config.json'),invocations=path.join(root,'calls.jsonl');
 fs.writeFileSync(config,JSON.stringify({toolState,parentSessionId:emittedSession,teamModule:new URL('../../scripts/termfleet-team.mjs',import.meta.url).href,authority:authority.base,artifact:path.join(root,'artifact'),invocations}));
 const open=()=>{
  const bots=new Bots({dir:path.join(root,'bots'),fill:()=>null,callerIssuer:input=>issueBotCaller(input,authority),providerGate:()=>{},run:(runner,text,options)=>runBrain(runner,text,{...options,onUsage:()=>{},bins:{codex:fileURLToPath(new URL('./fixtures/manual-return-cli.mjs',import.meta.url))},env:{TF_MANUAL_RETURN_FIXTURE:config,TERMFLEET_GENTLE_BRAINS:'0'}})});
  bots.ownerWordsBase=path.join(root,'owner');bots.requirementsDir=path.join(root,'requests');bots.preflight=()=>({ok:true});bots.terminalDigest=()=>'';bots.liveNow=()=>null;bots.returnIfReset=()=>{};bots.freshStartIfFull=()=>{};
  return bots;
 };
 const bots=open(),{bot}=bots.create({name:'Ordinary owner fixture',cwd:root,provider:'codex',fallback:null});
 const saved=bots.read(bot.id);saved.provider=configuredProvider;saved.active='codex';saved.fallback=fallback;if(parentSession)saved.sessions.codex=parentSession;bots.write(saved);
 const receipt=bots.send(bot.id,'Produce the isolated artifact with one helper and verify the returned artifact.',{owner:genuine,sendId:'ordinary-owner-once'});assert.equal(receipt.ok,true);await settle(bots,bot.id);
 const helper=JSON.parse(fs.readFileSync(path.join(bots.folder(bot.id),'helpers.json'),'utf8'))[0];
 if(helperRows)fs.writeFileSync(path.join(bots.folder(bot.id),'helpers.json'),JSON.stringify(helperRows(helper)));
 const pane={id:'worker',provider:'codex',sessionId:'worker-session',alive:true,turn:'idle',producing:false,pendingTools:false};
 const identity={botId:bot.id,paneId:pane.id,incarnation:String(helper.at),provider:'codex',sessionId:pane.sessionId,turnId:'worker-turn',kind:'completion'};
 let event;
 if(passive){
  const observe=createHelperCompletionObserver({automatic:{paused:true,draining:false,observe:fn=>fn()},bots,
   currentPanes:async()=>({daemon:true,panes:[pane]}),
   readHelpers:()=>JSON.parse(fs.readFileSync(path.join(bots.folder(bot.id),'helpers.json'))),
   readLifecycle:(_pane,enrolled)=>({source:'fixture-source',cursor:10,activeTurn:null,more:false,completions:enrolled?.cursor>=10?[]:[{turnId:'worker-turn',cursor:10,source:'fixture-source:10',result:'Exact worker artifact result'}]})});
  await observe();await observe();
  const events=Object.entries(bots.read(bot.id).helperEvents||{});assert.equal(events.length,1,'passive producer durably emits one completion');
  assert.equal(events[0][1].identity.incarnation,identity.incarnation);event={eventId:events[0][0]};
 }else event=bots.acceptHelperEvent(bot.id,{identity,text:'Exact worker artifact result',enrollmentKey:'fixture',enrollment:{cursor:10}},{observationOnly:true});
 const state={question:null,draining:false};
 const observer=instance=>createManualHelperReturnObserver({automatic:{paused:true,get draining(){return state.draining;}},bots:instance,currentPanes:async()=>({daemon:true,panes:[pane]}),readQuestion:async()=>state.question,readLifecycle:()=>({source:'fixture-source',cursor:10,activeTurn:null,more:false,completions:[{turnId:'worker-turn'}]})});
 const calls=()=>fs.readFileSync(invocations,'utf8').trim().split('\n').map(JSON.parse);
 return{bots,id:bot.id,open,observer,calls,event,state,receipt};
}
test('ordinary authenticated owner task gets exactly one helper return across restart while automatic pause stays true',async t=>{
 const f=await fixture(t);assert.equal(f.calls().length,1);const reopened=f.open();reopened.resumeInterrupted();
 await f.observer(reopened)();await settle(reopened,f.id);await f.observer(reopened)();
 assert.equal(f.calls().length,2);assert.equal(reopened.read(f.id).ownerTaskReturn.helperReturn.state,'produced-unverified');
 assert.match(reopened.messages(f.id).findLast(m=>m.role==='bot').text,/independently read and verified/);
 assert.equal(reopened.messages(f.id).filter(m=>m.role==='operator').length,1);
 assert.equal(reopened.messages(f.id).some(m=>m.agentTask),false);assert.equal(reopened.read(f.id).queued,undefined);
});
for(const mode of ['not-authenticated','stop','new-owner','pending-question','helper-question','queue','declined','pending','unknown-id','restart-claimed','scope-mismatch','generation','provider','expired','per-bot-pause','signed-owner-mismatch','dropped','context'])test(`ordinary owner return refuses ${mode}`,async t=>{
 const f=await fixture(t,{genuine:mode!=='not-authenticated',toolState:['declined','pending','unknown-id'].includes(mode)?mode:'completed'});
 if(['dropped','context'].includes(mode)){const claim=f.bots.read(f.id).ownerTaskReturn;recordRequirements(claim.requestIds.map(id=>({v:1,e:'status',at:Date.now(),id,status:mode,note:'Explicit fixture cancellation'})),{dir:f.bots.reqDir()});}
 if(mode==='stop')f.bots.stop(f.id);
 if(mode==='new-owner')f.bots.append(f.id,{role:'operator',text:'New owner correction'});
 if(mode==='pending-question')f.bots.append(f.id,{role:'bot',text:'',question:{text:'Approval?',options:['Yes','No']}});
 if(mode==='helper-question')f.state.question={text:'Approval required'};
 if(mode==='queue'){const b=f.bots.read(f.id);b.queued=['unrelated'];f.bots.writeHelperState(b);}
  if(mode==='generation'){
   const b=f.bots.read(f.id),previousGeneration=b.generationId;
   b.generationId='different-generation';
   assert.equal(f.bots.write(b),false,'unbound generation replacement is refused');
   assert.equal(f.bots.read(f.id).generationId,previousGeneration);
   assert.equal(f.bots.write(b,{previousGeneration}),true,'the fixture must actually replace the current incarnation');
   assert.equal(f.bots.read(f.id).generationId,'different-generation');
  }
  if(['provider','expired','per-bot-pause'].includes(mode)){const b=f.bots.read(f.id);if(mode==='provider')b.active='claude';if(mode==='expired')b.ownerTaskReturn.helperReturn.expiresAt=Date.now()-1;if(mode==='per-bot-pause')b.paused=true;f.bots.writeHelperState(b);}
 if(mode==='signed-owner-mismatch'){const file=path.join(f.bots.folder(f.id),'chat.jsonl');const rows=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);rows.find(row=>row.role==='operator').text='Tampered owner words';fs.writeFileSync(file,rows.map(JSON.stringify).join('\n')+'\n');}
 if(mode==='scope-mismatch'){const b=f.bots.read(f.id);if(b.ownerTaskReturn){b.ownerTaskReturn.requestIds=['R-999'];f.bots.writeHelperState(b);}}
 if(mode==='restart-claimed'){const b=f.bots.read(f.id);if(b.ownerTaskReturn){b.ownerTaskReturn.helperReturn.state='claimed';b.inflight={agentTask:true,ownerWorkflow:true,returnEventId:f.event.eventId};f.bots.writeHelperState(b);f.open().resumeInterrupted();}}
 await f.observer(f.bots)();await settle(f.bots,f.id);assert.equal(f.calls().length,1);
});

for(const mode of ['stop','new-owner'])test(`ordinary owner return suppresses stale publication after ${mode}`,async t=>{
 const f=await fixture(t);let release;let attempts=0;
 f.bots.run=async()=>{attempts++;if(attempts===1)return new Promise(resolve=>{release=resolve;});return{text:'The new owner request was handled.'};};
 await f.observer(f.bots)();assert.equal(typeof release,'function');
 if(mode==='stop')f.bots.stop(f.id);else assert.equal(f.bots.send(f.id,'Read the new owner correction.',{owner:true,sendId:'new-owner-correction'}).ok,true);
 release({text:'STALE_OWNER_RETURN_MUST_NOT_APPEAR'});await settle(f.bots,f.id);
 assert.equal(f.bots.messages(f.id).some(row=>String(row.text).includes('STALE_OWNER_RETURN_MUST_NOT_APPEAR')),false);
 assert.equal(attempts,mode==='stop'?1:2);
 if(mode==='new-owner')assert.match(f.bots.messages(f.id).findLast(row=>row.role==='bot').text,/new owner request was handled/);
});

for(const [configuredProvider,fallback] of [['claude','codex'],['codex','claude'],['claude',null]])test(`owner return retains configured ${configuredProvider} fallback ${fallback} while Codex is active`,async t=>{const f=await fixture(t,{configuredProvider,fallback});const claim=f.bots.read(f.id).ownerTaskReturn;assert.ok(claim);assert.deepEqual(claim.helperReturn.providerSnapshot,{configuredProvider,activeProvider:'codex',fallback});assert.equal(claim.helperReturn.sessionId,'offline-parent-session');await f.observer(f.bots)();await settle(f.bots,f.id);assert.equal(f.calls().length,2);});
for(const mode of ['configured-provider','fallback','session'])test(`owner return rejects changed ${mode} snapshot`,async t=>{const f=await fixture(t);const b=f.bots.read(f.id);if(mode==='configured-provider')b.provider='claude';if(mode==='fallback')b.fallback='claude';if(mode==='session')b.sessions.codex='replacement-parent-session';f.bots.writeHelperState(b);await f.observer(f.bots)();await settle(f.bots,f.id);assert.equal(f.calls().length,1);});

for(const key of ['provider','fallback'])test(`owner return stays revoked after ${key} changes away and back`,async t=>{const f=await fixture(t);const original=f.bots.read(f.id)[key];f.bots.update(f.id,{[key]:'claude'});f.bots.update(f.id,{[key]:original});await f.observer(f.bots)();await settle(f.bots,f.id);assert.equal(f.calls().length,1);});

for(const mode of ['provider','fallback','session'])test(`backup owner return suppresses stale publication after changed ${mode}`,async t=>{const f=await fixture(t,{configuredProvider:'claude',fallback:'codex'});let release;f.bots.run=async()=>new Promise(resolve=>{release=resolve;});await f.observer(f.bots)();assert.equal(typeof release,'function');const b=f.bots.read(f.id);if(mode==='provider')b.provider='codex';if(mode==='fallback')b.fallback=null;if(mode==='session')b.sessions.codex='replacement-session';f.bots.writeHelperState(b);release({text:'STALE_BACKUP_RETURN_MUST_NOT_APPEAR'});await settle(f.bots,f.id);assert.equal(f.bots.messages(f.id).some(row=>String(row.text).includes('STALE_BACKUP_RETURN_MUST_NOT_APPEAR')),false);});

test('backup owner return retains its known parent session',async t=>{const f=await fixture(t,{configuredProvider:'claude',fallback:'codex',parentSession:'offline-parent-session'});assert.equal(f.bots.read(f.id).ownerTaskReturn.helperReturn.sessionId,'offline-parent-session');await f.observer(f.bots)();await settle(f.bots,f.id);assert.equal(f.calls().length,2);});
test('original owner turn refuses an unexpected parent session instead of rebinding the grant',async t=>{const f=await fixture(t,{configuredProvider:'claude',fallback:'codex',parentSession:'original-known-session',emittedSession:'replacement-session'});const grant=f.bots.read(f.id).ownerTaskReturn.helperReturn;assert.equal(grant.sessionId,'original-known-session');assert.equal(grant.state,'blocked');await f.observer(f.bots)();await settle(f.bots,f.id);assert.equal(f.calls().length,1);});

const historicalAndFollow = helper => [
 {...helper,paneId:'historical-worker',at:helper.at-10000,parentCaller:{...helper.parentCaller,issuingTurnId:'historical-parent-turn'},ended:helper.at-1000},
 helper,
 {...helper,followed:true,at:helper.at+1,completionEnrollment:{source:'fixture-source',cursor:3}},
 {...helper,paneId:'another-historical-worker',at:helper.at-20000,parentCaller:{...helper.parentCaller,generationId:'old-generation'},ended:helper.at-2000},
];
for(const phase of ['before-event','after-event'])test(`owner return selects exact original amid history and follow observations ${phase}`,async t=>{
 const f=await fixture(t,{helperRows:phase==='before-event'?historicalAndFollow:null});
 if(phase==='after-event'){const file=path.join(f.bots.folder(f.id),'helpers.json'),helper=JSON.parse(fs.readFileSync(file))[0];fs.writeFileSync(file,JSON.stringify(historicalAndFollow(helper)));}
 assert.equal(f.bots.read(f.id).ownerTaskReturn.helperReturn.eventId,f.event.eventId,'completion pins the exact original enrollment');
 const reopened=f.open();reopened.resumeInterrupted();
 await f.observer(reopened)();await settle(reopened,f.id);await f.observer(reopened)();
 assert.equal(f.calls().length,2,'one exact helper return across restart despite unrelated history');
 assert.equal(f.bots.read(f.id).ownerTaskReturn.helperReturn.state,'produced-unverified');
});
for(const phase of ['before-event','after-event'])for(const mode of ['duplicate-original','second-original','reused-pane','foreign-turn','foreign-generation','changed-pane','changed-incarnation','changed-provider','changed-session','follow-only'])test(`owner exact helper selector refuses ${mode} ${phase}`,async t=>{
 const rows=helper=>{
  if(mode==='duplicate-original')return[helper,{...helper}];
  if(mode==='second-original')return[helper,{...helper,paneId:'second-worker',at:helper.at+1}];
  if(mode==='reused-pane')return[helper,{...helper,at:helper.at+1,parentCaller:{...helper.parentCaller,issuingTurnId:'replacement-owner-turn'}}];
  const changed={...helper,parentCaller:{...helper.parentCaller}};
  if(mode==='foreign-turn')changed.parentCaller.issuingTurnId='foreign-parent-turn';
  if(mode==='foreign-generation')changed.parentCaller.generationId='foreign-generation';
  if(mode==='changed-pane')changed.paneId='replacement-worker';
  if(mode==='changed-incarnation')changed.at++;
  if(mode==='changed-provider')changed.provider='claude';
  if(mode==='changed-session')changed.sessionId='replacement-worker-session';
  if(mode==='follow-only')changed.followed=true;
  return[changed];
 };
 const f=await fixture(t,{helperRows:phase==='before-event'?rows:null});
 if(phase==='after-event'){const file=path.join(f.bots.folder(f.id),'helpers.json'),helper=JSON.parse(fs.readFileSync(file))[0];fs.writeFileSync(file,JSON.stringify(rows(helper)));}
 if(phase==='before-event')assert.equal(f.bots.read(f.id).ownerTaskReturn.helperReturn.eventId,undefined,'invalid enrollment cannot pin an event');
 await f.observer(f.bots)();await settle(f.bots,f.id);assert.equal(f.calls().length,1);
});

test('private CLI original plus follow reaches passive completion then one owner return across restart',async t=>{
 const f=await fixture(t,{configuredProvider:'claude',fallback:'codex',helperRows:historicalAndFollow,passive:true});
 assert.equal(f.calls().length,1);assert.equal(f.bots.read(f.id).queued,undefined);
 assert.equal(f.bots.read(f.id).ownerTaskReturn.helperReturn.eventId,f.event.eventId);
 const reopened=f.open();reopened.resumeInterrupted();await f.observer(reopened)();await settle(reopened,f.id);await f.observer(reopened)();
 assert.equal(f.calls().length,2);assert.equal(reopened.read(f.id).ownerTaskReturn.helperReturn.state,'produced-unverified');
 assert.equal(Object.keys(reopened.read(f.id).helperEvents).length,1);
 assert.equal(reopened.messages(f.id).filter(m=>m.role==='operator').length,1);
 assert.match(reopened.messages(f.id).findLast(m=>m.role==='bot').text,/independently read and verified/);
});
