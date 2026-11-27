// TF-224, visible part (his button "Yes, build it like this", 27 Nov ~15:40, on routine-row-after-phone.png): a routine's message is not
// drawn as his own bubble. It is one small, quiet, centred line in the chat's language with a clock, "an automatic reminder ran · 14:01",
// and a tap unfolds the routine's original text. His own messages stay bubbles.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const app = path.resolve('termcontrol/app') + '/';
const now = Date.now();
const bot = { id: 'abcdef123456', name: 'health-coach_dev', provider: 'codex', state: 'idle', helpers: [], pendingQuestions: [], helperDelivery: { unresolved: 0, owed: 0, sources: [] }, blocked: null, health: { level: 'ok', text: 'Ready' } };
const routineText = "Animation reminder for Noam (his request #54). Read-only count: grep -c pending '/media/x/review.md' and report how many wait.";
const messages = [
  { id: 'o1', at: now - 240 * 60000, role: 'operator', origin: 'owner', text: 'כבר פירטתי ארוחות בעבר, זה לא מופיע בהיסטוריה' },
  { id: 'r1', at: now - 60 * 60000, role: 'operator', origin: 'routine', routine: { id: 'routine-54' }, text: routineText },
  { id: 'b2', at: now - 59 * 60000, role: 'bot', text: 'לגבי: אנימציות שמחכות לבדיקה. לא הצלחתי לספור אותן כי קובץ הבדיקה חסר.' }];

for (const [label, viewport, mobile] of [['phone 375', { width: 375, height: 812 }, true], ['desktop 1400', { width: 1400, height: 900 }, false]]) {
  test(`a routine's message is a quiet note, not his bubble, on ${label} (TF-224)`, { timeout: 90000 }, async () => {
    const server = http.createServer((q, r) => { const p = new URL(q.url, 'http://f').pathname; const f = path.resolve(app, p === '/' ? 'index.html' : p.replace(/^\/app\//, '').replace(/^\//, ''));
      if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : 'text/javascript'); r.end(fs.readFileSync(f)); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', locale: 'he-IL' });
      await page.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin !== base) return route.abort(); if (!u.pathname.startsWith('/api/')) return route.continue();
        if (route.request().method() !== 'GET') return route.fulfill({ json: { ok: true } });
        return route.fulfill({ json: u.pathname === '/api/bot' ? { bot, messages, requirements: [], asks: [], details: {}, tryNow: [], taskCards: {} } : { ok: true, bots: [bot], groups: [], panes: [] } }); });
      await page.goto(`${base}/#bot:${bot.id}`);
      await page.waitForSelector('.bot-feed', { timeout: 15000 }); await page.waitForTimeout(800);
      const seen = await page.evaluate(() => {
        const note = document.querySelector('.routine-note'), bubbles = [...document.querySelectorAll('.bot-feed .msg.user')].map((b) => b.innerText);
        const sum = note?.querySelector('summary'), body = note?.querySelector('p');
        return { note: Boolean(note), summary: sum?.innerText || '', bodyShown: Boolean(body && body.checkVisibility()), routineBubble: bubbles.some((t) => /Animation reminder/.test(t)), ownBubble: bubbles.some((t) => /כבר פירטתי/.test(t)), clock: Boolean(sum?.querySelector('svg')) };
      });
      assert.equal(seen.note, true, 'the routine row is drawn as a note');
      assert.match(seen.summary, /תזכורת אוטומטית רצה · \d\d:\d\d/, 'one short line in the chat\'s language with its time');
      assert.equal(seen.clock, true, 'with the clock icon');
      assert.equal(seen.routineBubble, false, 'never as his bubble');
      assert.equal(seen.ownBubble, true, 'his own message stays a bubble');
      assert.equal(seen.bodyShown, false, 'the routine\'s text waits behind a tap');
      await page.locator('.routine-note summary').click();
      assert.match(await page.locator('.routine-note').innerText(), /Animation reminder for Noam/, 'a tap unfolds the original text');
      await page.close();
    } finally { await browser.close(); server.close(); }
  });
}
