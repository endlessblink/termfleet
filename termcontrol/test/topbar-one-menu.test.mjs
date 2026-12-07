// Top bar and menu (his button yes "כן, לבנות כך" on docs/design/coach-rows-2026-11-28/rows.html "סרגל ותפריט";
// his words R-35634 "פעמיים אותו אייקון", R-35635 "חלק מהתפריטים באנגלית חלק בעברית", R-35637 "אפשר אולי לעשות toggle
// שמשנה את השפה לעברית או אנגלית אבל הערבוב הזה לא עובד", R-35639 "התפריטים האלו עמוסים ממש", R-35640 "לא ברור למה צריך 2").
// - One language for the whole interface, chosen by one switch in general settings; Hebrew unless he picks English.
//   Labels inside a chat follow the switch too, not his last message (his change to R-26015 / S2.96).
// - The chat keeps one "⋯": this bot's menu of 7 rows. Everything for all bots lives in the bots list.
// - Nothing he can do today becomes unreachable: diagnostics, model, name, delete, pin, hide, light/dark and browser all keep a door.
import { openWaiting as openWaitingSheet } from './fixtures/waiting-home.mjs';   // S2.161 C: open cards live in the one waiting sheet
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const repo = path.resolve('.');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function app(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-topbar-')); for (const d of ['cfg', 'home']) fs.mkdirSync(path.join(tmp, d));
  const port = 9100 + Math.floor(Math.random() * 300), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: tmp + '/cfg', TC_HOST: '127.0.0.1', TC_BOTS_HOME: tmp + '/home', TC_NO_AGENT_HEALTH: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { await fetch(`${base}/login`); break; } catch { await wait(150); } }
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); child.kill(); fs.rmSync(tmp, { recursive: true, force: true }); });
  const open = async (width) => {
    const p = await (await browser.newContext({ viewport: { width, height: 860 }, locale: 'en-US', isMobile: width < 640, hasTouch: width < 640 })).newPage();
    await p.goto(base + '/');
    await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await p.waitForFunction(() => document.querySelector('.fleet-tabs'), null, { timeout: 20000, polling: 250 });
    return p;
  };
  return { base, open };
}
const visibleText = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map((e) => e.innerText.replace(/\s+/g, ' ').trim()), sel);

test('one language: Hebrew unless he picks English in general settings, and the switch decides every label, inside a chat too', { timeout: 180000 }, async (t) => {
  const { base, open } = await app(t);
  const p = await open(1100);
  assert.equal(await p.evaluate(() => document.documentElement.lang), 'he', 'Hebrew by default, even in an English browser');
  const id = await p.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Language test' }) })).json()).bot.id);
  // General settings: from the bots list's own menu.
  await p.goto(base + '/'); await p.waitForSelector('.fleet-more');
  await p.locator('.fleet-more:visible').first().click();
  await p.locator('.fleet-menu .fm-item', { hasText: 'הגדרות כלליות' }).click();
  const sheet = p.locator('.general-settings');
  await sheet.waitFor();
  assert.match(await sheet.innerText(), /שפת הממשק[\s\S]*עברית[\s\S]*English[\s\S]*בהיר או כהה/);
  assert.equal(await sheet.locator('[data-lang=he]').getAttribute('aria-pressed'), 'true');
  await sheet.locator('[data-lang=en]').click();
  await p.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 15000 });
  assert.equal(await p.evaluate(() => localStorage.getItem('termcontrol-language')), 'en');
  // A chat he writes in Hebrew now has English labels: the switch, not his last message, decides.
  const t0 = Date.now() - 100000;
  await p.route('**/api/bot?*', async (route) => { try { const r = await route.fetch(); const j = await r.json(); j.messages = [{ id: 'o1', role: 'operator', origin: 'owner', text: 'כן, מכות ומשקל אמינים', at: t0 }, { id: 'q1', role: 'bot', text: 'הקרב יהיה בעל משקל.', at: t0 + 100, question: { text: 'כמה חמורות הפציעות?', options: ['כאב ותשישות', 'אכזרי'] } }]; await route.fulfill({ response: r, json: j }); } catch {} });
  await p.goto(base + '/#bot:' + id); await p.reload();
  await openWaitingSheet(p, ".bot-question");
  await p.waitForSelector('.bot-question', { timeout: 15000 });
  const card = (await p.locator('.bot-question').innerText()).replace(/כמה חמורות הפציעות\?|כאב ותשישות|אכזרי/g, '');
  assert.doesNotMatch(card, /[֐-׿]{3,}/, 'the card\'s own labels are English when he picked English');
  // And back: Hebrew everywhere.
  await p.evaluate(() => localStorage.setItem('termcontrol-language', 'he')); await p.reload();
  await openWaitingSheet(p, ".bot-question");
  await p.waitForSelector('.bot-question', { timeout: 15000 });
  assert.equal(await p.evaluate(() => document.documentElement.lang), 'he');
  assert.match((await p.locator('.bot-question').innerText()).replace(/כמה חמורות הפציעות\?|כאב ותשישות|אכזרי/g, ''), /[֐-׿]{3,}/);
});

test('the chat keeps one "⋯": this bot\'s menu of seven rows, and nothing he can do today is lost', { timeout: 180000 }, async (t) => {
  const { base, open } = await app(t);
  const p = await open(1440);
  const id = await p.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Menu test' }) })).json()).bot.id);
  await p.goto(base + '/#bot:' + id); await p.waitForSelector('.bot-menu-button');
  const head = await p.evaluate(() => [...document.querySelectorAll('header[role=banner] button')].filter((b) => b.offsetParent).map((b) => b.className.split(' ')[0]));
  assert.ok(!head.includes('head-manage'), `no second "⋯" in the chat header: ${head}`);
  assert.equal(head.filter((c) => c === 'bot-menu-button').length, 1);
  await p.locator('.bot-menu-button').click();
  const rows = await visibleText(p, '.bot-menu-sheet .menu-item .menu-label');
  // S2.161 design D (his button, 7 Dec): "לנקות את המסך" is the first row, alone above a hairline.
  assert.deepEqual(rows, ['לנקות את המסך', 'פעילות ואבחון', 'תזמונים', 'זיכרון', 'הגדרות הבוט', 'התראות', 'הצמדה והסתרה'], 'seven rows as drawn (terminal agents shows only when it started some)');
  assert.match(await p.locator('.bot-menu-sheet').innerText(), /הבוט הזה/);
  // Bot settings holds model, name and delete; delete keeps its tap-again confirmation.
  await p.locator('.bot-menu-sheet [data-act=settings]').click();
  const settings = await visibleText(p, '.bot-menu-sheet .menu-item .menu-label');
  for (const w of ['מודל וגיבוי', 'עריכת הבוט', 'מחיקת הבוט']) assert.ok(settings.includes(w), `${w} in bot settings: ${settings}`);
  await p.locator('.bot-menu-sheet [data-act=del]').click();
  assert.match(await p.locator('.bot-menu-sheet [data-act=del]').innerText(), /הקישו שוב למחיקה/, 'the first tap only arms delete');
  await p.locator('.bot-menu-sheet [data-act=back]').click();
  await p.locator('.bot-menu-sheet [data-act=pinhide]').click();
  assert.deepEqual(await visibleText(p, '.bot-menu-sheet .menu-item:not(.menu-back) .menu-label'), ['הצמדה', 'הסתרה']);
  await p.keyboard.press('Escape');
  // Light/dark and the browser moved: both are in the bots list, nothing is gone.
  await p.goto(base + '/'); await p.waitForSelector('.fleet-more');
  await p.locator('.fleet-more:visible').first().click();
  const list = await visibleText(p, '.fleet-menu .fm-item');
  for (const w of ['דפדפן', 'הגדרות כלליות']) assert.ok(list.includes(w), `${w} in the bots list menu: ${list}`);
});

test('on the phone the one "more" holds this bot\'s things only; list-level items are in the bots list', { timeout: 180000 }, async (t) => {
  const { base, open } = await app(t);
  const p = await open(375);
  const id = await p.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Phone test' }) })).json()).bot.id);
  await p.goto(base + '/#bot:' + id); await p.waitForSelector('.head-more');
  await p.locator('.head-more').click();
  const more = await visibleText(p, '.head-more-menu .fm-item');
  assert.ok(!more.includes('ניהול'), `no list "Manage" inside a chat: ${more}`);
  assert.ok(more.includes('הגדרות הבוט'));
});
