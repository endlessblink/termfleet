import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

test('dismissal remains distinct from answer and withdrawal; all closed states reject sends', () => {
  for (const resolution of ['dismissed', 'answered']) {
    const messages = [q(), { id: 'r1', role: 'question-resolution', questionId: 'q1', resolution }];
    assert.equal(project(messages)[0].status, resolution);
    assert.equal(validate(reload(messages), 'q1', 'Yes').code, 'question-closed');
  }
  const withdrawn = [q(), { id: 'w1', role: 'bot', text: 'Ignore the question above.' }];
  assert.equal(project(withdrawn)[0].status, 'withdrawn');
  assert.equal(validate(withdrawn, 'q1', 'Yes').code, 'question-closed');
  assert.deepEqual(project([q(), q('q2')]).map(c => c.status), ['withdrawn', 'pending']);
});

test('cancelled/unrelated answers remain pending; legacy exact answer stays authoritative', () => {
  const messages = [q(), { id: 'a1', role: 'operator', answerTo: 'q1', text: 'Yes', deleted: { cancelled: true } }, { id: 'u1', role: 'operator', text: 'Thanks' }];
  assert.equal(project(messages)[0].status, 'pending');
  assert.equal(validate(messages, 'q1', 'No').ok, true);
  const legacy = [q(), { id: 'a1', role: 'operator', text: 'No' }];
  assert.equal(project(legacy)[0].answer.id, 'a1');
  assert.equal(validate(legacy, 'q1', 'Yes').code, 'question-closed');
});

test('invalid input, unknown question and missing required preview fail without writes', () => {
  const messages = [q()];
  for (const answer of ['', '  ', null, {}, { kind: 'choice', optionId: 'q1:9' }, { kind: 'text', text: 4 }, { kind: 'approval', text: 'Yes' }])
    assert.equal(validate(messages, 'q1', answer).code, 'invalid-answer');
  assert.equal(validate(messages, 'missing', 'Yes').code, 'unknown-question');
  assert.equal(validate([q('design', 'Which design do you prefer?')], 'design', 'Yes').code, 'preview-required');
  assert.deepEqual(messages, [q()]);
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
  const first = bots.send(bot.id, 'Tomorrow morning', { answerTo: card.id, sendId: 'answer-first' });
  assert.equal(first.message.answerTo, card.id);
  assert.ok(bots.send(bot.id, 'Different answer', { answerTo: card.id, sendId: 'answer-second' }).error);
  for (let i = 0; i < 200 && bots.running.has(bot.id); i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(calls.length, 1, 'exactly one fake continuation, no provider inference');
  const restored = new Bots(options);
  assert.ok(restored.send(bot.id, 'No', { answerTo: card.id, sendId: 'answer-third' }).error);
  const answers = restored.messages(bot.id).filter(message => message.answerTo === card.id);
  assert.equal(answers.length, 1);
  assert.equal(answers[0].id, first.message.id);
  assert.equal(answers[0].text, 'Tomorrow morning');
});
