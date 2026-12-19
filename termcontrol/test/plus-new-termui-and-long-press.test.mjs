// Noam 19 Dec 2026 (phone): "למה הפלוס לא מאפשר לפתוח בוט חדש פשוט? ... סליחה termui חדש" and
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

test('the + in a terminal chat offers "Term UI חדש" first and it opens the sheet set to a new chat in this project', { timeout: 90000 }, async () => {
  const browser = await chromium.launch();
  try {
    const { page } = await phone(browser);
    await page.goto('https://termcontrol.test/#a');
    await page.locator('.composer textarea').waitFor({ timeout: 20000 });
    await page.locator('.composer-menu > summary').click();
    const first = page.locator('.composer-menu-panel > :first-child');
    assert.equal((await first.innerText()).trim(), 'Term UI חדש', 'the new item is first in the + menu');
    for (const other of ['.attach', '.paste-image', '.mic', '.word-fixes', '.schedule-message', '.edit-profile', '.modeswitch']) assert.equal(await page.locator(`.composer-menu-panel ${other}`).count(), 1, `${other} stays in the menu`);
    await shot(page, '1-plus-menu');
    await first.click();
    const form = page.locator('form.newagent');
    await form.locator('.open-kind[data-kind="chat"][aria-pressed="true"]').waitFor({ timeout: 10000 });
    assert.equal(await form.getAttribute('data-kind'), 'chat', 'the sheet opens set to a new chat (Term UI)');
    assert.equal(await form.locator('select[name=projectId]').inputValue(), 'p1', 'the project of the chat he is in is already picked');
    assert.equal(await page.locator('.composer-menu[open]').count(), 0, 'the + menu closes behind the sheet');
    await shot(page, '2-open-new-sheet');
  } finally { await browser.close(); }
});

test('a long press on Desk, a bot inside a folder, on Android keeps its menu open and "close this bot" works from it', { timeout: 90000 }, async () => {
  const browser = await chromium.launch();
  try {
    const { page, context } = await phone(browser);
    await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
    await page.goto('https://termcontrol.test/');
    await page.evaluate(() => document.querySelector('.fleet-tabs [data-tab="bots"]')?.click());
    const row = page.locator(`details[data-bot-folder="work"] .bot-row[data-bot="${bot.id}"]`).first();
    await row.waitFor({ timeout: 20000 });
    const box = await row.boundingBox(), X = box.x + 60, Y = box.y + box.height / 2;
    const cdp = await context.newCDPSession(page);
    const touch = (type, dx = 0, dy = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: X + dx, y: Y + dy, radiusX: 12, radiusY: 12, force: 1, id: 1 }] });
    await touch('touchStart');
    await page.waitForTimeout(420);
    // What Chrome on Android does at its long-press time, finger still down.
    await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, pointerType: 'touch', clientX: x, clientY: y })), { x: X, y: Y });
    for (const [dx, dy] of [[1, -1], [-2, 1], [2, 2]]) { await page.waitForTimeout(80); await touch('touchMove', dx, dy); }
    await touch('touchEnd');
    await page.waitForTimeout(600);
    assert.equal(await page.locator('.pane-menu [data-remove]').count(), 1, 'the bot menu is open');
    assert.equal(await page.evaluate(() => location.hash), '', 'the bot did not open');
    assert.equal(await page.locator('.bot-composer').count(), 0, 'no bot chat behind the menu');
    await shot(page, '3-bot-long-press-menu');
    await page.locator('.pane-menu [data-close]').click();
    await page.locator('.close-sheet .sheet').waitFor({ timeout: 10000 });
    assert.match(await page.locator('.close-sheet .sheet').innerText(), /Desk/, 'the close-this-bot sheet opens for Desk');
    await shot(page, '4-desk-close-sheet');
  } finally { await browser.close(); }
});
