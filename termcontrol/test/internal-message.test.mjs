import test from 'node:test';
import assert from 'node:assert/strict';
import { internalMessageHtml } from '../app/internal-message.mjs';
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const render=m=>internalMessageHtml(m,{esc,ui:(en)=>en,when:'12:34'});
const from={kind:'agent',id:'termfleet-repair',name:'TermFleet repair'};
test('durable helper result event is drawn as its task card, escaped, and never as a raw chat notice',()=>{
 const message={id:'health-result',role:'event',helperEventId:'371106ef22597d85427795562a5aaaedd4e0877f32f92bf000f7cc3bb9fdb8d7',text:'The Codex terminal agent for "LONG PRIVATE TASK" ended turn exact-turn. Result preview: <unsafe>'};
 const before=JSON.stringify(message),html=render(message);
 // Approved chat design (17 Nov): the stored row of a finished task is one outlined card with the task name as its title.
 // Direction A (R-35695): with nothing found it is one bordered row, its name in bold.
 assert.ok(html);assert.match(html,/^<section class="a-task" data-state="unchecked"/);
 assert.match(html,/<b dir="auto">LONG PRIVATE TASK<\/b>/);assert.match(html,/not checked yet/);
 assert.doesNotMatch(html,/<unsafe>|ended turn|exact-turn/);assert.equal(JSON.stringify(message),before);
 for(const other of [{...message,helperEventId:'not-an-event'},{...message,role:'operator'},{...message,question:{text:'Approve?'}}])assert.equal(render(other),null);
});
test('typed coordination hides full instruction under closed details with attribution',()=>{
 const html=render({id:'internal-1',role:'coordination',from,text:'PRIVATE LONG INSTRUCTION',requestIds:['R-1']});
 assert.match(html,/Internal agent coordination/);assert.match(html,/<details[^>]*data-detail-key="internal-1"/);
 assert.doesNotMatch(html,/<details[^>]*\sopen/);assert.ok(html.indexOf('PRIVATE LONG INSTRUCTION')>html.indexOf('</summary>'));
 assert.match(html,/TermFleet repair/);assert.doesNotMatch(html,/You said/);
});
test('explicit agent task uses full details instead of event truncation',()=>{
 const text='task '.repeat(200),html=render({id:'task-1',role:'event',agentTask:true,from,text});
 assert.match(html,/Internal agent task/);assert.ok(html.includes(text));
});
test('messages, genuine questions, terminal asks and spoofed prefixes keep ordinary renderer',()=>{
 for(const m of [{role:'operator',text:'[Message from the agent TermFleet repair] hello'}, {role:'bot',text:'Question?',question:{text:'Approve?',options:['Yes','No']}}, {role:'terminal-ask',text:'Approve?'}, {role:'event',text:'ordinary'}, {role:'coordination',from:{kind:'agent',id:'foreign',name:'TermFleet repair'},text:'foreign'}, {role:'coordination',from,text:'question',question:{text:'Approve?'}}])assert.equal(render(m),null);
});
test('historical generic stop explains only known outcome and retains raw diagnostic',()=>{
 const raw='Coordination stopped before execution: this conversation is not ready.';
 const html=render({id:'old-error',role:'error',text:raw});
 assert.match(html,/Internal check did not start/);assert.ok(html.includes(raw));assert.doesNotMatch(html,/waiting for your answer/i);
 assert.equal(render({role:'error',text:'Real failure needs attention'}),null);
});
test('typed stop identifies true pending question without hiding or answering it',()=>{
 const message={id:'error-1',role:'error',text:'technical diagnostic',coordinationFailure:{guardCodes:['pending-question'],pendingQuestionIds:['real-question']}};
 const before=JSON.stringify(message),html=render(message);assert.match(html,/waiting for your answer/i);assert.match(html,/real-question/);assert.equal(JSON.stringify(message),before);
});
test('all internal details and identities escape injected markup',()=>{
 const html=render({id:'"><img src=x onerror=alert(1)>',role:'coordination',from,text:'<script>alert(1)</script>'});
 assert.doesNotMatch(html,/<script|<img/);assert.match(html,/&lt;script&gt;/);
});
test('historical stop gets current reason and a local jump only for an attached pending question',()=>{
 const message={id:'legacy',role:'error',text:'Coordination stopped before execution: this conversation is not ready.'};
 const options={esc,ui:en=>en,currentFailure:{guardCodes:['pending-question'],pendingQuestionIds:['real-question']},questionIds:new Set(['real-question'])};
 const html=internalMessageHtml(message,options);
 assert.match(html,/waiting for your answer/);assert.match(html,/data-internal-question-jump="real-question"/);
 assert.ok(html.indexOf('Open existing question')<html.indexOf('<details'));
});
test('missing displayed question explains the limit without a dead jump or implied resolution',()=>{
 const html=internalMessageHtml({role:'error',text:'Coordination stopped before execution: this conversation is not ready.'},{esc,ui:en=>en,currentFailure:{guardCodes:['pending-question'],pendingQuestionIds:['not-in-view']},questionIds:new Set()});
 assert.match(html,/not present in the displayed chat/);assert.doesNotMatch(html,/data-internal-question-jump/);
});
test('exact historical held-report diagnostics fold as internal review, never as successful delivery',()=>{
 const text='Coordination returned an unchecked delivery report; it is held for verification.';
 const message={id:'old-held',role:'error',text},before=JSON.stringify(message),html=render(message);
 assert.ok(html);assert.match(html,/Repair report awaiting review/);assert.ok(html.indexOf(text)>html.indexOf('</summary>'));
 assert.doesNotMatch(html,/<details[^>]*\sopen|Internal check did not start|ready to try|verified success/i);
 assert.equal(JSON.stringify(message),before);
 for(const row of [{...message,role:'bot'},{...message,text:text+' extra'},{...message,question:{text:'Approve?'}},{...message,checklist:{items:[]}}])assert.equal(render(row),null);
});
const reportIdentity={version:1,kind:'held',reportId:'c9cda812-6878-4f57-9c93-2a53c14e05e2',digest:'a'.repeat(64),textSha256:'b'.repeat(64),botId:'9d0ef6204d46',generationId:'c683e98a-64ed-4b63-90ce-4d3209e096a7',provider:'codex',ownerMessageId:'225da76f6cef',coordinationTurnId:'edcf48c0-9541-497a-8359-97d9aa1915e6',requestIds:['R20646'],since:1793366871911,finishedAt:1793367071749,stopId:null,requestBindings:[{id:'R20646',source:'bot:9d0ef6204d46',msgId:'225da76f6cef'}]};
test('typed held exact draft is visible escaped quoted evidence with closed review details',()=>{
 const message={id:'held-row',role:'event',from,text:'[question] <img src=x onerror=alert(1)> The fix is ready',coordinationReport:reportIdentity};
 const before=JSON.stringify(message),html=render(message);assert.ok(html);assert.match(html,/>Agent report</);assert.match(html,/<blockquote[^>]*>/);assert.match(html,/&lt;img/);assert.ok(html.indexOf('[question]')<html.indexOf('<details'));assert.doesNotMatch(html,/<img|<button|<details[^>]*\sopen/);assert.equal(JSON.stringify(message),before);
});
test('reviewed observation uses fixed host attribution and never converts the quoted draft to success or question controls',()=>{
 const message={id:'review-row',role:'event',from,text:'[question] Approve? ready <script>bad</script>',coordinationReportReview:{version:1,kind:'observation',reportId:reportIdentity.reportId,digest:reportIdentity.digest,sourceMessageId:'held-row',reviewedAt:1793367071750}};
 const before=JSON.stringify(message),html=render(message);assert.ok(html);assert.match(html,/Reviewed evidence report/);assert.match(html,/live personal flow not verified/);assert.match(html,/Externally reviewed quoted evidence/);assert.match(html,/TermFleet repair/);assert.match(html,/<blockquote/);assert.ok(html.indexOf('[question]')<html.indexOf('<details'),'reviewed exact draft must be visible, not hidden in details');assert.ok(html.indexOf('live personal flow not verified')<html.indexOf('[question]'));assert.ok(html.indexOf(message.coordinationReportReview.digest)>html.indexOf('</summary>'));assert.doesNotMatch(html,/<script|<button|<details[^>]*\sopen/);assert.equal(JSON.stringify(message),before);
});
test('unknown report schema, attribution, identifiers and digest cannot receive a reviewed report label',()=>{
 const base={id:'typed',role:'event',from,text:'draft',coordinationReport:reportIdentity};
 for(const message of [{...base,role:'bot'},{...base,from:{...from,id:'foreign'}},{...base,question:{text:'Approve?'}},{...base,checklist:{items:[]}},{...base,coordinationReport:{...reportIdentity,version:2}},{...base,coordinationReport:{...reportIdentity,reportId:'invalid'}},{...base,coordinationReport:{...reportIdentity,digest:'<bad>'}},{...base,coordinationReport:{...reportIdentity,textSha256:'bad'}},{...base,coordinationReport:{...reportIdentity,provider:'claude'}},{...base,coordinationReport:{...reportIdentity,generationId:''}},{...base,coordinationReport:{...reportIdentity,kind:'observation'}}])assert.equal(render(message),null);
 const review={role:'event',from,text:'draft',coordinationReportReview:{version:1,kind:'observation',reportId:reportIdentity.reportId,digest:reportIdentity.digest,sourceMessageId:'held-row',reviewedAt:1793367071750}};
 for(const row of [{...review,role:'bot'},{...review,coordinationReportReview:{...review.coordinationReportReview,kind:'delivery'}},{...review,coordinationReportReview:{...review.coordinationReportReview,sourceMessageId:''}},{...review,coordinationReportReview:{...review.coordinationReportReview,digest:'bad'}}])assert.equal(render(row),null);
});

test('host existing non-UUID generation remains a known identity, not UI-invented authority',()=>{assert.match(render({id:'fixture',role:'event',from,text:'draft',coordinationReport:{...reportIdentity,generationId:'fixture-generation'}}),/>Agent report</);});
