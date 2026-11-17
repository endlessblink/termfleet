import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { collectWaiting, createWaitingNotifier } from '../bridge/waiting.mjs';
import { botAttention } from '../app/bot-attention.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-question-notification-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const settings = { dir: path.join(root, 'bots'), run: async () => { throw Error('No provider work allowed'); } };
  const bots = new Bots(settings), id = 'aaaaaaaaaaaa';
  bots.write({ id, name: 'Question fixture', cwd: root, provider: 'codex', createdAt: 1 }, { create: true });
  bots.append(id, { id: 'progress', role: 'activity', progress: true, text: 'Question 1: Which task should continue?\n- Save current task (recommended)\n- Wait for review' });
  bots.append(id, { id: 'original-final', role: 'bot', text: 'Waiting for your answer to Question 1.' });
  return { root, bots, id, settings };
}

test('recovered question has one identity in summary, sidebar and global waiting after reload', t => {
  const { bots, id, settings } = fixture(t);
  const before = fs.readFileSync(path.join(settings.dir, id, 'chat.jsonl'), 'utf8');
  for (const store of [bots, new Bots(settings)]) {
    const summary = store.summary(id);
    assert.deepEqual(summary.pendingQuestions, [{ id: 'original-final', kind: 'bot', text: 'Question 1: Which task should continue?' }]);
    assert.equal(summary.state, 'needs-you');
    assert.deepEqual(botAttention(summary).target, { id: 'original-final', kind: 'bot' });
    const waiting = collectWaiting({ bots: [summary] });
    assert.equal(waiting.length, 1);
    assert.equal(waiting[0].questionId, 'original-final');
    assert.equal(waiting[0].what, 'Question 1: Which task should continue?');
    assert.equal(waiting[0].go, '#bot:' + id);
    assert.equal(botAttention(summary, { questions: [] }), null, 'authoritative empty chat must beat stale summary');
  }
  assert.equal(fs.readFileSync(path.join(settings.dir, id, 'chat.jsonl'), 'utf8'), before);
});

test('answered and dismissed questions leave every notification projection, preserving unrelated blocks', t => {
  for (const resolution of ['answered', 'dismissed']) {
    const { bots, id, settings } = fixture(t);
    if (resolution === 'answered') bots.append(id, { id: 'original-answer', role: 'operator', text: 'Wait for review', answerTo: 'original-final' });
    else bots.resolveQuestion(id, 'original-final', 'dismissed');
    const reload = new Bots(settings), summary = reload.summary(id);
    assert.deepEqual(summary.pendingQuestions, []);
    assert.deepEqual(collectWaiting({ bots: [summary] }), []);
    assert.equal(botAttention(summary), null);
    assert.equal(collectWaiting({ bots: [{ ...summary, blocked: { ask: 'Choose the export destination' } }] }).length, 1);
  }
});

test('same stable question notifies once across refresh/reload; a new ID remains actionable', async t => {
  const { root, bots, id, settings } = fixture(t), pushed = [];
  const notify = createWaitingNotifier({ file: path.join(root, 'seen.json'), push: async n => pushed.push(n), desktop: async () => {} });
  await notify([]);
  const summary = bots.summary(id), repeated = { ...summary, pendingQuestions: [...summary.pendingQuestions, ...summary.pendingQuestions] };
  const items = collectWaiting({ bots: [repeated] });
  assert.equal(items.length, 1);
  await notify(items);
  await notify(collectWaiting({ bots: [new Bots(settings).summary(id)] }));
  assert.equal(pushed.length, 1);
  assert.match(pushed[0].body, /Which task should continue/);
  bots.resolveQuestion(id, 'original-final', 'dismissed');
  await notify(collectWaiting({ bots: [bots.summary(id)] }));
  bots.append(id, { id: 'new-question', role: 'bot', text: '', question: { text: 'Which output folder should receive the export?', options: ['Current folder', 'New folder'] } });
  await notify(collectWaiting({ bots: [bots.summary(id)] }));
  assert.equal(pushed.length, 2);
});
