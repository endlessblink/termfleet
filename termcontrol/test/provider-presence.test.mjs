import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as inventory from '../bridge/inventory.mjs';
import { projectPaneLiveness } from '../bridge/liveness.mjs';
import { stateOf, delegate } from '../bridge/orchestrate.mjs';

const sessionId='11111111-1111-4111-8111-111111111111';
const pane={id:'exact-pane',provider:'codex',sessionId,turn:'working',live:'working',workingSince:1,producing:true};
const life={pid:100,runtimeRunId:'run-a',processState:'running',alive:true,exited:false,producing:true};
function fixture(t) {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-provider-presence-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 function process(pid,ppid,name,children=[],start=String(pid),state='S') {
  const dir=path.join(root,String(pid));fs.mkdirSync(path.join(dir,'task',String(pid)),{recursive:true});
  fs.writeFileSync(path.join(dir,'stat'),`${pid} (${name}) ${state} ${ppid} ${Array(17).fill('0').join(' ')} ${start}\n`);
  fs.writeFileSync(path.join(dir,'cmdline'),`/private/${name}\0`);
  fs.writeFileSync(path.join(dir,'task',String(pid),'children'),children.join(' '));
  fs.mkdirSync(path.join(dir,'fd'),{recursive:true});
 }
  function codex(pid=101,id=sessionId) {process(pid,100,'codex');const fd=path.join(root,String(pid),'fd','8');try{fs.unlinkSync(fd);}catch{}const file=path.join(root,`rollout-2026-11-04T00-00-00-${id}.jsonl`);fs.writeFileSync(file,JSON.stringify({type:'session_meta',payload:{id}})+'\n');fs.symlinkSync(file,fd);}
 process(100,1,'bash',[101]);codex();
 return {root,process,codex,observe:(p=pane,l=life,options={})=>inventory.observeProviderPresence(p,l,{procRoot:root,...options})};
}
test('exact provider child binds shell ancestry, session and process start',t=>{
 const f=fixture(t),observed=f.observe();assert.equal(observed.state,'running');
 assert.equal(observed.pid,101);assert.equal(observed.startTime,'101');assert.equal(observed.rootStartTime,'100');
 assert.equal(observed.runtimeRunId,'run-a');assert.equal(observed.sessionId,sessionId);
});
test('private source callback runs only after exact stable identity and never leaks into inventory',t=>{
 const f=fixture(t),link=path.join(f.root,'101','fd','8'),source=fs.readlinkSync(link);
 const header=JSON.stringify({type:'session_meta',payload:{id:sessionId,cli_version:'0.164.0',history_mode:'legacy'}})+'\n';
 fs.writeFileSync(source,header+'PRIVATE BODY MUST NOT BE RETURNED\n');
 const seen=[];const observed=f.observe(pane,life,{onBoundSource:value=>seen.push(value)});
 assert.equal(observed.state,'running');assert.equal(seen.length,1);
 assert.equal(seen[0].target,source);assert.equal(seen[0].pid,101);assert.equal(seen[0].cursor,Buffer.byteLength(header));
 assert.equal(seen[0].cliVersion,'0.164.0');assert.equal(seen[0].historyMode,'legacy');
 assert.equal(seen[0].source,`${fs.statSync(source).dev}:${fs.statSync(source).ino}`);
 assert.equal(JSON.stringify(seen).includes('PRIVATE BODY'),false);assert.equal('target' in observed,false);
 assert.equal(f.observe(pane,life,{onBoundSource:()=>{throw Error('refuse capture');}}).state,'unknown');
 let rootReads=0;const read=(name,...args)=>{
  const value=fs.readFileSync(name,...args);
  if(name===path.join(f.root,'100','stat')&&++rootReads===2)fs.writeFileSync(source,header.replace('legacy','paginated'));
  return value;
 };
 assert.equal(f.observe(pane,life,{read,onBoundSource:value=>seen.push(value)}).state,'unknown');assert.equal(seen.length,1);
 f.process(100,1,'bash',[]);assert.equal(f.observe(pane,life,{onBoundSource:value=>seen.push(value)}).state,'absent');assert.equal(seen.length,1);
});
test('bounded large metadata binds without reading any following private record',t=>{
 const f=fixture(t),file=fs.readlinkSync(path.join(f.root,'101','fd','8'));
 const header=JSON.stringify({type:'session_meta',payload:{id:sessionId,metadata:'x'.repeat(32*1024)}})+'\n';
 fs.writeFileSync(file,header+'PRIVATE BODY MUST NEVER BE READ\n');
 const inode=fs.statSync(file).ino,originalRead=fs.readSync,seen=[];
 fs.readSync=function(fd,buffer,offset,length,position){
  if(fs.fstatSync(fd).ino===inode)assert(position+length<=Buffer.byteLength(header),'read crossed first-record boundary');
  return originalRead.call(this,fd,buffer,offset,length,position);
 };
 try {
  // An explicit budget, like the next test: under heavy machine load the default time budget ran out and this read 'unknown' (9 Nov).
  assert.equal(f.observe(pane,life,{onBoundSource:value=>seen.push(value),budget:{deadline:Date.now()+5000,remaining:100000}}).state,'running');
  assert.equal(seen.length,1);assert.equal(seen[0].cursor,Buffer.byteLength(header));
 } finally {fs.readSync=originalRead;}
});
test('metadata beyond the fixed first-record bound stays unknown',t=>{
 const f=fixture(t),file=fs.readlinkSync(path.join(f.root,'101','fd','8'));
 fs.writeFileSync(file,JSON.stringify({type:'session_meta',payload:{id:sessionId,metadata:'x'.repeat(256*1024)}})+'\n');
 let captured=false;
 assert.equal(f.observe(pane,life,{onBoundSource:()=>{captured=true;},budget:{deadline:Date.now()+5000,remaining:100000}}).state,'unknown');
 assert.equal(captured,false);
});
test('live shell with provider gone clears Working without killing shell',t=>{
 const f=fixture(t);f.process(100,1,'bash',[]);const providerPresence=f.observe();assert.equal(providerPresence.state,'absent');
 const p=projectPaneLiveness({...pane,providerPresence},{reachable:true,byId:new Map([[pane.id,life]])});
 assert.equal(p.alive,true);assert.notEqual(p.turn,'working');assert.equal(p.workingSince,null);assert.equal(stateOf(p),'closed');
});
test('partial tree, unreadable exact bindings and unsupported adapters stay unknown',t=>{
 const f=fixture(t);fs.rmSync(path.join(f.root,'101','task','101','children'));assert.equal(f.observe().state,'unknown');
 assert.equal(f.observe({...pane,provider:'opencode'}).state,'unknown');
});
test('same folder or unrelated process cannot replace exact descendant',t=>{
 const f=fixture(t);f.process(100,1,'bash',[]);f.process(200,1,'bash',[201]);f.process(201,200,'codex');assert.equal(f.observe().state,'absent');
});
test('known node launcher and versioned provider names require exact supported bindings',t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.root,'101','cmdline'),'/usr/bin/node\0/private/codex.js\0');assert.equal(f.observe().state,'running');
 fs.writeFileSync(path.join(f.root,'101','cmdline'),'/private/codex-1.2\0');assert.equal(f.observe().state,'running');
 fs.writeFileSync(path.join(f.root,'101','cmdline'),'/usr/bin/node\0/private/opencode.js\0');assert.equal(f.observe().state,'unknown');
 fs.writeFileSync(path.join(f.root,'101','cmdline'),'/usr/bin/node\0/private/claude.js\0');assert.equal(f.observe().state,'unknown');
});
test('a shared fleet budget prevents multiplying work by the number of panes',t=>{
 const f=fixture(t),budget={deadline:Date.now()+1000,remaining:20};
 assert.equal(f.observe(pane,life,{budget}).state,'running');assert.equal(f.observe(pane,life,{budget}).state,'unknown');
 assert(budget.remaining<=0);
 assert.equal(f.observe(pane,life,{budget:{deadline:Date.now()-1,remaining:100000}}).state,'unknown');
});
test('real fleet reconciliation shares its observation budget across separate roots',t=>{
 const f=fixture(t);f.process(200,1,'bash',[201]);f.codex(201);f.process(201,200,'codex');
 const other={...pane,id:'other-pane'},lives=new Map([[pane.id,life],[other.id,{...life,pid:200,runtimeRunId:'run-b'}]]);
 const workspace={tabs:[{id:'fixture-tab',terminals:[{id:pane.id},{id:other.id}]}]};
 const rows=inventory.reconcileLivePanes([pane,other],lives,workspace,new Map(),{procRoot:f.root,budget:{deadline:Date.now()+1000,remaining:20}});
 assert.equal(rows.find(row=>row.id===pane.id).providerPresence.state,'running');
 assert.equal(rows.find(row=>row.id===other.id).providerPresence.state,'unknown');
});
test('wrong session, duplicate exact children and invalid ancestry fail safely',t=>{
 const f=fixture(t);f.codex(101,'22222222-2222-4222-8222-222222222222');assert.equal(f.observe().state,'replaced');
 f.codex(102);f.codex(103);f.process(100,1,'bash',[102,103]);assert.equal(f.observe().state,'unknown');
 f.process(100,1,'bash',[101]);f.process(101,999,'codex');assert.equal(f.observe().state,'unknown');
});
test('Codex node launcher forwards only to its single direct native owner',t=>{
 const f=fixture(t);
 f.process(100,1,'node',[101]);
 fs.writeFileSync(path.join(f.root,'100','cmdline'),'/usr/bin/node\0/private/codex\0');
 const observed=f.observe();
 assert.equal(observed.state,'running');
 assert.equal(observed.pid,101);
 assert.equal(observed.rootPid,100);
 const captured=[];
 assert.equal(f.observe(pane,life,{onBoundSource:value=>captured.push(value)}).state,'running');
 assert.equal(captured.length,1);assert.equal(captured[0].pid,101);
});
test('Codex resume launcher binds the same resume identity in its direct native owner',t=>{
 const f=fixture(t);
 f.process(100,1,'node',[101]);
 const wrapper=id=>fs.writeFileSync(path.join(f.root,'100','cmdline'),`/usr/bin/node\0/private/codex\0resume\0${id}\0`);
 const native=id=>fs.writeFileSync(path.join(f.root,'101','cmdline'),`/private/codex\0resume\0${id}\0`);
 wrapper(sessionId);native(sessionId);
 assert.equal(f.observe().state,'running');assert.equal(f.observe().pid,101);
 const other='22222222-2222-4222-8222-222222222222';
 wrapper(other);
 assert.equal(f.observe().state,'unknown');
 wrapper(sessionId);native(other);
 assert.equal(f.observe().state,'unknown');
 fs.writeFileSync(path.join(f.root,'101','cmdline'),'/private/codex\0');
 assert.equal(f.observe().state,'running');
});
test('Codex launcher forwarding never searches past a shell, branches or another provider owner',t=>{
 const f=fixture(t);
 f.process(100,1,'node',[101]);
 fs.writeFileSync(path.join(f.root,'100','cmdline'),'/usr/bin/node\0/private/codex\0');
 f.process(101,100,'bash',[102]);f.codex(102);
 f.process(102,101,'codex');
 assert.equal(f.observe().state,'unknown');
 f.codex(101);f.process(100,1,'node',[101,102]);
 fs.writeFileSync(path.join(f.root,'100','cmdline'),'/usr/bin/node\0/private/codex\0');
 assert.equal(f.observe().state,'unknown');
 f.process(100,1,'node',[101]);
 fs.writeFileSync(path.join(f.root,'100','cmdline'),'/usr/bin/node\0/private/codex\0');
 f.codex(101,'22222222-2222-4222-8222-222222222222');f.process(101,100,'codex',[102]);
 assert.equal(f.observe().state,'replaced');
});
test('forwarded native owner still refuses multiple rollout identities and bound launchers retain ownership',t=>{
 const f=fixture(t);
 f.process(100,1,'node',[101]);
 fs.writeFileSync(path.join(f.root,'100','cmdline'),'/usr/bin/node\0/private/codex\0');
 const other='22222222-2222-4222-8222-222222222222';
 f.codex(102,other);
 fs.symlinkSync(fs.readlinkSync(path.join(f.root,'102','fd','8')),path.join(f.root,'101','fd','9'));
 assert.equal(f.observe().state,'hosted'); // S2.90: own conversation among several is alive, but never 'running' (no typing)
 fs.unlinkSync(path.join(f.root,'101','fd','9'));
 fs.symlinkSync(fs.readlinkSync(path.join(f.root,'102','fd','8')),path.join(f.root,'100','fd','8'));
 assert.equal(f.observe().state,'replaced');
});
test('multiple differently bound top-level providers cannot be disambiguated by session alone',t=>{
 const f=fixture(t);f.codex(102,'22222222-2222-4222-8222-222222222222');f.process(100,1,'bash',[101,102]);
 assert.equal(f.observe().state,'unknown');
});
test('Codex requires complete bounded matching metadata and stable open source identity',t=>{
 const f=fixture(t),link=path.join(f.root,'101','fd','8'),file=fs.readlinkSync(link);
 for(const body of ['',JSON.stringify({type:'session_meta',payload:{id:'other'}})+'\n','x'.repeat(8193)+'\n']){
  fs.writeFileSync(file,body);assert.equal(f.observe().state,'unknown');
 }
 f.codex();let changed=false;const read=(name,...args)=>{
  const value=fs.readFileSync(name,...args);
  if(name===path.join(f.root,'100','stat')&&!changed){changed=true;}
  else if(name===path.join(f.root,'100','stat')&&changed){fs.renameSync(file,file+'.old');fs.writeFileSync(file,JSON.stringify({type:'session_meta',payload:{id:sessionId}})+'\n');}
  return value;
 };
 assert.equal(f.observe(pane,life,{read}).state,'unknown');
});
test('a nested helper holding the requested session cannot replace its top-level owner',t=>{
 const f=fixture(t);f.codex(101,'22222222-2222-4222-8222-222222222222');f.codex(102);
 f.process(101,100,'codex',[102]);f.process(102,101,'codex');
 assert.equal(f.observe().state,'replaced');
});
test('provider uncertainty and death block delegation without shell effects',async()=>{
 for(const state of ['unknown','absent','replaced']) {
  let sends=0;const result=await delegate({...pane,...life,providerPresence:{state}},'must not become a shell command',{send:async()=>{sends++;return {ok:true};}});
  assert.equal(result.notSent,true,state);assert.equal(sends,0,state);
 }
});
test('direct exec is observed; zombies, missing command or fd and PID reuse remain unknown',t=>{
  const f=fixture(t);f.process(100,1,'codex');fs.symlinkSync(fs.readlinkSync(path.join(f.root,'101','fd','8')),path.join(f.root,'100','fd','8'));
 assert.equal(f.observe().state,'running');assert.equal(f.observe().pid,100);
 f.process(100,1,'codex',[],'100','Z');assert.equal(f.observe().state,'unknown');
 f.process(100,1,'bash',[101]);fs.rmSync(path.join(f.root,'101','cmdline'));assert.equal(f.observe().state,'unknown');
 f.codex();fs.rmSync(path.join(f.root,'101','fd'),{recursive:true});assert.equal(f.observe().state,'unknown');
 f.codex();let reads=0;const read=(file,...args)=>{
  const value=fs.readFileSync(file,...args);
  if(file===path.join(f.root,'100','stat') && ++reads===1)f.process(100,1,'bash',[101],'999');
  return value;
 };
 assert.equal(f.observe(pane,life,{read}).state,'unknown');
});
test('stale, future and wrong-runtime observations cannot clear admission',t=>{
 const f=fixture(t),providerPresence=f.observe();
 for(const change of [{observedAt:Date.now()+100000},{observedAt:Date.now()-4000},{runtimeRunId:'different-run'},{rootPid:777}]) {
  const projected=projectPaneLiveness({...pane,providerPresence:{...providerPresence,...change}},{reachable:true,byId:new Map([[pane.id,life]])});
  assert.equal(stateOf(projected),'unknown');assert.equal(projected.workingSince,null);
 }
});
test('actual owned provider exits while its original shell survives and recovers safely',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-provider-process-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const file=path.join(root,`rollout-2026-11-04T00-00-00-${sessionId}.jsonl`);fs.writeFileSync(file,JSON.stringify({type:'session_meta',payload:{id:sessionId}})+'\n');
 // Harmless sleep with only a fake argv name and an inherited exact-session FD.
 const shell=spawn('/bin/bash',['-c','exec 8<"$1"; while true; do bash -c \'exec -a codex sleep 120\' & echo "$!"; wait; read -r ignored || exit; done','fixture',file],{env:{PATH:'/usr/bin:/bin',HOME:root},stdio:['pipe','pipe','pipe']});
 let child; t.after(()=>{if(child)try{process.kill(child,'SIGKILL');}catch{}shell.kill('SIGKILL');});
 const [bytes]=await once(shell.stdout,'data');child=Number(String(bytes).trim());assert(Number.isSafeInteger(child));
 const actualLife={...life,pid:shell.pid},observe=()=>inventory.observeProviderPresence(pane,actualLife);
 const until=async state=>{const start=Date.now();let value;do{value=observe();if(value.state===state)return value;await new Promise(resolve=>setTimeout(resolve,10));}while(Date.now()-start<2000);assert.equal(value.state,state);};
 await until('running');process.kill(child,'SIGTERM');child=null;
 const started=Date.now();let observed;
 while(Date.now()-started<2000){observed=observe();if(observed.state==='absent')break;await new Promise(resolve=>setTimeout(resolve,10));}
 assert.equal(observed.state,'absent');assert.equal(shell.exitCode,null);assert.equal(process.kill(shell.pid,0),true);
 let sends=0;const projected=projectPaneLiveness({...pane,providerPresence:observed},{reachable:true,byId:new Map([[pane.id,actualLife]])});
 assert.equal((await delegate(projected,'never input into the shell',{send:async()=>{sends++;}})).notSent,true);assert.equal(sends,0);
 assert(Date.now()-started<2000,'provider absence detection has a bounded synchronous scan');
 const next=once(shell.stdout,'data');shell.stdin.write('\n');const [nextBytes]=await next;child=Number(String(nextBytes).trim());
 const recovered=await until('running');assert.equal(recovered.pid,child);
 assert.equal(recovered.rootPid,actualLife.pid);assert.equal(recovered.sessionId,sessionId);
});
