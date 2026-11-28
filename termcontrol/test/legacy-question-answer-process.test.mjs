import {readBotState} from '../bridge/bot-stores.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

test('exact retained original after legacy collision accepts one typed answer and persists closed across process restart',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-legacy-question-process-'));
 try{
  const source=`
   import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
   import {Bots} from ${JSON.stringify(new URL('../bridge/bots.mjs',import.meta.url).href)};
   import {validateInteractiveAnswer} from ${JSON.stringify(new URL('../bridge/interactive-questions.mjs',import.meta.url).href)};
   const root=process.env.TF_LEGACY_PROCESS_DIR,botdir=path.join(root,'bots'),reqdir=path.join(root,'requirements');
   fs.mkdirSync(reqdir,{recursive:true});
   Object.assign(process.env,{TERMFLEET_REQUESTS_DIR:reqdir,TERMFLEET_REQUIREMENTS_DIR:reqdir,TERMFLEET_OWNER_WORDS_DIR:path.join(root,'owner-words')});
   let runs=0;const settings={dir:botdir,run:async()=>{runs++;return{text:'Isolated fixture answer saved; no action was performed.'};},fill:()=>null,preflight:()=>({ok:true}),callerIssuer:()=>null,checks:{home:root}};
   const open=()=>{const b=new Bots(settings);b.preflight=()=>({ok:true});b.available=()=>true;b.ownerWordsBase=path.join(root,'owner-words');b.requirementsDir=reqdir;return b;};
   const bots=open(),{bot}=bots.create({name:'Legacy question isolated',provider:'codex',fallback:'none',cwd:root});
   const q={id:'d6e077a83ec9',role:'bot',text:'',question:{text:"Should paper-bot create a GPT Image 2 picture, with no text or logos, for every approved story that arrives without one? They'd be posted publicly.",options:['Yes, add pictures','No, keep text only'],recommended:0}};
   bots.append(bot.id,q);bots.append(bot.id,{id:'incidental',role:'operator',text:'Yes, add pictures'});
   for(let i=0;i<305;i++)bots.append(bot.id,{role:'note',text:'Unrelated later fixture activity'});
   const file=path.join(botdir,bot.id,'chat.jsonl'),before=fs.readFileSync(file);
   const visible=bots.view(bot.id).messages.find(m=>m.id===q.id);
   assert.ok(visible);assert.equal(visible.questionResolution,undefined);
   const answer={kind:'choice',optionId:q.id+':0'};
   assert.equal(validateInteractiveAnswer(bots.messages(bot.id),q.id,answer).ok,true,'same enabled card must validate against whole durable history');
   assert.deepEqual(fs.readFileSync(file),before,'projection and validation do not record approval');
   const sent=bots.send(bot.id,'ignored',{owner:true,answerTo:q.id,questionAnswer:answer,sendId:'isolated-exact-answer'});
   assert.equal(sent.ok,true,sent.error);
   for(let i=0;i<100&&(bots.running.size||bots.queues.get(bot.id)?.length);i++)await new Promise(r=>setTimeout(r,5));
   assert.equal(runs,1);
   const reload=open(),answers=reload.messages(bot.id).filter(m=>m.answerTo===q.id);
   assert.equal(answers.length,1);assert.equal(answers[0].text,'Yes, add pictures');
   assert.equal(answers[0].questionAnswer.optionId,answer.optionId);
   assert.equal(validateInteractiveAnswer(reload.messages(bot.id),q.id,answer).code,'question-closed');
   assert.equal(reload.send(bot.id,'ignored',{owner:true,answerTo:q.id,questionAnswer:answer,sendId:'isolated-exact-answer'}).repeated,true);
   assert.equal(reload.send(bot.id,'ignored',{owner:true,answerTo:q.id,questionAnswer:answer,sendId:'isolated-new-answer'}).code,'question-closed');
   assert.equal(runs,1);console.log(JSON.stringify({accepted:true,answerCount:answers.length,runs,closedAfterReload:true,noExternalAction:true}));
  `;
  const child=spawnSync(process.execPath,['--input-type=module','-e',source],{encoding:'utf8',env:{...process.env,TF_LEGACY_PROCESS_DIR:root,TC_CONFIG_DIR:path.join(root,'config'),XDG_CONFIG_HOME:path.join(root,'xdg'),XDG_DATA_HOME:path.join(root,'data'),TERMFLEET_OWNER_WORDS_DIR:path.join(root,'owner-words'),TERMFLEET_REQUESTS_DIR:path.join(root,'requirements'),TERMFLEET_REQUIREMENTS_DIR:path.join(root,'requirements')},timeout:15000});
  assert.equal(child.status,0,(child.stderr||child.stdout).slice(-4000));assert.match(child.stdout,/"closedAfterReload":true/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('authenticated private HTTP choice accepts the retained legacy-collision card once and preserves its receipt through server restart',{timeout:20000},async t=>{
 const {spawn}=await import('node:child_process'),{default:net}=await import('node:net'),{pathToFileURL}=await import('node:url');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-exact-question-http-')),cfg=path.join(root,'config');fs.mkdirSync(cfg);
 const pause=path.join(cfg,'automatic-actions.paused');fs.writeFileSync(pause,'Private question test remains paused.');
 const botsUrl=fs.realpathSync(new URL('../bridge/bots.mjs',import.meta.url)),projectionUrl=pathToFileURL(fs.realpathSync(new URL('../bridge/interactive-questions.mjs',import.meta.url))).href;
 const wrapper=path.join(root,'private-bots.mjs'),loader=path.join(root,'loader.mjs'),calls=path.join(root,'calls.jsonl');
 fs.writeFileSync(wrapper,`import fs from 'node:fs';import path from 'node:path';import{Bots as Original}from${JSON.stringify(pathToFileURL(botsUrl).href+'?private-question')};export * from${JSON.stringify(pathToFileURL(botsUrl).href+'?private-question')};export class Bots extends Original{constructor(options){super({...options,fill:()=>null,callerIssuer:()=>null,run:async()=>{fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify({fakeInvocation:true})+'\\n');return{text:'Isolated answer received. No external action performed.'};}});this.ownerWordsBase=${JSON.stringify(path.join(root,'owner'))};this.requirementsDir=${JSON.stringify(path.join(root,'requests'))};}preflight(){return{ok:true};}terminalDigest(){return '';}liveNow(){return null;}returnIfReset(){}freshStartIfFull(){}}`);
 const baseline=process.env.TF_QUESTION_ANSWER_BASELINE;
 fs.writeFileSync(loader,`import{registerHooks}from'node:module';registerHooks({resolve(s,c,next){const r=next(s,c);if(r.url===${JSON.stringify(pathToFileURL(botsUrl).href)})return{url:${JSON.stringify(pathToFileURL(wrapper).href)},shortCircuit:true};${baseline?`if(r.url===${JSON.stringify(projectionUrl)})return{url:${JSON.stringify(pathToFileURL(baseline).href)},shortCircuit:true};`:''}return r;}});`);
 const reserve=net.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));
 const origin=`http://127.0.0.1:${port}`;let child,output='';
 const stop=async()=>{if(child&&child.exitCode===null&&child.signalCode===null){const ended=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await ended;}};
 t.after(async()=>{await stop();fs.rmSync(root,{recursive:true,force:true});});
 const start=async()=>{output='';child=spawn(process.execPath,['--import',loader,new URL('../bridge/server.mjs',import.meta.url).pathname],{stdio:['ignore','pipe','pipe'],env:{...process.env,TC_CONFIG_DIR:cfg,TC_BOTS_HOME:path.join(root,'bot-home'),TC_HOST:'127.0.0.1',TC_PORT:String(port),XDG_DATA_HOME:path.join(root,'data'),XDG_RUNTIME_DIR:path.join(root,'runtime'),XDG_CACHE_HOME:path.join(root,'cache'),TERMFLEET_REQ_DIR:path.join(root,'requests'),TC_PAUSE_AUTOMATIC_ACTIONS:'1',TC_NO_AGENT_HEALTH:'1',TC_NO_CANARY:'1',TC_NO_TERMINAL_HEALTH:'1',TC_NO_WATCHDOG:'1',TC_NO_AUTO_CLEANUP:'1',TC_NO_AUTO_SLEEP:'1',TC_NO_DOCK_ICON:'1',TC_NO_WAITING_NOTIFY:'1'}});child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);for(let n=0;n<160&&!output.includes('TermControl bridge on');n++){if(child.exitCode!==null)throw Error('Private server startup failed');await new Promise(r=>setTimeout(r,20));}assert.match(output,/TermControl bridge on/);};
 const post=(route,body,cookie='',from=origin)=>fetch(origin+route,{method:'POST',headers:{origin:from,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
 await start();assert.equal((await post('/api/bot/send',{})).status,401);
 const password='private-question-fixture-password';const setup=await fetch(origin+'/setup',{method:'POST',redirect:'manual',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:'fixture@example.test',password,confirm:password})});assert.equal(setup.status,302);const cookie=setup.headers.get('set-cookie').split(';')[0];
 const created=await post('/api/bots',{name:'Private exact question',provider:'codex',fallback:'none',cwd:root},cookie);assert.equal(created.status,200);const{bot}=await created.json();
 const q={id:'d6e077a83ec9',role:'bot',text:'',question:{text:"Should paper-bot create a GPT Image 2 picture, with no text or logos, for every approved story that arrives without one? They'd be posted publicly.",options:['Yes, add pictures','No, keep text only'],recommended:0}};
 const file=path.join(cfg,'bots',bot.id,'chat.jsonl');fs.appendFileSync(file,[q,{id:'incidental',role:'operator',text:'Yes, add pictures'},...Array.from({length:305},(_,i)=>({id:'later-'+i,role:'note',text:'Later fixture activity'}))].map(JSON.stringify).join('\n')+'\n');
 const input={id:bot.id,text:'Yes, add pictures',answerTo:q.id,questionAnswer:{kind:'choice',optionId:q.id+':0'},sendId:'exact-http-once'};
 const before=fs.readFileSync(file);assert.equal((await post('/api/bot/send',input,cookie,'https://foreign.example')).status,403);assert.deepEqual(fs.readFileSync(file),before);
 const sent=await post('/api/bot/send',input,cookie),receipt=await sent.json();assert.equal(sent.status,200,JSON.stringify(receipt));assert.equal(receipt.ok,true);
 for(let n=0;n<200&&(!fs.existsSync(calls)||readBotState(path.join(cfg,'bots',bot.id)).inflight);n++)await new Promise(r=>setTimeout(r,10));
 assert.equal(fs.readFileSync(calls,'utf8').trim().split('\n').length,1);await stop();await start();
 const replay=await post('/api/bot/send',input,cookie);assert.equal(replay.status,200);assert.equal((await replay.json()).repeated,true);
 const duplicate=await post('/api/bot/send',{...input,sendId:'new-http-once'},cookie);const refused=await duplicate.json();assert.equal(duplicate.status,200);assert.equal(refused.code,'question-closed');assert.equal(refused.sent,false);assert.equal(refused.question.status,'answered','the card comes back as it now is');
 const chat=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse),answers=chat.filter(row=>row.answerTo===q.id);assert.equal(answers.length,1);assert.equal(answers[0].id,receipt.message.id);assert.equal(answers[0].questionAnswer.optionId,q.id+':0');assert.ok(fs.readFileSync(file).subarray(0,before.length).equals(before));
 assert.equal(fs.readFileSync(calls,'utf8').trim().split('\n').length,1);assert.equal(fs.readFileSync(pause,'utf8'),'Private question test remains paused.');
});
