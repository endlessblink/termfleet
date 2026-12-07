import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { Bots } from '../bridge/bots.mjs';

const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('slow phone polling applies external settlement, coalesces Clear and cannot repaint another bot', { timeout: 60000 }, async () => {
  const tmp = fs.mkdtempSync('/tmp/tf-clear-refresh-fixture-');
  const configDir = path.join(tmp, 'cfg'), home = path.join(tmp, 'home');
  fs.mkdirSync(configDir); fs.mkdirSync(home);
  const port = 8500 + Math.floor(Math.random() * 500), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], {
    cwd, env: { ...process.env, TC_PORT: String(port), TC_HOST: '127.0.0.1',
      TC_CONFIG_DIR: configDir, TC_BOTS_HOME: home,
      TC_APP_DIR: process.env.TC_REFRESH_TEST_APP_DIR || path.join(cwd, 'termcontrol/app'),
      TC_NO_AGENT_HEALTH: '1', TC_NO_WATCHDOG: '1' }, stdio: 'ignore',
  });
  let browser;
  try {
    for (let i = 0; i < 80; i++) {
      try { await fetch(base + '/login'); break; } catch { await delay(150); }
    }
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 860 } });
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
    await page.goto(base);
    await page.evaluate(() => {
      document.querySelector('#email').value = 'owner@example.test';
      document.querySelector('#password').value = 'a-good-password';
      document.querySelector('form').requestSubmit();
    });
    await page.waitForSelector('.bots-home');
    const createBot = name => page.evaluate(async name => (await (await fetch('/api/bots', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }),
    })).json()).bot.id, name);
    const id = await createBot('Isolated refresh diagnosis');
    const other = await createBot('Other isolated conversation');
    const store = new Bots({ dir: path.join(configDir, 'bots') });
    const question = text => store.append(id, { role: 'bot', text: '', question: { text, options: ['Yes', 'No'] } });
    const q = question('Isolated harmless refresh choice?');
    await page.goto(base + '/#bot:' + id);
    // S2.161 C: a question is listed when the one waiting home above the message box names it (the old questions list is gone).
    const nav = qid => page.locator(`.wait-home:not([hidden]) [data-wm-ids~="${qid}"]`);
    await nav(q.id).waitFor({ state: 'attached' });

    // Every successful GET takes longer than the two-second poll interval.
    // The server is real; only transport latency is introduced, with no payload substitution.
    let reads = 0, completed = 0;
    await page.route('**/api/bot?**', async route => {
      reads++;
      await delay(3000);
      try { await route.continue(); } catch (e) { if (!page.isClosed()) throw e; }
    });
    page.on('response', r => { if (r.url().startsWith(base + '/api/bot?')) completed++; });
    const settled = await page.evaluate(async input => {
      const r = await fetch('/api/bot/question/resolve', { method: 'POST',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
      return { status: r.status, body: await r.json() };
    }, { id, questionId: q.id, resolution: 'answered' });
    assert.equal(settled.status, 200);
    const ready = await page.evaluate(async id => (await fetch('/api/bot/readiness?id=' + id)).json(), id);
    assert.deepEqual(ready.pendingQuestionIds, []);
    await page.waitForFunction(qid => !document.querySelector(`.wait-home:not([hidden]) [data-wm-ids~="${qid}"]`), q.id, { timeout: 10000 });
    assert.equal(await page.locator(`[data-qid="${q.id}"] button[data-answer]:not([disabled])`).count(), 0);
    assert.equal(await page.locator('.bot-attention:visible').count(), 0);
    assert.ok(completed >= 1);

    // An explicit Clear while a GET is outstanding must queue a fresh read.
    const q2 = question('A new isolated choice to dismiss?');
    await nav(q2.id).waitFor({ state: 'attached', timeout: 10000 });
    const nextRead = page.waitForRequest(r => r.url().startsWith(base + '/api/bot?'));
    await nextRead;
    await page.locator('.wait-home .wm-rest').click();
    const cleared = page.waitForResponse(r => r.url().endsWith('/api/bot/question/resolve'));
    await page.locator('.wait-home [data-question-remove]').click();
    assert.equal((await cleared).status(), 200);
    // Clear may retain the old, hidden nav markup; only visible attention is actionable.
    await page.waitForFunction(qid => document.querySelector('.wait-home')?.hidden === true
      && !document.querySelector(`[data-qid="${qid}"] button[data-answer]:not([disabled])`), q2.id, { timeout: 10000 });
    assert.equal(await nav(q2.id).isVisible(), false);
    assert.equal(await page.locator('.bot-attention:visible').count(), 0);
    assert.equal(store.messages(id).filter(m => m.role === 'question-resolution' && m.questionId === q2.id && m.resolution === 'dismissed').length, 1);
    assert.equal(store.messages(id).some(m => m.role === 'operator'), false);

    // Leave during an outstanding delayed read. Its response must not paint the old chat.
    const q3 = question('Must never appear in the other conversation?');
    await nav(q3.id).waitFor({ state: 'attached', timeout: 10000 });
    await page.waitForRequest(r => r.url().startsWith(base + '/api/bot?'));
    await page.evaluate(id => { location.hash = '#bot:' + id; }, other);
    await page.waitForFunction(() => document.querySelector('.bot-names bdi')?.textContent === 'Other isolated conversation', null, { timeout: 10000 });
    await delay(3500);
    assert.equal(await nav(q3.id).count(), 0);
    assert.equal(await page.locator('.bot-names bdi').textContent(), 'Other isolated conversation');
    assert.ok(reads > 3);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    child.kill('SIGTERM');
    if (child.exitCode === null) await new Promise(resolve => child.once('exit', resolve));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
