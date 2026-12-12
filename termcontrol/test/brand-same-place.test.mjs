// Noam 12 Dec 2026, with 7 phone pictures: "למה אין סטנדרטיזציה של איך שהלוגו נראה בכל המסכים? למה הוא משתנה לטקסט?
// למה הוא זז?" The first load showed the words "TermFleet" and "loading…" in English, left to right; Watchpost
// showed its name as text; the terminals list showed the ship. Every main and loading screen now shows the one
// ship: 32px, 16px from the right edge, 28px from the top, and no screen says "loading". (The bots page has the
// same check in agentd/test/look.test.mjs; the Watchpost page gets its own from the thread that owns it.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const app = path.resolve(process.env.TC_TEST_APP || path.join(import.meta.dirname, '../app')) + '/';
const W = 412, H = 860;

/** Runs in the page: every ship drawn on screen (an image, or a box or ::before painted with boat.svg). */
function ships() {
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('.tf-loader')) continue; // the loading animation in the middle of the screen is not the logo
    for (const pseudo of [null, '::before']) {
      const cs = getComputedStyle(el, pseudo);
      const isImg = !pseudo && el.tagName === 'IMG' && /boat/.test(el.getAttribute('src') || '');
      if (!isImg && !/boat/.test(cs.backgroundImage)) continue;
      if (cs.display === 'none' || cs.visibility === 'hidden' || (pseudo && cs.content === 'none')) continue;
      let r;
      if (pseudo) {
        const w = parseFloat(cs.width), h = parseFloat(cs.height);
        if (cs.position === 'fixed') {
          const x = cs.right !== 'auto' ? innerWidth - parseFloat(cs.right) - w : parseFloat(cs.left);
          r = { x, y: parseFloat(cs.top), width: w, height: h };
        } else {
          // A ship drawn in flow sits at its element's start corner (RTL: the right edge).
          const box = el.getBoundingClientRect(), own = getComputedStyle(el), rtl = own.direction === 'rtl';
          const edge = rtl ? box.right - parseFloat(own.paddingRight) - parseFloat(cs.marginRight)
            : box.left + parseFloat(own.paddingLeft) + parseFloat(cs.marginLeft);
          r = { x: rtl ? edge - w : edge, y: box.top + (box.height - h) / 2, width: w, height: h };
        }
      } else r = el.getBoundingClientRect();
      if (r.width) out.push({ where: el.id || el.className, right: Math.round(innerWidth - r.x - r.width), top: Math.round(r.y), size: Math.round(r.width) });
    }
  }
  return out;
}
const SPEC = [{ right: 16, top: 28, size: 32 }];
const strip = (list) => list.map(({ right, top, size, notFixed }) => notFixed ? { notFixed } : { right, top, size });
/** Runs in the page: the words a person can see (screen-reader-only text excluded). */
function visibleWords() {
  const words = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement, cs = el && getComputedStyle(el), r = el?.getBoundingClientRect();
    if (!n.textContent.trim() || !cs || cs.visibility === 'hidden' || parseFloat(cs.fontSize) === 0 || !r.width || el.closest('template,script,style,noscript')) continue;
    words.push(n.textContent.trim());
  }
  return words.join(' ');
}

async function serve(run, { holdPanes = false } = {}) {
  const server = http.createServer((q, r) => {
    const p = new URL(q.url, 'http://f').pathname, f = path.resolve(app, p === '/' ? 'index.html' : p.replace(/^\/app\//, '').replace(/^\//, ''));
    if (!f.startsWith(app) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.setHeader('content-type', { '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(f)] || 'text/javascript'); r.end(fs.readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: 'he-IL' });
    await page.addInitScript(() => { localStorage.setItem('termcontrol-fleet-tab', 'terminals'); });
    await page.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== base) return route.abort();
      if (!u.pathname.startsWith('/api/')) return route.continue();
      if (holdPanes) return; // never answers: the page stays on its loading screen
      if (u.pathname === '/api/watchpost/summary') return route.fulfill({ json: { setUp: true, pending: 0 } });
      if (u.pathname === '/api/watchpost/request') return route.fulfill({ json: { ok: true, data: { decisions: [], pending: 0 } } });
      return route.fulfill({ json: { ok: true, bots: [], groups: [], panes: [], rooms: [], items: [], daemon: true } });
    });
    await run(page, base);
  } finally { await browser.close(); server.close(); }
}

test('the first loading screen shows the ship in its place, no words, right to left', { timeout: 60000 }, async () => {
  await serve(async (page, base) => {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
    await page.locator('.tf-loader').waitFor();
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl');
    assert.deepEqual(strip(await page.evaluate(ships)), SPEC, 'one ship, in its place');
    assert.doesNotMatch(await page.evaluate(visibleWords), /loading|TermFleet/i, 'no English words while loading');
  }, { holdPanes: true });
});

test('the terminals list shows the same ship in the same place', { timeout: 60000 }, async () => {
  await serve(async (page, base) => {
    await page.goto(base + '/');
    await page.locator('.fleet-content.mobile-inbox').waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    assert.deepEqual(strip(await page.evaluate(ships)), SPEC, 'terminals');
  });
});
