import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';

for(const valid of [true,false])test(`clean source release preserves existing runtime data or refuses missing authority (${valid})`,{timeout:30000},t=>{
  const root=fs.mkdtempSync('/tmp/tf-release-data-test-');
  t.after(()=>{execFileSync('chmod',['-R','u+w',root]);fs.rmSync(root,{recursive:true,force:true});});
  const repo=path.resolve(import.meta.dirname,'..'),source=path.join(root,'clean-source'),live=path.join(root,'existing-release'),data=path.join(root,'existing-data');
  fs.mkdirSync(source);fs.mkdirSync(path.join(live,'termcontrol'),{recursive:true});
  const tar=execFileSync('git',['-C',repo,'archive','HEAD','scripts','shared','termcontrol','package.json','package-lock.json'],{maxBuffer:128*1024*1024});
  execFileSync('tar',['-x','-C',source],{input:tar});
  // The fixture commits the current builder so local verification exercises
  // exactly the implementation being reviewed, including before its commit.
  fs.copyFileSync(path.join(repo,'scripts/tf-release.mjs'),path.join(source,'scripts/tf-release.mjs'));
  execFileSync('git',['init','-q',source]);
  execFileSync('git',['-C',source,'add','.']);
  execFileSync('git',['-C',source,'-c','user.name=Private release fixture','-c','user.email=fixture@example.test','commit','-qm','Exact private source']);
  fs.symlinkSync(fs.realpathSync(path.join(repo,'node_modules')),path.join(source,'node_modules'));
  if(valid){fs.mkdirSync(data);fs.writeFileSync(path.join(data,'retained.db'),'existing store bytes');}
  fs.symlinkSync(data,path.join(live,'termcontrol/data'));
  const dropIn=path.join(root,'service.conf');fs.writeFileSync(dropIn,`ExecStart=node ${live}/termcontrol/bridge/server.mjs\n`);
  const releases=path.join(root,'releases');
  const result=spawnSync(process.execPath,['scripts/tf-release.mjs','build'],{cwd:source,encoding:'utf8',timeout:25000,
    env:{...process.env,TF_DROPIN:dropIn,TF_RELEASES_DIR:releases},maxBuffer:4*1024*1024});
  assert.ifError(result.error);assert.equal(result.signal,null);
  if(!valid){assert.notEqual(result.status,0,'missing live data authority must refuse a build');assert.equal(fs.existsSync(data),false);return;}
  assert.equal(result.status,0,JSON.stringify({stdout:result.stdout,stderr:result.stderr}));
  const release=fs.readdirSync(releases).filter(name=>name.startsWith('unify-'));
  assert.equal(release.length,1);
  const binding=path.join(releases,release[0],'termcontrol/data');
  assert.equal(fs.readlinkSync(binding),data,'the data binding belongs to the existing runtime, independently of source location');
  assert.equal(fs.realpathSync(binding),data,'clean source must retain the exact existing live data directory');
  assert.equal(fs.readFileSync(path.join(binding,'retained.db'),'utf8'),'existing store bytes');
  assert.equal(fs.readFileSync(dropIn,'utf8'),`ExecStart=node ${live}/termcontrol/bridge/server.mjs\n`,'building never switches the live service');
  const foreign=path.join(root,'foreign-data');fs.mkdirSync(foreign);
  fs.chmodSync(path.dirname(binding),0o700);fs.unlinkSync(binding);fs.symlinkSync(foreign,binding);
  const reused=spawnSync(process.execPath,['scripts/tf-release.mjs','build'],{cwd:source,encoding:'utf8',timeout:5000,env:{...process.env,TF_DROPIN:dropIn,TF_RELEASES_DIR:releases}});
  assert.ifError(reused.error);assert.equal(reused.signal,null);
  assert.notEqual(reused.status,0,'a prebuilt artifact with another data binding must refuse reuse');
  assert.equal(fs.readFileSync(path.join(data,'retained.db'),'utf8'),'existing store bytes');
});
