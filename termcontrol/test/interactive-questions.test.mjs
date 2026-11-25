import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Bots } from '../bridge/bots.mjs';
import { projectInteractiveQuestions as project, validateInteractiveAnswer as validate } from '../bridge/interactive-questions.mjs';

const q = (id = 'q1', text = 'Ship today?') => ({ id, role: 'bot', question: { text, options: ['Yes', 'No'], recommended: 0 } });
const reload = value => JSON.parse(JSON.stringify(value));

test('card and notification share stable original and option identities across reload', () => {
  const messages = [q()], card = project(messages)[0];
  assert.equal(card.id, 'q1');
  assert.equal(card.status, 'pending');
  assert.equal(card.allowFreeText, true);
  assert.deepEqual(card.options, [{ id: 'q1:0', label: 'Yes', recommended: true }, { id: 'q1:1', label: 'No', recommended: false }]);
  assert.deepEqual(project(reload(messages)), [card]);
  assert.deepEqual(messages, [q()]);
});

test('typed choices validate identity, while explicit typed text remains literal', () => {
  assert.deepEqual(validate([q()], 'q1', { kind: 'choice', optionId: 'q1:1' }), {
    ok: true, answerTo: 'q1', text: 'No', questionAnswer: { kind: 'choice', optionId: 'q1:1' },
  });
  assert.deepEqual(validate([q()], 'q1', { kind: 'text', text: 'Yes' }), {
    ok: true, answerTo: 'q1', text: 'Yes', questionAnswer: { kind: 'text' },
  });
  assert.equal(validate([q()], 'q1', { kind: 'choice', optionId: 'q2:1' }).code, 'invalid-answer');
});

test('legacy option or own text answers the specified question even with another pending', () => {
  const messages = [q(), q('q2', 'What time tomorrow?')];
  assert.equal(validate(messages, 'q1', 'Yes').questionAnswer.optionId, 'q1:0');
  const answer = validate(messages, 'q1', 'After lunch');
  assert.equal(answer.answerTo, 'q1');
  assert.equal(answer.text, 'After lunch');
  assert.equal(answer.questionAnswer.kind, 'text');
});

test('persisted answer survives reconnect, rejects another send and leaves concurrent/new questions pending', () => {
  const messages = [q(), q('q2', 'What time tomorrow?')];
  const answer = validate(messages, 'q1', { kind: 'choice', optionId: 'q1:0' });
  messages.push({ id: 'a1', role: 'operator', ...answer, sendId: 'first-send' });
  const restored = reload(messages), cards = project(restored);
  assert.equal(cards[0].status, 'answered');
  assert.deepEqual(cards[0].answer, { id: 'a1', text: 'Yes', source: 'answerTo' });
  assert.equal(cards[1].status, 'pending');
  const retry = validate(restored, 'q1', 'No');
  assert.equal(retry.code, 'question-closed');
  assert.deepEqual(retry.question.answer, cards[0].answer);
  assert.equal(validate(restored, 'q2', 'After lunch').ok, true);
  restored.push(q('q3', 'Need a reminder?'));
  assert.equal(project(restored).at(-1).status, 'pending');
});

test('dismissal remains distinct from answer; closed states reject sends, a withdrawal by the bot closes nothing', () => {
  for (const resolution of ['dismissed', 'answered']) {
    const messages = [q(), { id: 'r1', role: 'question-resolution', questionId: 'q1', resolution }];
    assert.equal(project(messages)[0].status, resolution);
    assert.equal(validate(reload(messages), 'q1', 'Yes').code, 'question-closed');
  }
  const taken = [q(), { id: 'w1', role: 'bot', text: 'Ignore the question above.' }];
  assert.equal(project(taken)[0].status, 'pending', 'the bot itself closes nothing');
  assert.equal(validate(taken, 'q1', 'Yes').ok, true);
  assert.deepEqual(project([q(), q('q2')]).map(c => c.status), ['pending', 'pending']);
});

test('cancelled/unrelated answers remain pending; adjacent option does not invent an explicit answer', () => {
  const messages = [q(), { id: 'a1', role: 'operator', answerTo: 'q1', text: 'Yes', deleted: { cancelled: true } }, { id: 'u1', role: 'operator', text: 'Thanks' }];
  assert.equal(project(messages)[0].status, 'pending');
  assert.equal(validate(messages, 'q1', 'No').ok, true);
  const legacy = [q(), { id: 'a1', role: 'operator', text: 'No' }];
  assert.equal(project(legacy)[0].status, 'pending');
  assert.equal(project(legacy)[0].answer, undefined);
  assert.equal(validate(legacy, 'q1', 'Yes').ok, true);
});

test('invalid input, unknown question and missing required preview fail without writes', () => {
  const messages = [q()];
  for (const answer of ['', '  ', null, {}, { kind: 'choice', optionId: 'q1:9' }, { kind: 'text', text: 4 }, { kind: 'approval', text: 'Yes' }])
    assert.equal(validate(messages, 'q1', answer).code, 'invalid-answer');
  assert.equal(validate(messages, 'missing', 'Yes').code, 'unknown-question');
  assert.equal(validate([q('design', 'Which design do you prefer?')], 'design', 'Yes').code, 'preview-required');
  assert.deepEqual(messages, [q()]);
});

test('the exact weekly meal preference accepts its existing choice without a preview',()=>{
 const messages=[{id:'meal-3',role:'bot',text:'',question:{text:'Question 3: Which meals should the weekly plan cover?',options:['Breakfast, lunch, dinner, and snacks','Breakfast, lunch, and dinner','Lunch and dinner','Let me choose meals each time'],recommended:0}}];
 const before=JSON.stringify(messages);
 const answer=validate(messages,'meal-3',{kind:'choice',optionId:'meal-3:0'});
 assert.equal(answer.ok,true);
 assert.equal(answer.text,'Breakfast, lunch, dinner, and snacks');
 assert.equal(answer.answerTo,'meal-3');
 assert.equal(JSON.stringify(messages),before);
});

test('cover artwork and other actual visual comparisons still require their previews',()=>{
 for(const text of ['Which cover do you prefer?','Which of these covers do you prefer?','Which book cover should I use?','Which design should I keep?','Which design file should I use?','Which version should I deploy?'])
  assert.equal(validate([q('visual',text)],'visual','Yes').code,'preview-required',text);
 const labelled=q('cover','Which one?');labelled.question.options=['Cover A','Cover B'];
 assert.equal(validate([labelled],'cover','Cover A').code,'preview-required');
 assert.equal(validate([q('insurance','Which insurance cover should I choose?')],'insurance','Yes').ok,true);
});

test('unrelated owner activity and a subsequent bot reply cannot retire an unanswered approval after restart', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-unanswered-approval-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const options = { dir, checks: { home: dir, socket: '/nonexistent-fixture' }, notify: () => {} };
  const bots = new Bots(options);
  const { bot } = bots.create({ name: 'Unanswered approval fixture', cwd: os.tmpdir() });
  bots.append(bot.id, q('approval', 'May I spend money publishing this artifact?'));
  bots.append(bot.id, { id: 'unrelated-owner', role: 'operator', text: 'Please inspect the terminal labels.' });
  bots.append(bot.id, { id: 'unrelated-reply', role: 'bot', text: 'I am checking the terminal labels.' });
  bots.append(bot.id, q('resolved', 'Should the fixture export use English?'));
  bots.append(bot.id, { id: 'exact-answer', role: 'operator', answerTo: 'resolved', text: 'Yes' });
  const restarted = new Bots(options);
  assert.deepEqual(project(restarted.messages(bot.id)).map(card => [card.id, card.status]), [
    ['approval', 'pending'], ['resolved', 'answered'],
  ]);
  assert.deepEqual(restarted.summary(bot.id).pendingQuestions.map(card => card.id), ['approval']);
  assert.equal(validate(restarted.messages(bot.id), 'approval', 'No').ok, true);
});

test('previews and labels remain unchanged and answers never infer approval', () => {
  const messages = [q()];
  Object.assign(messages[0].question, { link: 'https://example.com/compare', optionLinks: ['https://example.com/yes', null] });
  const card = project(messages)[0];
  assert.equal(card.link, messages[0].question.link);
  assert.equal(card.options[0].preview, messages[0].question.optionLinks[0]);
  assert.equal(card.options[0].label, 'Yes');
  assert.equal('approval' in validate(messages, 'q1', 'Yes'), false);
});

test('browser contract has the same typed answer normalization without a store', async () => {
  const { interactiveQuestion, normalizeInteractiveAnswer } = await import('../app/interactive-question-contract.mjs');
  const card = interactiveQuestion(q());
  assert.equal(normalizeInteractiveAnswer(card, 'No').questionAnswer.optionId, 'q1:1');
  assert.equal(normalizeInteractiveAnswer(card, { kind: 'text', text: 'Yes' }).questionAnswer.kind, 'text');
});

test('real send appends one answer and continues once despite distinct send IDs and reload', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-interactive-once-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const folder of ['.codex', '.claude']) fs.mkdirSync(path.join(dir, folder));
  fs.writeFileSync(path.join(dir, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(dir, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(dir, 'daemon.sock'), '');
  const calls = [];
  const options = { dir, checks: { home: dir, socket: path.join(dir, 'daemon.sock') }, notify: () => {},
    run: async input => { calls.push(input); return { text: 'Acknowledged.' }; } };
  const bots = new Bots(options);
  const { bot } = bots.create({ name: 'Question once', cwd: os.tmpdir() });
  const card = bots.append(bot.id, { role: 'bot', text: '', question: q().question });
  const first = bots.send(bot.id, 'Tomorrow morning', { owner: true, answerTo: card.id, sendId: 'answer-first' });
  assert.equal(first.message.answerTo, card.id);
  assert.ok(bots.send(bot.id, 'Different answer', { owner: true, answerTo: card.id, sendId: 'answer-second' }).error);
  for (let i = 0; i < 200 && bots.running.has(bot.id); i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(calls.length, 1, 'exactly one fake continuation, no provider inference');
  const restored = new Bots(options);
  assert.ok(restored.send(bot.id, 'No', { owner: true, answerTo: card.id, sendId: 'answer-third' }).error);
  const answers = restored.messages(bot.id).filter(message => message.answerTo === card.id);
  assert.equal(answers.length, 1);
  assert.equal(answers[0].id, first.message.id);
  assert.equal(answers[0].text, 'Tomorrow morning');
});

test('fresh process reconciles legacy history without migration or rewriting any bytes', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-question-legacy-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bots = new Bots({ dir, checks: { home: dir, socket: path.join(dir, 'absent.sock') }, notify: () => {} });
  const { bot } = bots.create({ name: 'Legacy compatibility', cwd: os.tmpdir() });
  bots.append(bot.id, q('legacy'));
  bots.append(bot.id, { id: 'legacy-answer', role: 'operator', text: 'No' });
  bots.append(bot.id, q('dismissed', 'Can we archive the draft?'));
  bots.append(bot.id, { id: 'dismiss-audit', role: 'question-resolution', questionId: 'dismissed', resolution: 'dismissed' });
  bots.append(bot.id, q('withdrawn', 'Should we postpone launch?'));
  bots.append(bot.id, { role: 'bot', text: 'Ignore the question above.' });
  bots.append(bot.id, q('pending', 'When should reminders arrive?'));
  const file = path.join(bots.folder(bot.id), 'chat.jsonl');
  const original = fs.readFileSync(file);
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { Bots } = await import(process.argv[3]);
    const { projectInteractiveQuestions, validateInteractiveAnswer } = await import(process.argv[4]);
    const bots = new Bots({ dir: process.argv[1], checks: { home: process.argv[1], socket: '/nonexistent-fixture' }, notify: () => {} });
    const messages = bots.messages(process.argv[2]);
    console.log(JSON.stringify({
      cards: projectInteractiveQuestions(messages),
      errors: ['legacy','dismissed','withdrawn','missing'].map(id => validateInteractiveAnswer(messages,id,'Yes').code),
      own: validateInteractiveAnswer(messages,'pending',{kind:'text',text:'בשעה תשע'}),
      choice: validateInteractiveAnswer(messages,'pending',{kind:'choice',optionId:'pending:1'})
    }));
  `, dir, bot.id, new URL('../bridge/bots.mjs', import.meta.url).href, new URL('../bridge/interactive-questions.mjs', import.meta.url).href], { encoding: 'utf8', timeout: 10000 });
  assert.equal(child.status, 0, child.stderr);
  const result = JSON.parse(child.stdout);
  assert.deepEqual(result.cards.map(card => [card.id, card.status]), [
    ['legacy', 'pending'], ['dismissed', 'dismissed'], ['withdrawn', 'pending'], ['pending', 'pending'],
  ]);
  assert.equal(result.cards[0].answer, undefined);
  assert.deepEqual(result.errors, [null, 'question-closed', null, 'unknown-question']);
  assert.equal(result.own.answerTo, 'pending');
  assert.equal(result.own.text, 'בשעה תשע');
  assert.equal(result.choice.questionAnswer.optionId, 'pending:1');
  assert.deepEqual(fs.readFileSync(file), original, 'read projection and validation never rewrite historical JSONL');
});

test('typed choice metadata and saved-send replay survive a fresh process with zero new continuations', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-question-replay-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const folder of ['.codex', '.claude']) fs.mkdirSync(path.join(dir, folder));
  fs.writeFileSync(path.join(dir, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(dir, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(dir, 'daemon.sock'), '');
  const calls = [];
  const bots = new Bots({ dir, checks: { home: dir, socket: path.join(dir, 'daemon.sock') }, notify: () => {},
    run: async input => { calls.push(input); return { text: 'Recorded.' }; } });
  const { bot } = bots.create({ name: 'Typed replay', cwd: os.tmpdir() });
  const card = bots.append(bot.id, q('typed'));
  const first = bots.send(bot.id, '', { owner: true, answerTo: card.id, questionAnswer: { kind: 'choice', optionId: 'typed:1' }, sendId: 'typed-original' });
  assert.equal(first.message.text, 'No');
  assert.deepEqual(first.message.questionAnswer, { kind: 'choice', optionId: 'typed:1' });
  for (let i = 0; i < 200 && bots.running.has(bot.id); i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(calls.length, 1);
  const file = path.join(bots.folder(bot.id), 'chat.jsonl'), original = fs.readFileSync(file);
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    const { Bots } = await import(process.argv[3]);
    let calls = 0;
    const bots = new Bots({ dir: process.argv[1], checks: { home: process.argv[1], socket: '/nonexistent-fixture' }, notify: () => {}, run: async () => { calls++; throw Error('unexpected continuation'); } });
    const id = process.argv[2];
    const replay = bots.send(id,'No',{owner:true,answerTo:'typed',questionAnswer:{kind:'choice',optionId:'typed:1'},sendId:'typed-original'});
    const duplicate = bots.send(id,'Yes',{owner:true,answerTo:'typed',sendId:'typed-different'});
    const unknown = bots.send(id,'Yes',{owner:true,answerTo:'absent',sendId:'typed-unknown'});
    await new Promise(resolve => setTimeout(resolve,10));
    console.log(JSON.stringify({replay,duplicate,unknown,calls,queued:(bots.queues.get(id)||[]).length}));
  `, dir, bot.id, new URL('../bridge/bots.mjs', import.meta.url).href], { encoding: 'utf8', timeout: 10000 });
  assert.equal(child.status, 0, child.stderr);
  const result = JSON.parse(child.stdout);
  assert.equal(result.replay.repeated, true);
  assert.equal(result.replay.message.id, first.message.id);
  assert.deepEqual(result.replay.message.questionAnswer, first.message.questionAnswer);
  assert.equal(result.duplicate.code, 'question-closed');
  assert.equal(result.duplicate.question.answer.id, first.message.id);
  assert.equal(result.unknown.code, 'unknown-question');
  assert.equal(result.calls, 0);
  assert.equal(result.queued, 0);
  assert.deepEqual(fs.readFileSync(file), original, 'all fresh-process retries preserve the original log exactly');
});

test('same original pending card validates after incidental legacy option and rejects ambiguous identity',()=>{
 const original=q('d6e077a83ec9','Should paper-bot create a GPT Image 2 picture, with no text or logos, for every approved story that arrives without one? They\'d be posted publicly.');
 original.question.options=['Yes, add pictures','No, keep text only'];
 const rows=[original,{id:'incidental',role:'operator',text:'Yes, add pictures'}];
 assert.equal(project(rows)[0].status,'pending');
 assert.equal(project(rows)[0].answer,undefined);
 const result=validate(rows,original.id,{kind:'choice',optionId:original.id+':0'});
 assert.equal(result.ok,true);assert.equal(result.answerTo,original.id);assert.equal(result.text,'Yes, add pictures');
 const duplicate=validate([...rows,{...original}],original.id,{kind:'choice',optionId:original.id+':0'});
 assert.notEqual(duplicate.ok,true,'ambiguous originals cannot authorize an answer');
});
