#!/usr/bin/node
// Offline executable only: no provider, network, terminal service or live helper.
import fs from 'node:fs';
const config=JSON.parse(fs.readFileSync(process.env.TF_MANUAL_RETURN_FIXTURE,'utf8'));
let text='';for await(const bytes of process.stdin)text+=bytes;
if(!text)text=process.argv.at(-1)||'';
const returning=text.includes('Exact helper return:');
const {resolveBotCaller}=await import(config.callerModule || new URL('../../../scripts/lib/bot-caller.mjs',import.meta.url).href);
const caller=resolveBotCaller(process.env,{base:config.authority});
fs.appendFileSync(config.invocations,JSON.stringify({returning,workflowScope:caller.workflowScope})+'\n');
if(!returning){
 const {recordHelper}=await import(config.teamModule);
 if(!recordHelper({paneId:'worker',provider:'codex',sessionId:'worker-session',task:'Exact worker task',completionEnrollment:{source:'fixture-source',cursor:0}},process.env,{base:config.authority}))throw Error('Host caller enrollment refused');
 fs.writeFileSync(config.artifact,'exact artifact bytes\n');
}else if(fs.readFileSync(config.artifact,'utf8')!=='exact artifact bytes\n')throw Error('Verification failed');
console.log(JSON.stringify({type:'thread.started',thread_id:config.parentSessionId || 'offline-parent-session'}));
console.log(JSON.stringify({type:'item.started',item:{id:config.toolState==='unknown-id'?undefined:'artifact-check',type:'command_execution',command:'offline artifact verification'}}));
if(config.toolState!=='pending')console.log(JSON.stringify({type:'item.completed',item:{id:config.toolState==='unknown-id'?undefined:'artifact-check',type:'command_execution',status:config.toolState==='declined'?'declined':'completed',exit_code:config.toolState==='declined'?null:0}}));
console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:returning?'The exact artifact bytes were independently read and verified.':'The original helper is still completing its task.'}}));
console.log(JSON.stringify({type:'turn.completed'}));
