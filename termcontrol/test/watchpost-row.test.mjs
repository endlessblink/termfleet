// The Watchpost row on the phone's bots list, on the real page (Noam 10 Dec 2026, R-89445, approved picture row-proposal.png).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const app = path.resolve(import.meta.dirname, '../app') + '/';
const shots = process.env.WATCHPOST_SHOTS_DIR;
const now = Date.now();
const bots = ['בוט הסיפור', 'מאמן הבריאות'].map((name, i) => ({ id: `abcdef12345${i}`, name, provider: 'claude', state: 'idle', helpers: [], pendingQuestions: [], helperDelivery: { unresolved: 0, owed: 0, sources: [] }, blocked: null, health: { level: 'ok', text: 'Ready' }, updatedAt: now - i * 3600e3 }));

async function phone(reply, run) {
  const server = http.createServer((q, r) => {
    const p = new URL(q.url, 'http://f').pathname, f = path.resolve(app, p === '/' ? 'index.html' : p.replace(/^\/app\//, '').replace(/^\//, ''));
    if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.setHeader('content-type', { '.html': 'text/html', '.css': 'text/css' }[path.extname(f)] || 'text/javascript'); r.end(fs.readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: 'he-IL' });
    await page.addInitScript(() => { localStorage.setItem('termcontrol-fleet-tab', 'bots'); });
    await page.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== base) return route.abort();
      if (!u.pathname.startsWith('/api/')) return route.continue();
      if (u.pathname === '/api/watchpost/request') return route.fulfill({ json: reply() });
      if (u.pathname === '/api/factory/cards') return route.fulfill({ json: { pending: 1, cards: [{ id: 'x' }] } });
      return route.fulfill({ json: { ok: true, bots, groups: [], panes: [], rooms: [], items: [] } });
    });
    await page.goto(base + '/');
    await page.locator('.bot-row').first().waitFor({ timeout: 20000 });
    await run(page, base);
  } finally { await browser.close(); server.close(); }
}
/** The row, or a plain failed check (never a timeout) when the list does not have it. */
async function theRow(page) {
  const row = page.locator('[data-watchpost]');
  for (let i = 0; i < 40 && !(await row.count()); i++) await page.waitForTimeout(150);
  assert.equal(await row.count(), 1, 'the bots list has a Watchpost row');
  return row;
}
const answer = (pending) => ({ status: 200, body: JSON.stringify({ decisions: [], pending }), base: 'http://wp.test', source: 'agent.env', key: 'ok' });

test('the row sits under the factory, counts what waits, and opens the Watchpost page', { timeout: 60000 }, async () => {
  await phone(() => answer(2), async (page, base) => {
    const row = await theRow(page);
    assert.match(await row.innerText(), /Watchpost[\s\S]*2 החלטות מחכות לך[\s\S]*2/);
    const [f, w, b, name, line] = await Promise.all(['[data-factory]', '[data-watchpost]', '.bot-row', '[data-watchpost] bdi', '[data-watchpost] .room-last'].map((s) => page.locator(s).first().boundingBox()));
    assert.ok(f.y + f.height <= w.y + 1 && w.y + w.height <= b.y + 1, 'factory, then Watchpost, then the bots');
    assert.ok(w.height >= 44, 'big enough to tap');
    assert.ok(Math.abs((name.x + name.width) - (line.x + line.width)) < 2, 'the name starts on the right like the other rows');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (shots) await page.screenshot({ path: path.join(shots, 'row-built.png') });
    await row.click();
    await page.waitForURL(base + '/app/watchpost/index.html');
  });
});

test('no row when Watchpost is not set up; a plain line when it does not answer', { timeout: 60000 }, async () => {
  await phone(() => ({ status: 0, body: '', base: '', source: '', key: 'missing' }), async (page) => {
    await page.locator('[data-factory]').waitFor(); await page.waitForTimeout(600);
    assert.equal(await page.locator('[data-watchpost]').count(), 0);
  });
  await phone(() => ({ status: 0, body: '', base: 'http://wp.test', source: 'agent.env', key: 'ok' }), async (page) => {
    const row = await theRow(page);
    assert.match(await row.innerText(), /לא עונה כרגע/);
    assert.equal(await row.locator('.attention-count').count(), 0);
  });
});
