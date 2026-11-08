import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {publishSessionEvent,readSessionSourceRecord,sessionEventHeadName} from '../../scripts/lib/session-event-journal.mjs';
import {buildCodexSidecar} from '../../scripts/termfleet-codex-status-hook.mjs';
import {hydrateSessionSnapshot,viewFromSessionSnapshot} from '../../shared/sessionSnapshot.mjs';

function fixture(t) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'async-question-journal-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let at=1000;
 return {dir,send:(hook_event_name,extra={},scope={})=>publishSessionEvent({dir,paneId:'pane-a',provider:'codex',runId:'run-a',at:++at,
  payload:{hook_event_name,session_id:'session-a',...extra},sidecar:{sessionId:'session-a',turn:'working'},...scope})};
}
const ask={tool_name:'request_user_input_async',tool_use_id:'ask-a'};

test('async hook produces a waiting sidecar for its journal event',()=>{
 const sidecar=buildCodexSidecar({hook_event_name:'PreToolUse',session_id:'session-a',...ask},null,1000);
 assert.equal(sidecar?.turn,'waiting');
 assert.equal(sidecar?.turnReason,'operator_question');
});

test('async question survives queued output, tools, completion, reconnect and large journal rehydration',async t=>{
 const f=fixture(t);
 let head=await f.send('PreToolUse',ask);
 assert.equal(head.state.question?.answerMode,'user-message');
 const identity=head.identity;
 for(const [event,extra] of [['PostToolUse',{...ask,tool_response:{queued:true}}],['PreToolUse',{tool_name:'exec_command',tool_use_id:'other'}],['Stop',{}],['SessionStart',{}]]) {
  head=await f.send(event,extra);
  assert.equal(head.state.question?.id,'call:ask-a',event);
 }
 await f.send('PostToolUse',{tool_name:'exec_command',tool_use_id:'other',tool_response:{text:'x'.repeat(1100000)}});
 fs.unlinkSync(path.join(f.dir,sessionEventHeadName('pane-a')));
 head=await f.send('PreToolUse',{tool_name:'exec_command',tool_use_id:'later'});
 assert.deepEqual(head.identity,identity);
 assert.equal(head.state.question?.answerMode,'user-message');
 assert.equal(hydrateSessionSnapshot(JSON.parse(JSON.stringify(head)),{now:100,wallNow:1000000})?.question?.answerMode,'user-message');
 assert.equal(viewFromSessionSnapshot(head,{now:100,wallNow:1000000})?.lifecycle,'waiting');
 head=await f.send('UserPromptSubmit',{prompt:'An answer'});
 assert.equal(head.state.question,null);
 assert.equal(head.state.lifecycle,'working');
});

test('late other-session answers cannot clear current question; panes remain independent',async t=>{
 const f=fixture(t);
 await f.send('PreToolUse',ask);
 await f.send('PostToolUse',{...ask,session_id:'other-session'},{sidecar:{sessionId:'other-session',turn:'working'},runId:'other-run'});
 await f.send('UserPromptSubmit',{prompt:'Another pane'},{paneId:'pane-b'});
 const head=JSON.parse(fs.readFileSync(path.join(f.dir,sessionEventHeadName('pane-a'))));
 assert.equal(head.identity.sessionId,'session-a');
 assert.equal(head.state.question?.id,'call:ask-a');
});

test('unknown reports and unrelated approval cannot displace an unanswered async question',async t=>{
 const f=fixture(t);
 await f.send('PreToolUse',ask);
 let head=await f.send('Notification',{notification_type:'unrecognized'},{sidecar:{sessionId:'session-a',turn:'unknown'}});
 assert.equal(head.state.question?.id,'call:ask-a');
 head=await f.send('PermissionRequest',{tool_name:'exec_command',tool_use_id:'other-approval'},
  {sidecar:{sessionId:'session-a',turn:'waiting',turnReason:'permission_request'}});
 assert.equal(head.state.question?.id,'call:ask-a');
 assert.equal(head.state.question?.answerMode,'user-message');
});

test('recognized Codex hook-injected prompts retain source without answering the question',async t=>{
 const f=fixture(t);
 await f.send('PreToolUse',ask);
 for(const field of ['prompt','user_prompt','userPrompt','text','message']) {
  const head=await f.send('UserPromptSubmit',{[field]:' \n<hook_prompt>Machine reminder</hook_prompt>'});
  assert.equal(head.event.startsNewTurn,false,field);
  assert.equal(head.state.question?.id,'call:ask-a',field);
  const receipt=readSessionSourceRecord({dir:f.dir,paneId:'pane-a',provider:'codex',reference:head.sourceRecord});
  assert.equal(receipt.ok,true);
  assert.equal(JSON.parse(Buffer.from(receipt.data.base64,'base64').toString('utf8'))[field],' \n<hook_prompt>Machine reminder</hook_prompt>');
 }
 await f.send('UserPromptSubmit',{session_id:'other-session',prompt:'<hook_prompt>Late injection</hook_prompt>'},
  {sidecar:{sessionId:'other-session',turn:'working'},runId:'other-run'});
 assert.equal(JSON.parse(fs.readFileSync(path.join(f.dir,sessionEventHeadName('pane-a')))).identity.sessionId,'session-a');
 const answered=await f.send('UserPromptSubmit',{prompt:'My answer'});
 assert.equal(answered.state.question,null);
});

test('failed async creation cancels only matching async wait; sync and approval semantics remain',async t=>{
 const f=fixture(t);
 await f.send('PreToolUse',ask);
 let head=await f.send('PostToolUse',{...ask,tool_use_id:'other',tool_response:{is_error:true}});
 assert.equal(head.state.question?.id,'call:ask-a');
 head=await f.send('PostToolUse',{...ask,tool_response:{is_error:true}});
 assert.equal(head.state.question,null);
 await f.send('PreToolUse',ask);
 head=await f.send('PostToolUseFailure',ask);
 assert.equal(head.state.question,null);
 await f.send('PreToolUse',ask);
 head=await f.send('QuestionResolved',ask);
 assert.equal(head.state.question,null);
 await f.send('PreToolUse',{tool_name:'request_user_input',tool_use_id:'sync'});
 head=await f.send('PostToolUse',{tool_name:'request_user_input',tool_use_id:'sync',tool_response:{is_error:true}});
 assert.equal(head.state.question?.id,'call:sync');
 head=await f.send('PostToolUse',{tool_name:'request_user_input',tool_use_id:'sync',tool_response:{answer:'yes'}});
 assert.equal(head.state.question,null);
 await f.send('PermissionRequest',{tool_name:'exec_command',tool_use_id:'approval'},{sidecar:{sessionId:'session-a',turn:'waiting',turnReason:'permission_request'}});
 head=await f.send('PostToolUse',{tool_name:'exec_command',tool_use_id:'approval',tool_response:{is_error:true}});
 assert.equal(head.state.question?.reason,'approval');
 head=await f.send('PostToolUse',{tool_name:'exec_command',tool_use_id:'approval',tool_response:{ok:true}});
 assert.equal(head.state.question,null);
});
