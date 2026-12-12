// Watchpost is a tab beside bots and terminals, not a row in the bots list (Noam 11 Dec 2026, R-90453: "למה זה לא כאן?",
// with an arrow from the row to the tab bar). On the real page, with made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const app = path.resolve(process.env.TC_TEST_APP || path.join(import.meta.dirname, '../app')) + '/';
const bots = ['בוט הסיפור', 'מאמן הבריאות'].map((name, i) => ({ id: `abcdef12345${i}`, name, provider: 'claude', state: 'idle', helpers: [], pendingQuestions: [], helperDelivery: { unresolved: 0, owed: 0, sources: [] }, blocked: null, health: { level: 'ok' }, lastAt: Date.now() - 3600e3, last: { text: 'מוכן' } }));

async function phone({ watchpost, factory = { pending: 0, cards: [{ id: 'x' }] } }, run) {
  const server = http.createServer((q, r) => {
    const p = new URL(q.url, 'http://f').pathname, f = path.resolve(app, p === '/' ? 'index.html' : p.replace(/^\/app\//, '').replace(/^\//, ''));
    if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.setHeader('content-type', { '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(f)] || 'text/javascript'); r.end(fs.readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch(process.env.TC_CHROME ? { executablePath: process.env.TC_CHROME } : {});
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: 'he-IL' });
    await page.addInitScript(() => { localStorage.setItem('termcontrol-fleet-tab', 'bots'); });
    await page.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== base) return route.abort();
      if (!u.pathname.startsWith('/api/')) return route.continue();
      if (u.pathname === '/api/watchpost/summary') return route.fulfill({ json: watchpost });
      if (u.pathname === '/api/factory/cards') return route.fulfill({ json: factory });
      return route.fulfill({ json: { ok: true, bots, groups: [], panes: [], rooms: [], items: [] } });
    });
    await page.goto(base + '/');
    await page.locator('.bot-row').first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(900);
    await run(page, base);
  } finally { await browser.close(); server.close(); }
}
const tabOf = (page) => page.locator('.fleet-tabs [data-watchpost]');

test('the tab sits beside bots and terminals, counts what waits, and opens the Watchpost page', { timeout: 60000 }, async () => {
  await phone({ watchpost: { setUp: true, pending: 2 } }, async (page, base) => {
    assert.equal(await tabOf(page).count(), 1, 'the tab bar has a Watchpost tab');
    assert.match(await tabOf(page).innerText(), /Watchpost[\s\S]*2/);
    assert.equal(await page.locator('.fleet-tabs [data-factory-tab]').count(), 1, 'the factory has its own tab in the bar');
    const [first, second, third, fourth] = await Promise.all(['[data-tab=bots]', '[data-tab=terminals]', '[data-factory-tab]', '[data-watchpost]'].map((s) => page.locator('.fleet-tabs ' + s).boundingBox()));
    assert.ok(first.x > second.x && second.x > third.x && third.x > fourth.x, 'right to left: bots, terminals, factory, Watchpost');
    for (const box of [first, second, third, fourth]) {
      assert.deepEqual([box.y, box.height], [first.y, first.height], 'one straight line');
      assert.ok(box.height >= 44 && box.width >= 44, 'big enough to tap');
      assert.ok(box.y > 700 && box.y + box.height <= 844, 'at the thumb');
    }
    assert.equal(await page.locator('.room-row[data-watchpost], [data-factory]').count(), 0, 'no Watchpost or factory row in the list');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await tabOf(page).click();
    await page.waitForURL(base + '/app/watchpost/index.html');
  });
});

test('no tab when Watchpost is not set up; no count when it does not answer', { timeout: 60000 }, async () => {
  await phone({ watchpost: { setUp: false, pending: null } }, async (page) => assert.equal(await page.locator('[data-watchpost]').count(), 0));
  await phone({ watchpost: { setUp: true, pending: null } }, async (page) => { assert.equal(await tabOf(page).count(), 1, 'a set-up Watchpost has its tab'); assert.equal((await tabOf(page).innerText()).trim(), 'Watchpost'); });
});

// The factory has a tab of its own (Noam, 12 Dec 2026), never a row in the bots list.
test('the factory is a tab with the count of its decisions, and opens its own page', { timeout: 60000 }, async (t) => {
  await phone({ watchpost: { setUp: true, pending: 0 }, factory: { pending: 1, cards: [{ id: 'x', state: 'pending' }] } }, async (page, base) => {
    const tab = page.locator('.fleet-tabs [data-factory-tab]');
    assert.equal(await tab.count(), 1);
    assert.match(await tab.innerText(), /מפעל[\s\S]*1/);
    assert.equal(await page.locator('.room-row[data-factory]').count(), 0, 'no factory row in the list');
    await tab.click();
    await page.waitForURL(base + '/app/factory/index.html');
  });
  await phone({ watchpost: { setUp: false, pending: null }, factory: { pending: 0, cards: [] } }, async (page) => {
    assert.equal((await page.locator('.fleet-tabs [data-factory-tab]').innerText()).trim(), 'מפעל', 'there even without Watchpost, with no number');
  });
});
