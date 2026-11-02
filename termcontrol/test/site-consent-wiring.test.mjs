import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

test('actual bridge delivers owner-only consent page without launching any provider or tool',{timeout:30000},async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'site-consent-wiring-'));
  const config=path.join(root,'config');fs.mkdirSync(config);
  const prior=process.env.TC_CONFIG_DIR;process.env.TC_CONFIG_DIR=config;
  const {createAccount}=await import('../bridge/accounts.mjs');createAccount('fixture@example.test','synthetic-fixture-password-only');
  if(prior===undefined)delete process.env.TC_CONFIG_DIR;else process.env.TC_CONFIG_DIR=prior;
  const reserve=net.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));
  const port=reserve.address().port;await new Promise(r=>reserve.close(r));
  const child=spawn(process.execPath,[new URL('../bridge/server.mjs',import.meta.url).pathname],{stdio:'ignore',env:{...process.env,
    HOME:root,XDG_DATA_HOME:path.join(root,'data'),XDG_RUNTIME_DIR:path.join(root,'runtime'),TC_CONFIG_DIR:config,
    TC_BOTS_HOME:path.join(root,'bots-home'),TC_CLAUDE_PROJECTS_DIR:path.join(root,'projects'),
    TERMFLEET_DAEMON_SOCKET:path.join(root,'no-daemon.sock'),TC_HOST:'127.0.0.1',TC_PORT:String(port),
    TC_CLAUDE_BIN:'/bin/false',TC_CODEX_BIN:'/bin/false',TC_PAUSE_AUTOMATIC_ACTIONS:'1',TC_NO_AGENT_HEALTH:'1',
    TC_NO_CANARY:'1',TC_NO_TERMINAL_HEALTH:'1',TC_NO_WATCHDOG:'1',TC_NO_AUTO_CLEANUP:'1',TC_NO_AUTO_SLEEP:'1',TC_NO_DOCK_ICON:'1',TC_NO_WAITING_NOTIFY:'1'}});
  t.after(async()=>{if(child.exitCode===null){child.kill();await once(child,'exit');}fs.rmSync(root,{recursive:true,force:true});});
  const base=`http://127.0.0.1:${port}`;
  let ready=false;for(let i=0;i<100;i++){try{await fetch(base+'/login');ready=true;break;}catch{await new Promise(r=>setTimeout(r,30));}}
  assert.ok(ready,'private actual bridge starts');
  assert.equal((await fetch(base+'/api/browser-consent/pending')).status,401);
  const login=await fetch(base+'/embed',{headers:{'sec-fetch-dest':'iframe'},redirect:'manual'});
  const cookie=login.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie,'synthetic isolated owner session');
  const pending=await fetch(base+'/api/browser-consent/pending',{headers:{cookie}});
  assert.equal(pending.status,200,'new owner route is mounted in actual bridge');
  const body=await pending.json();assert.deepEqual(body.cards,[]);assert.equal(body.status.phase,'idle');
  assert.equal(body.status.runtime.pid,child.pid);assert.match(body.status.runtime.sourceSha256,/^[0-9a-f]{64}$/);
  const page=await fetch(base+'/browser-consent',{headers:{cookie}});assert.equal(page.status,200);
  assert.match(await page.text(),/does not grant native browser access/);
  const app=await fetch(base+'/',{headers:{cookie}});assert.match(await app.text(),/src="\/browser-consent.js"/);
  const js=await fetch(base+'/browser-consent.js',{headers:{cookie}});assert.equal(js.status,200);assert.match(await js.text(),/showModal/);
  assert.equal((await fetch(base+'/api/browser-consent/prepare',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,403);
  const answer=await fetch(base+'/api/browser-consent/answer',{method:'POST',headers:{cookie,origin:'https://control.in-theflow.com','x-forwarded-host':'control.in-theflow.com','content-type':'application/json'},body:JSON.stringify({requestId:'fake',binding:'fake',choice:'allow'})});
  assert.equal(answer.status,409,'an authenticated answer cannot invent a pending request');
  assert.equal(fs.existsSync(path.join(config,'site-consent','b8db5750e8c9-attempt.json')),false,'viewing never consumes the real test');
});
