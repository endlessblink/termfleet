import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const source=path.resolve(new URL('../..',import.meta.url).pathname);
async function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-maintenance-process-')),config=path.join(root,'config'),effects=path.join(root,'effects.jsonl');fs.mkdirSync(config);
 const rooms=pathToFileURL(path.join(source,'termcontrol/bridge/rooms.mjs')).href,roomsWrapper=path.join(root,'rooms.mjs'),started=path.join(root,'nested-started'),release=path.join(root,'nested-release');
 fs.writeFileSync(roomsWrapper,`import fs from 'node:fs';import {Rooms as Original} from ${JSON.stringify(rooms+'?fixture-original')};export * from ${JSON.stringify(rooms+'?fixture-original')};export class Rooms extends Original {async post(){fs.writeFileSync(${JSON.stringify(started)},'admitted');while(!fs.existsSync(${JSON.stringify(release)}))await new Promise(resolve=>setTimeout(resolve,5));fs.appendFileSync(${JSON.stringify(effects)},JSON.stringify({nested:'committed'})+'\\n');return{ok:true};}}`);
 const bots=pathToFileURL(path.join(source,'termcontrol/bridge/bots.mjs')).href,wrapper=path.join(root,'bots.mjs'),loader=path.join(root,'loader.mjs');
 fs.writeFileSync(wrapper,`import fs from 'node:fs';import {Bots as Original} from ${JSON.stringify(bots+'?fixture-original')};export * from ${JSON.stringify(bots+'?fixture-original')};export class Bots extends Original {send(id,text,options){const rows=fs.existsSync(${JSON.stringify(effects)})?fs.readFileSync(${JSON.stringify(effects)},'utf8').trim().split('\\n').map(JSON.parse):[];const old=rows.find(row=>row.sendId===options.sendId);if(old)return{ok:true,message:old,repeated:true};const row={id:'saved-'+rows.length,sendId:options.sendId,text};fs.appendFileSync(${JSON.stringify(effects)},JSON.stringify(row)+'\\n');return{ok:true,message:row};}}`);
 fs.writeFileSync(loader,`import {registerHooks} from 'node:module';registerHooks({resolve(specifier,context,next){const out=next(specifier,context);if(out.url===${JSON.stringify(rooms)})return{url:${JSON.stringify(pathToFileURL(roomsWrapper).href)},shortCircuit:true};return out.url===${JSON.stringify(bots)}?{url:${JSON.stringify(pathToFileURL(wrapper).href)},shortCircuit:true}:out;}});`);
 const probe=http.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 const child=spawn(process.execPath,['--import',loader,'termcontrol/bridge/server.mjs'],{cwd:source,stdio:['ignore','pipe','pipe'],env:{...process.env,TC_CONFIG_DIR:config,TC_PORT:String(port),TC_HOST:'127.0.0.1',TC_BOT_CHECK_HOME:root,TC_CODEX_HOME:root,TERMFLEET_DAEMON_SOCKET:path.join(root,'absent-daemon.sock'),XDG_DATA_HOME:path.join(root,'data'),XDG_RUNTIME_DIR:path.join(root,'runtime'),XDG_CACHE_HOME:path.join(root,'cache'),TC_PAUSE_AUTOMATIC_ACTIONS:'1',TC_NO_AGENT_HEALTH:'1',TC_NO_CANARY:'1',TC_NO_TERMINAL_HEALTH:'1',TC_NO_WATCHDOG:'1',TC_NO_AUTO_CLEANUP:'1',TC_NO_AUTO_SLEEP:'1',TC_NO_DOCK_ICON:'1',TC_NO_WAITING_NOTIFY:'1'}});let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
 const pending=[];t.after(async()=>{fs.writeFileSync(release,'release private effect');for(const req of pending)req.destroy();if(child.exitCode===null){const ended=once(child,'exit');child.kill('SIGTERM');await ended;}fs.rmSync(root,{recursive:true,force:true});});
 const origin=`http://127.0.0.1:${port}`;let ready=false;for(let n=0;n<120;n++){try{ready=(await fetch(origin+'/login')).ok;}catch{}if(ready)break;if(child.exitCode!==null)throw Error(output);await delay(25);}assert.ok(ready,output);
 const password='synthetic-maintenance-password';const setup=await fetch(origin+'/setup',{method:'POST',redirect:'manual',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:'synthetic@example.test',password,confirm:password})});assert.equal(setup.status,302);const cookie=setup.headers.get('set-cookie').split(';')[0];
 const get=async route=>{const response=await fetch(origin+route,{headers:{cookie}});return{status:response.status,body:await response.json()};};
 const post=(route,body)=>fetch(origin+route,{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify(body),redirect:'manual'});
 const partial=(route,body,type='application/json')=>{let req;const response=new Promise((resolve,reject)=>{req=http.request(origin+route,{method:'POST',headers:{cookie,origin,'content-type':type,'content-length':Buffer.byteLength(body)}},res=>{let text='';res.on('data',b=>text+=b);res.on('end',()=>resolve({status:res.statusCode,text,headers:res.headers}));});req.on('error',reject);req.write(body.slice(0,1));pending.push(req);});return{response,finish:()=>req.end(body.slice(1)),abort:()=>req.destroy()};};
 const drain=async()=>{child.kill('SIGUSR2');for(let n=0;n<100;n++){const r=await get('/api/action-evidence?bot_id=111111111111');if(r.body.runtime?.automatic_actions?.maintenance)return r.body.runtime;await delay(10);}throw Error('private drain did not finish: '+output);};
 return{root,config,origin,get,post,partial,drain,started,release,cookie,readEffects:()=>fs.existsSync(effects)?fs.readFileSync(effects,'utf8'):''};
}
test('private maintenance rejects new mutation ingress without contradicting an earlier saved sendId',{timeout:15000},async t=>{
 const f=await fixture(t),input={id:'111111111111',text:'Exact synthetic message',sendId:'maintenance-original-once'};
 const first=await f.post('/api/bot/send',input);assert.equal(first.status,200);assert.equal((await first.json()).ok,true);const saved=f.readEffects();await f.drain();
 const retry=await f.post('/api/bot/send',input),result=await retry.json();assert.equal(retry.status,503);assert.equal(result.accepted,false);assert.equal(result.outcome,'not_accepted_this_attempt');assert.equal(result.previousOutcome,'unknown');assert.equal(result.notSent,undefined);assert.equal(f.readEffects(),saved);
 assert.equal((await f.post('/api/bot/send',{...input,sendId:'maintenance-new-once'})).status,503);assert.equal(f.readEffects(),saved);
 assert.equal((await fetch(f.origin+'/login')).status,200);assert.equal((await fetch(f.origin+'/embed')).status,503);assert.equal((await fetch(f.origin+'/recover')).status,503);
 const metadata=await f.get('/api/action-evidence?bot_id=111111111111');assert.equal(metadata.status,200);assert.equal(metadata.body.runtime.maintenance_admission.sealed,true);
});
test('private slow body admitted before maintenance cannot become a saved owner send afterwards',{timeout:15000},async t=>{
 const f=await fixture(t),p=f.partial('/api/bot/send',JSON.stringify({id:'111111111111',text:'Synthetic slow body',sendId:'slow-maintenance-once'}));await delay(50);await f.drain();p.finish();const response=await p.response;
 assert.equal(response.status,503);assert.equal(JSON.parse(response.text).outcome,'not_accepted_this_attempt');assert.equal(f.readEffects(),'');
});
test('private slow login form and upload refuse after maintenance before session or file effects',{timeout:15000},async t=>{
 const f=await fixture(t),login=f.partial('/login',new URLSearchParams({password:'synthetic-maintenance-password'}).toString(),'application/x-www-form-urlencoded');
 const upload=f.partial('/api/upload','--synthetic\r\nContent-Disposition: form-data; name="file"; filename="test.txt"\r\nContent-Type: text/plain\r\n\r\nexact fixture\r\n--synthetic--\r\n','multipart/form-data; boundary=synthetic');
 await delay(50);await f.drain();login.finish();upload.finish();const [a,b]=await Promise.all([login.response,upload.response]);assert.equal(a.status,503);assert.equal(a.headers['set-cookie'],undefined);assert.equal(b.status,503);assert.equal(JSON.parse(b.text).outcome,'not_accepted_this_attempt');
});

test('disconnected previously admitted nested operation remains live until handler settles; new input is refused',{timeout:15000},async t=>{
 const f=await fixture(t);let req;const ended=new Promise(resolve=>{req=http.request(f.origin+'/api/room/post',{method:'POST',headers:{cookie:f.cookie,origin:f.origin,'content-type':'application/json'}},res=>{res.resume();res.on('end',resolve);});req.on('error',resolve);req.end(JSON.stringify({id:'synthetic',text:'Private nested operation'}));});
 for(let n=0;n<100&&!fs.existsSync(f.started);n++)await delay(10);assert.ok(fs.existsSync(f.started));req.destroy();await ended;await f.drain();
 const during=(await f.get('/api/action-evidence?bot_id=111111111111')).body.runtime.maintenance_admission;assert.equal(during.pending_handlers,1);assert.equal(during.handlers_settled,false);assert.equal(f.readEffects(),'');
 assert.equal((await f.post('/api/bot/send',{id:'111111111111',text:'Not accepted',sendId:'nested-new-refused'})).status,503);
 fs.writeFileSync(f.release,'finish the already admitted nested operation');let after;for(let n=0;n<100;n++){after=(await f.get('/api/action-evidence?bot_id=111111111111')).body.runtime.maintenance_admission;if(after.pending_handlers===0)break;await delay(10);}assert.equal(after.handlers_settled,true);assert.deepEqual(f.readEffects().trim().split('\n').map(JSON.parse),[{nested:'committed'}]);
});

test('callback and raw-body routes retain partial intake and refuse it before any effect after seal',{timeout:15000},async t=>{
 const f=await fixture(t);const routes=['/api/send','/api/prefs','/api/word-fixes','/api/open-link','/api/spawn','/api/visit','/api/list-folders','/api/sleep/settings'];
 const inputs=routes.map(route=>f.partial(route,JSON.stringify({pane:'synthetic',text:'No terminal effects',heard:'synthetic',correct:'corrected',url:'https://example.invalid',provider:'codex',task:'No child',projectId:'absent'})));
 await delay(50);await f.drain();const before=(await f.get('/api/action-evidence?bot_id=111111111111')).body.runtime.maintenance_admission;assert.equal(before.pending_handlers,routes.length);assert.equal(before.handlers_settled,false);
 inputs.forEach(p=>p.finish());const results=await Promise.all(inputs.map(p=>p.response));for(let n=0;n<routes.length;n++){assert.equal(results[n].status,503,routes[n]);assert.equal(JSON.parse(results[n].text).outcome,'not_accepted_this_attempt',routes[n]);}
 assert.equal(f.readEffects(),'');const after=(await f.get('/api/action-evidence?bot_id=111111111111')).body.runtime.maintenance_admission;assert.equal(after.pending_handlers,0);
});
