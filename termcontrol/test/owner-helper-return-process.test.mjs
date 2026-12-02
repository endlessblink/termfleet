import {readBotState} from '../bridge/bot-stores.mjs';
import {createProviderState,readBotJson} from '../bridge/provider-state.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {pathToFileURL,fileURLToPath} from 'node:url';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
for(const backup of [false,true])test(`private authenticated ${backup?'Claude-configured Codex-backup':'Codex'} owner intake and offline CLI return survive server restart once without unpausing`, {timeout:20000},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-owner-return-process-')),cfg=path.join(root,'config');fs.mkdirSync(cfg);
 const pause=path.join(cfg,'automatic-actions.paused');fs.writeFileSync(pause,'Keep automatic work paused.');
 const source=path.resolve(new URL('../..',import.meta.url).pathname),url=rel=>pathToFileURL(fs.realpathSync(path.join(source,rel))).href;
 const botsUrl=url('termcontrol/bridge/bots.mjs'),callerUrl=url('scripts/lib/bot-caller.mjs'),observerUrl=url('termcontrol/bridge/helper-manual-return.mjs');
 const wrapper=path.join(root,'private-bots.mjs'),loader=path.join(root,'loader.mjs'),control=path.join(root,'allow-return'),authority=path.join(root,'callers'),invocations=path.join(root,'calls.jsonl'),config=path.join(root,'fixture.json');
 fs.writeFileSync(config,JSON.stringify({teamModule:url('scripts/termfleet-team.mjs'),authority,artifact:path.join(root,'artifact'),invocations}));
 const bin=fileURLToPath(new URL('./fixtures/manual-return-cli.mjs',import.meta.url));
 fs.writeFileSync(wrapper,`import fs from 'node:fs';import path from 'node:path';
import {Bots as Original,runBrain} from ${JSON.stringify(botsUrl+'?owner-process')};
import {issueBotCaller} from ${JSON.stringify(callerUrl)};
import {createManualHelperReturnObserver} from ${JSON.stringify(observerUrl)};
export * from ${JSON.stringify(botsUrl+'?owner-process')};
export class Bots extends Original {
 constructor(options){super({...options,fill:()=>null,callerIssuer:input=>issueBotCaller(input,{base:${JSON.stringify(authority)}}),run:async(bot,text,callbacks)=>{
  const result=await runBrain(bot,text,{...callbacks,onUsage:()=>{},bins:{codex:${JSON.stringify(bin)}},env:{TF_MANUAL_RETURN_FIXTURE:${JSON.stringify(config)},TERMFLEET_GENTLE_BRAINS:'0'}});
  if(!text.includes('Exact helper return:')){const helper=JSON.parse(fs.readFileSync(path.join(this.folder(bot.id),'helpers.json'),'utf8'))[0];
   this.acceptHelperEvent(bot.id,{identity:{botId:bot.id,paneId:'worker',incarnation:String(helper.at),provider:'codex',sessionId:'worker-session',turnId:'worker-turn',kind:'completion'},text:'Exact worker artifact result',enrollmentKey:'fixture',enrollment:{cursor:10}},{observationOnly:true});}
  return result;
 }});this.ownerWordsBase=${JSON.stringify(path.join(root,'owner'))};this.requirementsDir=${JSON.stringify(path.join(root,'requests'))};
 const observe=createManualHelperReturnObserver({automatic:{paused:true,draining:false},bots:this,currentPanes:async()=>({daemon:true,panes:[{id:'worker',provider:'codex',sessionId:'worker-session',alive:true,turn:'idle',producing:false,pendingTools:false}]}),readQuestion:async()=>null,readLifecycle:()=>({source:'fixture-source',cursor:10,activeTurn:null,more:false,completions:[{turnId:'worker-turn'}]})});
 const timer=setInterval(()=>{if(fs.existsSync(${JSON.stringify(control)}))observe().catch(()=>{});},50);timer.unref();
 }
 preflight(){return{ok:true};}terminalDigest(){return '';}liveNow(){return null;}returnIfReset(){}freshStartIfFull(){}
}
`);
 fs.writeFileSync(loader,`import{registerHooks}from'node:module';registerHooks({resolve(s,c,next){const r=next(s,c);return r.url===${JSON.stringify(botsUrl)}?{url:${JSON.stringify(pathToFileURL(wrapper).href)},shortCircuit:true}:r;}});`);
 const reservation=net.createServer();await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));const port=reservation.address().port;await new Promise(resolve=>reservation.close(resolve));
 let child,output='';
 const stop=async()=>{if(child&&child.exitCode===null&&child.signalCode===null){const done=new Promise(resolve=>child.once('exit',resolve));child.kill('SIGTERM');await done;}};
 t.after(async()=>{await stop();fs.rmSync(root,{recursive:true,force:true});});
 const start=async()=>{output='';child=spawn(process.execPath,['--import',loader,'termcontrol/bridge/server.mjs'],{cwd:source,stdio:['ignore','pipe','pipe'],env:{...process.env,TC_CONFIG_DIR:cfg,TC_HOST:'127.0.0.1',TC_PORT:String(port),XDG_DATA_HOME:path.join(root,'data'),XDG_RUNTIME_DIR:path.join(root,'runtime'),XDG_CACHE_HOME:path.join(root,'cache'),TC_PAUSE_AUTOMATIC_ACTIONS:'1',TC_NO_AGENT_HEALTH:'1',TC_NO_CANARY:'1',TC_NO_TERMINAL_HEALTH:'1',TC_NO_WATCHDOG:'1',TC_NO_AUTO_CLEANUP:'1',TC_NO_AUTO_SLEEP:'1',TC_NO_DOCK_ICON:'1',TC_NO_WAITING_NOTIFY:'1'}});child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
  for(let n=0;n<160&&!output.includes('TermControl bridge on');n++){if(child.exitCode!==null)throw Error('Private server startup failed');await delay(25);}assert.match(output,/TermControl bridge on/);};
 const origin=`http://127.0.0.1:${port}`,request=(route,body,cookie='',requestOrigin=origin)=>fetch(origin+route,{method:'POST',headers:{origin:requestOrigin,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
 await start();assert.equal((await request('/api/bot/send',{})).status,401);
 const password='private-owner-fixture-password-42';const setup=await fetch(origin+'/setup',{method:'POST',redirect:'manual',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:'fixture@example.test',password,confirm:password})});assert.equal(setup.status,302);const cookie=setup.headers.get('set-cookie').split(';')[0];
 const created=await request('/api/bots',{name:'Ordinary owner process',job:'Private isolated task',provider:backup?'claude':'codex',fallback:backup?'codex':'none',cwd:root},cookie);assert.equal(created.status,200);const {bot}=await created.json();
  // Provider selection lives in its canonical store, not the legacy bot.json.
  if(backup){
   const providers=createProviderState({file:path.join(cfg,'bots','provider-state.json')});
   assert.ok(providers.file.startsWith(root+path.sep),'only private provider state is changed');
   const initial=providers.bot(bot.id);assert.equal(initial.provider,'claude');assert.equal(initial.fallback,'codex');
   providers.setBot(bot.id,{...initial,active:'codex'});
   assert.equal(readBotJson(path.join(cfg,'bots',bot.id)).active,'codex','the bridge sees the canonical backup selection before owner intake');
  }
 const input={id:bot.id,text:'Produce the isolated artifact with one helper and verify its result.',sendId:'owner-process-once'};
 assert.equal((await request('/api/bot/send',input,cookie,'https://foreign.example')).status,403);
 assert.equal((await request('/api/bot/send',input,cookie)).status,200);
 const file=path.join(cfg,'bots',bot.id,'bot.json'),read=()=>readBotState(path.dirname(file)); // S2.24: joined from the bot's stores
 for(let n=0;n<200&&read().ownerTaskReturn?.state!=='produced-unverified';n++)await delay(10);
 assert.equal(read().ownerTaskReturn.state,'produced-unverified');assert.equal(read().ownerTaskReturn.helperReturn.state,'granted');
 assert.deepEqual(read().ownerTaskReturn.helperReturn.providerSnapshot,{configuredProvider:backup?'claude':'codex',activeProvider:'codex',fallback:backup?'codex':null});
 assert.equal(read().ownerTaskReturn.helperReturn.sessionId,'offline-parent-session');
 assert.equal(fs.readFileSync(invocations,'utf8').trim().split('\n').length,1);
 await stop();fs.writeFileSync(control,'Allow the original return.');await start();
 for(let n=0;n<200&&read().ownerTaskReturn.helperReturn.state!=='produced-unverified';n++)await delay(10);
 assert.equal(read().ownerTaskReturn.helperReturn.state,'produced-unverified');
 const replay=await request('/api/bot/send',input,cookie);assert.equal((await replay.json()).repeated,true);await delay(120);
 assert.deepEqual(fs.readFileSync(invocations,'utf8').trim().split('\n').map(JSON.parse).map(row=>row.returning),[false,true]);
 const invocationRows=fs.readFileSync(invocations,'utf8').trim().split('\n').map(JSON.parse);
 assert.ok(invocationRows.every(row=>row.workflowScope?.kind==='owner-request-v1'));
 assert.deepEqual(invocationRows.map(row=>row.workflowScope.requestIds),[read().ownerTaskReturn.requestIds,read().ownerTaskReturn.requestIds]);
 assert.equal(invocationRows[0].workflowScope.claimId,invocationRows[1].workflowScope.claimId);
 assert.equal(fs.readFileSync(pause,'utf8'),'Keep automatic work paused.');assert.equal(read().queued,undefined);
 const chat=fs.readFileSync(path.join(cfg,'bots',bot.id,'chat.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(chat.filter(row=>row.role==='operator').length,1);assert.equal(chat.some(row=>row.agentTask),false);assert.match(chat.findLast(row=>row.role==='bot').text,/independently read and verified/);
});
