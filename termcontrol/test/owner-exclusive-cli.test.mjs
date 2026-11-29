import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';import {spawn} from 'node:child_process';
for(const [command,choice] of [['team',false],['child',false],['team',true]])test(`owner ${command} selector ${choice?'never sends explicit choices to the fixed-profile reservation':'reaches one local host reservation without staging'}`,async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-owner-cli-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const claim='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222',paneId='terminal-private';
 const loader=path.join(root,'loader.mjs');fs.writeFileSync(loader,`export async function load(url,c,n){let source;
 if(url.endsWith('/scripts/lib/bot-caller.mjs'))source='export * from '+JSON.stringify(url+'?real')+';export const resolveBotCaller=()=>({botFolder:${JSON.stringify(root)},workflowScope:{kind:"owner-request-v1",claimId:"${claim}",requestIds:[]}});';
 if(url.endsWith('/scripts/lib/bot-workflow-preflight.mjs'))source='export const checkBotTask=()=>null;export const botTaskContext=()=>"";';
 return source?{format:'module',shortCircuit:true,source}:n(url,c);}`);
 const calls=[];const server=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;calls.push({url:req.url,body:JSON.parse(raw),token:req.headers['x-termfleet-bot-caller']});res.setHeader('content-type','application/json');res.end(JSON.stringify(req.url==='/api/bot/start'?{ok:true,id:'entry'}:{ok:true,assignmentId:claim,reportIntentId:'private-core',requestId,paneId,state:'reserved-unsent',received:false,message:'Reserved; receipt is unverified.'}));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 fs.mkdirSync(path.join(root,'data','terminal-workspace'),{recursive:true});fs.writeFileSync(path.join(root,'data','terminal-workspace','workspace.json'),JSON.stringify({groups:[{id:'private-project',name:'P',projectRoot:root}],tabs:[]}));
 const child=spawn(process.execPath,['--experimental-loader',loader,new URL(`../../scripts/termfleet-${command}.mjs`,import.meta.url).pathname,command==='team'?'start':'spawn','--provider','codex','--project-id','private-project','--json',...(choice?['--model','fixture-small','--effort','low']:[])],{env:{...process.env,NODE_OPTIONS:`--experimental-loader ${loader}`,TERMFLEET_BOT_CALLER_TOKEN:'a'.repeat(64),TERMFLEET_BOT_BRIDGE_URL:`http://127.0.0.1:${server.address().port}`,XDG_DATA_HOME:path.join(root,'data'),TC_CONFIG_DIR:path.join(root,'config')},stdio:['ignore','pipe','pipe']});
 let out='',err='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);const status=await new Promise(r=>child.on('close',r));
 if(choice){assert.equal(status,2,err);assert.match(err,/no request of his to start from/i);assert.equal(calls.some(c=>c.url==='/api/bot/assignment/start'),false);return;}
 assert.equal(status,0,err);const result=JSON.parse(out);assert.equal(result.received,false);assert.equal(result.state,'reserved-unsent');
 assert.deepEqual(calls.map(c=>[c.url,c.body.op??null,c.body.state??null]),[['/api/bot/start','ask',null],['/api/bot/assignment/start',null,null],['/api/bot/start','settle','asked']],'one entry: asked, and a reserved card is not a started terminal');
 assert.deepEqual(calls[1].body,{assignmentId:claim,projectId:'private-project'});assert.equal(calls[0].body.form,'own-words');assert.equal(calls[2].body.assignmentId,claim);
 for(const call of calls)assert.equal(call.token,'a'.repeat(64));
 assert.equal(fs.existsSync(path.join(root,'data','terminal-workspace','child-tasks')),false);assert.equal(fs.existsSync(path.join(root,'data','terminal-workspace','child-requests')),false);
});

test('owner launch client keeps lost ACK and forged responses unverified without retry',async()=>{
 const {startOwnerAssignment}=await import('../../scripts/lib/owner-report-client.mjs');
 const env={TERMFLEET_BOT_CALLER_TOKEN:'a'.repeat(64),TERMFLEET_BOT_BRIDGE_URL:'http://127.0.0.1:7810'};
 for(const mutation of ['lost','assignment','received','state','http']){
  let calls=0;const result=await startOwnerAssignment('claim','project',{env,request:async()=>{
   calls++;if(mutation==='lost')throw Error('lost ACK');
   const body={ok:true,assignmentId:mutation==='assignment'?'other':'claim',reportIntentId:'core',requestId:'request',paneId:'pane',state:mutation==='state'?'delivered':'reserved-unsent',received:mutation==='received',message:'reserved'};
   return {ok:mutation!=='http',text:async()=>JSON.stringify(body)};
  }});assert.equal(calls,1);assert.equal(result.ok,false);assert.equal(result.received,false);assert.equal(result.state,'unknown');
 }
 let calls=0;await startOwnerAssignment('claim','project',{env:{...env,TERMFLEET_BOT_BRIDGE_URL:'https://elsewhere.invalid'},request:()=>{calls++;}});assert.equal(calls,0);
});
