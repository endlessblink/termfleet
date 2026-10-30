import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const script = new URL('../../scripts/termfleet-team.mjs', import.meta.url).pathname;
function fixture(t) {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-team-stage-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const loader=path.join(root,'loader.mjs'),preload=path.join(root,'preload.mjs'),trace=path.join(root,'trace.jsonl');
 fs.writeFileSync(loader,`export async function load(url,context,next){let code;
 if(url.endsWith('/scripts/termfleet-child.mjs'))code='export * from '+JSON.stringify(url+'?fixture')+';export const resolveCaller=()=>({kind:"terminal",paneId:null});';
 if(url.endsWith('/scripts/lib/bot-caller.mjs'))code='export * from '+JSON.stringify(url+'?fixture')+';export const resolveBotCaller=()=>null;';
 if(url.endsWith('/termcontrol/bridge/orchestrate.mjs'))code='export * from '+JSON.stringify(url+'?fixture')+';export const fleetPanes=async()=>[];';
 if(url.endsWith('/scripts/lib/provider-launch-policy.mjs'))code='export const assertProviderLaunch=()=>{};';
 return code?{format:'module',shortCircuit:true,source:code}:next(url,context);}`);
 fs.writeFileSync(preload,`import fs from 'node:fs';import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
 const mkdir=fs.mkdirSync;fs.mkdirSync=(file,...args)=>{if(String(file).includes('/.cache/termfleet/tasks')||(process.env.FIXTURE_STAGE_FAIL==='1'&&String(file).endsWith('/child-tasks')))throw Object.assign(Error('Injected read-only task staging'),{code:'EROFS'});return mkdir(file,...args);};
 cp.spawnSync=(bin,args,options)=>{const at=args.indexOf('--task-file'),file=at<0?null:args[at+1];fs.appendFileSync(process.env.FIXTURE_TRACE,JSON.stringify({bin,args,file,task:file?fs.readFileSync(file,'utf8'):null})+'\\n');if(process.env.FIXTURE_UNCERTAIN==='1')return {status:3,stdout:JSON.stringify({childPaneId:'fixture-child'})+'\\n'};return {status:0,stdout:JSON.stringify({childPaneId:'fixture-child'})+'\\n'};};syncBuiltinESMExports();`);
 return {root,trace,run(extra={},taskArgs=['--task','Perform the isolated fixture check.']){return spawnSync(process.execPath,['--import',preload,'--experimental-loader',loader,script,'start','--provider','codex','--cwd',root,...taskArgs,'--no-req','An isolated staging fixture.','--no-wait'],{encoding:'utf8',env:{...process.env,XDG_DATA_HOME:path.join(root,'data'),TC_CONFIG_DIR:path.join(root,'config'),TERMFLEET_REQ_DIR:path.join(root,'requirements'),TERMFLEET_BOT_ID:'',TERMFLEET_BOT_NAME:'',TERMFLEET_BOT_CALLER_TOKEN:'',TERMFLEET_PANE_ID:'',FIXTURE_TRACE:trace,...extra}});}};
}
test('ordinary team start stages on the existing allowed child transport before creation despite read-only legacy cache',t=>{
 const f=fixture(t),result=f.run();assert.equal(result.status,0,result.stderr);
 const rows=fs.readFileSync(f.trace,'utf8').trim().split('\n').map(JSON.parse);assert.equal(rows.length,1);
 assert.ok(rows[0].file.startsWith(path.join(f.root,'data','terminal-workspace','child-tasks')+path.sep));
 assert.match(path.basename(rows[0].file),/^termfleet-helper-v1-[a-f0-9-]{36}\.md$/);
 assert.match(rows[0].task,/Perform the isolated fixture check/);assert.match(rows[0].task,/\[delivery D-[a-f0-9]+\]/);
 assert.equal(fs.statSync(rows[0].file).mode&0o777,0o600);
});
test('staging failure happens before child creation and cannot leave an orphan',t=>{
 const f=fixture(t),result=f.run({FIXTURE_STAGE_FAIL:'1'});assert.notEqual(result.status,0);assert.equal(fs.existsSync(f.trace),false);
});
test('post-creation uncertainty returns failure without automatically creating another child',t=>{
 const f=fixture(t),result=f.run({FIXTURE_UNCERTAIN:'1'});assert.equal(result.status,3,result.stderr);
 assert.equal(fs.readFileSync(f.trace,'utf8').trim().split('\n').length,1);
});

for(const flag of ['--file','--task-file'])test(`start reads ${flag} before staging its exact task`,t=>{
 const f=fixture(t),file=path.join(f.root,'task.md');fs.writeFileSync(file,'Read this file task exactly.\nSecond line.');
 const result=f.run({},[flag,file]);assert.equal(result.status,0,result.stderr);
 const rows=fs.readFileSync(f.trace,'utf8').trim().split('\n').map(JSON.parse);assert.equal(rows.length,1);assert.match(rows[0].task,/Read this file task exactly\.\nSecond line\./);
});
for(const mode of ['task+file','task+task-file','file+task-file','all','none','empty-task','blank-task','empty-file','blank-file','missing-file','valueless-file'])test(`start rejects ${mode} before staging or child creation`,t=>{
 const f=fixture(t),file=path.join(f.root,'task.md');fs.writeFileSync(file,mode==='empty-file'?'':mode==='blank-file'?' \n\t':'Fixture task');
 const inputs={
  'task+file':['--task','Inline task','--file',file],
  'task+task-file':['--task','Inline task','--task-file',file],
  'file+task-file':['--file',file,'--task-file',file],
  all:['--task','Inline task','--file',file,'--task-file',file],none:[],
  'empty-task':['--task',''],'blank-task':['--task',' \n\t'],
  'empty-file':['--file',file],'blank-file':['--file',file],
  'missing-file':['--file',path.join(f.root,'absent.md')],'valueless-file':['--file']
 };
 const result=f.run({},inputs[mode]);assert.notEqual(result.status,0,`${mode}: ${result.stdout}`);
 assert.equal(fs.existsSync(f.trace),false);assert.equal(fs.existsSync(path.join(f.root,'data','terminal-workspace','child-tasks')),false);
});
