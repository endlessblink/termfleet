import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

for (const project of [false,true]) test(`direct owner child creation meets the same checks as any start, and publishes nothing without the app${project?' with project selection':''}`,t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-child-report-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const loader=path.join(root,'loader.mjs');
 const codexHome=path.join(root,'codex'),bin=path.join(root,'bin');fs.mkdirSync(codexHome);fs.mkdirSync(bin);
 fs.writeFileSync(path.join(bin,'codex'),'#!/bin/sh\nprintf "codex-cli 0.172.0\\n"\n',{mode:0o700});
 fs.writeFileSync(path.join(codexHome,'models_cache.json'),JSON.stringify({client_version:'0.172.0',fetched_at:new Date().toISOString(),models:[{slug:'fixture-small',visibility:'list',default_reasoning_level:'low',supported_reasoning_levels:[{effort:'low'}]}]}));
 fs.writeFileSync(loader,`export async function load(url,ctx,next){let code;
 if(url.endsWith('/scripts/lib/bot-caller.mjs'))code='export const resolveBotCaller=()=>({workflowScope:{kind:"owner-request-v1",claimId:"private-claim"}});';
 if(url.endsWith('/scripts/lib/bot-workflow-preflight.mjs'))code='export const checkBotTask=()=>null;export const botTaskContext=()=>"";';
 return code?{format:'module',shortCircuit:true,source:code}:next(url,ctx);}`);
 const result=spawnSync(process.execPath,['--experimental-loader',loader,
  new URL('../../scripts/termfleet-child.mjs',import.meta.url).pathname,'spawn','--provider','codex','--model','fixture-small','--effort','low','--cwd',root,
  '--why','a private fixture check','--task','Private fixture only','--no-start-app','--timeout','1',...(project?['--project-id','private-project']:[])],
  {encoding:'utf8',env:{...process.env,PATH:`${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,CODEX_HOME:codexHome,XDG_DATA_HOME:path.join(root,'data'),TC_CONFIG_DIR:path.join(root,'config')},timeout:20000});
 assert.equal(result.status,3,result.stderr);
 assert.doesNotMatch(result.stderr,/prospective/i);
 const published=path.join(root,'data','terminal-workspace','child-requests');
 assert.equal(fs.existsSync(published)?fs.readdirSync(published).filter(name=>name.endsWith('.request.json')).length:0,0);
});
