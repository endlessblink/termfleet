import test from 'node:test';
import assert from 'node:assert/strict';
import { recoverProgressQuestion,recoverProgressQuestions,parseQuestion } from '../bridge/bot-questions.mjs';
import { withQuestionStates } from '../bridge/question-state.mjs';
const question='Question 1: When you say “add this today” without giving a time, what should Desk do?\n- Save it under today without a time, then confirm the save (recommended)\n- Ask me for a time before saving\n- Keep it as a proposal until I approve the whole day’s plan';
const final='Waiting for your answer to Question 1.';
const expected=['Save it under today without a time, then confirm the save','Ask me for a time before saving','Keep it as a proposal until I approve the whole day’s plan'];
const progress={id:'dbb95d2f7b0f',at:1793263402915,role:'activity',progress:true,text:question};
const answer={id:'e72ef28bea8b',at:1793263405061,role:'bot',text:final};
test('exact Desk progress recovers three real options and recommendation',()=>{
  const result=parseQuestion(recoverProgressQuestion(final,[question]));assert.ok(result.question);assert.deepEqual(result.question.options,expected);assert.equal(result.question.recommended,0);assert.equal(result.text,final);
});
test('strict inline options recover without inventing labels',()=>{
  const result=parseQuestion(recoverProgressQuestion(final,['Question 1: Which account? - Personal (recommended) - Work - Shared']));assert.deepEqual(result.question.options,['Personal','Work','Shared']);assert.equal(result.question.recommended,0);
});
test('missing, malformed, mismatched and ambiguous questions remain unchanged',()=>{
  for(const earlier of [[],['Which account? - A - B'],['Question 2: Which account? - A - B'],['Question 1: Which account? - A'],['Question 1: Which account - A - B'],['Question 1: Which account? - A - B - C - D - E'],['Question 1: Which account?\n- A\n- B\nAnother question?'],[question,'ignore the question above']])assert.equal(recoverProgressQuestion(final,earlier),final);
  for(const ending of ['Done.','Waiting for your answer to Question 2.','Waiting for your answer to Question 1. Also done.'])assert.equal(recoverProgressQuestion(ending,[question]),ending);
});
test('preserves links using the existing question parser',()=>{
  const result=parseQuestion(recoverProgressQuestion(final,['Question 1: Which look?\nlink: https://example.test/compare\n- Look A | https://example.test/a\n- Look B | https://example.test/b']));assert.equal(result.question.link,'https://example.test/compare');assert.deepEqual(result.question.optionLinks,['https://example.test/a','https://example.test/b']);
});
test('projection attaches to original final identity without changing raw rows',()=>{
  const rows=[{...progress},{...answer}],before=structuredClone(rows),out=recoverProgressQuestions(rows);assert.deepEqual(rows,before);assert.equal(out[0],rows[0]);assert.equal(out[1].id,answer.id);assert.equal(out[1].at,answer.at);assert.deepEqual(out[1].question.options,expected);
});
test('operator, error, withdrawal or another final prevent historical recovery',()=>{
  for(const barrier of [{role:'operator',text:'New task'},{role:'error',text:'Run failed'},{role:'bot',text:'Ignore the question above.'},{role:'bot',text:'Done.'}])assert.equal(recoverProgressQuestions([progress,{id:'barrier',...barrier},answer]).at(-1).question,undefined);
});
test('existing structured cards and resolutions retain their identity and do not duplicate',()=>{
  const q=parseQuestion(recoverProgressQuestion(final,[question])).question,original={id:'old-card',role:'bot',text:'',question:q,questionResolution:{state:'dismissed',id:'resolution-original'}};
  const out=recoverProgressQuestions([original,progress,answer]);assert.equal(out[0],original);assert.equal(out[2],answer);assert.equal(out[2].question,undefined);
  const resolved={...answer,question:q,questionResolution:{state:'answered',id:'answer-original',text:'Work'}};assert.equal(recoverProgressQuestions([progress,resolved])[1],resolved);
});
test('repeated projection is idempotent and current answerTo identity is retained',()=>{
  const operator={id:'answer-original',role:'operator',answerTo:answer.id,text:expected[0]},once=recoverProgressQuestions([progress,answer,operator]),twice=recoverProgressQuestions(once);
  assert.deepEqual(twice,once);assert.equal(twice[2],operator);assert.equal(twice[1].id,operator.answerTo);
});
test('projection cannot bypass preview-link protection for visual choices',()=>{
  const missing={...progress,text:'Question 1: Which design do you prefer?\n- Look A\n- Look B'};
  assert.equal(recoverProgressQuestions([missing,answer])[1],answer);
  const linked={...progress,text:'Question 1: Which design do you prefer?\nlink: https://example.test/compare\n- Look A\n- Look B'};
  assert.equal(recoverProgressQuestions([linked,answer])[1].question.link,'https://example.test/compare');
});
test('projected original final receives answer and dismissal without changing audit identity',()=>{
  const reply={id:'operator-answer',role:'operator',answerTo:answer.id,text:expected[0]};
  let out=withQuestionStates(recoverProgressQuestions([progress,answer,reply]));
  assert.deepEqual(out[1].questionResolution,{state:'answered',source:'answerTo',id:reply.id,text:reply.text});
  const dismissal={id:'owner-dismissal',role:'question-resolution',questionId:answer.id,resolution:'dismissed'};
  out=withQuestionStates(recoverProgressQuestions([progress,answer,dismissal]));
  assert.deepEqual(out[1].questionResolution,{state:'dismissed',source:'owner',id:dismissal.id,text:''});assert.equal(out[2],dismissal);
});
test('a genuine new owner turn is the structured-card duplicate boundary',()=>{
  const q=parseQuestion(recoverProgressQuestion(final,[question])).question;
  const old={id:'old-card',role:'bot',question:q,questionResolution:{state:'dismissed'}};
  const out=recoverProgressQuestions([old,{id:'owner-new',role:'operator',text:'Ask again now.'},progress,answer]);
  assert.equal(out[0],old);assert.deepEqual(out[3].question.options,expected);
});
test('guest replies cannot inherit this bot progress question',()=>{
  const guest={...answer,guest:{id:'other-bot',name:'Other'}};
  const out=recoverProgressQuestions([progress,guest,answer]);assert.equal(out[1],guest);assert.equal(out[2],answer);
});
