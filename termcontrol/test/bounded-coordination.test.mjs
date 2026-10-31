import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { issueBotCaller, resolveBotCaller } from '../../scripts/lib/bot-caller.mjs';
import { loadLedger } from '../bridge/requirements.mjs';
const generationId='00000000-0000-4000-8000-000000000001', issuingTurnId='00000000-0000-4000-8000-000000000002', coordinationTurnId='00000000-0000-4000-8000-000000000003';
function fixture(t,{status='answered',question=false}={}) {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-bounded-')),id='aaaaaaaaaaaa',folder=path.join(root,'bot'),dir=path.join(root,'requirements');
 fs.mkdirSync(folder);fs.mkdirSync(dir);
 const coordinationScope={requestIds:['R-1'],coordinationTurnId,ownerMessageId:'owner'};
 const bot={id,name:'Fixture',generationId,provider:'codex',inflight:{coordination:true,issuingTurnId,coordinationScope}};
 fs.writeFileSync(path.join(folder,'bot.json'),JSON.stringify(bot));
 fs.writeFileSync(path.join(folder,'chat.jsonl'),[{id:'owner',role:'operator',text:'Original authorization'},...(question?[{id:'question',role:'bot',text:'',question:{text:'Approve the external action?',options:['Yes','No']}}]:[])].map(JSON.stringify).join('\n')+'\n');
 const capture=n=>({v:1,e:'capture',id:`R-${n}`,n,at:1,words:n===1?'Bounded answer check':'Unrelated old repair prompt',source:`bot:${id}`,msgId:'owner',project:'fixture',topics:[],part:1,of:1,kind:'request'});
 fs.writeFileSync(path.join(dir,'ledger.jsonl'),[capture(1),capture(20645),{v:1,e:'status',id:'R-1',at:2,status,note:'The fixture answer was delivered.'}].map(JSON.stringify).join('\n')+'\n');
 const options={base:path.join(root,'receipts')};
 const caller=issueBotCaller({id,name:'Fixture',botFolder:folder,provider:'codex',generationId,issuingTurnId,coordinationScope},options);
 t.after(()=>{caller.revoke();fs.rmSync(root,{recursive:true,force:true});});
 const env={...process.env,TERMFLEET_BOT_ID:id,TERMFLEET_BOT_NAME:'Fixture',TERMFLEET_BOT_CALLER_TOKEN:caller.token,TERMFLEET_REQ_DIR:dir,TERMFLEET_ASKS:'on',TERMFLEET_PANE_ID:'',CODEX_THREAD_ID:'',CODEX_SESSION_ID:''};
 const callerUrl=new URL('../../scripts/lib/bot-caller.mjs',import.meta.url).href,wrapper=path.join(root,'caller-wrapper.mjs'),loader=path.join(root,'loader.mjs');
 fs.writeFileSync(wrapper,`export * from ${JSON.stringify(callerUrl+'?fixture')}; import {resolveBotCaller as resolve} from ${JSON.stringify(callerUrl+'?fixture')}; export const resolveBotCaller=(env,options={})=>resolve(env,{...options,base:${JSON.stringify(options.base)}});`);
 fs.writeFileSync(loader,`import {registerHooks} from 'node:module';registerHooks({resolve(specifier,context,next){const r=next(specifier,context);return r.url===${JSON.stringify(callerUrl)}?{url:${JSON.stringify(new URL('file://'+wrapper).href)},shortCircuit:true}:r;}});`);
 const transcript=path.join(root,'transcript.jsonl');fs.writeFileSync(transcript,JSON.stringify({type:'user',message:{role:'user',content:'Unrelated old repair prompt'}})+'\n');
 const stop=(patch={},payload={})=>{const result=spawnSync(process.execPath,['--import',loader,'scripts/termfleet-asks.mjs','--hook'],{cwd:path.resolve(new URL('../..',import.meta.url).pathname),env:{...env,...patch},encoding:'utf8',input:JSON.stringify({hook_event_name:'Stop',transcript_path:transcript,last_assistant_message:'The bounded check is finished.',...payload})});assert.equal(result.status,0,result.stderr);return result.stdout.trim()?JSON.parse(result.stdout):null;};
 return {root,id,folder,dir,bot,caller,env,stop,options};
}
test('real CLI Stop ends a bounded answered check without promoting unrelated R-20645',t=>{const f=fixture(t),before=fs.readFileSync(path.join(f.dir,'ledger.jsonl'),'utf8');assert.equal(f.stop()?.decision,undefined);assert.equal(loadLedger({dir:f.dir}).items.get('R-20645').status,'new');assert.equal(fs.readFileSync(path.join(f.dir,'ledger.jsonl'),'utf8'),before);});
test('bounded unfinished request still blocks',t=>{const f=fixture(t,{status:'assigned'});assert.equal(f.stop()?.decision,'block');});
test('bounded receipt does not clear a genuine pending structured question',t=>{const f=fixture(t,{question:true});assert.equal(f.stop()?.decision,'block');});
for(const change of ['generation','turn','scope','owner','restart'])test(`bounded caller refuses stale ${change}`,t=>{const f=fixture(t);if(change==='generation')f.bot.generationId=coordinationTurnId;if(change==='turn')f.bot.inflight.issuingTurnId=coordinationTurnId;if(change==='scope')f.bot.inflight.coordinationScope.requestIds.push('R-20645');if(change==='owner')fs.appendFileSync(path.join(f.folder,'chat.jsonl'),JSON.stringify({id:'new-owner',role:'operator',text:'New request'})+'\n');if(change==='restart')delete f.bot.inflight;fs.writeFileSync(path.join(f.folder,'bot.json'),JSON.stringify(f.bot));assert.throws(()=>resolveBotCaller(f.env,f.options),/caller context/);assert.equal(f.stop()?.decision,'block');});
test('expired or revoked bounded receipt cannot clear Stop',t=>{const f=fixture(t);assert.throws(()=>resolveBotCaller(f.env,{...f.options,now:Date.now()+2*86400000}),/caller context/);f.caller.revoke();assert.equal(f.stop()?.decision,'block');});

test('exact host commands reject out-of-scope mutation, show and topic without touching old work', async t => {
 const f=fixture(t), {handleBotRequirementsCommand}=await import('../bridge/bot-requirements-command.mjs');
 const caller=resolveBotCaller(f.env,f.options), bots={read:()=>f.bot,reqDir:()=>f.dir,folder:()=>f.folder};
 const before=fs.readFileSync(path.join(f.dir,'ledger.jsonl'),'utf8');
 for(const args of [['answered','R-20645','Do not promote this old request'],['show','R-20645'],['topic','R-1,R-20645','fixture']]) {
   assert.equal(handleBotRequirementsCommand({caller,body:{args},bots}).status,403);
 }
 assert.equal(handleBotRequirementsCommand({caller,body:{args:['show','R-1']},bots}).status,200);
 assert.equal(fs.readFileSync(path.join(f.dir,'ledger.jsonl'),'utf8'),before);
});
for(const kind of ['withdrawn','duplicate','terminal','blank-answer','duplicate-id'])test(`bounded Stop preserves ${kind} questions`,t=>{
 const f=fixture(t,{question:true}),file=path.join(f.folder,'chat.jsonl');
 const rows=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
 if(kind==='withdrawn')rows[1].withdrawn=true;
 if(kind==='duplicate')rows[1].duplicate=true;
 if(kind==='terminal'){rows.splice(1,1,{id:'terminal-ask',role:'terminal-ask',settled:false});}
 if(kind==='blank-answer')rows.push({id:'blank',role:'operator',answerTo:'question',text:''});
 if(kind==='duplicate-id')rows.push({...rows[1]});
 fs.writeFileSync(file,rows.map(JSON.stringify).join('\n')+'\n');
 assert.equal(f.stop()?.decision,'block');
});
test('a recognized prefix or unsigned scope cannot restrict ordinary Stop',t=>{
 const f=fixture(t);
 const result=f.stop({TERMFLEET_BOT_CALLER_TOKEN:'',TERMFLEET_COORDINATION_REQUEST_IDS:'R-1'});
 assert.equal(result?.decision,'block');assert.match(result.reason,/R-20645/);
});
test('real turn limits prompt, handover and attributed request IDs to exact scope',async t=>{
 const f=fixture(t),{Bots}=await import('../bridge/bots.mjs');
 // Move the fixture into the normal Bots layout; the original receipt is unused here.
 const dir=path.join(f.root,'bots'),folder=path.join(dir,f.id);fs.mkdirSync(dir);fs.cpSync(f.folder,folder,{recursive:true});
 let observed;
 const bots=new Bots({dir,callerIssuer:input=>issueBotCaller(input,f.options),run:async(runner,text,options)=>{
   const caller=resolveBotCaller({TERMFLEET_BOT_CALLER_TOKEN:runner.callerToken},f.options);
   observed={text,extras:options.extras,caller};return {text:'The bounded answer was checked.'};
 }});
 bots.requirementsDir=f.dir;bots.openWork=Bots.prototype.openWork.bind(bots);
 bots.running.set(f.id,{coordination:true});
 const saved=bots.read(f.id);saved.handover='Unrelated old repair prompt that must not be republished';bots.write(saved);
 const result=await bots.turn(f.id,'Perform only the bounded answer check.');
 assert.equal(result.error,undefined);assert.ok(observed);
 assert.doesNotMatch(observed.text,/R-20645|You own every one|Unrelated old repair prompt/);
 assert.doesNotMatch(JSON.stringify(observed.extras),/Unrelated old repair prompt/);
 assert.deepEqual(observed.caller.coordinationScope.requestIds,['R-1']);
 assert.deepEqual(bots.running.get(f.id).requestIds,['R-1']);
});

test('bounded completed bookkeeping does not suppress a promised next step',t=>{
 const f=fixture(t);const result=f.stop({},{last_assistant_message:'Next I will check the running product.'});
 assert.equal(result?.decision,'block');assert.match(result.reason,/promised/);
});
test('bounded pending question remains protected even in reminder mode',t=>{
 const f=fixture(t,{question:true});assert.equal(f.stop({},{stop_hook_active:true})?.decision,'block');
});
