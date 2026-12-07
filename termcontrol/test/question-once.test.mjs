// Owner 2026-11-07: "cant clear the question" / "the question is pointed to twice". A pending question showed three
// times (the card, a "Needs you · Open question" notice and an "Unanswered questions" row); the two extra copies only
// jump back to the card, so tapping them never clears anything. While the card is on screen the notice steps aside, the
// unanswered list is one slim line, and "Already answered" or an option clears it everywhere. Set TC_QUESTION_ONCE_HTML to check another index.html.
import { openWaiting as openWaitingSheet } from './fixtures/waiting-home.mjs';   // S2.161 C: open cards live in the one waiting sheet
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const app = fileURLToPath(new URL('../app/', import.meta.url));
const html = fs.readFileSync(process.env.TC_QUESTION_ONCE_HTML || path.join(app, 'index.html'));

for (const [width, how] of [[1440, 'resolve'], [390, 'option']]) test(`a question on screen shows once and clears with ${how} at ${width}px`, {timeout: 45000}, async (t) => {
  const server = http.createServer((q, r) => {
    const p = new URL(q.url, 'http://fixture').pathname;
    if (p === '/') { r.setHeader('content-type', 'text/html'); return r.end(html); }
    const f = path.resolve(app, p.replace(/^\/(?:app\/)?/, ''));
    if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.setHeader('content-type', 'text/javascript'); r.end(fs.readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({headless: true}); t.after(() => browser.close());
  const page = await browser.newPage({viewport: {width, height: 860}, serviceWorkers: 'block'});
  const now = Date.now(), posts = [], errors = [];
  let resolved = null;
  const q = {id: 'q1', role: 'bot', at: now - 60000, text: '', question: {text: 'Which docs folder do you mean?', options: ['Specify the project', 'Provide the full folder path'], recommended: 0}};
  const bot = () => ({id: 'b1', name: 'docs-bot', provider: 'claude', state: resolved ? 'idle' : 'needs-you', lastAt: now, helpers: [], pendingQuestions: resolved ? [] : [{id: 'q1', kind: 'bot', text: q.question.text}]});
  const messages = () => [{id: 'u1', role: 'operator', at: now - 120000, text: 'Tidy the docs please'}, resolved?.state ? {...q, questionResolution: {state: 'answered', source: 'owner'}} : q, ...(resolved?.text ? [{id: 'a1', role: 'operator', at: now, text: resolved.text, answerTo: 'q1'}] : [])];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.setItem('termcontrol-language', 'en'); } catch {} });
  await page.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== base) return route.abort();
    if (!u.pathname.startsWith('/api/')) return route.continue();
    if (route.request().method() !== 'GET') {
      let body = {}; try { body = route.request().postDataJSON(); } catch {}
      if (u.pathname === '/api/bot/question/resolve') { posts.push(u.pathname); resolved = {state: body.resolution}; }
      if (u.pathname === '/api/bot/send' && body.answerTo === 'q1') { posts.push(u.pathname); resolved = {text: body.text}; }
      return route.fulfill({json: {ok: true, message: {id: 'a1'}}});
    }
    if (u.pathname === '/api/bot') return route.fulfill({json: {bot: bot(), messages: messages(), requirements: [], asks: [], details: {}, tryNow: []}});
    return route.fulfill({json: {ok: true, bots: [bot()], groups: [], panes: [], folders: [], skills: [], items: [], routines: [], asks: []}});
  });
  await page.goto(base + '/#bot:b1');
  const card = page.locator('.bot-question[data-qid="q1"]');
  await openWaitingSheet(page, ".bot-question[data-qid=\"q1\"]");
  await card.waitFor({timeout: 10000});
  await page.waitForTimeout(1200);
  const copies = () => page.evaluate(() => ({
    attention: Boolean(document.querySelector('.bot-attention')?.checkVisibility()),
    unansweredHeight: Math.round(document.querySelector('.bot-unanswered')?.getBoundingClientRect().height || 0),
  }));
  const first = await copies();
  assert.equal(first.attention, false, 'the card on screen is the only full copy of the question');
  assert.ok(first.unansweredHeight <= 40, `the unanswered list is one slim line (${first.unansweredHeight}px)`);
  const target = how === 'resolve' ? card.locator('[data-resolve-question]') : card.locator('[data-answer="Provide the full folder path"]');
  await target.click();
  await page.waitForFunction(() => document.querySelector('.bot-question[data-qid="q1"]')?.classList.contains('answered'), null, {timeout: 8000});
  assert.deepEqual(posts, [how === 'resolve' ? '/api/bot/question/resolve' : '/api/bot/send'], 'one tap clears it once');
  assert.deepEqual(await copies(), {attention: false, unansweredHeight: 0});
  await page.reload(); await card.waitFor(); await page.waitForTimeout(800);
  assert.equal(await card.evaluate((el) => el.classList.contains('answered')), true, 'it stays cleared after a reload');
  assert.deepEqual(await copies(), {attention: false, unansweredHeight: 0});
  assert.deepEqual(errors, []);
});
