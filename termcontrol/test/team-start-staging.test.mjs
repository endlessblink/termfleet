import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Bots } from '../bridge/bots.mjs';
import { createHelperCompletionObserver } from '../bridge/helper-completion-observer.mjs';
import { completionLifecycle } from '../bridge/adapters/codex.mjs';
const script = new URL('../../scripts/termfleet-team.mjs', import.meta.url).pathname;
function fixture(t) {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-team-stage-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const loader=path.join(root,'loader.mjs'),preload=path.join(root,'preload.mjs'),trace=path.join(root,'trace.jsonl');
 fs.writeFileSync(loader,`export async function load(url,context,next){let code;
 if(url.endsWith('/scripts/termfleet-child.mjs'))code='export * from '+JSON.stringify(url+'?fixture')+';export const resolveCaller=()=>({kind:"terminal",paneId:null});';
 if(url.endsWith('/scripts/lib/bot-caller.mjs'))code='export * from '+JSON.stringify(url+'?fixture')+';export const resolveBotCaller=()=>process.env.FIXTURE_BOT_FOLDER?{botFolder:process.env.FIXTURE_BOT_FOLDER,generationId:process.env.FIXTURE_GENERATION,issuingTurnId:"00000000-0000-4000-8000-000000000002",workflowScope:process.env.FIXTURE_OWNER_WORKFLOW==="1"?{kind:"owner-request-v1",claimId:"fixture-claim"}:undefined}:null;';
 if(url.endsWith('/termcontrol/bridge/orchestrate.mjs'))code='export * from '+JSON.stringify(url+'?fixture')+';export const fleetPanes=async()=>[];';
 if(url.endsWith('/scripts/lib/provider-launch-policy.mjs'))code='export const assertProviderLaunch=()=>{};';
  if(url.endsWith('/termcontrol/bridge/delivery.mjs')&&process.env.FIXTURE_STARTED==='1')code='export * from '+JSON.stringify(url+'?fixture')+';export const confirmStarted=async()=>({started:true,notes:[]});';
 return code?{format:'module',shortCircuit:true,source:code}:next(url,context);}`);
 fs.writeFileSync(preload,`import fs from 'node:fs';import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
 const mkdir=fs.mkdirSync;fs.mkdirSync=(file,...args)=>{if(String(file).includes('/.cache/termfleet/tasks')||(process.env.FIXTURE_STAGE_FAIL==='1'&&String(file).endsWith('/child-tasks')))throw Object.assign(Error('Injected read-only task staging'),{code:'EROFS'});return mkdir(file,...args);};
  cp.spawnSync=(bin,args,options)=>{const at=args.indexOf('--task-file'),file=at<0?null:args[at+1];fs.appendFileSync(process.env.FIXTURE_TRACE,JSON.stringify({bin,args,file,task:file?fs.readFileSync(file,'utf8'):null})+'\\n');if(process.env.FIXTURE_UNCERTAIN==='1')return {status:3,stdout:JSON.stringify({childPaneId:'fixture-child'})+'\\n'};return {status:0,stdout:JSON.stringify({ok:process.env.FIXTURE_RECEIPT_OK!=='false',provider:process.env.FIXTURE_RECEIPT_PROVIDER==='missing'?undefined:process.env.FIXTURE_RECEIPT_PROVIDER||'codex',childPaneId:'fixture-child'})+'\\n'};};syncBuiltinESMExports();`);
  return {root,trace,run(extra={},taskArgs=['--task','Perform the isolated fixture check.'],providerArgs=['--provider','codex']){return spawnSync(process.execPath,['--import',preload,'--experimental-loader',loader,script,'start',...providerArgs,'--cwd',root,...taskArgs,'--no-req','An isolated staging fixture.',...(extra.FIXTURE_STARTED==='1'?[]:['--no-wait'])],{encoding:'utf8',env:{...process.env,XDG_DATA_HOME:path.join(root,'data'),TC_CONFIG_DIR:path.join(root,'config'),TERMFLEET_REQ_DIR:path.join(root,'requirements'),TERMFLEET_BOT_ID:'',TERMFLEET_BOT_NAME:'',TERMFLEET_BOT_CALLER_TOKEN:'',TERMFLEET_PANE_ID:'',FIXTURE_TRACE:trace,...extra}});}};
}

test('default launch identity survives repeated follows and restart into exact passive completion',async t=>{
 const f=fixture(t),bots=new Bots({dir:path.join(f.root,'bots'),fill:()=>null});bots.drain=()=>{};
 const {bot}=bots.create({name:'Private launch parent',cwd:f.root});
 bots.append(bot.id,{id:'fixture-owner',role:'operator',text:'Check the private helper.'});
 const registeredAt=Date.now();
 const result=f.run({FIXTURE_BOT_FOLDER:bots.folder(bot.id),FIXTURE_GENERATION:bot.generationId},undefined,[]);
 assert.equal(result.status,0,result.stderr);
 const file=path.join(bots.folder(bot.id),'helpers.json'),helpers=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.equal(helpers[0].provider,'codex','use the provider chosen by child creation, even without a CLI provider flag');
 assert.equal(helpers[0].completionEnrollment.kind,'new-session');
 assert.ok(helpers[0].completionEnrollment.registeredAt>=registeredAt);
 const original=structuredClone(helpers[0]);
 for(let i=1;i<=3;i++)helpers.push({...original,provider:'codex',sessionId:'fixture-session',at:original.at+i,followed:true,
   parentCaller:{...original.parentCaller,issuingTurnId:`follow-turn-${i}`},completionEnrollment:{source:'fixture-source',cursor:20}});
 fs.writeFileSync(file,JSON.stringify(helpers));
 const restarted=new Bots({dir:path.join(f.root,'bots'),fill:()=>null});
 const forbidden=()=>{throw Error('Passive observation must not execute or retire work');};
 restarted.drain=forbidden;restarted.wake=forbidden;restarted.endFollow=forbidden;
 const completion={turnId:'fixture-completed-turn',cursor:20,source:'private-fixture:10',result:'Private checked result',
   startedAt:new Date(original.completionEnrollment.registeredAt+1000).toISOString(),completedAt:new Date(original.completionEnrollment.registeredAt+2000).toISOString()};
 const source=path.join(f.root,'private-lifecycle.jsonl');
 fs.writeFileSync(source,[{type:'event_msg',timestamp:completion.startedAt,payload:{type:'task_started',turn_id:completion.turnId}},
   {type:'event_msg',timestamp:completion.completedAt,payload:{type:'task_complete',turn_id:completion.turnId,last_agent_message:completion.result}}].map(JSON.stringify).join('\n')+'\n');
 const observe=createHelperCompletionObserver({automatic:{draining:false,observe:fn=>fn()},bots:restarted,
   currentPanes:async()=>({daemon:true,panes:[{id:'fixture-child',provider:'codex',sessionId:'fixture-session',alive:true}]}),
   readHelpers:()=>JSON.parse(fs.readFileSync(file,'utf8')),readLifecycle:(pane,enrolled)=>completionLifecycle(pane,enrolled,source)});
 await observe();await observe();
 const saved=restarted.read(bot.id),events=Object.values(saved.helperEvents||{});
 assert.equal(events.length,1);assert.equal(events[0].identity.incarnation,String(original.at));
 assert.equal(events[0].identity.turnId,completion.turnId);assert.equal(events[0].state,'observed');
 assert.equal(saved.queued,undefined);assert.equal(restarted.queues.get(bot.id),undefined);
 assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),helpers,'observation cannot rewrite ownership to fit');
});

for(const mode of ['missing','unsupported','conflicting','failed','uncertain'])test(`bot launch refuses ${mode} creation identity without registering or retrying`,t=>{
 const f=fixture(t),folder=path.join(f.root,'private-parent');fs.mkdirSync(folder);
 const extra={FIXTURE_BOT_FOLDER:folder};
 if(mode==='failed')extra.FIXTURE_RECEIPT_OK='false';
 else if(mode==='uncertain')extra.FIXTURE_UNCERTAIN='1';
 else extra.FIXTURE_RECEIPT_PROVIDER=mode==='conflicting'?'opencode':mode;
 const result=f.run(extra);
 assert.equal(result.status,3,result.stderr);
 assert.match(result.stderr,/agent identity was not confirmed/);
 assert.equal(fs.existsSync(path.join(folder,'helpers.json')),false);
 assert.equal(fs.readFileSync(f.trace,'utf8').trim().split('\n').length,1,'an uncertain launch must never be retried');
});
test('ordinary team start stages on the existing allowed child transport before creation despite read-only legacy cache',t=>{
 const f=fixture(t),result=f.run();assert.equal(result.status,0,result.stderr);
 const rows=fs.readFileSync(f.trace,'utf8').trim().split('\n').map(JSON.parse);assert.equal(rows.length,1);
 assert.ok(rows[0].file.startsWith(path.join(f.root,'data','terminal-workspace','child-tasks')+path.sep));
 assert.match(path.basename(rows[0].file),/^termfleet-helper-v1-[a-f0-9-]{36}\.md$/);
 assert.match(rows[0].task,/Perform the isolated fixture check/);assert.match(rows[0].task,/\[delivery D-[a-f0-9]+\]/);
 assert.equal(fs.statSync(rows[0].file).mode&0o777,0o600);
});
test('staging failure happens before child creation and cannot leave an orphan',t=>{
 const f=fixture(t),result=f.run({FIXTURE_STAGE_FAIL:'1'});assert.notEqual(result.status,0);assert.equal(fs.existsSync(f.trace),false);
});
test('an owner workflow starts a helper through the same door as any other turn',t=>{
 const f=fixture(t),folder=path.join(f.root,'private-parent');fs.mkdirSync(folder);
 fs.writeFileSync(path.join(folder,'bot.json'),JSON.stringify({id:'abcdef012345'}));
 const result=f.run({FIXTURE_BOT_FOLDER:folder,FIXTURE_OWNER_WORKFLOW:'1'}),other=f.run({FIXTURE_BOT_FOLDER:folder});
 assert.equal(result.status,other.status,result.stderr+other.stderr);
 assert.doesNotMatch(result.stderr,/prospective/i);
 assert.equal(fs.readFileSync(f.trace,'utf8').trim().split('\n').length,2,'both asked for a terminal the same way');
});
test('pictures are refused when a created agent has no current exact pane',t=>{
 const f=fixture(t),picture=path.join(f.root,'fixture.png');fs.writeFileSync(picture,'private fixture');
 const result=f.run({FIXTURE_STARTED:'1'},['--task','Check the private fixture.','--image',picture]);
 assert.equal(result.status,3,result.stderr+result.stdout);
 assert.match(result.stderr,/pictures were NOT sent.*connection was not confirmed/);
 assert.equal(fs.readFileSync(f.trace,'utf8').trim().split('\n').length,1,'no repeated child creation');
});
test('post-creation uncertainty returns failure without automatically creating another child',t=>{
 const f=fixture(t),result=f.run({FIXTURE_UNCERTAIN:'1'});assert.equal(result.status,3,result.stderr);
 assert.equal(fs.readFileSync(f.trace,'utf8').trim().split('\n').length,1);
});

for(const flag of ['--file','--task-file'])test(`start reads ${flag} before staging its exact task`,t=>{
 const f=fixture(t),file=path.join(f.root,'task.md');fs.writeFileSync(file,'Read this file task exactly.\nSecond line.');
 const result=f.run({},[flag,file]);assert.equal(result.status,0,result.stderr);
 const rows=fs.readFileSync(f.trace,'utf8').trim().split('\n').map(JSON.parse);assert.equal(rows.length,1);assert.match(rows[0].task,/Read this file task exactly\.\nSecond line\./);
});
for(const mode of ['task+file','task+task-file','file+task-file','all','none','empty-task','blank-task','empty-file','blank-file','missing-file','valueless-file'])test(`start rejects ${mode} before staging or child creation`,t=>{
 const f=fixture(t),file=path.join(f.root,'task.md');fs.writeFileSync(file,mode==='empty-file'?'':mode==='blank-file'?' \n\t':'Fixture task');
 const inputs={
  'task+file':['--task','Inline task','--file',file],
  'task+task-file':['--task','Inline task','--task-file',file],
  'file+task-file':['--file',file,'--task-file',file],
  all:['--task','Inline task','--file',file,'--task-file',file],none:[],
  'empty-task':['--task',''],'blank-task':['--task',' \n\t'],
  'empty-file':['--file',file],'blank-file':['--file',file],
  'missing-file':['--file',path.join(f.root,'absent.md')],'valueless-file':['--file']
 };
 const result=f.run({},inputs[mode]);assert.notEqual(result.status,0,`${mode}: ${result.stdout}`);
 assert.equal(fs.existsSync(f.trace),false);assert.equal(fs.existsSync(path.join(f.root,'data','terminal-workspace','child-tasks')),false);
});
