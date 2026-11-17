import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordBrowserReceipt } from '../bridge/browser-receipts.mjs';
import { startLinkServer } from './helpers/link-server.mjs';
import { PATHS } from '../bridge/paths.mjs';
import { Bots } from '../bridge/bots.mjs';
import { captureMessage, record } from '../bridge/requirements.mjs';
import { changeGeneration } from './fixtures/change-generation.mjs';
const expected={generationId:'fixture-generation',ownerMessageId:'owner-original',provider:'codex',requireIdle:true};
const draft='The agent found a fix. My independent fix is ready. [question]\nProceed?\n- Yes\n- No\n[/question]';
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-report-')),dir=path.join(root,'bots'),id='aaaaaaaaaaaa',folder=path.join(dir,id);
 fs.mkdirSync(folder,{recursive:true});fs.writeFileSync(path.join(folder,'bot.json'),JSON.stringify({id,name:'Fixture',generationId:expected.generationId,provider:'codex',active:'codex',cwd:root,sessions:{codex:'fixture-session'},queued:[]}));
 const bots=new Bots({dir});bots.coordinationTurns=new Map();bots.preflight=()=>({ok:true});bots.fill=()=>0;bots.requirementsDir=path.join(root,'requirements');bots.ownerWordsBase=path.join(root,'no-owner-words');
 bots.append(id,{role:'operator',id:'owner-original',text:'Continue existing authorized work.'});
 captureMessage({source:`bot:${id}`,project:'fixture',msgId:'owner-original',text:'Check this bounded fixture request.'},{dir:bots.reqDir()});
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const hold=async(text=draft)=>{bots.turn=async()=>({text});const policy={expected,requestIds:['R-1'],text:'An attributed existing-scope audit'};bots.queues.set(id,[policy.text]);await bots.drainCoordination(id,policy);return bots.strictTaskChat(id).findLast(r=>r.coordinationReport);};
 const review=(held,extra={})=>bots.reviewCoordinationReport({id,reportId:held.coordinationReport.reportId,digest:held.coordinationReport.digest,expected,mode:'observation',...extra});
 return {root,dir,id,folder,bots,hold,review};
}
test('strict delivery detection preserves exact immutable typed held draft',async t=>{
 const f=fixture(t),held=await f.hold();assert.ok(held);assert.equal(held.role,'event');assert.equal(held.text,draft);assert.equal(held.coordinationReport.kind,'held');assert.equal(held.question,undefined);assert.equal(f.bots.strictTaskChat(f.id).some(r=>r.role==='error'),false);assert.equal(f.bots.read(f.id).inflight,undefined);
});
test('observation is quoted event once across restart, never an ordinary answer or authority',async t=>{
 const f=fixture(t),held=await f.hold();assert.ok(held);const ledger=fs.readFileSync(path.join(f.bots.reqDir(),'ledger.jsonl'));const first=f.review(held);assert.equal(first.ok,true);assert.equal(first.repeated,false);
 const row=f.bots.strictTaskChat(f.id).find(r=>r.id===first.messageId);assert.equal(row.role,'event');assert.equal(row.text,draft);assert.equal(row.question,undefined);assert.equal(row.coordinationReportReview.sourceMessageId,held.id);
 const restart=new Bots({dir:f.dir});restart.requirementsDir=f.bots.reqDir();const again=restart.reviewCoordinationReport({id:f.id,reportId:held.coordinationReport.reportId,digest:held.coordinationReport.digest,expected,mode:'observation'});assert.equal(again.ok,true);assert.equal(again.repeated,true);assert.equal(again.messageId,first.messageId);assert.equal(restart.strictTaskChat(f.id).filter(r=>r.coordinationReportReview).length,1);assert.deepEqual(fs.readFileSync(path.join(f.bots.reqDir(),'ledger.jsonl')),ledger);assert.equal(restart.read(f.id).agentTask,undefined);assert.equal(fs.existsSync(f.bots.ownerWordsBase),false);
});
for(const change of ['digest','tamper','duplicate','owner','generation','provider','session','pause','question','queue','Stop','scope','dropped','extra','mode'])test(`review refuses ${change}`,async t=>{
 const f=fixture(t),held=await f.hold();assert.ok(held);let extra={};const bot=f.bots.read(f.id);
 if(change==='digest')extra.digest='0'.repeat(64);
 if(change==='tamper'){const file=path.join(f.folder,'chat.jsonl');fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(JSON.stringify(draft),JSON.stringify(draft+' changed')));}
 if(change==='duplicate')f.bots.append(f.id,held);
 if(change==='owner')f.bots.append(f.id,{role:'operator',text:'New request'});
 if(change==='generation')changeGeneration(f.bots,bot,'replacement');
 if(change==='provider'){bot.active='claude';f.bots.write(bot);}
 if(change==='session'){bot.sessions.codex='replacement';f.bots.write(bot);}
 if(change==='pause'){bot.paused=true;f.bots.write(bot);}
 if(change==='question')f.bots.append(f.id,{role:'bot',text:'Choose',question:{text:'Choose',options:['Yes','No']}});
 if(change==='queue'){bot.queued=['New work'];f.bots.write(bot);}
 if(change==='Stop')f.bots.stop(f.id);
 if(change==='scope'){const file=path.join(f.bots.reqDir(),'ledger.jsonl');fs.writeFileSync(file,fs.readFileSync(file,'utf8').replaceAll('owner-original','foreign-owner'));}
 if(change==='dropped')record([{e:'status',id:'R-1',status:'dropped',note:'Cancelled'}],{dir:f.bots.reqDir()});
 if(change==='extra')extra.text='client draft';
 if(change==='mode'){assert.equal(f.review(held).ok,true);extra.mode='delivery';}
 assert.equal(f.review(held,extra).ok,false);assert.equal(f.bots.strictTaskChat(f.id).some(r=>r.role==='bot'&&!r.question),false);
});
test('delivery review still requires ordinary browser and Try evidence',async t=>{const f=fixture(t),held=await f.hold();assert.ok(held);const result=f.review(held,{mode:'delivery'});assert.equal(result.ok,false);assert.equal(result.code,'coordination-report-delivery-proof');assert.equal(f.bots.strictTaskChat(f.id).some(r=>r.coordinationReportReview),false);});
test('real runner errors remain errors',async t=>{const f=fixture(t);f.bots.turn=async()=>({error:'fixture failure'});const policy={expected,requestIds:['R-1'],text:'audit'};f.bots.queues.set(f.id,[policy.text]);await f.bots.drainCoordination(f.id,policy);assert.equal(f.bots.strictTaskChat(f.id).at(-1).role,'error');assert.equal(f.bots.strictTaskChat(f.id).some(r=>r.coordinationReport),false);});

test('a changed request binding during the turn never seals a new authority snapshot',async t=>{
 const f=fixture(t);f.bots.turn=async()=>{const file=path.join(f.bots.reqDir(),'ledger.jsonl');fs.writeFileSync(file,fs.readFileSync(file,'utf8').replaceAll('owner-original','foreign-owner'));return {text:draft};};
 const policy={expected,requestIds:['R-1'],text:'audit'};f.bots.queues.set(f.id,[policy.text]);await f.bots.drainCoordination(f.id,policy);assert.equal(f.bots.strictTaskChat(f.id).some(r=>r.coordinationReport),false);
});

test('delivery with ordinary browser proof preserves exact long draft and repeats once',async t=>{
 const f=fixture(t),server=await startLinkServer();t.after(()=>server.stop());
 const old=process.env.TERMFLEET_BROWSER_RECEIPTS_DIR;process.env.TERMFLEET_BROWSER_RECEIPTS_DIR=f.root;
 t.after(()=>{if(old===undefined)delete process.env.TERMFLEET_BROWSER_RECEIPTS_DIR;else process.env.TERMFLEET_BROWSER_RECEIPTS_DIR=old;});
 const url=server.url('/ok'),text='The fix is ready. '+('This exact paragraph describes the observed result. '.repeat(40))+`\nTry: Choose the working fixture ${url}`;
 const held=await f.hold(text);assert.ok(held);recordBrowserReceipt({botId:f.id,url},{dir:f.root});
 const first=f.review(held,{mode:'delivery'});assert.equal(first.ok,true);assert.equal(f.bots.strictTaskChat(f.id).find(r=>r.id===first.messageId).text,text);
 const second=f.review(held,{mode:'delivery'});assert.equal(second.repeated,true);assert.equal(second.messageId,first.messageId);
});
test('uncertain fsync is reconfirmed on exact retry without a second publication',async t=>{
 const f=fixture(t),held=await f.hold();const original=fs.fsyncSync;let calls=0;
 fs.fsyncSync=()=>{calls++;throw Error('synthetic fsync uncertainty');};
 try { assert.equal(f.review(held).ok,false);assert.equal(f.review(held).ok,false); } finally {fs.fsyncSync=original;}
 assert.ok(calls>=2);assert.equal(f.bots.strictTaskChat(f.id).filter(r=>r.coordinationReportReview).length,1);
 const again=f.review(held);assert.equal(again.ok,true);assert.equal(again.repeated,true);
});
function historical(f){
 const sessionId='01a180e3-b7d4-7240-b581-fd009768512e',turnId='01a18d26-c85f-77f0-aa86-26a71d83b9d1',since=Date.now()-5000;
 const bot=f.bots.read(f.id);bot.sessions.codex=sessionId;f.bots.write(bot);
 const from={kind:'agent',id:'termfleet-repair',name:'TermFleet repair'};
 const origin=f.bots.append(f.id,{role:'coordination',from,requestIds:['R-1'],text:'Bounded audit',at:since});
 f.bots.append(f.id,{role:'activity',text:'Thinking',at:since+100});
 const error=f.bots.append(f.id,{role:'error',text:'Coordination returned an unchecked delivery report; it is held for verification.',at:since+4000});
 const file=path.join(f.root,`rollout-${sessionId}.jsonl`);
 const row=(at,type,payload)=>JSON.stringify({timestamp:new Date(at).toISOString(),type,payload});
 fs.writeFileSync(file,[row(since-1000,'session_meta',{id:sessionId}),row(since+1000,'event_msg',{type:'task_started',turn_id:turnId}),row(since+2000,'response_item',{type:'message',role:'assistant',phase:'final_answer',content:[{type:'output_text',text:draft}]}),row(since+3000,'event_msg',{type:'task_complete',turn_id:turnId,last_agent_message:null})].join('\n')+'\n');
 const old=PATHS.codexSessions;PATHS.codexSessions=f.root;
 return {origin,error,file,restore:()=>{PATHS.codexSessions=old;}};
}
test('supported recovery uses exact host session and time window, persists once and never publishes',t=>{
 const f=fixture(t),h=historical(f);t.after(h.restore);
 const body={id:f.id,errorMessageId:h.error.id,expected};const first=f.bots.recoverCoordinationReport(body);assert.equal(first.ok,true);
 const row=f.bots.strictTaskChat(f.id).find(r=>r.id===first.messageId);assert.equal(row.text,draft);assert.equal(row.role,'event');assert.equal(row.coordinationReport.source.originMessageId,h.origin.id);
 assert.equal(f.bots.recoverCoordinationReport(body).repeated,true);
 assert.equal(f.review(row).ok,true);assert.equal(f.bots.summary(f.id).state==='failed',false);
});
for(const change of ['new-owner','wrong-marker','wrong-origin','Stop','question','scope','extra'])test(`recovery refuses ${change}`,t=>{
 const f=fixture(t),h=historical(f);t.after(h.restore);let extra={};
 if(change==='new-owner')f.bots.append(f.id,{role:'operator',text:'new request'});
 if(change==='wrong-marker'||change==='wrong-origin'){const file=path.join(f.folder,'chat.jsonl'),rows=f.bots.strictTaskChat(f.id);if(change==='wrong-marker')rows.find(r=>r.id===h.error.id).text='Actual provider failure';else rows.find(r=>r.id===h.origin.id).from.id='foreign';fs.writeFileSync(file,rows.map(r=>JSON.stringify(r)).join('\n')+'\n');}
 if(change==='Stop')f.bots.stop(f.id);
 if(change==='question')f.bots.append(f.id,{role:'bot',text:'Choose',question:{text:'Choose',options:['Yes','No']}});
 if(change==='scope')record([{e:'status',id:'R-1',status:'dropped'}],{dir:f.bots.reqDir()});
 if(change==='extra')extra.text='client supplied final';
 assert.equal(f.bots.recoverCoordinationReport({id:f.id,errorMessageId:h.error.id,expected,...extra}).ok,false);assert.equal(f.bots.strictTaskChat(f.id).some(r=>r.coordinationReport),false);
});

test('authenticated private server recovers and reviews exact evidence with cross-site and body fences', {timeout:20000},async t=>{
 const {spawn}=await import('node:child_process'),{pathToFileURL}=await import('node:url'),net=await import('node:net');
 const f=fixture(t),h=historical(f);h.restore();
 const cfg=path.join(f.root,'cfg');fs.mkdirSync(cfg);fs.renameSync(f.dir,path.join(cfg,'bots'));
 fs.writeFileSync(path.join(cfg,'automatic-actions.paused'),'fixture pause retained');
 const source=process.env.TC_TEST_SOURCE_ROOT||path.resolve(new URL('../..',import.meta.url).pathname),botsUrl=pathToFileURL(fs.realpathSync(path.join(source,'termcontrol/bridge/bots.mjs'))).href;
 const wrapper=path.join(f.root,'private-bots.mjs'),loader=path.join(f.root,'private-loader.mjs');
 const pathsUrl=pathToFileURL(fs.realpathSync(path.join(source,'termcontrol/bridge/paths.mjs'))).href;
 fs.writeFileSync(wrapper,`export * from ${JSON.stringify(botsUrl+'?report-fixture')};\nimport {Bots as Original} from ${JSON.stringify(botsUrl+'?report-fixture')};\nimport {PATHS} from ${JSON.stringify(pathsUrl)};PATHS.codexSessions=${JSON.stringify(f.root)};\nexport class Bots extends Original { drain(){} preflight(){return {ok:true};} }`);
 fs.writeFileSync(loader,`import {registerHooks} from 'node:module';registerHooks({resolve(specifier,context,next){const r=next(specifier,context);return r.url===${JSON.stringify(botsUrl)}?{url:${JSON.stringify(pathToFileURL(wrapper).href)},shortCircuit:true}:r;}});`);
 const reserve=net.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));
 const child=spawn(process.execPath,['--import',loader,'termcontrol/bridge/server.mjs'],{cwd:source,stdio:['ignore','pipe','pipe'],env:{...process.env,TC_CONFIG_DIR:cfg,TC_PORT:String(port),TC_HOST:'127.0.0.1',XDG_DATA_HOME:path.join(f.root,'data'),XDG_RUNTIME_DIR:path.join(f.root,'runtime'),TERMFLEET_REQ_DIR:f.bots.reqDir(),TC_PAUSE_AUTOMATIC_ACTIONS:'1',TC_NO_AGENT_HEALTH:'1',TC_NO_CANARY:'1',TC_NO_TERMINAL_HEALTH:'1',TC_NO_WATCHDOG:'1',TC_NO_AUTO_CLEANUP:'1',TC_NO_AUTO_SLEEP:'1',TC_NO_DOCK_ICON:'1',TC_NO_WAITING_NOTIFY:'1'}});
 let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){const exited=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await exited;}});
 for(let n=0;n<160&&!output.includes('TermControl bridge on');n++){if(child.exitCode!==null)throw Error(output);await new Promise(r=>setTimeout(r,25));}assert.match(output,/TermControl bridge on/);
 const origin=`http://127.0.0.1:${port}`,post=(route,body,cookie='',requestOrigin=origin)=>fetch(origin+route,{method:'POST',headers:{origin:requestOrigin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
 const recover={id:f.id,errorMessageId:h.error.id,expected};
 assert.equal((await post('/api/bot/coordination-report-recover',recover)).status,401);
 const setup=await fetch(origin+'/setup',{method:'POST',redirect:'manual',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:'fixture@example.test',password:'synthetic-report-password',confirm:'synthetic-report-password'})});assert.equal(setup.status,302);const cookie=setup.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie);
 assert.equal((await post('/api/bot/coordination-report-recover',recover,cookie,'https://foreign.example')).status,403);
 assert.equal((await post('/api/bot/coordination-report-recover',{...recover,text:'client draft'},cookie)).status,409);
 const response=await post('/api/bot/coordination-report-recover',recover,cookie);assert.equal(response.status,200);const held=await response.json();assert.equal(held.ok,true);assert.equal(held.text,undefined);
 const review={id:f.id,reportId:held.reportId,digest:held.digest,expected,mode:'observation'};
 assert.equal((await post('/api/bot/coordination-report-review',review)).status,401);
 assert.equal((await post('/api/bot/coordination-report-review',review,cookie,'https://foreign.example')).status,403);
 assert.equal((await post('/api/bot/coordination-report-review',{...review,owner:true},cookie)).status,409);
 const published=await(await post('/api/bot/coordination-report-review',review,cookie)).json();assert.equal(published.ok,true);
 assert.equal((await(await post('/api/bot/coordination-report-review',review,cookie)).json()).repeated,true);
 const view=await(await fetch(origin+`/api/bot?id=${f.id}`,{headers:{cookie}})).json();
 assert.ok(view.messages.some(r=>r.coordinationReport?.reportId===held.reportId));assert.ok(view.messages.some(r=>r.id===published.messageId&&r.role==='event'&&r.text===draft));
 assert.equal(fs.readFileSync(path.join(cfg,'automatic-actions.paused'),'utf8'),'fixture pause retained');
});

for(const failure of ['append','readback'])test(`uncertain ${failure} cannot acknowledge or duplicate evidence`,async t=>{
 const f=fixture(t),held=await f.hold();
 if(failure==='append'){
  const original=fs.writeFileSync;fs.writeFileSync=(file,...args)=>{if(typeof file==='number')throw Error('synthetic append refusal');return original(file,...args);};
  try{assert.equal(f.review(held).ok,false);}finally{fs.writeFileSync=original;}
  assert.equal(f.bots.strictTaskChat(f.id).some(r=>r.coordinationReportReview),false);
  assert.equal(f.review(held).repeated,false);
 }else{
  const original=f.bots.strictTaskChat.bind(f.bots);let calls=0;
  f.bots.strictTaskChat=(id)=>{if(++calls===2)throw Error('synthetic readback uncertainty');return original(id);};
  try{assert.equal(f.review(held).ok,false);}finally{f.bots.strictTaskChat=original;}
  assert.equal(f.bots.strictTaskChat(f.id).filter(r=>r.coordinationReportReview).length,1);
  assert.equal(f.review(held).repeated,true);
 }
 assert.equal(f.bots.strictTaskChat(f.id).filter(r=>r.coordinationReportReview).length,1);
});
test('an oversized held draft is refused without silently truncating quoted evidence',async t=>{
 const f=fixture(t);await f.hold('The fix is ready. '+'x'.repeat(32769));assert.equal(f.bots.strictTaskChat(f.id).some(r=>r.coordinationReport),false);assert.equal(f.bots.strictTaskChat(f.id).at(-1).role,'error');
});

test('idle Stop cancellation survives restart and cannot resurrect an outstanding report',async t=>{
 const f=fixture(t),held=await f.hold();f.bots.stop(f.id);
 const restart=new Bots({dir:f.dir});restart.requirementsDir=f.bots.reqDir();
 assert.equal(restart.reviewCoordinationReport({id:f.id,reportId:held.coordinationReport.reportId,digest:held.coordinationReport.digest,expected,mode:'observation'}).ok,false);
 assert.equal(restart.strictTaskChat(f.id).some(r=>r.coordinationReportReview),false);
});
test('duplicate durable review receipts refuse rather than selecting a convenient success',async t=>{
 const f=fixture(t),held=await f.hold(),first=f.review(held);assert.equal(first.ok,true);
 const receipt=f.bots.strictTaskChat(f.id).find(r=>r.id===first.messageId);f.bots.append(f.id,{...receipt,id:'duplicate-receipt'});
 assert.equal(f.review(held).ok,false);
});
