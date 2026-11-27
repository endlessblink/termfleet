// TF-221 look + "what he sees" v3 (approved R-34998, mockup.html "משהו שמחכה לך, מעל תיבת ההודעה"): what waits for him is one
// full-width line above the message box: the amber diamond, one short line, an eye that shows it and an X that puts it away.
// It never squeezes the message box (TF-221: the old panel left the box a 24 px strip on the phone).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const app = path.resolve('termcontrol/app') + '/';
const now = Date.now();
const bot = { id: 'abcdef123456', name: 'Freelance-desk_dev', provider: 'codex', state: 'needs-you', helpers: [], pendingQuestions: [], blocked: { ask: 'Check what happened before retrying the helper result, because the earlier hand-off was held by a rule that no longer exists and its result never reached the chat.', at: now - 3600e3 },
  helperDelivery: { unresolved: 2, owed: 0, sources: [] }, health: { level: 'ok', text: 'Ready' } };
const messages = [{ id: 'o1', at: now - 7200e3, role: 'operator', origin: 'owner', text: 'מה עם הדוח?' }, { id: 'b1', at: now - 7100e3, role: 'bot', text: 'הדוח האחרון שנשמר הוא מ-11 בנובמבר.' }];

for (const [label, viewport, mobile] of [['phone 375', { width: 375, height: 812 }, true], ['desktop 1400', { width: 1400, height: 900 }, false]]) {
  test(`waiting strip on ${label}: diamond, one line, eye and X, full width above the box (TF-221, v3)`, { timeout: 90000 }, async () => {
    const server = http.createServer((q, r) => { const p = new URL(q.url, 'http://f').pathname; const f = path.resolve(app, p === '/' ? 'index.html' : p.replace(/^\/app\//, '').replace(/^\//, ''));
      if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : 'text/javascript'); r.end(fs.readFileSync(f)); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', locale: 'he-IL' });
      const posts = []; let stored = null;
      await page.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin !== base) return route.abort(); if (!u.pathname.startsWith('/api/')) return route.continue();
        if (route.request().method() !== 'GET') { const body = route.request().postDataJSON?.() || null; posts.push({ path: u.pathname, body }); if (u.pathname === '/api/bot/attention/dismiss') stored = body?.key || null; return route.fulfill({ json: { ok: true } }); }
        return route.fulfill({ json: u.pathname === '/api/bot' ? { bot: { ...bot, dismissedAttention: stored }, messages, requirements: [], asks: [], details: {}, tryNow: [], taskCards: {} } : { ok: true, bots: [bot], groups: [], panes: [] } }); });
      await page.goto(`${base}/#bot:${bot.id}`);
      await page.waitForSelector('.bot-attention:not([hidden])', { timeout: 15000 });
      await page.waitForTimeout(300);
      const seen = await page.evaluate(() => {
        const box = document.querySelector('.bot-attention'), strip = box?.querySelector('.wait-strip'), ta = document.querySelector('.bot-composer textarea');
        const r = strip?.getBoundingClientRect(), b = box.getBoundingClientRect(), t = ta.getBoundingClientRect(), c = document.querySelector('.bot-composer').getBoundingClientRect();
        const btn = (q) => { const e = strip?.querySelector(q); return e ? { name: e.getAttribute('aria-label') || '', title: e.getAttribute('title') || '' } : null; };
        return { strip: Boolean(strip), diamond: strip?.querySelector('.ask-g')?.textContent, height: r ? Math.round(r.height) : 0, above: r ? r.bottom <= t.top + 1 : false,
          fullWidth: r ? r.width >= c.width * 0.8 : false, text: strip?.querySelector('.ws-text')?.textContent || '', eye: btn('[data-help-open]'), x: btn('[data-help-dismiss]'), boxWidth: Math.round(t.width) };
      });
      assert.equal(seen.strip, true, 'the waiting strip is drawn');
      assert.equal(seen.diamond, '◆');
      assert.ok(seen.height <= 40, `one line, also at 375 px (${seen.height}px)`);
      assert.equal(seen.above, true, 'it sits above the message box');
      assert.equal(seen.fullWidth, true, 'on its own full line');
      assert.ok(seen.text.length > 0);
      if (seen.eye) assert.ok(seen.eye.name && seen.eye.title, 'the eye has an accessible name and a title');
      assert.ok(seen.x?.name && seen.x?.title, 'the X has an accessible name and a title');
      assert.ok(seen.boxWidth >= (mobile ? 220 : 400), `the message box keeps its width (${seen.boxWidth}px)`);
      await page.locator('.wait-strip [data-help-dismiss]').click();
      assert.equal(await page.locator('.bot-attention').isHidden(), true, 'X puts it away');
      // R-35011: putting it away is a stored fact on the server, so it stays away on reload and on the other device.
      const post = posts.find((p) => p.path === '/api/bot/attention/dismiss');
      assert.ok(post && post.body?.id === bot.id && typeof post.body?.key === 'string' && post.body.key.length > 0, 'X stores the dismissal on the server');
      await page.reload(); await page.waitForSelector('.bot-composer textarea', { timeout: 15000 }); await page.waitForTimeout(600);
      assert.equal(await page.locator('.bot-attention').isHidden(), true, 'the stored dismissal keeps it away after a reload');
      await page.close();
    } finally { await browser.close(); server.close(); }
  });
}
