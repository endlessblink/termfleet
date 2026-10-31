import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
const moduleUrl=new URL('../../scripts/lib/helper-history.mjs',import.meta.url).href;
const linkUrl=new URL('../bridge/helper-link.mjs',import.meta.url).href;
function temporary(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tf-helper-atomic-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
async function waitFor(check){for(let n=0;n<300;n++){if(check())return;await new Promise(r=>setTimeout(r,5));}throw Error('Private fixture did not reach checkpoint');}
function child(file,args=[]){const p=spawn(process.execPath,[file,...args],{stdio:['ignore','pipe','pipe']});let out='',err='';p.stdout.on('data',b=>out+=b);p.stderr.on('data',b=>err+=b);const done=new Promise((resolve,reject)=>{p.on('error',reject);p.on('exit',code=>code===0?resolve(out):reject(Error(`fixture exit ${code}: ${err}`)));});return{p,done};}

test('independent helper link writers never lose an acknowledged history row',async t=>{
 const dir=temporary(t),file=path.join(dir,'helpers.json'),script=path.join(dir,'writer.mjs');fs.writeFileSync(file,'[]');
 fs.writeFileSync(script,`import fs from 'node:fs';import {linkObservedHelper} from ${JSON.stringify(linkUrl)};
 const [dir,pane,pause]=process.argv.slice(2),file=dir+'/helpers.json',read=fs.readSync;let paused=false;
 fs.readSync=function(fd,...args){const result=read.call(this,fd,...args);if(!paused&&fs.realpathSync('/proc/self/fd/'+fd)===file&&pause==='yes'){paused=true;{fs.writeFileSync(dir+'/reading','ready');while(!fs.existsSync(dir+'/release'))Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,5);}}return result;};
 const item={id:'R-1',source:'bot:123456abcdef',assigned:[{pane,delivery:'D-123456ab'}]};let result;
 try{result=linkObservedHelper({botId:'123456abcdef',requestId:'R-1',paneId:pane},{items:new Map([['R-1',item]]),panes:[{id:pane,provider:'shell',sessionId:'session-'+pane,alive:true}],bots:{read:()=>({id:'123456abcdef'}),folder:()=>dir},now:10});}catch{result={ok:false};}
 console.log(JSON.stringify(result));`);
 const first=child(script,[dir,'first','yes']);t.after(()=>{if(first.p.exitCode===null)first.p.kill();});await waitFor(()=>fs.existsSync(path.join(dir,'reading')));
 const second=JSON.parse(await child(script,[dir,'second','no']).done);fs.writeFileSync(path.join(dir,'release'),'go');assert.equal(JSON.parse(await first.done).ok,true);
 if(!second.ok)assert.equal(JSON.parse(await child(script,[dir,'second','no']).done).ok,true,'a rejected write can be explicitly retried after lock release');
 assert.deepEqual(JSON.parse(fs.readFileSync(file)).map(h=>h.paneId).sort(),['first','second']);
});

test('kernel open-file-description lock survives flock child exit and auto releases after owner crash',async t=>{
 const dir=temporary(t),file=path.join(dir,'helpers.json'),script=path.join(dir,'lock-owner.mjs');
 fs.writeFileSync(script,`import fs from 'node:fs';import {mutateHelperHistory} from ${JSON.stringify(moduleUrl)};mutateHelperHistory(process.argv[2],rows=>{fs.writeFileSync(process.argv[3],'held');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,30000);return{next:rows,value:true};});`);
 const owner=child(script,[file,path.join(dir,'held')]);owner.done.catch(()=>{});t.after(()=>{if(owner.p.exitCode===null)owner.p.kill();});await waitFor(()=>fs.existsSync(path.join(dir,'held')));
 assert.equal(spawnSync('/usr/bin/flock',['-n',file+'.mutation.lock','true']).status,1,'other process cannot acquire while JS owner holds fd');
 owner.p.kill('SIGKILL');await new Promise(resolve=>owner.p.once('exit',resolve));
 assert.equal(spawnSync('/usr/bin/flock',['-n',file+'.mutation.lock','true']).status,0,'kernel frees lock after crash; no stale-lock cleanup');
 const {mutateHelperHistory}=await import(moduleUrl);assert.equal(mutateHelperHistory(file,rows=>({next:[...rows,{paneId:'after-crash'}],value:true})),true);
});

for(const mode of ['malformed','write-failure','fsync-failure','rename-failure','directory-fsync-failure','postrename-readback'])test(`helper mutation ${mode} does not falsely acknowledge`,async t=>{
 const dir=temporary(t),file=path.join(dir,'helpers.json'),original=mode==='malformed'?'{bad':'[{"paneId":"existing"}]';fs.writeFileSync(file,original);
 const {mutateHelperHistory}=await import(moduleUrl),write=fs.writeFileSync,rename=fs.renameSync,read=fs.readSync,sync=fs.fsyncSync;let renamed=false;
 try{
  if(mode==='write-failure')fs.writeFileSync=(target,...args)=>{if(typeof target==='number')throw Object.assign(Error('EROFS'),{code:'EROFS'});return write(target,...args);};
  if(mode==='fsync-failure')fs.fsyncSync=()=>{throw Error('Synthetic file sync failure');};
  if(mode==='directory-fsync-failure')fs.fsyncSync=fd=>{if(fs.fstatSync(fd).isDirectory())throw Error('Synthetic directory sync failure');return sync(fd);};
  if(mode==='rename-failure')fs.renameSync=()=>{throw Object.assign(Error('EROFS'),{code:'EROFS'});};
  if(mode==='postrename-readback'){fs.renameSync=(...args)=>{rename(...args);renamed=true;};fs.readSync=(fd,...args)=>{if(renamed&&fs.realpathSync('/proc/self/fd/'+fd)===file)throw Error('Unconfirmed readback');return read(fd,...args);};}
  assert.throws(()=>mutateHelperHistory(file,rows=>({next:[...rows,{paneId:'new'}],value:true})));
 }finally{fs.writeFileSync=write;fs.renameSync=rename;fs.readSync=read;fs.fsyncSync=sync;}
 const saved=fs.readFileSync(file,'utf8');if(['postrename-readback','directory-fsync-failure'].includes(mode))assert.deepEqual(JSON.parse(saved).map(h=>h.paneId),['existing','new']);else assert.equal(saved,original);
});

test('registration revalidates the actual caller after acquiring the history lock',async t=>{
 const dir=temporary(t),folder=path.join(dir,'bot'),file=path.join(folder,'helpers.json');fs.mkdirSync(folder);fs.writeFileSync(file,'[]');
 const {issueBotCaller,BOT_CALLER_TOKEN_ENV}=await import('../../scripts/lib/bot-caller.mjs'),{recordHelper}=await import('../../scripts/termfleet-team.mjs');
 const options={base:path.join(dir,'callers')},receipt=issueBotCaller({id:'123456abcdef',name:'Atomic fixture',provider:'codex',botFolder:folder},options),read=fs.readSync;let revoked=false;
 try{fs.readSync=(fd,...args)=>{const value=read(fd,...args);if(fs.realpathSync('/proc/self/fd/'+fd)===file&&!revoked){revoked=true;receipt.revoke();}return value;};
  assert.equal(recordHelper({paneId:'should-not-register'},{[BOT_CALLER_TOKEN_ENV]:receipt.token},options),false);
 }finally{fs.readSync=read;}
 assert.equal(revoked,true);assert.equal(fs.readFileSync(file,'utf8'),'[]');
});

test('ending one follow preserves all other registrations through the same atomic writer',async t=>{
 const dir=temporary(t),file=path.join(dir,'helpers.json'),{Bots}=await import('../bridge/bots.mjs');
 const rows=[{paneId:'owned',followed:false,at:1},{paneId:'target',followed:true,at:2},{paneId:'other',followed:true,at:3}];fs.writeFileSync(file,JSON.stringify(rows));
 assert.equal(Bots.prototype.endFollow.call({folder:()=>dir,now:()=>10},'123456abcdef','target'),1);
 const saved=JSON.parse(fs.readFileSync(file));assert.deepEqual(saved[0],rows[0]);assert.deepEqual(saved[1],{...rows[1],ended:10});assert.deepEqual(saved[2],rows[2]);
});

test('retry of an unconfirmed linked row must reconfirm file and directory durability',async t=>{
 const dir=temporary(t),{linkObservedHelper}=await import('../bridge/helper-link.mjs'),sync=fs.fsyncSync;
 const pane={id:'exact-pane',provider:'shell',sessionId:'exact-session',alive:true},item={id:'R-1',source:'bot:123456abcdef',assigned:[{pane:pane.id,delivery:'D-123456ab'}]},args={botId:'123456abcdef',requestId:item.id,paneId:pane.id},deps={items:new Map([[item.id,item]]),panes:[pane],bots:{read:()=>({id:args.botId}),folder:()=>dir},now:10};
 try{fs.fsyncSync=fd=>{if(fs.fstatSync(fd).isDirectory())throw Error('Continued directory sync failure');return sync(fd);};
  assert.equal(linkObservedHelper(args,deps).ok,false);assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'helpers.json'))).length,1);
  assert.equal(linkObservedHelper(args,deps).ok,false,'an existing row is not a durable receipt while sync still fails');
 }finally{fs.fsyncSync=sync;}
 assert.equal(linkObservedHelper(args,deps).ok,true);assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'helpers.json'))).length,1,'retry confirms the one original row without duplication');
});

test('endFollow propagates actual write failures while retaining legacy unreadable-history behavior',async t=>{
 const dir=temporary(t),file=path.join(dir,'helpers.json'),{Bots}=await import('../bridge/bots.mjs'),rename=fs.renameSync,context={folder:()=>dir,now:()=>10};
 fs.writeFileSync(file,'{unreadable');assert.equal(Bots.prototype.endFollow.call(context,'123456abcdef','target'),0);
 fs.writeFileSync(file,JSON.stringify([{paneId:'target',followed:true,at:1}]));
 try{fs.renameSync=()=>{throw Object.assign(Error('EROFS'),{code:'EROFS'});};assert.throws(()=>Bots.prototype.endFollow.call(context,'123456abcdef','target'),/EROFS/);}finally{fs.renameSync=rename;}
 assert.equal(JSON.parse(fs.readFileSync(file))[0].ended,undefined);
});

test('managed helper data rejects symlinks and oversized payload before mutation',async t=>{
 const dir=temporary(t),file=path.join(dir,'helpers.json'),elsewhere=path.join(dir,'other.json'),{mutateHelperHistory}=await import(moduleUrl);fs.writeFileSync(elsewhere,'[]');fs.symlinkSync(elsewhere,file);
 assert.throws(()=>mutateHelperHistory(file,rows=>({next:[...rows,{paneId:'bad'}],value:true})));assert.equal(fs.readFileSync(elsewhere,'utf8'),'[]');fs.unlinkSync(file);
 fs.writeFileSync(file,' '.repeat(4*1024*1024+1));let transformed=false;assert.throws(()=>mutateHelperHistory(file,rows=>{transformed=true;return{next:rows,value:true};}));assert.equal(transformed,false);
});
