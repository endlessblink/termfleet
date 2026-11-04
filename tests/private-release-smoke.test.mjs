import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {privateProcessSpec} from '../scripts/lib/private-process-boundary.mjs';

for(const temporaryArtifact of [false,true])test(`actual smoke startup isolates host records and daemon during waiting refresh (${temporaryArtifact?'temporary immutable artifact':'source checkout'})`, {timeout:20000}, async t=>{
  const root=fs.mkdtempSync('/tmp/private-smoke-test-');
  t.after(()=>{const artifact=path.join(root,'release');if(fs.existsSync(artifact))execFileSync('chmod',['-R','u+w',artifact]);fs.rmSync(root,{recursive:true,force:true});});
  const repo=path.resolve(import.meta.dirname,'..'),host=path.join(root,'synthetic-host'),log=path.join(root,'reads.jsonl');
  let artifact=repo;
  if(temporaryArtifact){
    artifact=path.join(root,'release');fs.mkdirSync(artifact);
    const tar=execFileSync('git',['-C',repo,'archive','--format=tar','HEAD','scripts','shared','termcontrol','package.json','package-lock.json'],{maxBuffer:128*1024*1024});
    execFileSync('tar',['-x','-C',artifact],{input:tar});
    const modules=path.join(artifact,'node_modules');fs.mkdirSync(modules);
    for(const name of fs.readdirSync(path.join(repo,'node_modules')))
      fs.symlinkSync(fs.realpathSync(path.join(repo,'node_modules',name)),path.join(modules,name));
    execFileSync('chmod',['-R','a-w',artifact]);
  }
  fs.mkdirSync(host,{recursive:true});
  const guard=path.join(root,'guard.mjs');
  fs.writeFileSync(guard,`import fs from 'node:fs';import net from 'node:net';import {syncBuiltinESMExports} from 'node:module';
const host=${JSON.stringify(host)},log=${JSON.stringify(log)},append=fs.appendFileSync.bind(fs);
for(const name of ['readFileSync','readdirSync','statSync','lstatSync','existsSync','openSync']){const original=fs[name];fs[name]=function(file,...args){const value=String(file);if(value.startsWith(host)||value.endsWith('/terminal-workspace/workspace.json'))append(log,JSON.stringify({kind:name,path:value})+'\\n');if(value.startsWith(host))throw Error('synthetic host access refused');return original.call(this,file,...args);};}
const connect=net.Socket.prototype.connect;net.Socket.prototype.connect=function(...args){const options=Array.isArray(args[0])?args[0][0]:args[0],value=typeof options==='string'?options:options?.path;if(value)append(log,JSON.stringify({kind:'socket',path:value})+'\\n');if(value?.startsWith(host))throw Error('synthetic host daemon refused');return connect.apply(this,args);};syncBuiltinESMExports();`);
  const inherited={...process.env,HOME:host,XDG_DATA_HOME:host+'/data',XDG_CONFIG_HOME:host+'/config',XDG_CACHE_HOME:host+'/cache',XDG_RUNTIME_DIR:host+'/runtime',TERMFLEET_REQ_DIR:host+'/req',TERMFLEET_DAEMON_SOCKET:host+'/daemon.sock',TC_PROVIDER_STATE_FILE:host+'/providers.json',TC_CLAUDE_PROJECTS_DIR:host+'/claude',TC_CODEX_HOME:host+'/codex',PRIVATE_HOST_SENTINEL:'must-not-leak',NODE_OPTIONS:'--definitely-invalid-inherited-option'};
  let child,childEnv,seededBots,first=true;
  const helper=path.join(repo,'scripts/lib/private-bridge-environment.mjs');
  const context={fs,os,path,Math,process:{...process,env:inherited},execFileSync,here:path.join(repo,'scripts'),privateProcessSpec,
    ...(fs.existsSync(helper)?await import(pathToFileURL(helper)):{}),
    // The inherited invalid Node option is removed only in the test adapter so
    // a broken environment still reaches the read/socket traps; captured env
    // below must independently prove that production discarded it.
    spawn:(exe,args,options)=>{
      childEnv=options.env;seededBots=fs.existsSync(path.join(childEnv.TC_CONFIG_DIR,'bots'));
      const privateGuard=path.join(childEnv.TMPDIR,'guard.mjs'),privateLog=path.join(childEnv.TMPDIR,'reads.jsonl');
      const original=fs.readFileSync(guard,'utf8');
      fs.writeFileSync(privateGuard,original.replace(JSON.stringify(log),JSON.stringify(privateLog))+`\nimport cp from 'node:child_process';import http from 'node:http';const spawn=cp.spawn;cp.spawn=function(exe,args,options){if(args.some(a=>a.endsWith('/bridge/server.mjs')))args=['--import',${JSON.stringify(privateGuard)},...args];return spawn.call(this,exe,args,options);};const emit=http.Server.prototype.emit;http.Server.prototype.emit=function(name,...args){if(name==='request'&&args[0].url==='/login'){setTimeout(()=>emit.call(this,name,...args),2300);return true;}return emit.call(this,name,...args);};syncBuiltinESMExports();`);
      args=[...args];args.splice(args.indexOf('--')+2,0,'--import',privateGuard);
      child=spawn(exe,args,options);
      child.once('exit',()=>{if(fs.existsSync(privateLog))fs.copyFileSync(privateLog,log);});
      return child;
    },
    wait:ms=>new Promise(resolve=>setTimeout(resolve,ms)),
    get:async port=>{if(first){first=false;await new Promise(resolve=>setTimeout(resolve,2300));}return new Promise(resolve=>{const req=http.get({host:'127.0.0.1',port,path:'/login'},res=>{res.resume();resolve(res.statusCode);});req.on('error',()=>resolve(0));});}};
  const source=fs.readFileSync(path.join(repo,'scripts/tf-release.mjs'),'utf8');
  const body=source.slice(source.indexOf('async function smoke('),source.indexOf('\nexport async function smokeInsideBoundary'));
  let startupError;
  try { await vm.runInNewContext(body+';smoke',context)(artifact); } catch(error) { startupError=error; }
  if(child.exitCode===null&&child.signalCode===null)await once(child,'exit');
  const reads=fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
  assert.deepEqual(reads.filter(item=>item.path.startsWith(host)),[],'startup must not read inherited records or connect to its daemon');
  assert.ifError(startupError);
  assert.ok(reads.some(item=>item.path.endsWith('/terminal-workspace/workspace.json')),'delayed waiting refresh exercised the workspace boundary');
  assert.ok(reads.some(item=>item.kind==='socket'&&item.path===childEnv.TERMFLEET_DAEMON_SOCKET),'actual refresh attempted only the isolated absent daemon socket');
  assert.equal(seededBots,false,'smoke must start empty rather than importing or inventing conversations');
  assert.equal(childEnv.PRIVATE_HOST_SENTINEL,undefined);
  assert.equal(childEnv.NODE_OPTIONS,undefined);
  for(const key of ['HOME','XDG_DATA_HOME','XDG_CONFIG_HOME','XDG_CACHE_HOME','XDG_RUNTIME_DIR','TMPDIR','TERMFLEET_REQ_DIR','TERMFLEET_DAEMON_SOCKET','TC_PROVIDER_STATE_FILE','TC_CLAUDE_PROJECTS_DIR','TC_CODEX_HOME','TC_BOTS_HOME','TC_CONFIG_DIR','TC_TRIAL_DIR','TC_UPLOAD_DIR']) {
    assert.ok(childEnv[key]?.startsWith('/tmp/tf-release-smoke-'),key+' must belong to the smoke workspace');
  }
});
