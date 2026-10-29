import fs from 'node:fs';import path from 'node:path';import net from 'node:net';import crypto from 'node:crypto';
import {spawn} from 'node:child_process';import {once} from 'node:events';import assert from 'node:assert/strict';
const base='/tmp/termfleet-normal-return-review',artifact=path.join(base,'artifact');
const delay=ms=>new Promise(r=>setTimeout(r,ms));const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const results=[];
async function run(retained){
 const root=path.join(base,retained?'retained-case-v3':'pause-case-v3');fs.mkdirSync(root,{recursive:true});
 const home=path.join(root,'home'),config=path.join(home,'.config/termcontrol'),socket=path.join(root,'daemon.sock'),log=path.join(root,'trap.jsonl');
 fs.mkdirSync(config,{recursive:true});fs.writeFileSync(log,'');
 const key=crypto.randomBytes(32).toString('hex');fs.writeFileSync(path.join(config,'session.key'),key);
 fs.writeFileSync(path.join(config,'users.json'),JSON.stringify({users:[{id:'fixture-owner',email:'offline@example.test'}]}));
 const expires=Date.now()+3600000,body=`fixture-owner.${expires}`,cookie='tc_session='+body+'.'+crypto.createHmac('sha256',key).update(body).digest('hex');
 const ids=['111111111111','222222222222','333333333333'];const snapshots=[];
 const preserve=(file,data)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,data);snapshots.push({file,sha256:hash(data)});};
 for(let i=0;i<ids.length;i++){
  const id=ids[i],folder=path.join(config,'bots',id);
  const bot={id,name:'Offline retained '+i,provider:'codex',active:i===1?'claude':'codex',cwd:root,createdAt:1,sessions:{codex:'synthetic-conversation'},queued:['duplicate words','duplicate words','later correction'],...(i===0?{inflight:'interrupted synthetic request'}:{}),...(i===1?{providerSwitch:{from:'codex',to:'claude',at:1}}:{}),...(i===2?{retry:{at:1,attempt:2},uncertainty:{reason:'fixture unresolved'}}:{})};
  preserve(path.join(folder,'bot.json'),JSON.stringify(bot));
  preserve(path.join(folder,'chat.jsonl'),JSON.stringify({id:'synthetic-original',role:'operator',text:'Synthetic request awaiting continuation',at:1})+'\n');
  preserve(path.join(folder,'read.json'),JSON.stringify({at:1}));
  preserve(path.join(folder,'helper-events.jsonl'),JSON.stringify({id:'fixture-event',helper:'fixture-pane',status:'queued',at:1})+'\n');
 }
 if(retained)preserve(path.join(config,'automatic-operations/fixture-pending.pending.json'),JSON.stringify({version:1,id:'fixture-pending',label:'fixture retained delivery',kind:'delivery',state:'pending',at:1,reference:{id:'synthetic-delivery'}}));
 preserve(path.join(config,'push.json'),JSON.stringify({subscriptions:[{endpoint:'https://never-contact.invalid/push',keys:{p256dh:'synthetic',auth:'synthetic'}}]}));
 const requests=[];const daemon=net.createServer(c=>{let raw='';c.on('data',b=>raw+=b);c.on('end',()=>{const r=JSON.parse(raw);requests.push(r.type);c.end(JSON.stringify(r.type==='listSessions'?{type:r.type,sessions:[]}:{type:r.type,reachable:true,sessions:[]}));});});
 await new Promise(r=>daemon.listen(socket,r));
 const reserve=net.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));
 const output=fs.openSync(path.join(root,'server.log'),'a');
 const env={HOME:home,PATH:'/usr/bin:/bin',LANG:'C.UTF-8',TC_PORT:String(port),TC_HOST:'127.0.0.1',TC_BOTS_HOME:path.join(home,'TermFleet/bots'),TC_BOT_CHECK_HOME:home,TC_CODEX_HOME:path.join(home,'.codex'),CODEX_HOME:path.join(home,'.codex'),XDG_DATA_HOME:path.join(home,'.local/share'),XDG_CONFIG_HOME:path.join(home,'.config'),TERMFLEET_DAEMON_SOCKET:socket,TC_PAUSE_AUTOMATIC_ACTIONS:'1',TC_NO_WAITING_NOTIFY:'1',TC_NO_DOCK_ICON:'1',TRAP_LOG:log};
 const child=spawn(process.execPath,['--import',path.join(base,'trap.mjs'),path.join(artifact,'termcontrol/bridge/server.mjs')],{cwd:artifact,env,stdio:['ignore',output,output]});
 const origin='http://127.0.0.1:'+port;const get=async u=>{const r=await fetch(origin+u,{headers:{cookie}});assert.equal(r.status,200,u);return r.json();};
 try{
  let ready=false;for(let n=0;n<150;n++){try{if((await fetch(origin+'/login')).ok){ready=true;break;}}catch{}if(child.exitCode!==null)break;await delay(50);}assert.ok(ready,'full normal bridge starts');
  const start=Date.now();const initial=(await get('/api/action-evidence?bot_id='+ids[0])).runtime;
  assert.equal(initial.automatic_actions.paused,true);assert.equal(initial.automatic_actions.active.length,0);
  const list=await get('/api/bots');assert.ok(list,'authenticated bot list works');
  const bot=await get('/api/bot?id='+ids[0]);assert.ok(bot.messages.some(x=>x.id==='synthetic-original'),'original chat is retrievable');
  const html=await fetch(origin+'/',{headers:{cookie}});assert.equal(html.status,200);assert.match(await html.text(),/<html/i);
  fs.writeFileSync(path.join(root,'started.json'),JSON.stringify({pid:child.pid,start,initial},null,2));
  const heartbeat=setInterval(()=>console.log(JSON.stringify({case:retained?'retained':'pause',elapsed_ms:Date.now()-start,phase:'waiting past real startup deadlines'})),30000);
  try{await delay(125000);}finally{clearInterval(heartbeat);}
  assert.equal(child.exitCode,null,'server remains available after all startup timers');
  const final=(await get('/api/action-evidence?bot_id='+ids[0])).runtime;
  assert.equal(final.automatic_actions.paused,true);assert.deepEqual(final.automatic_actions.active,[]);
  assert.equal(final.automatic_actions.reason,retained?'unsettled automatic operations':'startup maintenance pause');
  for(const s of snapshots)assert.equal(hash(fs.readFileSync(s.file)),s.sha256,'retained authority unchanged: '+path.relative(root,s.file));
  assert.ok(requests.length>0,'fake daemon is actually used');assert.ok(requests.every(x=>['listSessions','status','getSnapshot','readSession'].includes(x)),'no mutating daemon requests');
  assert.equal(fs.readFileSync(log,'utf8'),'','no process/provider/outbound network attempts');
  const result={case:retained?'retained-uncertainty':'environment-pause',pass:true,elapsed_ms:Date.now()-start,source_sha256:final.source_sha256,automatic_actions:final.automatic_actions,daemon_requests:requests,protected_files:snapshots.map(s=>({path:path.relative(root,s.file),sha256:s.sha256})),no_outbound_attempts:true,ui_html_served:true,authenticated_list_and_chat:true};results.push(result);return result;
 }finally{if(child.exitCode===null){const done=once(child,'exit');child.kill('SIGTERM');await done;}await new Promise(r=>daemon.close(r));fs.closeSync(output);}
}
 const settled=await Promise.allSettled([run(false).catch(e=>{console.error('pause-case:',e);throw e;}),run(true).catch(e=>{console.error('retained-case:',e);throw e;})]);
const proof={candidate:'paused normal bridge',revision:JSON.parse(fs.readFileSync(path.join(base,'manifest.json'))).revision,fixture:'synthetic HOME, real server, no TC_CONFIG_DIR, real startup timers, subprocess/network traps, fake daemon; no live state or sessions',results,errors:settled.filter(r=>r.status==='rejected').map(r=>({message:r.reason.message,stack:r.reason.stack})),activated:false};
fs.writeFileSync(path.join(base,'trial-proof.json'),JSON.stringify(proof,null,2)+'\n');console.log(JSON.stringify(proof,null,2));if(proof.errors.length)process.exitCode=1;
