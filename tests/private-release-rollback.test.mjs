import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {writeBotState} from '../termcontrol/bridge/bot-stores.mjs';

// S2.24: with a bots folder named, an undo to a release from before the separate bot stores first stops the bridge and
// puts each bot's stores back into its one bot.json. Without one, a private run never touches bot state.
for(const withBots of [false,true])test(`the real rollback command restores private release and CLI links without reaching the host service manager${withBots?' and folds bot stores back for the older release':''}`, {timeout:15000}, async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-private-rollback-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const releases=path.join(root,'releases'),bin=path.join(root,'bin'),fake=path.join(root,'fake'),dropIn=path.join(root,'bridge.conf'),calls=path.join(root,'calls.jsonl');
  for(const dir of [releases,bin,fake,path.join(releases,'.history')])fs.mkdirSync(dir,{recursive:true});
  const previous=path.join(releases,'unify-previous'),current=path.join(releases,'unify-current');
  for(const dir of [previous,current])fs.mkdirSync(path.join(dir,'scripts'),{recursive:true});
  const config=release=>`[Service]\nExecStart=${process.execPath} ${release}/termcontrol/bridge/server.mjs\n`;
  fs.writeFileSync(dropIn,config(current));
  const link=path.join(bin,'termfleet-team'),oldTarget=path.join(previous,'scripts/termfleet-team.mjs');
  fs.symlinkSync(path.join(current,'scripts/termfleet-team.mjs'),link);
  fs.writeFileSync(path.join(releases,'.history','0001.json'),JSON.stringify({dropIn:config(previous),links:{'termfleet-team':oldTarget}}));
  // An explicit trapped service manager permits only the bridge operations this
  // command owns. It cannot reach the real manager, PTYs or any other service.
  fs.writeFileSync(path.join(fake,'systemctl'),`#!${process.execPath}\nconst fs=require('node:fs');const args=process.argv.slice(2);fs.appendFileSync(process.env.TF_ROLLBACK_CALLS,JSON.stringify(args)+'\\n');if(JSON.stringify(args)===JSON.stringify(['--user','is-active','termcontrol.service']))console.log('active');else if(![['--user','daemon-reload'],['--user','restart','termcontrol.service'],['--user','stop','termcontrol.service']].some(x=>JSON.stringify(x)===JSON.stringify(args)))process.exit(97);\n`,{mode:0o700});
  const server=http.createServer((req,res)=>{assert.equal(req.url,'/login');res.end('private fixture');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
  const botsDir=path.join(root,'bots'),botFolder=path.join(botsDir,'abcdefabcdef'),event={state:'observed',at:1,identity:{kind:'completion'}};
  if(withBots){fs.mkdirSync(botFolder,{recursive:true});writeBotState(botFolder,{id:'abcdefabcdef',name:'Quill',helperEvents:{e1:event},queued:['waits']});assert.ok(fs.existsSync(path.join(botFolder,'helper-events.json')));}
  const env={...process.env,...(withBots?{TF_BOTS_DIR:botsDir}:{}),TF_RELEASES_DIR:releases,TF_BIN_DIR:bin,TF_DROPIN:dropIn,
    TF_LIVE_PORT:String(server.address().port),TF_ROLLBACK_CALLS:calls,PATH:fake+path.delimiter+process.env.PATH};
  const child=spawn(process.execPath,[new URL('../scripts/tf-release.mjs',import.meta.url).pathname,'rollback','--yes'],{env,stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='';child.stdout.on('data',bytes=>stdout+=bytes);child.stderr.on('data',bytes=>stderr+=bytes);
  t.after(()=>{if(child.exitCode===null)child.kill();});
  const [code]=await once(child,'exit');assert.equal(code,0,stdout+stderr);assert.match(stdout,/Rolled back:/);
  assert.equal(fs.readFileSync(dropIn,'utf8'),config(previous));assert.equal(fs.readlinkSync(link),oldTarget);
  assert.deepEqual(fs.readFileSync(calls,'utf8').trim().split('\n').map(JSON.parse),[...(withBots?[['--user','stop','termcontrol.service']]:[]),
    ['--user','daemon-reload'],['--user','restart','termcontrol.service'],['--user','is-active','termcontrol.service']]);
  const history=fs.readdirSync(path.join(releases,'.history')).filter(name=>name!=='0001.json');assert.equal(history.length,1);
  const before=JSON.parse(fs.readFileSync(path.join(releases,'.history',history[0]),'utf8'));
  if(withBots){const old=JSON.parse(fs.readFileSync(path.join(botFolder,'bot.json'),'utf8')); // what the older release reads
    assert.deepEqual(old.helperEvents,{e1:event});assert.deepEqual(old.queued,['waits']);assert.equal('storeRevs' in old,false);
    assert.equal(fs.existsSync(path.join(botFolder,'helper-events.json')),false);assert.equal(fs.existsSync(path.join(botFolder,'queue.json')),false);}
  assert.equal(before.dropIn,config(current));assert.equal(before.links['termfleet-team'],path.join(current,'scripts/termfleet-team.mjs'));
});
