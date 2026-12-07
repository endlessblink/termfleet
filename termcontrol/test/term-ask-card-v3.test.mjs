// TF-220 + "what he sees" v3 (approved R-34998, mockup.html "שאלה מסוכן"; manager R-35009). A terminal's question card is:
// - the amber diamond plus the helper's own card name (never the raw brief);
// - one short question in his language with short answers, from the bot's stored rewrite; the answers keep the terminal's own keys;
// - the why, the link and "another answer" behind one info icon.
// Until a rewrite is stored the card says only who is asking, with "show as written". No second row repeats the title above the card,
// and on a phone the last answer is not cut by the message box.
import { openWaiting as openWaitingSheet } from './fixtures/waiting-home.mjs';   // S2.161 C: open cards live in the one waiting sheet
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const app = path.resolve('termcontrol/app') + '/';
const now = Date.now();
const bot = { id: 'abcdef123456', name: 'health-coach_dev', provider: 'codex', state: 'needs-you', helpers: [], pendingQuestions: [], helperDelivery: { unresolved: 0, owed: 0, sources: [] }, blocked: null, health: { level: 'ok', text: 'Ready' } };
const brief = 'Noam: "Help me locate them" (original approved drawing…). Also owns animation source preparation for the coach. Read canonical vault notes, registry identity/runtime, animation-recovery-20261126.md';
const ask = { id: 'ta1', at: now - 30000, role: 'terminal-ask', pane: 'terminal-aaa-bbb', label: brief, cardName: 'שחזור ההנפשות', askId: 'a1', kind: 'question', promptState: 'active',
  text: 'The approved animation is recovered at https://example.com/a/very/long/path/Standing_Quad_Stretch_approved_final_version.gif, but its original drawing strip was not found. Use it as a base?',
  detail: 'Searched the three archives listed in the notes.',
  options: [{ key: '1', label: 'Yes, prepare a replacement drawing from it. I will check it before generation.' }, { key: '2', label: 'No, keep looking for the original drawing strip.' }] };
const rewritten = { ...ask, rewrite: { text: 'ההנפשה נמצאה בלי הציור המקורי. להכין ציור חלופי?', options: [{ key: '1', label: 'כן, להכין חלופי' }, { key: '2', label: 'לא, אמצא את המקורי' }] } };
const owner = { id: 'o1', at: now - 60000, role: 'operator', origin: 'owner', text: 'תעזור לי למצוא אותם' };

async function open(browser, base, viewport, mobile, messages) {
  const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', locale: 'he-IL' });
  await page.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin !== base) return route.abort(); if (!u.pathname.startsWith('/api/')) return route.continue();
    if (route.request().method() !== 'GET') return route.fulfill({ json: { ok: true } });
    return route.fulfill({ json: u.pathname === '/api/bot' ? { bot, messages, requirements: [], asks: [], details: {}, tryNow: [], taskCards: {} } : { ok: true, bots: [bot], groups: [], panes: [] } }); });
  await page.goto(`${base}/#bot:${bot.id}`);
  await openWaitingSheet(page, "[data-term-ask=\"ta1\"]");
  await page.locator('[data-term-ask="ta1"]').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(400);
  return page;
}

for (const [label, viewport, mobile] of [['phone 375', { width: 375, height: 812 }, true], ['desktop 1400', { width: 1400, height: 900 }, false]]) {
  test(`terminal question card on ${label}: rewritten for him, card name, wrapping answers, details behind one info icon, no duplicate row (TF-220)`, { timeout: 120000 }, async () => {
    const server = http.createServer((q, r) => { const p = new URL(q.url, 'http://f').pathname; const f = path.resolve(app, p === '/' ? 'index.html' : p.replace(/^\/app\//, '').replace(/^\//, ''));
      if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : 'text/javascript'); r.end(fs.readFileSync(f)); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch();
    try {
      const page = await open(browser, base, viewport, mobile, [owner, rewritten]);
      const card = page.locator('[data-term-ask="ta1"]').first();
      const seen = await card.evaluate((el) => {
        const vis = (q) => [...el.querySelectorAll(q)].some((x) => x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden');
        const r = el.getBoundingClientRect(), opts = [...el.querySelectorAll('.q-opt,[data-term-choice]')], box = document.querySelector('.bot-composer .stack textarea')?.getBoundingClientRect();   // S2.161 C: the sheet sits in the message box panel, above the typing box
        const last = opts.at(-1)?.getBoundingClientRect();
        return { who: el.querySelector('.ask-who')?.innerText || '', diamond: el.querySelector('.ask-g')?.textContent || '', q: el.querySelector('.ask-q')?.innerText || '',
          labels: opts.map((b) => b.innerText.trim()), keys: opts.map((b) => b.dataset.qChoice || b.dataset.termChoice),
          infoName: el.querySelector('.ask-info')?.getAttribute('aria-label') || '', overflow: el.scrollWidth > el.clientWidth + 1 || r.right > innerWidth + 1,
          detailShown: vis('.ask-more'), ownShown: vis('.q-own-open,.q-own-form,.term-ask-via-bot'),
          lastAnswerClear: Boolean(last && box && last.bottom <= box.top + 1 && last.bottom <= innerHeight),
          summaryRows: document.querySelectorAll('.term-ask-pinned>summary').length };
      });
      assert.equal(seen.diamond, '◆');
      assert.match(seen.who, /שחזור ההנפשות/, 'the helper\'s own card name');
      assert.doesNotMatch(seen.who, /vault notes|registry|\.md|Help me/, 'never the raw brief');
      assert.equal(seen.q, 'ההנפשה נמצאה בלי הציור המקורי. להכין ציור חלופי?', 'the question in his language');
      assert.deepEqual(seen.labels, ['כן, להכין חלופי', 'לא, אמצא את המקורי'], 'short answers in his language');
      assert.deepEqual(seen.keys, ['1', '2'], 'each answer still presses the terminal\'s own choice');
      assert.ok(seen.infoName, 'one info icon with an accessible name');
      assert.equal(seen.overflow, false, 'nothing runs off the card or the screen');
      assert.equal(seen.detailShown, false); assert.equal(seen.ownShown, false);
      assert.equal(seen.summaryRows, 0, 'no second row above the card repeats who is asking');
      assert.equal(seen.lastAnswerClear, true, 'the last answer is not cut by the message box');
      await card.locator('.ask-info').click();
      assert.match(await card.innerText(), /Searched the three archives/, 'the why is behind the info icon');
      await page.close();

      // Before a rewrite is stored: only who is asking, and "show as written" opens the agent's own words.
      const raw = await open(browser, base, viewport, mobile, [owner, ask]);
      const pending = raw.locator('[data-term-ask="ta1"]').first();
      assert.equal(await pending.locator('.ask-asis').isVisible(), true, '"show as written" is offered');
      assert.equal(await pending.locator('.ask-q').isVisible(), false, 'the untranslated question waits behind it');
      await pending.locator('.ask-asis').click();
      assert.equal(await pending.locator('.ask-q').isVisible(), true);
      assert.match(await pending.locator('.ask-q').innerText(), /original drawing strip/);
      await raw.close();
    } finally { await browser.close(); server.close(); }
  });
}
