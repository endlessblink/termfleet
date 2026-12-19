// Q.63, Noam 19 Dec 2026: "גם חושב לאפשר גרירה ימינה או שמאלי כדי למחוק / לכבות". A bot row on the phone slides:
// left uncovers "כיבוי" (the turn-off confirmation), right uncovers "הסרה" (the remove confirmation). Scroll and tap unchanged.
// Shared phone fixture from the long-press test, Noam 19 Dec 2026 (phone): "למה הפלוס לא מאפשר לפתוח בוט חדש פשוט? ... סליחה termui חדש" and
// "וגם לחיצה ארוכה על בוט לא מפעילה את התפריט".
// Q.59: the round + in a terminal chat now starts with "Term UI חדש", which opens the open-new sheet set to a new chat.
// Q.60: Chrome on Android raises contextmenu at its own long-press time (before our 550 ms timer) and then sends a click when
// the finger lifts. That click was not swallowed and opened the bot over its menu. The test replays that exact order.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium, devices } from 'playwright';
import { localAppModule } from './fixtures/local-app-modules.mjs';

const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const shotDir = process.env.TF_SHOT_DIR || '';
const shot = async (page, name) => { if (shotDir) await page.screenshot({ path: `${shotDir}/${name}.png` }); };
const pane = (id) => ({ id, sessionId: id, title: 'master-plan', project: 'termfleet', provider: 'claude', turn: 'idle', alive: true, updatedAt: Date.now(), mapGroupId: 'p1' });
const bot = { id: 'abcdef012345', name: 'Desk', state: 'idle', provider: 'claude', model: 'sonnet' };

async function phone(browser) {
  const context = await browser.newContext({ ...devices['Pixel 7'], locale: 'he-IL', serviceWorkers: 'block' });
  await context.addInitScript(() => { localStorage.setItem('termcontrol-language', 'he'); });
  const page = await context.newPage();
  await page.route('**/*', async (route) => { const appModule = localAppModule(route); if (appModule) return appModule;
    const url = new URL(route.request().url());
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
    if (url.pathname === '/api/panes') return route.fulfill({ json: { daemon: true, panes: [pane('a')], view: 'manual' } });
    if (url.pathname === '/api/feed') return route.fulfill({ json: { pane: pane('a'), events: [], reachedStart: true, producing: false } });
    if (url.pathname === '/api/projects') return route.fulfill({ json: { ready: true, capabilityVersion: 2, projects: [{ id: 'p1', name: 'termfleet', cwd: '/x/termfleet' }], providers: [{ id: 'claude', name: 'Claude' }, { id: 'codex', name: 'Codex' }, { id: 'shell', name: 'Terminal' }] } });
    if (url.pathname === '/api/list-folders') return route.fulfill({ json: { folders: [], botFolders: [{ id: 'work', name: 'עבודה' }], botMembers: { [bot.id]: 'work' } } });
    if (url.pathname === '/api/bot-close-plan' || url.pathname === '/api/bot-close') return route.fulfill({ json: { items: [{ id: 'main', label: 'Desk', checked: true }] } });
    if (url.pathname === '/api/bots') return route.fulfill({ json: { bots: [bot], providers: ['claude', 'codex'], models: {} } });
    if (url.pathname === '/api/bot') return route.fulfill({ json: { bot, messages: [], asks: null } });
    return route.fulfill({ json: {} });
  });
  return { page, context };
}


async function botsList(browser) {
  const { page, context } = await phone(browser);
  await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
  await page.goto('https://termcontrol.test/');
  await page.evaluate(() => document.querySelector('.fleet-tabs [data-tab="bots"]')?.click());
  const row = page.locator(`details[data-bot-folder="work"] .bot-row[data-bot="${bot.id}"]`).first();
  await row.waitFor({ timeout: 20000 });
  const box = await row.boundingBox(), cdp = await context.newCDPSession(page);
  const drag = async (dx, dy) => {
    const X = box.x + box.width / 2, Y = box.y + box.height / 2, at = (x, y) => [{ x, y, radiusX: 12, radiusY: 12, force: 1, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(X, Y) });
    for (let i = 1; i <= 8; i++) { await page.waitForTimeout(16); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(X + (dx * i) / 8, Y + (dy * i) / 8) }); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400);
  };
  return { page, row, drag };
}

test('sliding Desk left uncovers "כיבוי" and it opens the turn-off confirmation; nothing opens the bot', { timeout: 90000 }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, drag } = await botsList(browser);
    await drag(-110, 0);
    await page.locator('.bot-swipe-action [data-close]').waitFor({ timeout: 5000 });
    assert.equal((await page.locator('.bot-swipe-action [data-close]').innerText()).trim(), 'כיבוי');
    assert.equal(await page.evaluate(() => location.hash), '', 'the slide did not open the bot');
    await shot(page, '5-desk-swipe-left-off');
    await page.locator('.bot-swipe-action [data-close]').click();
    await page.locator('.close-sheet .sheet').waitFor({ timeout: 10000 });
    assert.match(await page.locator('.close-sheet .sheet').innerText(), /Desk/);
  } finally { await browser.close(); }
});

test('sliding Desk right uncovers "הסרה" and it opens the remove confirmation', { timeout: 90000 }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, drag } = await botsList(browser);
    await drag(110, 0);
    await page.locator('.bot-swipe-action [data-remove]').waitFor({ timeout: 5000 });
    assert.equal((await page.locator('.bot-swipe-action [data-remove]').innerText()).trim(), 'הסרה');
    await shot(page, '6-desk-swipe-right-remove');
    await page.locator('.bot-swipe-action [data-remove]').click();
    await page.locator('.close-sheet .sheet').waitFor({ timeout: 10000 });
    assert.match(await page.locator('.close-sheet .sheet').innerText(), /Desk/);
  } finally { await browser.close(); }
});

test('an up-down drag, a short sideways nudge and a plain tap on Desk keep working as before', { timeout: 90000 }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, row, drag } = await botsList(browser);
    await drag(6, 120);
    assert.equal(await page.locator('.bot-swipe-action').count(), 0, 'scrolling uncovers nothing');
    await drag(-40, 0);
    assert.equal(await page.locator('.bot-swipe-action').count(), 0, 'a short nudge springs back');
    assert.equal(await row.evaluate((el) => el.style.transform || ''), '', 'the row is back in place');
    await row.tap();
    await page.waitForFunction(() => location.hash === '#bot:abcdef012345', null, { timeout: 10000 });
  } finally { await browser.close(); }
});
