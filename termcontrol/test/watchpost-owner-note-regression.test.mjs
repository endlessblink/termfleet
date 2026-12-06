import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn,execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';

test('configured owner can open the exact plan note form; other origins and cards cannot save',async()=>{
  const source=fileURLToPath(new URL('../../',import.meta.url));
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'wp-owner-plan-proof-'));
  let bridge;
  try{
    const confined=net.createServer();
    await new Promise((r,j)=>{confined.once('error',j);confined.listen(0,'127.0.0.1',r);});
    const port=confined.address().port;await new Promise(r=>confined.close(r));
    const home=path.join(root,'home'), repoRoot=path.join(root,'plan'),dataRoot=path.join(root,'data');
    const config=path.join(home,'.config/termcontrol'), detailed=path.join(repoRoot,'openspec/changes/rebuild-termcontrol-message-core'),review=path.join(repoRoot,'docs/plan-review');
    for(const dir of [config,detailed,review,dataRoot])fs.mkdirSync(dir,{recursive:true,mode:0o700});
    const secretFree={HOME:home,PATH:'/usr/bin:/bin',XDG_RUNTIME_DIR:root,TC_CONFIG_DIR:config,TC_HOST:'127.0.0.1',TC_PORT:String(port),
      TC_NO_AGENT_HEALTH:'1',TC_NO_TERMINAL_HEALTH:'1',TC_NO_CANARY:'1',TC_NO_WATCHDOG:'1'};
    const env={...secretFree,PLAN_DOOR_DB:path.join(dataRoot,'plan-tasks.db'),PLAN_DOOR_FILE:path.join(detailed,'tasks.md'),PLAN_DOOR_MASTER:path.join(repoRoot,'MASTER_PLAN.md'),PLAN_DOOR_CARRIED:path.join(review,'carried.json')};
    fs.writeFileSync(env.PLAN_DOOR_FILE,'# Tasks\n\n## Slice 2\n- [ ] S2.134 Design\n- [ ] S2.138 Bots\n');
    fs.writeFileSync(env.PLAN_DOOR_CARRIED,'[]\n');
    execFileSync(process.execPath,['scripts/plan-door.mjs','import'],{cwd:source,env});
    const origin='https://owner.example.test';
    const profile=path.join(config,'watchpost-owner-notes.json');
    fs.writeFileSync(profile,JSON.stringify({version:1,enabled:true,origin,repoRoot,dataRoot}),{mode:0o600});
    bridge=spawn(process.execPath,['termcontrol/bridge/server.mjs'],{cwd:source,env:secretFree,stdio:['ignore','ignore','pipe']});
    let errors='';bridge.stderr.on('data',x=>errors+=x);
    const base='http://127.0.0.1:'+port;
    let ready=false;
    for(let i=0;i<120;i++){
      if(bridge.exitCode!==null)break;
      try{if((await fetch(base+'/setup',{signal:AbortSignal.timeout(500)})).ok){ready=true;break;}}catch{}
      await new Promise(r=>setTimeout(r,25));
    }
    if(!ready)throw Error('Synthetic bridge failed to start: '+errors);
    const login=await fetch(base+'/setup',{method:'POST',redirect:'manual',body:new URLSearchParams({email:'fixture-owner@example.test',password:'test-only-'+randomUUID()})});
    if(login.status!==302)throw Error('Could not initialize synthetic owner');
    const cookie=login.headers.get('set-cookie').split(';')[0];
    const route='/api/termfleet-plan/owner-note';
    const headers={cookie,'x-forwarded-host':'owner.example.test'};
    const initial=await fetch(base+route+'?task=S2.134',{headers});
    assert.equal(initial.status,200,'owner note snapshot supports begin from the existing plan');
    const read=await initial.json();
    const note={...read,note:'Synthetic owner note',operationId:randomUUID()};delete note.notes;
    const save=(body,o=origin)=>fetch(base+route,{method:'POST',headers:{...headers,origin:o,'content-type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await save(note,'https://other.example.test')).status,403);
    assert.equal((await save({...note,taskId:'S2.998'})).status,400);
    assert.equal((await save(note)).status,200);
    assert.equal((await save(note)).status,200);
    const final=await (await fetch(base+route+'?task=S2.134',{headers})).json();
    assert.deepEqual(final.notes,[note.note]);
    assert.equal(fs.readFileSync(env.PLAN_DOOR_MASTER,'utf8').split(note.note).length-1,1);
    const socket=path.join(home,'.local/state/termcontrol-owner-note/readiness.sock');
    const probe=()=>new Promise(resolve=>{
      const client=net.createConnection({path:socket});let value='';
      client.setTimeout(400,()=>{client.destroy();resolve('');});
      client.on('data',b=>value+=b.toString('utf8'));
      client.on('error',()=>resolve(''));
      client.on('end',()=>resolve(value));
      client.on('close',()=>resolve(value));
    });
    assert.equal(await probe(),'termfleet-owner-note:available:v1\n','private socket confirms the authenticated form is enabled');
    assert.equal(fs.lstatSync(socket).mode&0o777,0o600);
    fs.unlinkSync(profile);
    assert.equal(await probe(),'','withdrawn profile cannot advertise availability');
    assert.equal((await fetch(base+route+'?task=S2.134',{headers})).status,404,'withdrawn profile disables the form immediately');
    assert.equal((await save({...note,operationId:randomUUID(),note:'Must not be written'})).status,404);
    assert.equal(fs.readFileSync(env.PLAN_DOOR_MASTER,'utf8').includes('Must not be written'),false);
  }finally{
    if(bridge?.exitCode===null&&bridge.signalCode===null){const ended=once(bridge,'exit');bridge.kill('SIGTERM');await ended;}
    fs.rmSync(root,{force:true,recursive:true});
  }
});
