import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import {spawn,spawnSync,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {privateProcessSpec,privateHomeMounted,privateProcessEnvironment} from '../scripts/lib/private-process-boundary.mjs';

for(const location of ['source checkout','temporary immutable artifact','durable home artifact'])test(`actual smoke startup isolates host records and daemon during waiting refresh (${location})`, {timeout:20000}, async t=>{
  if(location==='durable home artifact' && !privateHomeMounted(process.env.HOME)) {
    const outer=fs.mkdtempSync('/tmp/tf-home-artifact-test-');
    try {
      const spec=privateProcessSpec(process.execPath,['--test','--test-name-pattern=durable home artifact',import.meta.filename],{root:outer,env:privateProcessEnvironment(outer)});
      const result=spawnSync(spec.command,spec.args,{...spec.options,stdio:'pipe',encoding:'utf8',timeout:18000});
      assert.ifError(result.error);
      assert.equal(result.signal,null);
      // Keep child TAP diagnostic text inside one encoded message so proof
      // readers cannot mistake it for additional parent test records.
      assert.equal(result.status,0,JSON.stringify({stdout:result.stdout,stderr:result.stderr}));
    } finally {fs.rmSync(outer,{recursive:true,force:true});}
    return;
  }
  const root=fs.mkdtempSync('/tmp/private-smoke-test-');
  t.after(()=>{const artifact=path.join(root,'release');if(fs.existsSync(artifact))execFileSync('chmod',['-R','u+w',artifact]);fs.rmSync(root,{recursive:true,force:true});});
  const repo=path.resolve(import.meta.dirname,'..'),host=path.join(root,'synthetic-host'),log=path.join(root,'reads.jsonl');
  let artifact=repo;
  if(location!=='source checkout'){
    artifact=location==='durable home artifact' ? path.join(os.userInfo().homedir,'.cache',path.basename(root),'release') : path.join(root,'release');
    fs.mkdirSync(artifact,{recursive:true});
    if(location==='durable home artifact')t.after(()=>{execFileSync('chmod',['-R','u+w',artifact]);fs.rmSync(path.dirname(artifact),{recursive:true,force:true});});
    const tar=execFileSync('git',['-C',repo,'archive','--format=tar','HEAD','scripts','shared','termcontrol','package.json','package-lock.json'],{maxBuffer:128*1024*1024});
    execFileSync('tar',['-x','-C',artifact],{input:tar});
    const modules=path.join(artifact,'node_modules');fs.mkdirSync(modules);
    for(const name of fs.readdirSync(path.join(repo,'node_modules')))
      fs.symlinkSync(fs.realpathSync(path.join(repo,'node_modules',name)),path.join(modules,name));
    fs.writeFileSync(path.join(artifact,'release-info.json'),JSON.stringify({commit:execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim()}));
    execFileSync('chmod',['-R','a-w',artifact]);
  }
  fs.mkdirSync(host,{recursive:true});
  const guard=path.join(root,'guard.mjs');
  fs.writeFileSync(guard,`import fs from 'node:fs';import net from 'node:net';import {syncBuiltinESMExports} from 'node:module';
const host=${JSON.stringify(host)},log=${JSON.stringify(log)},append=fs.appendFileSync.bind(fs);
for(const name of ['readFileSync','readdirSync','statSync','lstatSync','existsSync','openSync']){const original=fs[name];fs[name]=function(file,...args){const value=String(file);if(value.startsWith(host)||value.endsWith('/terminal-workspace/workspace.json'))append(log,JSON.stringify({kind:name,path:value})+'\\n');if(value.startsWith(host))throw Error('synthetic host access refused');return original.call(this,file,...args);};}
const connect=net.Socket.prototype.connect;net.Socket.prototype.connect=function(...args){const options=Array.isArray(args[0])?args[0][0]:args[0],value=typeof options==='string'?options:options?.path;if(value)append(log,JSON.stringify({kind:'socket',path:value})+'\\n');if(value?.startsWith(host))throw Error('synthetic host daemon refused');return connect.apply(this,args);};syncBuiltinESMExports();`);
  const inherited={...process.env,HOME:host,XDG_DATA_HOME:host+'/data',XDG_CONFIG_HOME:host+'/config',XDG_CACHE_HOME:host+'/cache',XDG_RUNTIME_DIR:host+'/runtime',TERMFLEET_REQ_DIR:host+'/req',TERMFLEET_DAEMON_SOCKET:host+'/daemon.sock',TC_PROVIDER_STATE_FILE:host+'/providers.json',TC_CLAUDE_PROJECTS_DIR:host+'/claude',TC_CODEX_HOME:host+'/codex',PRIVATE_HOST_SENTINEL:'must-not-leak',NODE_OPTIONS:'--definitely-invalid-inherited-option'};
  let child,childEnv,seededBots,artifactEvidence,first=true;
  const helper=path.join(repo,'scripts/lib/private-bridge-environment.mjs');
  const context={fs,os,path,Math,process:{...process,env:inherited},execFileSync,here:path.join(repo,'scripts'),privateProcessSpec,
    ...(fs.existsSync(helper)?await import(pathToFileURL(helper)):{}),
    // The inherited invalid Node option is removed only in the test adapter so
    // a broken environment still reaches the read/socket traps; captured env
    // below must independently prove that production discarded it.
    spawn:(exe,args,options)=>{
      if(location!=='source checkout') {
        const staged=args[args.indexOf('--release-smoke')+1];
        artifactEvidence={staged,server:fs.readFileSync(path.join(staged,'termcontrol/bridge/server.mjs')),
          metadata:fs.readFileSync(path.join(staged,'release-info.json')),
          readOnly:args.some((arg,index)=>arg==='--ro-bind' && args[index+1]===staged && args[index+2]===staged)};
      }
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
  if(location!=='source checkout') {
    assert.notEqual(artifactEvidence.staged,artifact,'startup uses a portable artifact copy');
    assert.deepEqual(artifactEvidence.server,fs.readFileSync(path.join(artifact,'termcontrol/bridge/server.mjs')));
    assert.deepEqual(artifactEvidence.metadata,fs.readFileSync(path.join(artifact,'release-info.json')));
    assert.equal(artifactEvidence.readOnly,true,'the copied artifact is physically mounted read-only');
    assert.equal(fs.existsSync(artifactEvidence.staged),false,'only the owned copy is cleaned up');
  }
  assert.ok(reads.some(item=>item.path.endsWith('/terminal-workspace/workspace.json')),'delayed waiting refresh exercised the workspace boundary');
  assert.ok(reads.some(item=>item.kind==='socket'&&item.path===childEnv.TERMFLEET_DAEMON_SOCKET),'actual refresh attempted only the isolated absent daemon socket');
  assert.equal(seededBots,false,'smoke must start empty rather than importing or inventing conversations');
  assert.equal(childEnv.PRIVATE_HOST_SENTINEL,undefined);
  assert.equal(childEnv.NODE_OPTIONS,undefined);
  for(const key of ['HOME','XDG_DATA_HOME','XDG_CONFIG_HOME','XDG_CACHE_HOME','XDG_RUNTIME_DIR','TMPDIR','TERMFLEET_REQ_DIR','TERMFLEET_DAEMON_SOCKET','TC_PROVIDER_STATE_FILE','TC_CLAUDE_PROJECTS_DIR','TC_CODEX_HOME','TC_BOTS_HOME','TC_CONFIG_DIR','TC_TRIAL_DIR','TC_UPLOAD_DIR']) {
    assert.ok(childEnv[key]?.startsWith('/tmp/tf-release-smoke-'),key+' must belong to the smoke workspace');
  }
});
