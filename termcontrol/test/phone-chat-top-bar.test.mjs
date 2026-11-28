// TF-229 (his phone screenshot 27 Nov 14:22, "the top of the screen looks bad"; approved design R-34998,
// docs/design/what-he-sees-2026-11-27/phone-top-bar.html): on the phone the chat's top bar is back, avatar, the FULL bot name with
// its brain under it, the accent plus without a filled box, and ONE "more" that holds search, snapshot, manage and bot settings.
// The desktop bar is not part of that design and stays as it is.
import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const app = path.resolve('termcontrol/app') + '/';
const bot = { id: 'abcdef123456', name: 'Freelance-desk_dev', provider: 'codex', state: 'idle', helpers: [], pendingQuestions: [], helperDelivery: { unresolved: 0, owed: 0, sources: [] }, blocked: null, health: { level: 'ok', text: 'Ready' } };

async function open(browser, base, viewport, mobile) {
  const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', locale: 'he-IL' });
  await page.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin !== base) return route.abort(); if (!u.pathname.startsWith('/api/')) return route.continue();
    if (route.request().method() !== 'GET') return route.fulfill({ json: { ok: true } });
    return route.fulfill({ json: u.pathname === '/api/bot' ? { bot, messages: [{ id: 'o1', at: Date.now() - 1000, role: 'operator', origin: 'owner', text: 'מה המצב?' }], requirements: [], asks: [], details: {}, tryNow: [], taskCards: {} } : { ok: true, bots: [bot], groups: [], panes: [] } }); });
  await page.goto(`${base}/#bot:${bot.id}`);
  await page.waitForSelector('.bot-head-actions .head-new', { timeout: 15000 });
  await page.waitForTimeout(400);
  return page;
}
const shown = (page) => page.evaluate(() => [...document.querySelectorAll('header[role=banner] button')].filter((b) => { const r = b.getBoundingClientRect(), s = getComputedStyle(b); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; }).map((b) => b.className.split(' ')[0]));

test('phone chat top bar: full name, accent plus without a box, one "more" with search, snapshot, manage and bot settings (TF-229)', { timeout: 90000 }, async () => {
  const server = http.createServer((q, r) => { const p = new URL(q.url, 'http://f').pathname; const f = path.resolve(app, p === '/' ? 'index.html' : p.replace(/^\/app\//, '').replace(/^\//, ''));
    if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : 'text/javascript'); r.end(fs.readFileSync(f)); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    const phone = await open(browser, base, { width: 375, height: 812 }, true);
    const name = await phone.evaluate(() => { const n = document.querySelector('header h1 .bot-names bdi'); return { text: n?.textContent, cut: n ? n.scrollWidth > n.clientWidth + 1 : true, brain: (() => { const b = document.querySelector('header h1 .bot-brain'); return Boolean(b) && b.getBoundingClientRect().height >= 10 && getComputedStyle(b).fontSize !== '0px' && b.textContent === 'Codex'; })() }; });
    assert.equal(name.text, 'Freelance-desk_dev');
    assert.equal(name.cut, false, 'the full bot name is shown, not cut');
    assert.equal(name.brain, true, 'the brain shows under the name');
    assert.deepEqual((await shown(phone)).sort(), ['back', 'head-more', 'head-new'].sort(), 'only back, the plus and one "more" are on the phone bar');
    const plus = await phone.evaluate(() => { const b = document.querySelector('.bot-head-actions .head-new'), s = getComputedStyle(b); return { bg: s.backgroundColor, text: b.innerText.trim(), name: b.getAttribute('aria-label') }; });
    assert.match(plus.bg, /rgba\(0, 0, 0, 0\)|transparent/, 'the plus has no filled box');
    assert.equal(plus.text, '', 'the plus is an icon only');
    assert.ok(plus.name, 'the plus has an accessible name');
    await phone.click('.bot-head-actions .head-more');
    const items = await phone.locator('.fleet-menu [role=menuitem]').allInnerTexts();
    // 28 Nov (rows.html "סרגל ותפריט", his button yes): list-level "Manage" left the chat; its items live in the bots list.
    assert.equal(items.length, 3, 'the one "more" menu has three items');
    for (const word of [/חיפוש/, /תמונת מצב/, /הגדרות הבוט/]) assert.ok(items.some((t) => word.test(t)), `the menu has ${word}`);
    assert.ok(!items.some((t) => /ניהול/.test(t)), 'no list-level "Manage" inside a chat');
    await phone.locator('.fleet-menu [role=menuitem]', { hasText: 'הגדרות הבוט' }).click();
    await phone.waitForSelector('dialog.bot-menu-sheet[open]', { timeout: 5000 });
    await phone.close();

    const desk = await open(browser, base, { width: 1400, height: 900 }, false);
    const deskShown = await shown(desk);
    assert.ok(!deskShown.includes('head-more'), 'the desktop bar is unchanged: no phone "more"');
    for (const cls of ['work-toggle', 'head-search', 'bot-menu-button']) assert.ok(deskShown.includes(cls), `the desktop bar keeps ${cls}`);
    assert.ok(!deskShown.includes('head-manage'), 'the desktop bar has one "⋯": this bot\'s menu');
  } finally { await browser.close(); server.close(); }
});
