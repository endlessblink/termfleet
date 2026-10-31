import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {Bots,handoverText} from '../bridge/bots.mjs';
import {markQuestionResolutions} from '../bridge/bot-questions.mjs';
import {pendingChatQuestions} from '../bridge/continuation-review-observer.mjs';
import {questionStateContext} from '../bridge/question-context.mjs';
import {validateInteractiveAnswer} from '../bridge/interactive-questions.mjs';

const requestId='12345678-1234-4234-8234-123456789abc';
const trusted={requestId,channel:'authenticated-control'};
for(const [name,audit,source]of[
 ['authenticated channel',{version:1,requestId,channel:'authenticated-control',operation:'dismissed',actor:'unknown'},'authenticated-control'],
 ['internal channel',{version:1,requestId,channel:'internal',operation:'dismissed',actor:'unknown'},'internal'],
 ['invalid channel',{version:1,requestId,channel:'Noam',operation:'dismissed',actor:'unknown'},'unknown'],
 ['unsupported version',{version:2,requestId,channel:'authenticated-control',operation:'dismissed',actor:'unknown'},'unknown'],
 ['actor claim',{version:1,requestId,channel:'authenticated-control',operation:'dismissed',actor:'owner'},'unknown'],
 ['conflicting operation',{version:1,requestId,channel:'authenticated-control',operation:'answered',actor:'unknown'},'unknown'],
 ['missing request ID',{version:1,channel:'authenticated-control',operation:'dismissed',actor:'unknown'},'unknown'],
 ['null audit',null,'unknown'],
])test(`derived ${name} does not invent owner attribution`,()=>{
 const rows=[{id:'q',role:'bot',question:{text:'Original?',options:['A','B']}},{id:'resolution',role:'question-resolution',questionId:'q',resolution:'dismissed',audit}];
 const before=structuredClone(rows),projected=markQuestionResolutions(rows);
 assert.equal(projected[0].questionResolution.source,source);
 assert.equal(projected[0].questionResolution.state,'dismissed');assert.deepEqual(rows,before);
});
test('legacy unaudited resolution projection remains compatible',()=>{
 const projected=markQuestionResolutions([{id:'q',role:'bot',question:{text:'Original?',options:['A','B']}},{id:'legacy',role:'question-resolution',questionId:'q',resolution:'dismissed'}]);
 assert.equal(projected[0].questionResolution.source,'owner');
});
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-resolution-audit-'));
 const bots=new Bots({dir:path.join(root,'bots'),run:()=>{throw Error('Resolution never launches a provider');}});
 const {bot}=bots.create({name:'Private audit fixture',provider:'codex',fallback:'none',cwd:root});
 const original=bots.append(bot.id,{role:'bot',text:'',question:{text:'Preserve the private fixture?',options:['Yes','No']}});
 const terminal=bots.append(bot.id,{role:'terminal-ask',text:'Independent approval',pane:'private-pane'});
 const file=path.join(bots.folder(bot.id),'chat.jsonl');
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 return{root,bots,bot,original,terminal,file};
}

for (const failure of ['unreadable','malformed','oversized']) test(`resolution refuses ${failure} history without a success or append`, t => {
 const f=fixture(t),before=fs.readFileSync(f.file),read=fs.readFileSync,stat=fs.statSync;
 if(failure==='malformed')fs.appendFileSync(f.file,'{broken\n');
 const expected=fs.readFileSync(f.file);
 if(failure==='unreadable')fs.readFileSync=function(file,...args){if(String(file)===f.file)throw Object.assign(Error('private fixture'),{code:'EACCES'});return read.call(this,file,...args);};
 if(failure==='oversized')fs.statSync=function(file,...args){if(String(file)===f.file)return{size:65*1024*1024};return stat.call(this,file,...args);};
 try{assert.throws(()=>f.bots.resolveQuestion(f.bot.id,f.original.id,'dismissed',trusted),/unconfirmed/i);}
 finally{fs.readFileSync=read;fs.statSync=stat;}
 assert.deepEqual(fs.readFileSync(f.file),expected);
 assert.ok(before.length);
});

test('EROFS append never confirms a resolution and retains both independent questions',t=>{
 const f=fixture(t),other=f.bots.append(f.bot.id,{role:'bot',question:{text:'Other pending?',options:['A','B']}}),before=fs.readFileSync(f.file);
 f.bots.append=()=>{throw Object.assign(Error('private read-only fixture'),{code:'EROFS'});};
 assert.throws(()=>f.bots.resolveQuestion(f.bot.id,f.original.id,'dismissed',trusted),/unconfirmed/i);
 assert.deepEqual(fs.readFileSync(f.file),before);
 for(const id of[f.original.id,other.id])assert.equal(markQuestionResolutions(new Bots({dir:f.bots.dir}).messages(f.bot.id)).find(x=>x.id===id).questionResolution,undefined);
});

for(const failure of['fsync','readback'])test(`${failure} uncertainty is not success and retry confirms the same single saved event`,t=>{
 const f=fixture(t),other=f.bots.append(f.bot.id,{role:'bot',question:{text:'Keep this independent approval?',options:['A','B']}}),read=fs.readFileSync,sync=fs.fsyncSync;
 let reads=0;
 if(failure==='fsync')fs.fsyncSync=()=>{throw Object.assign(Error('private sync fixture'),{code:'EIO'});};
 if(failure==='readback')fs.readFileSync=function(file,...args){if(String(file)===f.file&&++reads===2)throw Object.assign(Error('private readback fixture'),{code:'EIO'});return read.call(this,file,...args);};
 try{assert.throws(()=>f.bots.resolveQuestion(f.bot.id,f.original.id,'dismissed',trusted),/unconfirmed/i);}
 finally{fs.readFileSync=read;fs.fsyncSync=sync;}
 const uncertain=fs.readFileSync(f.file);
 assert.equal(f.bots.messages(f.bot.id).filter(x=>x.role==='question-resolution').length,1);
 assert.deepEqual(new Bots({dir:f.bots.dir}).resolveQuestion(f.bot.id,f.original.id,'dismissed',trusted),{ok:true});
 assert.deepEqual(fs.readFileSync(f.file),uncertain);
 const projected=markQuestionResolutions(new Bots({dir:f.bots.dir}).messages(f.bot.id));
 assert.equal(projected.find(x=>x.id===f.original.id).questionResolution.state,'dismissed');
 assert.equal(projected.find(x=>x.id===other.id).questionResolution,undefined);
});

test('future resolution records exact host provenance, never an inferred human actor, retaining original bytes',t=>{
 const f=fixture(t),before=fs.readFileSync(f.file);
 assert.deepEqual(f.bots.resolveQuestion(f.bot.id,f.original.id,'dismissed',trusted),{ok:true});
 const rows=f.bots.messages(f.bot.id),audit=rows.find(x=>x.role==='question-resolution');
 assert.deepEqual(audit.audit,{version:1,requestId,channel:'authenticated-control',operation:'dismissed',actor:'unknown'});
 assert.equal(audit.questionId,f.original.id);assert.equal(audit.resolution,'dismissed');
 assert.ok(fs.readFileSync(f.file).subarray(0,before.length).equals(before));
 const once=fs.readFileSync(f.file);
 assert.deepEqual(f.bots.resolveQuestion(f.bot.id,f.original.id,'dismissed',{...trusted,requestId:'87654321-4321-4321-8321-cba987654321'}),{ok:true});
 assert.deepEqual(fs.readFileSync(f.file),once,'repeated effect retains the first audit, without a new event');
 const reopened=new Bots({dir:path.join(f.root,'bots')});
 assert.deepEqual(reopened.messages(f.bot.id).find(x=>x.role==='question-resolution').audit,audit.audit);
 assert.equal(rows.some(x=>x.role==='operator'),false);assert.equal(f.bots.running.size,0);
});

test('direct internal resolutions are identified as internal and legacy audit history stays unchanged',t=>{
 const f=fixture(t);
 const legacy=f.bots.append(f.bot.id,{role:'question-resolution',questionId:f.original.id,resolution:'dismissed'});
 const before=fs.readFileSync(f.file);
 f.bots.resolveQuestion(f.bot.id,f.original.id,'dismissed',trusted);
 assert.deepEqual(fs.readFileSync(f.file),before);assert.equal(legacy.audit,undefined);
 const next=f.bots.append(f.bot.id,{role:'bot',text:'',question:{text:'Another independent choice?',options:['A','B']}});
 f.bots.resolveQuestion(f.bot.id,next.id,'answered');
 const audit=f.bots.messages(f.bot.id).find(x=>x.questionId===next.id).audit;
 assert.equal(audit.channel,'internal');assert.equal(audit.actor,'unknown');assert.equal(audit.operation,'answered');
 assert.match(audit.requestId,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
});

for(const context of[{...trusted,actor:'Noam'},{...trusted,source:'owner'},{...trusted,operation:'approved'},{requestId:'invalid',channel:'authenticated-control'},{requestId,channel:'human'}])test('invalid private provenance cannot be persisted',t=>{
 const f=fixture(t),before=fs.readFileSync(f.file);
 assert.ok(f.bots.resolveQuestion(f.bot.id,f.original.id,'dismissed',context).error);
 assert.deepEqual(fs.readFileSync(f.file),before);
});

test('audit additions preserve stale-answer and terminal-target protections',t=>{
 const f=fixture(t);f.bots.append(f.bot.id,{role:'operator',answerTo:f.original.id,text:'No'});
 const before=fs.readFileSync(f.file);
 assert.deepEqual(f.bots.resolveQuestion(f.bot.id,f.original.id,'dismissed',trusted),{ok:true});
 assert.ok(f.bots.resolveQuestion(f.bot.id,f.terminal.id,'dismissed',trusted).error);
 assert.deepEqual(fs.readFileSync(f.file),before);
});

test('explicit reopen is exact, durable, repeat-safe and supports dismiss reopen dismiss cycles',t=>{
 const f=fixture(t),file=()=>fs.readFileSync(f.file),state=()=>markQuestionResolutions(new Bots({dir:f.bots.dir}).messages(f.bot.id)).find(x=>x.id===f.original.id).questionResolution;
 assert.ok(f.bots.resolveQuestion(f.bot.id,f.original.id,'reopened',trusted).error);
 f.bots.resolveQuestion(f.bot.id,f.original.id,'dismissed',trusted);
 assert.deepEqual(f.bots.resolveQuestion(f.bot.id,f.original.id,'reopened',trusted),{ok:true});
 assert.equal(state(),undefined);const reopened=file();
  assert.ok(pendingChatQuestions(f.bots.messages(f.bot.id)).includes(f.original.id));
  assert.match(handoverText(f.bot,f.bots.messages(f.bot.id)),new RegExp(f.original.id));
  assert.match(questionStateContext(f.bots.messages(f.bot.id)).text,new RegExp(`"id":"${f.original.id}","state":"pending"`));
  assert.equal(validateInteractiveAnswer(f.bots.messages(f.bot.id),f.original.id,{kind:'choice',optionId:`${f.original.id}:0`}).ok,true);
 assert.deepEqual(new Bots({dir:f.bots.dir}).resolveQuestion(f.bot.id,f.original.id,'reopened',trusted),{ok:true});assert.deepEqual(file(),reopened);
 f.bots.resolveQuestion(f.bot.id,f.original.id,'dismissed',trusted);assert.equal(state().state,'dismissed');
 f.bots.resolveQuestion(f.bot.id,f.original.id,'reopened',trusted);assert.equal(state(),undefined);
 assert.deepEqual(f.bots.messages(f.bot.id).filter(x=>x.role==='question-resolution').map(x=>x.resolution),['dismissed','reopened','dismissed','reopened']);
 assert.ok(f.bots.resolveQuestion(f.bot.id,f.terminal.id,'reopened',trusted).error);
});

test('late reopen cannot erase a genuine answer or explicit answered state',t=>{
 for(const kind of['answer','marked']){
  const f=fixture(t);f.bots.resolveQuestion(f.bot.id,f.original.id,'dismissed',trusted);
  if(kind==='answer')f.bots.append(f.bot.id,{role:'operator',answerTo:f.original.id,text:'No'});
  else f.bots.resolveQuestion(f.bot.id,f.original.id,'answered',trusted);
  const before=fs.readFileSync(f.file);
  assert.ok(f.bots.resolveQuestion(f.bot.id,f.original.id,'reopened',trusted).error);
  assert.deepEqual(fs.readFileSync(f.file),before);
  assert.equal(markQuestionResolutions(f.bots.messages(f.bot.id)).find(x=>x.id===f.original.id).questionResolution.state,'answered');
 }
});

test('authenticated private bridge generates provenance and rejects caller-supplied attribution',{timeout:30000},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-resolution-audit-http-')),cfg=path.join(root,'cfg');fs.mkdirSync(cfg);
 fs.writeFileSync(path.join(cfg,'automatic-actions.paused'),'Private test pause.');
 const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 const child=spawn(process.execPath,['termcontrol/bridge/server.mjs'],{stdio:['ignore','pipe','pipe'],env:{...process.env,TC_CONFIG_DIR:cfg,TC_BOTS_HOME:path.join(root,'bot-home'),TC_HOST:'127.0.0.1',TC_PORT:String(port),XDG_DATA_HOME:path.join(root,'data'),XDG_RUNTIME_DIR:path.join(root,'runtime'),TERMFLEET_REQ_DIR:path.join(root,'requirements'),TC_PAUSE_AUTOMATIC_ACTIONS:'1',TC_NO_AGENT_HEALTH:'1',TC_NO_CANARY:'1',TC_NO_TERMINAL_HEALTH:'1',TC_NO_WATCHDOG:'1',TC_NO_AUTO_CLEANUP:'1',TC_NO_AUTO_SLEEP:'1',TC_NO_DOCK_ICON:'1',TC_NO_WAITING_NOTIFY:'1'}});
 let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
 t.after(async()=>{if(child.exitCode===null&&child.signalCode===null){const exit=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await exit;}fs.rmSync(root,{recursive:true,force:true});});
 for(let n=0;n<160&&!output.includes('TermControl bridge on');n++){if(child.exitCode!==null)throw Error('Private bridge startup failed');await new Promise(r=>setTimeout(r,25));}assert.match(output,/TermControl bridge on/);
 const origin=`http://127.0.0.1:${port}`;
 const post=(route,body,cookie='',from=origin)=>fetch(origin+route,{method:'POST',headers:{origin:from,'content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body)});
 assert.equal((await post('/api/bot/question/resolve',{})).status,401);
 const password='private-fixture-password';
 const setup=await fetch(origin+'/setup',{method:'POST',redirect:'manual',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:'fixture@example.test',password,confirm:password})});
 assert.equal(setup.status,302);const cookie=setup.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie);
 const created=await post('/api/bots',{name:'Private HTTP audit',provider:'codex',fallback:'none',cwd:root},cookie);assert.equal(created.status,200);const {bot}=await created.json();
 const store=new Bots({dir:path.join(cfg,'bots')}),question=store.append(bot.id,{role:'bot',text:'',question:{text:'Independent private choice?',options:['A','B']}});
 const file=path.join(store.folder(bot.id),'chat.jsonl'),before=fs.readFileSync(file),input={id:bot.id,questionId:question.id,resolution:'dismissed'};
 assert.equal((await post('/api/bot/question/resolve',input,cookie,'https://foreign.example')).status,403);
 for(const key of['actor','source','audit','requestId','by','reason'])assert.equal((await post('/api/bot/question/resolve',{...input,[key]:'owner'},cookie)).status,400,key);
 assert.deepEqual(fs.readFileSync(file),before);
 const response=await post('/api/bot/question/resolve',input,cookie);assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true});
 const audit=store.messages(bot.id).find(x=>x.role==='question-resolution').audit;
 assert.equal(audit.channel,'authenticated-control');assert.equal(audit.actor,'unknown');assert.equal(audit.operation,'dismissed');
 assert.match(audit.requestId,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
 assert.deepEqual(Object.keys(audit).sort(),['version','requestId','channel','operation','actor'].sort());
 const once=fs.readFileSync(file);assert.equal((await post('/api/bot/question/resolve',input,cookie)).status,200);assert.deepEqual(fs.readFileSync(file),once);
 assert.equal(fs.readFileSync(path.join(cfg,'automatic-actions.paused'),'utf8'),'Private test pause.');
});

test('explicit historical answered management persists beyond legacy choice and agrees after restart without approving execution',t=>{
 const f=fixture(t),original=f.bots.append(f.bot.id,{role:'bot',question:{text:'Should paper-bot add pictures?',options:['Yes, add pictures','No, keep text only']}});
 const answer=f.bots.append(f.bot.id,{role:'operator',text:'Yes, add pictures'});
 const before=fs.readFileSync(f.file),rows=f.bots.messages(f.bot.id);
 assert.equal(markQuestionResolutions(rows).find(row=>row.id===original.id).questionResolution.source,'legacy-exact-choice');
 assert.ok(pendingChatQuestions(rows).includes(original.id));
 assert.deepEqual(f.bots.resolveQuestion(f.bot.id,original.id,'answered',trusted),{ok:true});
 const reopened=new Bots({dir:f.bots.dir,run:()=>{throw Error('Historical resolution cannot execute');}}),saved=reopened.messages(f.bot.id),resolution=saved.findLast(row=>row.role==='question-resolution'&&row.questionId===original.id);
 assert.ok(resolution,'an explicit durable audit must be appended despite the legacy presentation answer');
 assert.equal(resolution.resolution,'answered');assert.equal(resolution.audit.actor,'unknown');assert.equal(resolution.audit.channel,'authenticated-control');
 assert.deepEqual(fs.readFileSync(f.file).subarray(0,before.length),before);
 assert.equal(pendingChatQuestions(saved).includes(original.id),false);assert.ok(pendingChatQuestions(saved).includes(f.original.id));assert.ok(pendingChatQuestions(saved).includes(f.terminal.id));
 const context=JSON.parse(questionStateContext(saved).text.split('\n').slice(1).join('\n')).questions.find(row=>row.id===original.id);
 assert.equal(context.state,'answered');assert.equal(context.authoritativeAnswer,false);assert.equal(context.answerKnown,false);
 assert.equal(saved.find(row=>row.id===answer.id).answerTo,undefined);assert.equal(saved.filter(row=>row.role==='operator').length,1);assert.equal(reopened.running.size,0);
 const settled=fs.readFileSync(f.file);assert.deepEqual(reopened.resolveQuestion(f.bot.id,original.id,'answered',trusted),{ok:true});assert.deepEqual(fs.readFileSync(f.file),settled);
 assert.ok(reopened.resolveQuestion(f.bot.id,original.id,'reopened',trusted).error);assert.deepEqual(fs.readFileSync(f.file),settled);
});

test('incidental adjacent option remains pending until exact explicit management request; resolving another card cannot clear it',t=>{
 const f=fixture(t),original=f.bots.append(f.bot.id,{role:'bot',question:{text:'Independent public approval?',options:['Yes','No']}});
 f.bots.append(f.bot.id,{role:'operator',text:'Yes'});
 assert.ok(pendingChatQuestions(f.bots.messages(f.bot.id)).includes(original.id));
 f.bots.resolveQuestion(f.bot.id,f.original.id,'answered',trusted);
 assert.ok(pendingChatQuestions(new Bots({dir:f.bots.dir}).messages(f.bot.id)).includes(original.id));
 assert.equal(f.bots.messages(f.bot.id).some(row=>row.role==='question-resolution'&&row.questionId===original.id),false);
});
