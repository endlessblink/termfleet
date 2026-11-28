// One question, one state. What the screen draws open is exactly what an answer is accepted for, whoever spoke in between.
// Only Noam closes a question: by a typed message (it is the reply, as in Claude Code), a tap or a dismissal.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { validateInteractiveAnswer } from '../bridge/interactive-questions.mjs';

// The page's own two functions, read from the page: what they call open is what he sees open.
const page = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const source = page.slice(page.indexOf('const botQuestionResolution='), page.indexOf('function botQuestionHtml('));
const drawnOpen = new Function('liveTermAsk', `${source}; return unansweredChatQuestions;`)(() => false);

const q = (id, text = 'Where are the results saved?', options = ['I’ll provide the location', 'I don’t know']) => ({ id, at: 1, role: 'bot', text: '', question: { text, options, recommended: 0 } });
const routine = (id) => ({ id, at: 2, role: 'operator', origin: 'system', text: 'Animation reminder for Noam.', sendId: `auto-${id}` });
const owner = (id, text, extra = {}) => ({ id, at: 3, role: 'operator', origin: 'owner', text, ...extra });

function bot(t, rows = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-qs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const f of ['.codex', '.claude']) fs.mkdirSync(path.join(dir, f));
  fs.writeFileSync(path.join(dir, '.codex/auth.json'), '{}'); fs.writeFileSync(path.join(dir, '.claude/.credentials.json'), '{}'); fs.writeFileSync(path.join(dir, 'daemon.sock'), '');
  const said = [];
  const bots = new Bots({ dir, fill: () => null, checks: { home: dir, socket: path.join(dir, 'daemon.sock') }, notify: () => {}, run: async (...args) => { said.push(JSON.stringify(args)); return { text: 'Noted.' }; } });
  bots.ownerWordsBase = dir; bots.requirementsDir = path.join(dir, 'req');
  const { bot: made } = bots.create({ name: 'One question', cwd: os.tmpdir() });
  fs.writeFileSync(path.join(bots.folder(made.id), 'chat.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
  const idle = async () => { for (let i = 0; i < 400 && bots.running.has(made.id); i++) await new Promise((r) => setTimeout(r, 5)); };
  return { bots, id: made.id, said: () => said.join('\n').replaceAll('\\"', '"'), idle, open: () => drawnOpen(bots.view(made.id).messages).map((x) => x.id) };
}
/** Screen, answer check, summary, waiting list and readiness gate say the same about every question. */
function agree(f) {
  const rows = f.bots.messages(f.id), asked = rows.filter((r) => r.role === 'bot' && r.question).map((r) => r.id);
  const accepted = asked.filter((qid) => validateInteractiveAnswer(rows, qid, { kind: 'text', text: 'x' }).ok);
  const drawn = f.open();
  assert.deepEqual(drawn, accepted, 'drawn open equals answer accepted');
  assert.deepEqual(f.bots.summary(f.id).pendingQuestions.map((x) => x.id), drawn, 'list row');
  assert.deepEqual(f.bots.pendingQuestionsFor(f.id).map((x) => x.id), drawn, 'notification and waiting list');
  assert.deepEqual(f.bots.coordinationReadiness(f.id).pendingQuestionIds.filter((x) => asked.includes(x)), drawn, 'readiness gate');
  return drawn;
}

test('a routine, a system note, an agent or the bot itself never closes a question', (t) => {
  const f = bot(t, [q('q1'), routine('r1'), { id: 'e', at: 2, role: 'event', text: 'helper finished' }, { id: 'b', at: 2, role: 'bot', text: 'Ignore the question above.' },
    { id: 'rt', at: 2, role: 'operator', origin: 'routine', text: 'I don’t know' }, { id: 'ag', at: 2, role: 'operator', origin: 'agent', from: { kind: 'agent', id: 'a', name: 'A' }, text: 'I don’t know' },
    { id: 'sy', at: 2, role: 'operator', origin: 'system', answerTo: 'q1', text: 'I don’t know' }]);
  assert.deepEqual(agree(f), ['q1']);
  assert.equal(validateInteractiveAnswer(f.bots.messages(f.id), 'q1', { kind: 'choice', optionId: 'q1:1' }).ok, true, 'his tap is accepted');
});

test('a message typed by Noam closes the open question for every reader; an approval waits for its own answer', (t) => {
  const f = bot(t, [q('q1'), q('q2', 'May I publish it?', ['Approve', 'Decline']), routine('r1'), owner('m1', 'בדיקה')]);
  assert.deepEqual(agree(f), ['q2']);
  const shown = f.bots.view(f.id).messages.find((m) => m.id === 'q1');
  assert.deepEqual([shown.questionResolution.state, shown.questionResolution.text], ['answered', 'בדיקה']);
  assert.equal(validateInteractiveAnswer(f.bots.messages(f.id), 'q1', 'late').question.answer.id, 'm1', 'a late tap gets the closed card back');
});

test('a question asked after his message stays open; a routed, quoted or cancelled message closes nothing; a quote of the card answers it', (t) => {
  const f = bot(t, [owner('m0', 'hello'), q('q1'), owner('m1', 'x', { from: { kind: 'bot', id: 'b', name: 'B' } }), owner('m2', 'x', { replyTo: { id: 'm0' } }), owner('m3', 'x', { deleted: { cancelled: true } }), owner('m4', 'x', { goAheadTo: 'm0' }), owner('m5', 'x', { listTo: 'm0' })]);
  assert.deepEqual(agree(f), ['q1']);
  const g = bot(t, [q('q1'), owner('m1', 'the folder on the desktop', { replyTo: { id: 'q1' } })]);
  assert.deepEqual(agree(g), []);
});

test('a tap, a dismissal and a reopening are the same for every reader', (t) => {
  const audit = (operation) => ({ version: 1, actor: 'unknown', operation, channel: 'authenticated-control', requestId: '11111111-1111-4111-8111-111111111111' });
  const rows = [q('a'), q('b'), q('c'), owner('m1', 'I don’t know', { answerTo: 'a', questionAnswer: { kind: 'choice', optionId: 'a:1' } }), { id: 'd', at: 4, role: 'question-resolution', questionId: 'b', resolution: 'dismissed', audit: audit('dismissed') }];
  assert.deepEqual(agree(bot(t, rows)), ['c']);
  const f = bot(t, [q('a'), owner('m1', 'what is this?'), { id: 'd', at: 4, role: 'question-resolution', questionId: 'a', resolution: 'dismissed', audit: audit('dismissed') }]);
  assert.deepEqual(agree(f), []); assert.equal(f.bots.view(f.id).messages.find((m) => m.id === 'a').questionResolution.state, 'dismissed', 'his explicit dismissal says more than words typed before it');
  assert.deepEqual(agree(bot(t, [...rows, { id: 'r', at: 5, role: 'question-resolution', questionId: 'b', resolution: 'reopened', audit: audit('reopened') }])), ['b', 'c']);
});

test('what he types reaches the bot as the reply to the open question, and is kept with it', async (t) => {
  const f = bot(t, [q('q1'), routine('r1')]);
  const sent = f.bots.send(f.id, 'look in the old folder', { owner: true, sendId: 'typed-1' });
  await f.idle();
  assert.equal(sent.message.answerTo, 'q1'); assert.equal(sent.message.questionAnswer, undefined, 'his message stays drawn as a message');
  assert.match(f.said(), /\[Noam's answer to your question "Where are the results saved\?"/);
  assert.deepEqual(agree(f), []);
  const before = f.bots.messages(f.id).length;
  assert.equal(f.bots.send(f.id, '', { owner: true, answerTo: 'q1', questionAnswer: { kind: 'choice', optionId: 'q1:1' }, sendId: 'late-tap' }).code, 'question-closed');
  assert.equal(f.bots.messages(f.id).length, before, 'a refused tap writes nothing');
});

test('words typed about something else neither answer nor release an approval; a quote of that card answers it, never as an approval by itself', async (t) => {
  const f = bot(t, [q('q1', 'May I publish it?', ['Approve', 'Decline'])]);
  f.bots.send(f.id, 'check the labels first', { owner: true, sendId: 'typed-2' });
  await f.idle();
  assert.deepEqual(agree(f), ['q1']); assert.doesNotMatch(f.said(), /Noam's answer to your question/);
  f.bots.send(f.id, 'check the labels first', { owner: true, replyTo: 'q1', sendId: 'typed-3' });
  await f.idle();
  assert.deepEqual(agree(f), []);
  assert.match(f.said(), /Noam's answer to your question "May I publish it\?"[^\]]*not an approval/);
});

test('a routine sent through the same door closes nothing and is not an answer', async (t) => {
  const f = bot(t, [q('q1')]);
  const sent = f.bots.send(f.id, 'Animation reminder for Noam.', { sendId: 'auto-1' });
  await f.idle();
  assert.equal(sent.message.answerTo, undefined);
  assert.deepEqual(agree(f), ['q1']);
  assert.doesNotMatch(f.said(), /Noam's answer to your question/);
});

// The shape of the coach's chat: one question and ten days of routines. A copy of a real chat can be given by path, and is
// never stored here: TF_QUESTION_CHAT=<chat rows, one per line>.
test('every question of a chat full of routines: drawn open equals answer accepted', (t) => {
  const given = process.env.TF_QUESTION_CHAT;
  const rows = given ? fs.readFileSync(given, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [q('a'), q('b'), owner('m1', 'the blue one', { answerTo: 'a', questionAnswer: { kind: 'text' } }), ...Array.from({ length: 10 }, (_, i) => [routine(`r${i}`), { id: `n${i}`, at: 2, role: 'bot', text: 'Your existing question remains open.' }]).flat()];
  const f = bot(t, rows), drawn = agree(f);
  if (given) console.log('open:', drawn.length, 'of', f.bots.messages(f.id).filter((r) => r.question).length);
  else assert.deepEqual(drawn, ['b']);
});
