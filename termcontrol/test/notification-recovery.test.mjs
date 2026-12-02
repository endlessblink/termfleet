import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chatStore } from '../bridge/chat-store.mjs';
import { Push } from '../bridge/push.mjs';

const worker = fileURLToPath(new URL('./fixtures/notification-recovery-worker.mjs', import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function launch(root, mode, store) {
  return spawnSync(process.execPath, [worker, root, mode, store], {
    env: { ...process.env, TC_CONFIG_DIR: root, TC_NO_TERMINAL_HEALTH: '1' }, encoding: 'utf8', timeout: 10000,
  });
}
for (const store of ['file', 'record']) {
 for (const [mode, exit] of [['before-acceptance', 81], ['after-acceptance', 82]]) {
  test(`crash ${mode} recovers the exact notice (${store})`, { timeout: 25000 }, t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-notice-recovery-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const crashed = launch(root, mode, store);
    assert.equal(crashed.status, exit, crashed.stderr || crashed.error?.message);
    const id = fs.readFileSync(path.join(root, 'bot-id'), 'utf8');
    const originalRows = chatStore(path.join(root, 'bots', id)).text().split('\n').filter(Boolean).map(JSON.parse);
    const originalPlan = originalRows.find(row => row.execution).execution.publication.notice.plan;
    const originalAnswer = originalRows.find(row => row.enginePublication);
    // A newly registered device must not inherit the old publication on restart.
    new Push({ dir: path.join(root, 'push') }).subscribe({ endpoint: 'https://push.invalid/later-device' }, { ownerId: 'private-owner' });
    const recovered = launch(root, 'recover', store);
    assert.equal(recovered.status, 0, recovered.stderr || recovered.error?.message);
    const result = read(path.join(root, 'result.json'));
    const answers = result.rows.filter(row => row.enginePublication);
    assert.equal(answers.length, 1, 'one canonical answer survives the process crash');
    assert.equal(answers[0].text, 'The requested calculation is 42.');
    assert.deepEqual(answers[0], originalAnswer, 'the canonical reply is unchanged across notification recovery');
    assert.equal(result.push.queue.length, 1, 'the saved answer must retain and recover its notification acceptance debt');
    assert.equal(result.push.queue[0].body, answers[0].text);
    const publication = result.rows.find(row => row.execution).execution.publication;
    assert.equal(publication.notice.state, 'queued');
    assert.deepEqual(publication.notice.plan.recipients, result.push.queue[0].recipients);
    assert.deepEqual(publication.notice.plan, originalPlan, 'recovery cannot rebuild the plan from current recipients or content');
    assert.equal(publication.notice.receipt.planDigest, result.push.queue[0].digest);
    assert.equal(publication.tail, 'done');
    const effects = fs.readFileSync(path.join(root, 'effects.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(effects.filter(row => row.kind === 'provider').length, 1, 'never rerun the answer');
    assert.equal(effects.filter(row => row.kind === 'post').length, 1, 'one fake external submission');
  });
 }
 for (const mode of ['bad-receipt', 'partial-adapter']) {
  test(`${mode} retains publication debt and never downgrades (${store})`, t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-notice-recovery-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const first = launch(root, mode, store);
    assert.equal(first.status, 0, first.stderr);
    const retained = read(path.join(root, 'result.json'));
    assert.equal(retained.rows.filter(row => row.enginePublication).length, 1);
    const publication = retained.rows.find(row => row.execution).execution.publication;
    assert.notEqual(publication.notice?.state, 'queued');
    assert.equal(publication.tail, 'pending');
    assert.equal(fs.readFileSync(path.join(root, 'effects.jsonl'), 'utf8').includes('"post"'), false);
    const second = launch(root, 'recover', store);
    assert.equal(second.status, 0, second.stderr);
    const result = read(path.join(root, 'result.json'));
    assert.equal(result.push.queue.length, 1);
    assert.equal(result.rows.find(row => row.execution).execution.publication.notice.state, 'queued');
  });
 }
 test(`legacy attempted notice is never assigned new recipients or replayed (${store})`, t => {
   const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-notice-recovery-'));
   t.after(() => fs.rmSync(root, { recursive: true, force: true }));
   assert.equal(launch(root, 'before-acceptance', store).status, 81);
   const recovered = launch(root, 'legacy', store);
   assert.equal(recovered.status, 0, recovered.stderr);
   const result = read(path.join(root, 'result.json'));
   assert.equal(result.push.queue.length, 0);
   assert.equal(result.rows.find(row => row.execution).execution.publication.notice, 'attempted');
   assert.equal(fs.readFileSync(path.join(root, 'effects.jsonl'), 'utf8').includes('"post"'), false);
 });
}
