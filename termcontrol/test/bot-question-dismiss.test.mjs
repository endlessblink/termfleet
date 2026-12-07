import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { Bots } from '../bridge/bots.mjs';
import { withQuestionStates } from '../bridge/question-state.mjs';
import { openWaiting } from './fixtures/waiting-home.mjs';

function resolutionFixture(t, messages) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-dismiss-unit-'));
  const save = () => fs.writeFileSync(path.join(folder, 'chat.jsonl'), messages.map(m => JSON.stringify(m)).join('\n') + '\n');
  save(); t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return { read: () => ({}), folder: () => folder, messages: () => messages,
    append: (_, m) => { const entry = { id: `audit-${messages.length}`, ...m }; messages.push(entry); save(); return entry; } };
}

test('dismissal records an honest resolution, validates input and never answers a terminal', t => {
  const messages = [{ id: 'q', role: 'bot', question: { text: 'Old choice?', options: ['Yes', 'No'] } },
    { id: 'terminal', role: 'terminal-ask', text: 'Allow access?' }];
  const fixture = resolutionFixture(t, messages);
  const resolve = (...args) => Bots.prototype.resolveQuestion.call(fixture, 'bot', ...args);
  assert.ok(resolve('q', 'invalid').error);
  assert.ok(resolve('terminal', 'dismissed').error);
  assert.deepEqual(resolve('q', 'dismissed'), { ok: true });
  assert.equal(withQuestionStates(messages)[0].questionResolution.state, 'dismissed');
  resolve('q', 'dismissed');
  assert.equal(messages.filter(m => m.role === 'question-resolution').length, 1);
  assert.equal(messages.some(m => m.role === 'operator'), false);
  fixture.append(null, { id: 'other', role: 'bot', question: { text: 'Another?', options: ['Yes'] } });
  resolve('other');
  assert.equal(withQuestionStates(messages).find(m => m.id === 'other').questionResolution.state, 'answered');
});

test('dismissal arriving after an answer preserves the answer and its audit history', t => {
  for (const answer of [{ id: 'reply', role: 'operator', answerTo: 'q', text: 'Yes' },
    { id: 'typed-reply', role: 'operator', origin: 'owner', text: 'Blue' },
    { id: 'resolved', role: 'question-resolution', questionId: 'q', resolution: 'answered' }]) {
    const messages = [{ id: 'q', role: 'bot', question: { text: 'Choice?', options: ['Red', 'Blue'] } }, answer];
    const fixture = resolutionFixture(t, messages);
    const before = structuredClone(withQuestionStates(messages)[0].questionResolution);
    const original = structuredClone(messages);
    assert.deepEqual(Bots.prototype.resolveQuestion.call(fixture, 'bot', 'q', 'dismissed'), { ok: true });
    assert.equal(withQuestionStates(messages)[0].questionResolution.state, 'answered');
    assert.deepEqual(withQuestionStates(messages)[0].questionResolution, before, 'answer identity, source and text survive stale removal');
    assert.deepEqual(messages, original, 'original answer history stays byte-for-byte equivalent');
    assert.equal(messages.length, 2, 'stale removal does not rewrite a completed answer');
  }
});

test('owner removes old questions through the real bridge, retaining a question arriving during clear', { timeout: 60000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-dismiss-'));
  const configDir = path.join(tmp, 'cfg'), home = path.join(tmp, 'home');
  fs.mkdirSync(configDir); fs.mkdirSync(home);
  const port = 8300 + Math.floor(Math.random() * 100), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { env: { ...process.env,
    TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: configDir, TC_BOTS_HOME: home,
    TC_NO_AGENT_HEALTH: '1', TC_NO_WATCHDOG: '1' }, stdio: 'ignore' });
  let browser, release;
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 860 } });
    await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    await page.goto(base);
    await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await page.waitForSelector('.bots-home');
    const id = await page.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Old questions' }) })).json()).bot.id);
    const store = new Bots({ dir: path.join(configDir, 'bots') });
    const original = ['Which reporting timezone?', 'May the archive be removed?', 'Should the independent check continue?', 'When should delivery start?', 'Where should logs be stored?', 'Who owns this project?', 'How many workers are needed?', 'What filename should the export use?', 'Which language should reports use?']
      .map(text => store.append(id, { role: 'bot', text: '', question: { text, options: ['Yes', 'No'] } }));
    const post = body => page.evaluate(async body => { const r = await fetch('/api/bot/question/resolve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; }, body);
    assert.equal((await post({ id, questionId: original[0].id, resolution: 'invalid' })).status, 400);
    const terminal = store.append(id, { role: 'terminal-ask', text: 'Allow access?', pane: 'missing-test-pane' });
    assert.equal((await post({ id, questionId: terminal.id, resolution: 'dismissed' })).status, 400);
    const nobody = await fetch(base + '/api/bot/question/resolve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, questionId: original[0].id, resolution: 'dismissed' }) });
    assert.equal(nobody.status, 401);
    await page.goto(base + '/#bot:' + id);
    await page.waitForSelector('.bot-composer');
    // S2.161 C: what waits for him is one sheet above the message box, one matter at a time; "Remove" and "Clear listed
    // questions" moved there from the old questions list. Only where the test looks changed.
    const waitingTotal = () => page.evaluate(() => Number((/(\d+)\D*$/.exec(document.querySelector('.wait-home .wm-pos')?.textContent || '') || [])[1] || (document.querySelector('.wait-home .wm-sheet') ? 1 : 0)));
    await page.waitForSelector('.wait-home .wm-rest', { state: 'attached' });   // the chat is drawn, with what waits for him
    const notesBefore = await page.locator('.bot-note').allTextContents();
    assert.ok(await openWaiting(page, `[data-question-remove="${original[0].id}"]`), 'the question waits in the one home with its Remove');
    await page.locator(`.wait-home [data-question-remove="${original[0].id}"]`).click({ timeout: 5000 });
    await page.waitForFunction(qid => !document.querySelector(`.wait-home [data-qid="${qid}"]`) && !document.querySelector(`.wait-home [data-question-remove="${qid}"]`), original[0].id);
    assert.match(await page.locator(`[data-qid="${original[0].id}"]`).innerText(), /Dismissed/);
    assert.doesNotMatch(await page.locator(`[data-qid="${original[0].id}"]`).innerText(), /already answered/i);
    assert.equal(await page.locator(`[data-qid="${original[0].id}"]`).evaluate(el => el.classList.contains('answered')), false);
    await page.locator(`[data-qid="${original[0].id}"] [data-reopen-question]`).click({timeout:1500});
    assert.ok(await openWaiting(page, `[data-qid="${original[0].id}"] [data-answer]`), 'a reopened question waits in the one home again');
    await page.waitForFunction(qid=>document.querySelector(`[data-qid="${qid}"] [data-answer]`)?.disabled===false,original[0].id);
    assert.equal(await page.locator(`[data-qid="${original[0].id}"] [data-answer]`).first().isEnabled(),true);
    await page.locator(`.wait-home [data-question-remove="${original[0].id}"]`).click();
    await page.waitForFunction(qid=>document.querySelector(`[data-qid="${qid}"] [data-answer]`)?.disabled===true,original[0].id);
    const sent = []; let started;
    const startedPromise = new Promise(r => { started = r; });
    const held = new Promise(r => { release = r; });
    await page.route('**/api/bot/question/resolve', async route => {
      sent.push(route.request().postDataJSON());
      if (sent.length === 1) { started(); await held; }
      await route.continue();
    });
    assert.ok(await openWaiting(page, '[data-questions-clear]'), '"Clear listed questions" is in the one home');
    const listedBefore = await waitingTotal();
    await page.locator('.wait-home [data-questions-clear]').click();
    await startedPromise;
    const fresh = store.append(id, { role: 'bot', text: '', question: { text: 'New choice arriving during clear?', options: ['Yes', 'No'] } });
    await page.waitForFunction(n => Number((/(\d+)\D*$/.exec(document.querySelector('.wait-home .wm-pos')?.textContent || '') || [])[1]) === n + 1, listedBefore);   // the new question is listed while the clear runs
    release();
    // Afterwards one question is left: the one that arrived during the clear ("Clear listed questions" shows only beside two or more).
    assert.ok(await openWaiting(page, `[data-question-remove="${fresh.id}"]`, { timeout: 30000 }));
    await page.waitForFunction(() => !document.querySelector('.wait-home [data-questions-clear]'));
    assert.deepEqual(sent.map(m => m.questionId).sort(), original.slice(1).map(m => m.id).sort());
    assert.ok(sent.every(m => m.resolution === 'dismissed'));
    await page.reload();
    await page.waitForSelector('.bot-composer');
    assert.ok(await openWaiting(page, `[data-question-remove="${fresh.id}"]`), 'after a reload the one question left still waits, with its Remove');
    assert.equal(await page.locator('.wait-home [data-question-remove]').count(), 1);
    assert.equal(await page.locator('.wait-home [data-questions-clear]').count(), 0, 'exactly one question is listed');
    assert.deepEqual(await page.locator('.bot-note').allTextContents(), notesBefore, 'internal resolution audits must not become empty or undefined chat messages');
    const history = store.messages(id), audits = history.filter(m => m.role === 'question-resolution');
    assert.equal(audits.length, 11);
    assert.equal(audits.filter(m => m.resolution === 'dismissed').length, 10);
    assert.equal(audits.filter(m => m.resolution === 'reopened').length, 1);
    assert.ok(original.every(q => history.some(m => m.id === q.id && m.question)));
    assert.equal(history.some(m => m.role === 'operator'), false, 'no answer or work was sent');
    assert.equal(history.some(m => m.questionId === fresh.id || m.questionId === terminal.id), false);
    assert.deepEqual(errors, []);
  } finally { release?.(); await browser?.close(); child.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); }
});
