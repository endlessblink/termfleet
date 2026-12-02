import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const pane={id:'pane',provider:'codex',sessionId:'session',runtimeRunId:'run',providerPresence:{state:'running',rootPid:20,rootStartTime:'100',pid:21,startTime:'101',provider:'codex',sessionId:'session',runtimeRunId:'run',observedAt:Date.now()}};
function run(t,mode){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-agent-write-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const trace=path.join(root,'writes.jsonl'),loader=path.join(root,'loader.mjs'),script=path.join(root,'run.mjs');
 fs.writeFileSync(loader,`export async function load(url,ctx,next){if(url.endsWith('/scripts/termfleetctl.mjs'))return {format:'module',shortCircuit:true,source:\`import fs from 'node:fs';export const defaultDaemonSocket=()=>'/private';export const requestDaemon=async req=>{if(req.type==='listSessions')return {ok:true,value:{sessions:[{id:'pane'}]}};fs.appendFileSync(process.env.FIXTURE_TRACE,JSON.stringify(req)+String.fromCharCode(10));return process.env.FIXTURE_MODE==='lost'?{ok:false,error:'EPIPE'}:{ok:true,value:{ok:true}};};\`};return next(url,ctx);}`);
 const candidate=structuredClone(pane);if(mode==='missing')delete candidate.providerPresence;if(mode==='shell')candidate.provider='shell';
  fs.writeFileSync(script,`import {sendKey,sendToPane} from ${JSON.stringify(new URL('../bridge/send.mjs',import.meta.url).href)};console.log(JSON.stringify(await ${mode==='missing-message'?'sendToPane':'sendKey'}(${JSON.stringify(mode==='missing-message'?{...candidate,providerPresence:undefined}:candidate)},${JSON.stringify(mode==='missing-message'?'Private message':'enter')})));`);
 const result=spawnSync(process.execPath,['--experimental-loader',loader,script],{encoding:'utf8',env:{...process.env,FIXTURE_TRACE:trace,FIXTURE_MODE:mode,TC_CONFIG_DIR:path.join(root,'config')}});
 assert.equal(result.status,0,result.stderr);
 return {result:JSON.parse(result.stdout),writes:fs.existsSync(trace)?fs.readFileSync(trace,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[]};
}
test('agent keys carry exact runtime and process lifetime to the daemon',t=>{
 const {result,writes}=run(t,'bound');assert.equal(result.ok,true);assert.equal(writes.length,1);
 assert.deepEqual(writes[0],{type:'writeAgentSession',version:1,id:'pane',runtimeRunId:'run',provider:'codex',sessionId:'session',pid:20,rootStartTime:'100',providerPid:21,providerStartTime:'101',data:'\r'});
});
test('missing agent identity refuses before any write',t=>{
 const {result,writes}=run(t,'missing');assert.deepEqual(writes,[]);assert.ok(result.error);
});
test('message identity refusal remains explicitly unsent instead of uncertain',t=>{
 const {result,writes}=run(t,'missing-message');
 assert.deepEqual(writes,[]);assert.ok(result.error);assert.equal(result.notSent,true);assert.notEqual(result.uncertain,true);
});
test('lost agent write acknowledgement never retries or downgrades',t=>{
 const {result,writes}=run(t,'lost');assert.equal(writes.length,1);assert.equal(writes[0].type,'writeAgentSession');assert.ok(result.error);
});
test('explicit plain shell keyboard remains ordinary input',t=>{
 const {result,writes}=run(t,'shell');assert.equal(result.ok,true);assert.deepEqual(writes,[{type:'writeSession',id:'pane',data:'\r'}]);
});
test('remote availability rejects a known unmanaged Codex shell before input',async()=>{
 const {phoneInputReach,inputReach}=await import('../bridge/agent-input.mjs');
 assert.equal(typeof phoneInputReach,'function','phone availability has its own provenance check');
 const legacy={...pane,managedAgentProvider:null};
 assert.equal(phoneInputReach(legacy).code,'shared-shell');
 assert.equal(inputReach(legacy).ok,true,'native and internal identity checks must not be changed by the phone guard');
 assert.equal(phoneInputReach({...legacy,managedAgentProvider:'codex'}).ok,true);
});
