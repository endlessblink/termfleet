// Layout direction (his words R-36163: "שתהיה גם אפשרות בהגדרות - להשאיר ראק את הממשך משמאל לימין גם כשכל היתר יהיה מימין לשמאל";
// manager 28 Nov: two options, the chat follows the layout too). General settings has "כיוון התצוגה": "לפי השפה" (default) or
// "משמאל לימין". The whole interface follows it (page, menus, chat blocks, swipe direction); text keeps its own language's direction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const repo = path.resolve('.');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const { layoutDir = null } = await import('../app/layout.mjs').catch(() => ({}));

test('one rule: the layout follows the language unless he picks left-to-right', () => {
  assert.equal(typeof layoutDir, 'function', 'one place decides the layout direction');
  const store = new Map(); globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  try {
    assert.equal(layoutDir('he'), 'rtl'); assert.equal(layoutDir('en'), 'ltr');
    store.set('termcontrol-layout', 'ltr');
    assert.equal(layoutDir('he'), 'ltr', 'left-to-right even with Hebrew labels');
  } finally { delete globalThis.localStorage; }
});

test('general settings offers the layout; left-to-right turns the whole interface while the labels stay Hebrew', { timeout: 150000 }, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-layout-')); for (const d of ['cfg', 'home']) fs.mkdirSync(path.join(tmp, d));
  const port = 9800 + Math.floor(Math.random() * 150), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: tmp + '/cfg', TC_HOST: '127.0.0.1', TC_BOTS_HOME: tmp + '/home', TC_NO_AGENT_HEALTH: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { await fetch(`${base}/login`); break; } catch { await wait(150); } }
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); child.kill(); fs.rmSync(tmp, { recursive: true, force: true }); });
  const p = await (await browser.newContext({ viewport: { width: 1100, height: 860 }, locale: 'he-IL' })).newPage();
  await p.goto(base + '/');
  await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
  await p.waitForFunction(() => document.querySelector('.fleet-tabs'), null, { timeout: 20000, polling: 250 });
  assert.equal(await p.evaluate(() => document.documentElement.dir), 'rtl', 'by default the layout follows Hebrew');
  await p.locator('.fleet-more:visible').first().click();
  await p.locator('.fleet-menu .fm-item', { hasText: 'הגדרות כלליות' }).click();
  const sheet = p.locator('.general-settings'); await sheet.waitFor();
  assert.match(await sheet.innerText(), /כיוון התצוגה[\s\S]*לפי השפה[\s\S]*משמאל לימין/);
  assert.equal(await sheet.locator('[data-layout=auto]').getAttribute('aria-pressed'), 'true');
  await sheet.locator('[data-layout=ltr]').click();
  await p.waitForFunction(() => document.documentElement.dir === 'ltr', null, { timeout: 15000 });
  assert.equal(await p.evaluate(() => document.documentElement.lang), 'he', 'the labels stay Hebrew');
  assert.equal(await p.evaluate(() => localStorage.getItem('termcontrol-layout')), 'ltr');
  const id = await p.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Layout test' }) })).json()).bot.id);
  await p.goto(base + '/#bot:' + id); await p.waitForSelector('.bot-menu-button');
  await p.waitForSelector('.bot-feed');
  assert.equal(await p.locator('.bot-feed').getAttribute('dir'), 'ltr', 'the chat column follows the layout, so the bot\'s reports sit on the left');
  await p.evaluate(() => { document.getElementById('sub').textContent = 'לא ניתן לבדוק את TermFleet כרגע — מוצג המצב האחרון הידוע'; });
  await p.waitForFunction(() => document.getElementById('sub').dir === 'rtl', null, { timeout: 5000 }).catch(() => {});
  assert.equal(await p.locator('#sub').getAttribute('dir'), 'rtl', 'the top status line reads in its own language, so a cut Hebrew line keeps its start');
  await p.locator('.bot-menu-button').click();
  assert.equal(await p.locator('.bot-menu-sheet').getAttribute('dir'), 'ltr', 'the bot menu follows the layout');
  assert.match(await p.locator('.bot-menu-sheet').innerText(), /הבוט הזה/, 'its labels are still Hebrew');
});
