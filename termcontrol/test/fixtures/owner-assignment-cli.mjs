#!/usr/bin/node
// Offline fixture. The only HTTP call is the private attributed bridge operation.
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const config=JSON.parse(fs.readFileSync(process.env.TF_MANUAL_RETURN_FIXTURE,'utf8'));
process.on('uncaughtExceptionMonitor',error=>{if(config.diagnostics)fs.appendFileSync(config.diagnostics,JSON.stringify({nodeExecutable:process.execPath,error:error.stack||String(error)})+'\n');});
if(process.execPath!==config.nodeExecutable)throw Error('Offline fixture interpreter differs from the explicitly selected test interpreter.');
let text='';for await(const bytes of process.stdin)text+=bytes;if(!text)text=process.argv.at(-1)||'';
const {resolveBotCaller}=await import(config.callerModule);
const caller=resolveBotCaller(process.env,{base:config.authority}),returning=text.includes('Exact helper return:'),status=text.includes('What is the status of that work?');
console.log(JSON.stringify({type:'thread.started',thread_id:'offline-parent-session'}));
let acknowledgment;
if(!returning&&!status){
 const {recordHelper}=await import(config.teamModule),{record}=await import(config.requirementsModule);
 if(!recordHelper({paneId:'worker',provider:'codex',sessionId:'worker-session',completionEnrollment:{source:'fixture-source',cursor:0}},process.env,{base:config.authority}))throw Error('Enrollment refused');
 record(caller.workflowScope.requestIds.map(id=>({v:1,e:'assign',id,pane:'worker',delivery:'isolated-delivery',at:Date.now()})),{dir:config.requirementsDir});
 fs.writeFileSync(config.artifact,'exact artifact bytes\n');fs.writeFileSync(config.claimFile,caller.workflowScope.claimId);
}else if(status&&!returning){
 const assignmentId=fs.readFileSync(config.claimFile,'utf8');
 console.log(JSON.stringify({type:'item.started',item:{id:'assignment-review',type:'command_execution',command:`/bin/bash -lc 'termfleet-team review-assignment ${assignmentId} --json'`}}));
 const result=spawnSync(config.nodeExecutable,['--import',config.teamLoader,fileURLToPath(config.teamModule),'review-assignment',fs.readFileSync(config.claimFile,'utf8'),'--json'],{env:process.env,encoding:'utf8',timeout:10000});
 if(result.status!==0)throw Error('Supported team acknowledgment command refused');
 acknowledgment=JSON.parse(result.stdout);if(!acknowledgment.ok)throw Error('Explicit acknowledgment refused');
 console.log(JSON.stringify({type:'item.completed',item:{id:'assignment-review',type:'command_execution',status:'completed',exit_code:0}}));
}else if(fs.readFileSync(config.artifact,'utf8')!=='exact artifact bytes\n')throw Error('Independent artifact verification failed');
fs.appendFileSync(config.invocations,JSON.stringify({nodeExecutable:process.execPath,returning,status,workflowScope:caller.workflowScope,acknowledgment})+'\n');
console.log(JSON.stringify({type:'item.started',item:{id:'artifact-check',type:'command_execution',command:'offline artifact verification'}}));
console.log(JSON.stringify({type:'item.completed',item:{id:'artifact-check',type:'command_execution',status:'completed',exit_code:0}}));
console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:returning?'The exact artifact bytes were independently read and verified.':status?'The existing task is still in progress.':'The original helper is still completing its task.'}}));
console.log(JSON.stringify({type:'turn.completed'}));
