import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import { openWaiting } from './helpers/chat-head.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { collectWaiting } from '../bridge/waiting.mjs';

const app = fileURLToPath(new URL('../app/', import.meta.url));
for (const width of [390, 1400]) test(`global question notification opens original card at ${width}px`, { timeout: 30000 }, async t => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://fixture');
    const file = path.resolve(app, url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/app\//, ''));
    if (!file.startsWith(app) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.setHeader('content-type', file.endsWith('.html') ? 'text/html' : 'text/javascript');
    res.end(fs.readFileSync(file));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 940 }, serviceWorkers: 'block' });
  const base = `http://127.0.0.1:${server.address().port}`, writes = [], errors = [];
  const question = { id: 'original-question', kind: 'bot', text: 'Which task should continue?' };
  let bot = { id: 'aaaaaaaaaaaa', name: 'Question fixture', state: 'needs-you', provider: 'codex', helpers: [], pendingQuestions: [question], helperDelivery: { sources: ['Codex lifecycle record exceeds the safe read bound.'] } };
  const messages = [{ id: question.id, role: 'bot', at: 1, text: '', question: { text: question.text, options: ['Save current task', 'Wait for review', 'Choose another task'] } },
    ...Array.from({ length: 45 }, (_, n) => ({ id: 'later-' + n, role: 'activity', text: 'Later unrelated progress', at: n + 2 }))];
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== base) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (req.method() !== 'GET') { if (url.pathname !== '/api/presence' && url.pathname !== '/api/usage') writes.push(url.pathname); return route.fulfill({ json: { ok: true } }); }
    let data = { ok: true, bots: [bot], groups: [], panes: [], folders: [], skills: [], routines: [], asks: [], items: [] };
    if (url.pathname === '/api/waiting') {
      // Exercise the initial asynchronous notification response independently of
      // document navigation; loaded HTML is not proof that Waiting has rendered.
      await new Promise(resolve => setTimeout(resolve, 150));
      data = { items: collectWaiting({ bots: [bot] }) };
    }
    if (url.pathname === '/api/bot') data = { bot, messages, requirements: [], asks: [], tryNow: [], details: {} };
    return route.fulfill({ json: data });
  });
  page.on('pageerror', e => errors.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
  await page.goto(base + '/');
  if(width===390){
    await page.locator('.mobile-inbox-waiting [data-question-id="original-question"]').waitFor();
    assert.equal(await page.locator('.mobile-inbox-waiting .waiting-row').count(),1);
  }else{
    await page.locator('.waiting-panel').waitFor({state:'attached'});
    assert.equal(await page.locator('.waiting-panel').evaluate(el=>el.open),false);
    await openWaiting(page);
    await page.locator('.waiting-row[data-question-id="original-question"]').waitFor();
    assert.equal(await page.locator('.waiting-row').count(),1);
    assert.match(await page.locator('.bot-row').getAttribute('aria-label'), /Needs you/);
  }
  await page.locator('.waiting-row[data-question-id="original-question"]').click();
  const card = page.locator('[data-qid="original-question"]');
  await card.waitFor();
  await page.waitForFunction(() => document.activeElement?.dataset.qid === 'original-question');
  assert.equal(await card.locator('[data-option-id]').count(), 3);
  await page.screenshot({ path: `/tmp/termfleet-question-notification-fixture-${width}.png` });
  messages.push({ id: 'original-answer', role: 'operator', text: 'Wait for review', answerTo: question.id, at: 100 });
  bot = { ...bot, state: 'idle', pendingQuestions: [] };
  await page.reload();
  await page.locator('.bot-feed').waitFor();
  assert.equal(await page.locator('.bot-attention').isVisible(), false);
  await page.goto(base + '/');
  await page.locator('.bot-row').waitFor();
  assert.equal(await page.locator('.waiting-row').count(), 0);
  assert.doesNotMatch(await page.locator('.bot-row').innerText(), /Needs you|Update not verified/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
});
