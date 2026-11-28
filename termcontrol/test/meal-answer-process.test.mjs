import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

test('private process persists reopened meal choice once while real visual choices remain protected', t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tf-meal-answer-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const script=path.join(root,'check.mjs');
  fs.writeFileSync(script,`
import assert from 'node:assert/strict';
import path from 'node:path';
import {Bots} from ${JSON.stringify(new URL('../bridge/bots.mjs',import.meta.url).href)};
import {validateInteractiveAnswer,projectInteractiveQuestions} from ${JSON.stringify(new URL('../bridge/interactive-questions.mjs',import.meta.url).href)};
const root=process.argv[2], calls=[];
const options={dir:path.join(root,'bots'),checks:{home:root,socket:path.join(root,'absent.sock')},fill:()=>null,notify:()=>{},run:async()=>{calls.push(1);return{text:'Preference recorded.'};}};
const open=()=>{const bots=new Bots(options);bots.ownerWordsBase=path.join(root,'owner');bots.requirementsDir=path.join(root,'requirements');bots.preflight=()=>({ok:true});bots.available=()=>true;return bots;};
const bots=open(),{bot}=bots.create({name:'Meal preference fixture',provider:'codex',fallback:'none',cwd:root});
const question={text:'Question 3: Which meals should the weekly plan cover?',options:['Breakfast, lunch, dinner, and snacks','Breakfast, lunch, and dinner','Lunch and dinner','Let me choose meals each time'],recommended:0};
const q=bots.append(bot.id,{role:'bot',text:'',question});
assert.equal(bots.resolveQuestion(bot.id,q.id,'dismissed').ok,true);
assert.equal(validateInteractiveAnswer(bots.messages(bot.id),q.id,question.options[0]).code,'question-closed');
assert.equal(bots.resolveQuestion(bot.id,q.id,'reopened').ok,true);
const input={owner:true,answerTo:q.id,questionAnswer:{kind:'choice',optionId:q.id+':0'},sendId:'exact-meal-once'};
const receipt=bots.send(bot.id,question.options[0],input);assert.equal(receipt.ok,true,JSON.stringify(receipt));
for(let n=0;n<200&&bots.running.has(bot.id);n++)await new Promise(r=>setTimeout(r,5));
assert.equal(bots.running.has(bot.id),false);assert.equal(calls.length,1);
const restarted=open(),chat=restarted.messages(bot.id),card=projectInteractiveQuestions(chat).find(x=>x.id===q.id);
assert.equal(card.status,'answered');assert.equal(card.answer.id,receipt.message.id);assert.equal(card.answer.text,question.options[0]);
assert.equal(chat.filter(x=>x.answerTo===q.id).length,1);
assert.equal(restarted.send(bot.id,question.options[0],input).repeated,true);
assert.equal(restarted.send(bot.id,question.options[0],{...input,sendId:'another-id'}).code,'question-closed');
for(const text of ['Which cover do you prefer?','Which design should I keep?']){
const visual={id:'visual',role:'bot',question:{text,options:['First','Second']}};
assert.equal(validateInteractiveAnswer([visual],'visual','First').code,'preview-required');
}
assert.equal(calls.length,1);console.log(JSON.stringify({answered:true,exactAnswer:true,invocations:calls.length,restart:true,duplicateRefused:true,visualProtection:true}));
`);
  const result=spawnSync(process.execPath,[script,root],{encoding:'utf8',timeout:15000});
  assert.equal(result.status,0,result.stderr||result.stdout);
  assert.deepEqual(JSON.parse(result.stdout),{answered:true,exactAnswer:true,invocations:1,restart:true,duplicateRefused:true,visualProtection:true});
});
