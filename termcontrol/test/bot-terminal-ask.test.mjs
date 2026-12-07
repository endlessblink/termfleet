// Noam 2026-10-20: "וגם אם יש סוכן שאחראי על הנושא אז גם הוא צריך להציף את זה ולבקש את היאשור
// ואז זה יעבור ישירות לטרמינל כאילו אני לחצתי על זה במחשב". A terminal's prompt shows in
// the bot's chat with the terminal's own choices; a tap sends exactly that choice for that prompt.
import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import { showAsWritten } from './helpers/chat-head.mjs';
import { openWaiting as openWaitingSheet } from './fixtures/waiting-home.mjs';   // S2.161 C: waiting cards live in the one sheet
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freePort } from './fixtures/free-port.mjs';
const repo = path.resolve('.');
test('a terminal prompt in a bot chat: its choices as buttons, a tap goes to that terminal, nothing spills out', { timeout: 90000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-termask-'));
  for (const d of ['cfg', 'home']) fs.mkdirSync(path.join(tmp, d));
  const port = await freePort(), base = `http://127.0.0.1:${port}`; // the bridge listens on 127.0.0.1 only; "localhost" can resolve to ::1
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: tmp + '/cfg', TC_HOST: '127.0.0.1', TC_BOTS_HOME: tmp + '/home', TC_NO_AGENT_HEALTH: '1' }, stdio: 'ignore' });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}/login`); break; } catch { await wait(150); } }
  const browser = await chromium.launch();
  try {
    for (const width of [390, 1600]) {
      const p = await (await browser.newContext({ viewport: { width, height: 860 } })).newPage();
      const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
      await p.goto(base + '/');
      await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
      await p.waitForFunction(() => document.querySelector('.fleet-tabs'), null, { timeout: 20000, polling: 250 });
      const id = await p.evaluate(async () => { const have = (await (await fetch('/api/bots')).json()).bots.find((b) => b.name === 'Ask test'); if (have) return have.id; return (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Ask test' }) })).json()).bot.id; });
      const msg = { id: 'ta1', role: 'terminal-ask', pane: 'terminal-x', label: 'Render the intro', askId: 'claude:s:prompt:Do you want to proceed?', kind: 'permission', text: 'Do you want to proceed?', detail: 'This starts an export/render. Noam must approve it.', options: [{ key: '1', label: 'Yes' }, { key: '2', label: 'No' }], at: Date.now() };
      await p.route('**/api/bot?*', async (route) => { const r = await route.fetch(); const j = await r.json(); j.messages = [...j.messages, msg]; await route.fulfill({ response: r, json: j }); });
      const sent = [];
      await p.route('**/api/send', async (route) => { sent.push(JSON.parse(route.request().postData())); await route.fulfill({ json: { ok: true, sentAt: Date.now() } }); });
      await p.evaluate(() => sessionStorage.setItem('termcontrol-pin-open', 'open'));  // the pinned question starts collapsed (#11 2026-10-27)
      await p.goto(base + '/#bot:' + id);
      await showAsWritten(p); // R-35009: before the bot's rewrite the terminal's own words sit behind "show as written"
      await p.waitForSelector('.bot-term-ask [data-term-choice]', { timeout: 15000 });
      const look = await p.evaluate(() => {
        const box = document.querySelector('.bot-term-ask'), r = box.getBoundingClientRect(), bad = [];
        for (const el of box.querySelectorAll('*')) { const e = el.getBoundingClientRect(); if (e.width && (e.left < r.left - 1 || e.right > r.right + 1)) bad.push(el.tagName); }
        return { buttons: [...box.querySelectorAll('[data-term-choice]')].map((b) => b.textContent), text: box.innerText, bad, pageScroll: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      assert.deepEqual(look.buttons, ['Yes', 'No']);
      assert.match(look.text, /Render the intro/);
      // v3 question card (approved R-34998): the why sits behind the one info icon; it is there once pressed.
      assert.doesNotMatch(look.text, /This starts an export\/render/);
      await p.locator('.bot-term-ask .ask-info').click();
      assert.match(await p.locator('.bot-term-ask').innerText(), /This starts an export\/render/);
      assert.deepEqual([look.bad, look.pageScroll], [[], false]);
      await p.locator('.bot-term-ask [data-term-choice="2"]').click();
      await p.waitForFunction(() => /Sent "No"/.test(document.querySelector('.bot-term-ask .askresult')?.textContent || ''), null, { timeout: 5000 });
      assert.deepEqual(sent, [{ pane: 'terminal-x', askId: msg.askId, choice: '2' }]);
      assert.equal(await p.locator('.bot-term-ask [data-term-choice]:not([disabled])').count(), 0, 'one tap, then the buttons rest');
      if (process.env.TC_SHOT) await p.screenshot({ path: `${process.env.TC_SHOT}-termask-${width}.png` });
      assert.deepEqual(errors, []);
    }
  } finally { await browser.close(); child.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); }
});

// Noam 2026-10-24: a card read "This agent is asking permission to continue", its buttons looked
// live, and a tap only said "no longer active". A stale identity is retired; a replacement
// is rendered with its complete context before it can be answered.
test('a terminal card the terminal moved on from never looks answerable', { timeout: 90000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-termask-'));
  for (const d of ['cfg', 'home']) fs.mkdirSync(path.join(tmp, d));
  const port = await freePort(), base = `http://127.0.0.1:${port}`; // the bridge listens on 127.0.0.1 only; "localhost" can resolve to ::1
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: tmp + '/cfg', TC_HOST: '127.0.0.1', TC_BOTS_HOME: tmp + '/home', TC_NO_AGENT_HEALTH: '1' }, stdio: 'ignore' });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}/login`); break; } catch { await wait(150); } }
  const browser = await chromium.launch();
  try {
    const p = await (await browser.newContext({ viewport: { width: 390, height: 860 } })).newPage();
    const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(base + '/');
    await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await p.waitForFunction(() => document.querySelector('.fleet-tabs'), null, { timeout: 20000, polling: 250 });
    const id = await p.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Stale test' }) })).json()).bot.id);
    const opts = [{ key: 'yes', label: 'Yes, proceed' }, { key: 'no', label: 'No' }];
    const dead = { id: 'old', role: 'terminal-ask', pane: 'terminal-x', label: 'Ship steps', askId: 'a0', kind: 'permission', text: 'Allow this command?', detail: 'Push the steps update', options: opts, settled: true, at: Date.now() - 5000 };
    let live = { id: 'new', role: 'terminal-ask', pane: 'terminal-y', label: 'Build APK', askId: 'a1', kind: 'permission', text: 'Allow this command?', detail: 'Build the Android app', options: opts, at: Date.now() };
    await p.route('**/api/bot?*', async (route) => { const r = await route.fetch(); const j = await r.json(); j.messages = [...j.messages, dead, live, { id: 'historical-reminder', role: 'reminder', card: live.id, text: 'Historical unanswered reminder', at: live.at }]; await route.fulfill({ response: r, json: j }); });
    const replies = [{ stale: true, error: 'gone', current: { id: 'a2', kind: 'permission', title: 'Allow this command?', options: ['yes', 'no'] } }, { ok: true }, { stale: true, error: 'gone' }];
    const sent = [];
    await p.route('**/api/send', async (route) => { sent.push(JSON.parse(route.request().postData())); const body = replies.shift(); await route.fulfill({ status: body.ok ? 200 : 409, json: body }); });
    await p.evaluate(() => sessionStorage.setItem('termcontrol-pin-open', 'open'));  // the pinned question starts collapsed (#11 2026-10-27)
    await p.goto(base + '/#bot:' + id);
    await showAsWritten(p, '[data-term-ask="new"]');
    await p.waitForSelector('[data-term-ask="new"] [data-term-choice]', { timeout: 15000 });
    const old = await p.evaluate(() => { const b = document.querySelector('[data-term-ask="old"]'); return { ended: b.classList.contains('ended'), live: b.querySelectorAll('[data-term-choice]:not([disabled])').length, text: b.innerText }; });
    assert.equal(old.ended, true);
    assert.equal(old.live, 0, 'an ended card has no live buttons');
    assert.doesNotMatch(old.text, /Push the steps update/, 'ended prompts collapse to a short status line');
    assert.match(old.text, /No longer open in the terminal/);
    // A new ID can describe a different command even when its generic title and keys match.
    // Retire the old pinned card; only a fresh full-context card may answer the replacement.
    await p.locator('[data-term-ask="new"] [data-term-choice="yes"]').click();
    await p.waitForFunction(() => !document.querySelector('.wait-home .bot-term-ask'), null, { timeout: 5000 });
    assert.equal(sent.length, 1, 'stale buttons never silently target a replacement prompt');
    live = { ...live, askId: 'a2', detail: 'A different command with the same generic title' };
    await showAsWritten(p, '[data-term-ask="new"]');
    await p.waitForSelector('[data-term-ask="new"][data-ask="a2"] [data-term-choice="yes"]');
    await p.locator('[data-term-ask="new"][data-ask="a2"] [data-term-choice="yes"]').click();
    await p.waitForFunction(() => /Sent/.test(document.querySelector('[data-term-ask="new"] .askresult')?.textContent || ''), null, { timeout: 5000 });
    assert.deepEqual(sent.map((s) => s.askId), ['a1', 'a2']);
    live = { ...live, id: 'close-while-visible', askId: 'a3' };
    await showAsWritten(p, '[data-term-ask="close-while-visible"]');
    await p.waitForSelector('[data-term-ask="close-while-visible"] [data-term-choice="yes"]');
    live.promptState = 'unknown';
    await p.waitForFunction(() => !document.querySelector('.wait-home .bot-term-ask') && /Checking whether/.test(document.querySelector('[data-term-ask="close-while-visible"]')?.textContent || ''));
    assert.equal(await p.locator('.reminder-jump').count(), 0, 'unknown prompts cannot advertise an answer action');
    live.promptState = 'active';
    assert.ok(await openWaitingSheet(p, '[data-term-ask="close-while-visible"]'), 'an open prompt waits in the one sheet again');
    live.settled = true;
    await p.waitForFunction(() => !document.querySelector('.wait-home .bot-term-ask') && document.querySelector('[data-term-ask="close-while-visible"]')?.classList.contains('ended'));
    assert.equal(await p.locator('.bot-reminder').count(), 0, 'S2.161 C: a reminder is never a chat line (the record keeps it)');
    assert.equal(await p.locator('.reminder-jump').count(), 0, 'settled history has no misleading answer link');
    live = { ...live, id: 'stale-closed', askId: 'a4', settled: false };
    await showAsWritten(p, '[data-term-ask="stale-closed"]');
    await p.waitForSelector('[data-term-ask="stale-closed"] [data-term-choice="yes"]');
    await p.locator('[data-term-ask="stale-closed"] [data-term-choice="yes"]').click();
    await p.waitForFunction(() => !document.querySelector('.wait-home .bot-term-ask'));
    await wait(2300); // A late poll with the original card cannot resurrect its waiting banner.
    assert.equal(await p.locator('.wait-home .bot-term-ask').count(), 0);
    assert.deepEqual(sent.map((s) => s.askId), ['a1', 'a2', 'a4']);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); child.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); }
});
