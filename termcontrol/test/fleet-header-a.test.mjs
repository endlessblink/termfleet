// "What he sees" v3, header direction A (approved R-34998, docs/design/what-he-sees-2026-11-27/header-directions.html, "א"):
// one row with today's icons (bots, terminals, health, search, the accent plus without a box, one "more"); new group and the
// bell go inside "more", which carries the dot; under the row a divider split into a Claude half and a Codex half, filled by
// the share left, amber at 20% or less, an empty track when not known; a press shows the exact numbers, the reading time and
// the reset time, and for an old reading "last known <share> at <time>".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const app = path.resolve('termcontrol/app') + '/';
const now = Date.now();
const bot = { id: 'abcdef123456', name: 'health-coach_dev', provider: 'codex', state: 'idle', helpers: [], pendingQuestions: [], helperDelivery: { unresolved: 0, owed: 0, sources: [] }, blocked: null, health: { level: 'ok', text: 'Ready' } };
const usage = { providers: [
  { id: 'claude', label: 'Claude', known: false, stale: true, observedAt: now - 3 * 3600e3, windows: [], last: [{ kind: 'weekly', remainingPercent: 37, resetsAt: now + 2 * 86400e3 }] },
  { id: 'codex', label: 'GPT', known: true, observedAt: now - 5 * 60e3, windows: [{ kind: 'fiveHour', remainingPercent: 8, resetsAt: now + 2 * 3600e3 }, { kind: 'weekly', remainingPercent: 85, resetsAt: now + 5 * 86400e3 }] }] };
const waiting = [{ key: 'w1', kind: 'answer', source: 'bot', go: '#bot:'+bot.id, questionId: 'q-first', who: 'health-coach_dev', what: 'שאלה מחכה' }];

async function open(browser, base, viewport, mobile) {
  const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', locale: 'he-IL' });
  await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
  await page.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin !== base) return route.abort(); if (!u.pathname.startsWith('/api/')) return route.continue();
    if (route.request().method() !== 'GET') return route.fulfill({ json: { ok: true } });
    return route.fulfill({ json: { ok: true, bots: [bot], groups: [], panes: [], usage, waiting, items: waiting } }); });
  await page.goto(`${base}/`);
  await page.waitForSelector('.fleet-tabs [data-tab=bots]', { timeout: 15000 });
  await page.waitForTimeout(500);
  return page;
}

for (const [label, viewport, mobile] of [['phone 375', { width: 375, height: 812 }, true], ['desktop 1400', { width: 1400, height: 900 }, false]]) {
  test(`header A on ${label}: one row of icons, more holds new group and the bell, a two-part usage divider (v3)`, { timeout: 90000 }, async () => {
    const server = http.createServer((q, r) => { const p = new URL(q.url, 'http://f').pathname; const f = path.resolve(app, p === '/' ? 'index.html' : p.replace(/^\/app\//, '').replace(/^\//, ''));
      if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.setHeader('content-type', f.endsWith('.html') ? 'text/html' : 'text/javascript'); r.end(fs.readFileSync(f)); });
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch();
    try {
      const page = await open(browser, base, viewport, mobile);
      const row = await page.evaluate(() => {
        const box = (sel) => { const e = [...document.querySelectorAll(sel)].find((x) => x.getBoundingClientRect().width > 0); if (!e) return null; const r = e.getBoundingClientRect(); return { mid: r.top + r.height / 2 }; };
        const parts = ['.fleet-tabs [data-tab=bots]', '.fleet-tabs [data-tab=terminals]', '.fleet-tabs [data-tab=health]', '.fleet-search-open', '.fleet-new-bot', '.fleet-more'].map(box);
        const group = [...document.querySelectorAll('.fleet-content .fleet-new-group')].some((e) => e.getBoundingClientRect().width > 0);
        const bell = [...document.querySelectorAll('.fleet-content .waiting-panel>summary')].some((e) => e.getBoundingClientRect().width > 0);
        const plus = document.querySelector('.fleet-new-bot'), ps = plus && getComputedStyle(plus);
        const more = document.querySelector('.fleet-more'), dot = more && getComputedStyle(more, '::after');
        return { parts, group, bell, plusBg: ps?.backgroundColor, plusColor: ps?.color, dot: dot?.content && dot.content !== 'none' && dot.width !== 'auto' };
      });
      if(mobile){
        assert.ok(row.parts[0] && row.parts[1] && row.parts[3] && row.parts[4] && row.parts[5]);
        assert.equal(row.parts[2],null,'health is in the menu');
        assert.ok(Math.abs(row.parts[0].mid-row.parts[1].mid)<3);
        assert.ok(Math.abs(row.parts[3].mid-row.parts[5].mid)<3);
        assert.ok(row.parts[4].mid>viewport.height-75,'creation action stays anchored at the bottom');
        assert.ok(await page.locator('.mobile-pending-count').isVisible());
      }else{
      assert.ok(row.parts.every(Boolean), 'all six icons are shown');
      const mids = row.parts.map((p) => p.mid);
      assert.ok(Math.max(...mids) - Math.min(...mids) < 6, `the icons sit on one row (${mids.map(Math.round)})`);
      assert.equal(row.group, false, 'new group is not on the row');
      assert.equal(row.bell, false, 'the bell is not on the row');
      assert.match(row.plusBg, /rgba\(0, 0, 0, 0\)|transparent/, 'the plus has no filled box');
      assert.ok(row.dot, 'more carries the dot while something waits');

      }

      await page.click('.fleet-more');
      const items = await page.locator('.fleet-menu [role=menuitem]').allInnerTexts();
      assert.ok(items.some((t) => /קבוצה חדשה/.test(t)), 'more holds new group');
      assert.ok(items.some((t) => /ממתין לך/.test(t)), 'more holds the bell (waiting for you)');
      await page.keyboard.press('Escape');

      const rule = await page.evaluate(() => [...document.querySelectorAll('.usage-rule .usage-half')].map((h) => ({ account: h.dataset.account, fill: h.querySelector('b')?.style.width || '', low: h.classList.contains('low'), unknown: h.classList.contains('unknown'), name: h.getAttribute('aria-label') || '' })));
      assert.deepEqual(rule.map((h) => h.account), ['claude', 'codex'], 'one half per account');
      assert.equal(rule[0].unknown, true, 'an old Claude reading is an empty track');
      assert.equal(rule[0].fill, '', 'no fill without a fresh number');
      assert.equal(rule[1].fill, '8%', 'Codex shows the tighter 5-hour window');
      assert.equal(rule[1].low, true, 'amber at 20% or less');
      assert.match(rule[1].name, /Codex/);
      if(mobile){
        await page.click('.fleet-more');
        await page.getByRole('menuitem',{name:'שימוש בתוכנית'}).click();
      }else await page.click('.usage-line>summary');
      const detail = await page.locator('.usage-line .usagebar').innerText();
      assert.match(detail, /Codex[\s\S]*8%[\s\S]*5 שעות/, 'the press shows the exact number and which window');
      assert.match(detail, /מתאפס/, 'and the reset time');
      assert.match(detail, /נקרא|עודכן/, 'and the reading time');
      assert.match(detail, /ידוע לאחרונה 37%/, 'an old reading shows what was last known');
      await page.close();
    } finally { await browser.close(); server.close(); }
  });
}
