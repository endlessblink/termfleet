import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {SiteConsentHost} from '../bridge/site-consent-host.mjs';

test('full server inventory bootstraps privately and stops at durable-budget boundary before any model turn',{timeout:25000},async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'site-consent-startup-'));
  let httpCalls=0,admitted=0;
  const blocked=createServer((req,res)=>{httpCalls++;res.writeHead(500).end();});
  await new Promise(r=>blocked.listen(0,'127.0.0.1',r));
  const fake=path.join(root,'fake.mjs');
  fs.writeFileSync(fake,`import readline from 'node:readline';
readline.createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.id===undefined)return;
let result={};if(m.method==='initialize')result={protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'offline',version:'1'}};
if(m.method==='tools/list')result={tools:[{name:'browser_request_site_access',description:'Fake only',inputSchema:{type:'object',properties:{host:{type:'string'},reason:{type:'string'}},required:['host','reason']}}]};
if(m.method==='tools/call')process.exit(70);process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result})+'\\n');});`);
  const url=`http://127.0.0.1:${blocked.address().port}/mcp`;
  fs.writeFileSync(path.join(root,'config.toml'),`model="offline-model"
model_provider="offline"
[model_providers.offline]
name="offline"
base_url="http://127.0.0.1:9/v1"
wire_api="responses"
requires_openai_auth=false
[mcp_servers.in-control-browser-brave]
command=${JSON.stringify(process.execPath)}
args=[${JSON.stringify(fake)}]
[mcp_servers.blenderMCP]
url=${JSON.stringify(url)}
`);
  const host=new SiteConsentHost({ownerId:'fake-owner',botId:'fake-bot',origin:'https://control.in-theflow.com',
    authenticate:()=>({id:'fake-owner'}),cwd:root,
    serverNames:['blenderMCP','chrome-devtools','codex_app','cua_repl','davinci_resolve','in-control','in-control-browser-brave','lean-ctx','node_repl','playwright','playwright-extension','playwright-isolated','resend'],
    serverTransports:{'in-control-browser-brave':{command:process.execPath,args:[fake]},blenderMCP:{url}},
    spawnImpl:(bin,args,options)=>spawn(bin,args,{...options,env:{PATH:process.env.PATH,CODEX_HOME:root}}),
    beforeTurn:()=>{admitted++;throw Error('Deliberate stop before model turn');}});
  t.after(async()=>{host.close();await new Promise(r=>blocked.close(r));fs.rmSync(root,{recursive:true,force:true});});
  await assert.rejects(host.start(),/Deliberate stop before model turn/);
  assert.equal(admitted,1,'the complete inventory must reach pre-turn admission without transport errors');
  assert.equal(host.status().turnStartSubmitted,false);
  assert.equal(host.status().pending,false);assert.equal(host.status().hostAllowed,false);
  assert.equal(httpCalls,0,'disabled inherited HTTP server is never contacted');
});
