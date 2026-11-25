import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Bots} from '../bridge/bots.mjs';
import {takeSteer} from '../bridge/side-reply.mjs';
import {questionStateContext} from '../bridge/question-context.mjs';

for(const [name,reply]of[
 ['adjacent option',{role:'operator',text:'All meals'}],
 ['unrelated message',{role:'operator',text:'Continue elsewhere'}],
 ['routed answer',{role:'operator',answerTo:'q',text:'All meals',from:'another bot'}],
 ['reply context',{role:'operator',answerTo:'q',text:'All meals',replyTo:'other'}],
 ['go ahead context',{role:'operator',answerTo:'q',text:'All meals',goAheadTo:'other'}],
 ['list context',{role:'operator',answerTo:'q',text:'All meals',listTo:'other'}],
 ['cancelled answer',{role:'operator',answerTo:'q',text:'All meals',deleted:{cancelled:true}}],
])test(`working context does not infer an answer from ${name}`,()=>{
 const context=questionStateContext([{id:'q',role:'bot',question:{text:'Which meals?',options:['All meals','Dinner only']}},{id:'reply',...reply}]);
 assert.match(context.text,/"id":"q","state":"pending","answerKnown":false/);
});
test('working context accepts exact direct answer and never takes an unaudited mark for known words, nor ambiguous IDs',()=>{
 const q={id:'q',role:'bot',question:{text:'Which meals?',options:['All meals','Dinner only']}};
 assert.match(questionStateContext([q,{id:'answer',role:'operator',answerTo:'q',text:'All meals'}]).text,/"state":"answered","answerKnown":true/);
 assert.match(questionStateContext([q,{id:'answer',role:'operator',answerTo:'q',text:'All meals'},{id:'late-dismiss',role:'question-resolution',questionId:'q',resolution:'dismissed'}]).text,/"state":"answered","answerKnown":true/);
 assert.match(questionStateContext([q,{id:'resolution',role:'question-resolution',questionId:'q',resolution:'answered'}]).text,/"state":"answered","answerKnown":false/);
 assert.match(questionStateContext([q,{...q},{id:'answer',role:'operator',answerTo:'q',text:'All meals'}]).text,/"state":"pending","answerKnown":false/);
});

function fixture(t,{side}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-dismiss-context-')),calls=[];
 const bots=new Bots({dir:root,fill:()=>null,run:async(_bot,text)=>{calls.push(text);return{text:'Next safe interview step.'};},side});
 const {bot}=bots.create({name:'Interview fixture',provider:'codex',fallback:'none',cwd:root});
 const meal=bots.append(bot.id,{role:'bot',text:'Question 3',question:{text:'Which meals should the weekly plan cover?',options:['All meals','Dinner only']}});
 const approval=bots.append(bot.id,{role:'bot',question:{text:'Allow publishing the plan?',options:['Allow','Do not allow']}});
 bots.available=()=>true;
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 return{root,bots,bot,meal,approval,calls};
}

test('persisted dismiss then continue reaches resumed main turn as unanswered dismissal, retaining genuine pending approval',async t=>{
 const f=fixture(t);
 const b=f.bots.read(f.bot.id);b.sessions.codex='private-resumed-session';f.bots.write(b);
 f.bots.resolveQuestion(f.bot.id,f.meal.id,'dismissed');
 const before=fs.readFileSync(path.join(f.root,f.bot.id,'chat.jsonl'));
 await f.bots.turn(f.bot.id,'בוא נמשיך');
 assert.match(f.calls[0],new RegExp(f.meal.id));
 assert.match(f.calls[0],/"state":"dismissed"/);
 assert.match(f.calls[0],/"answerKnown":false/);
 assert.match(f.calls[0],new RegExp(`"id":"${f.approval.id}","state":"pending"`));
 assert.match(f.calls[0],/not an answer or approval/);
 assert.match(f.calls[0],/next safe step/);
 assert.deepEqual(fs.readFileSync(path.join(f.root,f.bot.id,'chat.jsonl')),before);
});

test('legacy dismissed screenshot remains an observed disabled unanswered card in the next Hebrew turn',async t=>{
 const f=fixture(t);
 f.bots.append(f.bot.id,{role:'question-resolution',questionId:f.meal.id,resolution:'dismissed'});
 await f.bots.turn(f.bot.id,'בוא נמשיך');
 const context=f.calls[0];
 assert.match(context,new RegExp(`"id":"${f.meal.id}","state":"dismissed","answerKnown":false`));
 assert.match(context,/"observedCardState":"dismissed","provenance":"historical-unattributed","authoritativeAnswer":false/);
 assert.match(context,new RegExp(`"id":"${f.approval.id}","state":"pending"`));
 assert.match(context,/not an answer or approval/);
 f.bots.resolveQuestion(f.bot.id,f.meal.id,'reopened');
 assert.match(questionStateContext(f.bots.messages(f.bot.id)).text,new RegExp(`"id":"${f.meal.id}","state":"pending"`));
});

test('dismissal after main start reaches quick side and main inbox even when side says no forwarding',async t=>{
 let prompt;
 const f=fixture(t,{side:async(_bot,text)=>{prompt=text;return{text:'REPLY: נמשיך לשלב הבא.\nPASS_ON: no'};}});
 f.bots.running.set(f.bot.id,{task:'Continue the interview',steps:[],said:[],startedAt:Date.now()});
 f.bots.resolveQuestion(f.bot.id,f.meal.id,'dismissed');
 const incoming=f.bots.append(f.bot.id,{role:'operator',text:'בוא נמשיך'});
 f.bots.sides.set(f.bot.id,{busy:false,pending:[{msgId:incoming.id,text:incoming.text,brain:incoming.text,at:incoming.at}]});
 await f.bots.sideLoop(f.bot.id);
 assert.match(prompt,new RegExp(f.meal.id));assert.match(prompt,/"state":"dismissed"/);
 assert.match(prompt,new RegExp(f.approval.id));
 const inbox=takeSteer(f.bots.folder(f.bot.id));
 assert.equal(inbox.length,1);assert.match(inbox[0].brain,new RegExp(f.meal.id));
 assert.match(inbox[0].brain,/"answerKnown":false/);
 assert.equal(f.bots.view(f.bot.id).messages.find(x=>x.id===f.approval.id).questionResolution,undefined);
});

test('resolution arriving during side generation suppresses stale contradictory prose and forwards fresh exact state',async t=>{
 let f;
 f=fixture(t,{side:async()=>{f.bots.resolveQuestion(f.bot.id,f.meal.id,'dismissed');return{text:"REPLY: Please answer Question 3 above.\nPASS_ON: no"};}});
 f.bots.running.set(f.bot.id,{task:'Interview',steps:[],said:[],startedAt:Date.now()});
 const incoming=f.bots.append(f.bot.id,{role:'operator',text:'בוא נמשיך'});
 f.bots.sides.set(f.bot.id,{busy:false,pending:[{msgId:incoming.id,text:incoming.text,brain:incoming.text,at:incoming.at}]});
 await f.bots.sideLoop(f.bot.id);
 assert.equal(f.bots.messages(f.bot.id).some(x=>x.side&&x.text?.includes('Please answer Question 3')),false);
 assert.match(takeSteer(f.bots.folder(f.bot.id))[0].brain,/"state":"dismissed"/);
});

test('question revision binds exact authorized answer receipt and choices without promoting unrelated text',()=>{
 const q={id:'q',role:'bot',question:{text:'Which meals?',options:['All meals','Dinner only'],link:'https://example.test/plan'}};
 const answer={id:'answer-a',role:'operator',answerTo:'q',text:'All meals'};
 const before=questionStateContext([q,answer]);
 assert.notEqual(before.revision,questionStateContext([q,{...answer,text:'Dinner only'}]).revision);
 assert.notEqual(before.revision,questionStateContext([q,{...answer,id:'answer-b'}]).revision);
 assert.notEqual(before.revision,questionStateContext([{...q,question:{...q.question,options:['All meals','Lunch only']}},answer]).revision);
 assert.notEqual(before.revision,questionStateContext([{...q,question:{...q.question,link:'https://example.test/new-plan'}},answer]).revision);
 assert.equal(before.revision,questionStateContext([q,answer,{id:'foreign',role:'operator',from:'other',answerTo:'q',text:'Dinner only'}]).revision);
 assert.doesNotMatch(before.text,/answer-a|"answerSha256"|"questionSha256"/);
});

test('same visible dismissal binds its exact audited source receipt without granting an answer',()=>{
 const q={id:'q',role:'bot',question:{text:'Which meals?',options:['All meals','Dinner only']}};
 const receipt={id:'dismiss-a',role:'question-resolution',questionId:'q',resolution:'dismissed',audit:{version:1,actor:'unknown',operation:'dismissed',channel:'authenticated-control',requestId:'11111111-1111-4111-8111-111111111111'}};
 const before=questionStateContext([q,receipt]);
 assert.notEqual(before.revision,questionStateContext([q,{...receipt,id:'dismiss-b'}]).revision);
 assert.notEqual(before.revision,questionStateContext([q,{...receipt,audit:{...receipt.audit,requestId:'22222222-2222-4222-8222-222222222222'}}]).revision);
 assert.match(before.text,/"authoritativeAnswer":false/);
});

test('answer A to B during side generation suppresses stale answered prose despite unchanged card state',async t=>{
 let f;
 f=fixture(t,{side:async()=>{f.bots.append(f.bot.id,{role:'operator',answerTo:f.meal.id,text:'Dinner only'});return{text:'REPLY: We will cover all meals.\nPASS_ON: no'};}});
 f.bots.append(f.bot.id,{role:'operator',answerTo:f.meal.id,text:'All meals'});
 f.bots.running.set(f.bot.id,{task:'Interview',steps:[],said:[],startedAt:Date.now()});
 const incoming=f.bots.append(f.bot.id,{role:'operator',text:'Continue'});
 f.bots.sides.set(f.bot.id,{busy:false,pending:[{msgId:incoming.id,text:incoming.text,brain:incoming.text,at:incoming.at}]});
 await f.bots.sideLoop(f.bot.id);
 assert.equal(f.bots.messages(f.bot.id).some(x=>x.side&&x.text?.includes('cover all meals')),false);
 assert.equal(takeSteer(f.bots.folder(f.bot.id)).length,1);
});
