import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {issueBotCaller,resolveBotCaller} from '../../scripts/lib/bot-caller.mjs';
const generationId='00000000-0000-4000-8000-000000000001',issuingTurnId='00000000-0000-4000-8000-000000000002',claimId='00000000-0000-4000-8000-000000000003';
function fixture(t,{sessionId=null}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-first-session-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const folder=path.join(root,'bot');fs.mkdirSync(folder);
 const workflowScope={kind:'owner-request-v1',claimId,originMessageId:'original',requestIds:['R-1']};
 const grant={state:'granted',issuingTurnId,provider:'codex',sessionId,providerSnapshot:{configuredProvider:'claude',activeProvider:'codex',fallback:'codex'}};
 const bot={id:'aaaaaaaaaaaa',generationId,provider:'claude',active:'codex',fallback:'codex',sessions:sessionId?{codex:sessionId}:{},ownerTaskReturn:{version:1,claimId,messageId:'original',generationId,state:'executing',requestIds:['R-1'],helperReturn:grant},inflight:{issuingTurnId,workflowScope}};
 const save=()=>fs.writeFileSync(path.join(folder,'bot.json'),JSON.stringify(bot));save();const chat=path.join(folder,'chat.jsonl');fs.writeFileSync(chat,JSON.stringify({id:'original',role:'operator',text:'Synthetic exact original'})+'\n');
 const options={base:path.join(root,'receipts')},receipt=issueBotCaller({id:bot.id,name:'Fixture',botFolder:folder,provider:'codex',generationId,issuingTurnId,workflowScope,sessionId},options),env={TERMFLEET_BOT_CALLER_TOKEN:receipt.token};
 const file=path.join(options.base,fs.readdirSync(options.base)[0]),bind=()=>{grant.sessionId='first-session';bot.sessions.codex='first-session';save();};
 return{root,folder,chat,bot,grant,save,bind,options,receipt,env,file};
}
test('exact child command adopts only durable first host session before receipt replacement without mutating its authority',t=>{
 const f=fixture(t);assert.equal(resolveBotCaller(f.env,f.options).sessionId,null);const before=fs.readFileSync(f.file);f.bind();
 const script=`import{resolveBotCaller}from${JSON.stringify(new URL('../../scripts/lib/bot-caller.mjs',import.meta.url).href)};console.log(JSON.stringify(resolveBotCaller(process.env,{base:${JSON.stringify(f.options.base)}})));`;
 const child=spawnSync(process.execPath,['--input-type=module','-e',script],{env:{...f.env,CODEX_THREAD_ID:'first-session',CODEX_SESSION_ID:'first-session'},encoding:'utf8'});
 assert.equal(child.status,0,child.stderr);const caller=JSON.parse(child.stdout);assert.equal(caller.sessionId,'first-session');assert.equal(caller.issuingTurnId,issuingTurnId);assert.deepEqual(fs.readFileSync(f.file),before);
 f.receipt.updateSession('first-session');assert.equal(resolveBotCaller(f.env,f.options).sessionId,'first-session');
});
for(const changed of ['Stop','new-owner','wrong-env','provider','generation','revoked','expired','non-null-mismatch','unbound-host','return','missing-host-session'])test(`first-session adoption refuses ${changed}`,t=>{
 const f=fixture(t,{sessionId:changed==='non-null-mismatch'?'old-session':null});f.bind();let env={...f.env,CODEX_THREAD_ID:'first-session'},options=f.options;
 if(changed==='Stop')delete f.bot.inflight;
 if(changed==='new-owner')fs.appendFileSync(f.chat,JSON.stringify({id:'new-owner',role:'operator',text:'Different request'})+'\n');
 if(changed==='wrong-env')env.CODEX_THREAD_ID='foreign-session';
 if(changed==='provider')f.bot.active='claude';
 if(changed==='generation')f.bot.generationId=claimId;
 if(changed==='revoked')f.receipt.revoke();
 if(changed==='expired')options={...options,now:()=>Date.now()+24*3600*1000};
 if(changed==='unbound-host'){f.grant.sessionId=null;delete f.bot.sessions.codex;}
 if(changed==='return'){f.bot.inflight.returnEventId='event';f.bot.inflight.agentTask=true;f.bot.inflight.agentTaskClaimId=claimId;f.bot.ownerTaskReturn.state='produced-unverified';Object.assign(f.grant,{state:'claimed',eventId:'event',originMessageId:'original',generationId,expiresAt:Date.now()+60000});}
 if(changed==='missing-host-session')delete f.bot.sessions.codex;
 f.save();assert.throws(()=>resolveBotCaller(env,options),/caller context/);
});
