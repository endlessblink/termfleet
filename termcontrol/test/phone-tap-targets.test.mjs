// Noam 9 Dec, approved pictures tap-target-after, search-button-after, list-number-after:
// on a phone, the answer's Open link, the search button and the slim card's "other answer" link are full 44px tap targets,
// and an English item in a Hebrew list keeps its number inside the bubble.
// The app's own style rules are applied to small fixed markup, so the check measures exactly what the CSS does.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';

const app = new URL('../app/', import.meta.url);
const html = fs.readFileSync(new URL('index.html', app), 'utf8');
const inline = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
const linked = [...html.matchAll(/<link rel="stylesheet" href="\/app\/([^"]+)">/g)].map((m) => fs.readFileSync(new URL(m[1], app), 'utf8'));
const css = [...inline, ...linked].join('\n');

const markup = `
<main id="main">
 <div class="fleet-content" data-tab="bots"><div class="fleet-tools"><button class="fleet-search-open" aria-label="search">⌕</button></div></div>
 <div class="bot-feed">
  <div class="bot-question"><a class="bot-q-optlink" href="#x">Open</a></div>
  <div class="msg"><div class="bubble"><ol dir="rtl"><li dir="rtl">פריט</li><li dir="ltr">English item</li></ol></div></div>
 </div>
 <div class="askbox slim"><div class="answer-tools"><button class="typeinstead">תשובה אחרת</button></div></div>
</main>`;

test('phone tap targets are 44px and an English list item keeps its number inside the bubble', async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 900 }, isMobile: true, hasTouch: true, locale: 'he-IL' });
    const page = await context.newPage();
    await page.setContent(`<!doctype html><html dir="rtl"><head><style>${css}</style></head><body class="chat">${markup}</body></html>`);
    assert.equal(await page.evaluate(() => matchMedia('(pointer:coarse)').matches), true, 'the phone page has a finger pointer');
    const box = (sel) => page.locator(sel).evaluate((el) => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height }; });
    assert.ok((await box('.bot-q-optlink')).h >= 44, 'the answer\'s Open link is 44px tall');
    assert.ok((await box('.fleet-search-open')).w >= 44, 'the search button is 44px wide');
    assert.ok((await box('.typeinstead')).h >= 44, 'the "other answer" link is 44px tall');
    const roomStart = await page.locator('li[dir=ltr]').evaluate((el) => parseFloat(getComputedStyle(el).marginLeft));
    assert.ok(roomStart > 0, 'the English item has room on its left for its number');
  } finally { await browser.close(); }
});
