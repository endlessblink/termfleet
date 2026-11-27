// TF-220 + "what he sees" v3 (approved R-34998, docs/design/what-he-sees-2026-11-27/mockup.html "שאלה מסוכן"): a terminal's
// question card is the amber diamond plus the agent's SHORT work name (never the raw brief), one question, answers that wrap
// inside the card; the why, the link and "another answer" sit behind one info icon. Nothing runs off the screen on a phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const app = path.resolve('termcontrol/app') + '/';
const now = Date.now();
const bot = { id: 'abcdef123456', name: 'health-coach_dev', provider: 'codex', state: 'needs-you', helpers: [], pendingQuestions: [], helperDelivery: { unresolved: 0, owed: 0, sources: [] }, blocked: null, health: { level: 'ok', text: 'Ready' } };
const brief = 'Noam: "Help me locate them" (original approved drawing…). Also owns animation source preparation for the coach. Read canonical vault notes, registry identity/runtime, animation-recovery-20261126.md and source-recovery-findings-2026112';
const messages = [
  { id: 'o1', at: now - 60000, role: 'operator', origin: 'owner', text: 'תעזור לי למצוא אותם' },
  { id: 'ta1', at: now - 30000, role: 'terminal-ask', pane: 'terminal-aaa-bbb', label: brief, askId: 'a1', kind: 'question', promptState: 'active',
    text: 'The approved animation is recovered at https://example.com/a/very/long/path/that/never/breaks/Standing_Quad_Stretch_approved_final_version.gif, but its original drawing strip was not found. Use it as a base?',
    detail: 'Searched the three archives listed in the notes.',
    options: [{ key: '1', label: 'Yes, prepare a replacement drawing from it. I will check it before generation.' }, { key: '2', label: 'No, keep looking for the original drawing strip.' }] }];

for (const [label, viewport, mobile] of [['phone 375', { width: 375, height: 812 }, true], ['desktop 1400', { width: 1400, height: 900 }, false]]) {
  test(`terminal question card on ${label}: diamond, short name, wrapping answers, details behind one info icon (TF-220, v3)`, { timeout: 90000 }, async () => {
    const server = http.createServer((q, r) => { const p = new URL(q.url, 'http://f').pathname; const f = path.resolve(app, p === '/' ? 'index.html' : p.replace(/^\/app\//, '').replace(/^\//, ''));
      if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : 'text/javascript'); r.end(fs.readFileSync(f)); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', locale: 'he-IL' });
      await page.addInitScript(() => sessionStorage.setItem('termcontrol-pin-open', 'open'));
      await page.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin !== base) return route.abort(); if (!u.pathname.startsWith('/api/')) return route.continue();
        if (route.request().method() !== 'GET') return route.fulfill({ json: { ok: true } });
        return route.fulfill({ json: u.pathname === '/api/bot' ? { bot, messages, requirements: [], asks: [], details: {}, tryNow: [], taskCards: {} } : { ok: true, bots: [bot], groups: [], panes: [] } }); });
      await page.goto(`${base}/#bot:${bot.id}`);
      const card = page.locator('[data-term-ask="ta1"]').first();
      await card.waitFor({ timeout: 15000 });
      await page.waitForTimeout(300);
      const seen = await card.evaluate((el) => {
        const who = el.querySelector('.ask-who'), info = el.querySelector('.ask-info'), vis = (q) => [...el.querySelectorAll(q)].some((x) => x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden');
        const r = el.getBoundingClientRect();
        return { who: who?.innerText || '', diamond: who?.querySelector('.ask-g')?.textContent || '', infoName: info?.getAttribute('aria-label') || '', infoTitle: info?.getAttribute('title') || '',
          overflow: el.scrollWidth > el.clientWidth + 1 || r.right > innerWidth + 1, optsInside: [...el.querySelectorAll('.q-opt,[data-term-choice]')].every((b) => b.getBoundingClientRect().right <= r.right + 1 && b.getBoundingClientRect().left >= r.left - 1),
          opts: el.querySelectorAll('.q-opt,[data-term-choice]').length, detailShown: vis('.ask-more'), ownShown: vis('.q-own-open,.q-own-form,.term-ask-via-bot') };
      });
      assert.equal(seen.diamond, '◆', 'the amber diamond leads the card');
      assert.ok(seen.who.length > 0 && seen.who.length <= 45, `a short work name, not the brief: "${seen.who}"`);
      assert.doesNotMatch(seen.who, /vault notes|registry|\.md/, 'never the raw brief');
      assert.ok(seen.infoName && seen.infoTitle, 'one info icon with an accessible name and a title');
      assert.equal(seen.opts, 2, 'two answers');
      assert.equal(seen.overflow, false, 'nothing runs off the card or the screen');
      assert.equal(seen.optsInside, true, 'answers wrap inside the card');
      assert.equal(seen.detailShown, false, 'the why and the link wait behind the info icon');
      assert.equal(seen.ownShown, false, '"another answer" waits behind the info icon');
      await card.locator('.ask-info').click();
      const after = await card.evaluate((el) => ({ more: [...el.querySelectorAll('.ask-more')].some((x) => x.getClientRects().length), text: el.querySelector('.ask-more')?.innerText || '', own: [...el.querySelectorAll('.q-own-open,.q-own-form,.term-ask-via-bot')].some((x) => x.getClientRects().length) }));
      assert.equal(after.more, true, 'the info icon opens the details');
      assert.match(after.text, /Searched the three archives/, 'the why is there');
      assert.ok(after.own, '"another answer" is there');
      const pin = await page.locator('.term-ask-pinned>summary').innerText();
      assert.match(pin, /◆/, 'the waiting bar shows the diamond');
      await page.close();
    } finally { await browser.close(); server.close(); }
  });
}
