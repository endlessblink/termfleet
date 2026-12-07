// S2.99 parts 2-4 (Noam 10 Nov, by button; mockup docs/design/quiet-bot-chat-2026-11-10): open questions are shown under the latest
// answer one at a time with "1 of 2", the bottom is one thin "questions waiting" line, and a working sign shows right after his message.
import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import test from 'node:test';
import assert from 'node:assert/strict';
import { openWaiting as openWaitingSheet } from './fixtures/waiting-home.mjs';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const repo = path.resolve('.'), shots = process.env.TC_SHOTS_DIR || '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('two open questions: one card under the latest answer with "1 of 2", a thin waiting line, no repeated question box; then a working sign after his message', { timeout: 150000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-quietq-')); for (const d of ['cfg', 'home']) fs.mkdirSync(path.join(tmp, d));
  const port = 9300 + Math.floor(Math.random() * 200), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: tmp + '/cfg', TC_HOST: '127.0.0.1', TC_BOTS_HOME: tmp + '/home', TC_NO_AGENT_HEALTH: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { await fetch(`${base}/login`); break; } catch { await wait(150); } }
  const browser = await chromium.launch();
  try {
    const p = await (await browser.newContext({ viewport: { width: 1000, height: 860 }, locale: 'en-US' })).newPage();
    const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(base + '/');
    await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await p.waitForFunction(() => document.querySelector('.fleet-tabs'), null, { timeout: 20000, polling: 250 });
    const id = await p.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'pc-helper test' }) })).json()).bot.id);
    const t0 = Date.now() - 600000;
    let rows = [
      { id: 'o1', role: 'operator', text: 'check the scan and the Claude update', at: t0 },
      { id: 'q1', role: 'bot', text: 'The scan finished.', at: t0 + 100, question: { text: 'Is the fast scan enough?', options: ['Yes, that is enough', 'No, scan everything again'] } },
      { id: 'q2', role: 'bot', text: 'Claude was updated.', at: t0 + 200, question: { text: 'What is Claude showing now?', options: ['No update notice', 'Update notice remains'] } },
      { id: 'b3', role: 'bot', text: 'The scan and the Claude update are both stuck on two answers from you.', at: t0 + 300 },
    ];
    await p.route('**/api/bot?*', async (route) => { try { const r = await route.fetch(); const j = await r.json(); j.messages = rows; await route.fulfill({ response: r, json: j }); } catch {} });
    await p.goto(base + '/#bot:' + id);
    // S2.161 C (decision A, 7 Dec) replaces where S2.99 drew it: the thin line is the one line above the message box, and the card
    // opens inside that sheet, still one at a time with its "1 of 2" and never above the latest answer.
    await p.waitForSelector('.wait-home .wm-rest', { timeout: 15000 }); await wait(500);
    const thin = (await p.locator('.wait-home .wm-rest').innerText()).replace(/[◆‹]/g, '').trim();
    await openWaitingSheet(p, '.bot-question');
    const seen = await p.evaluate(() => { const cards = [...document.querySelectorAll('.bot-question:not(.answered)')], last = [...document.querySelectorAll('article.msg.assistant')].at(-1), card = cards[0];
      return { cards: cards.length, text: card?.innerText || '', count: document.querySelector('.wait-home .wm-pos')?.innerText, under: Boolean(last && card && (last.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING)), inHome: Boolean(card?.closest('.wait-home')), helpShown: [...document.querySelectorAll('[data-help-open]')].some((b) => b.offsetParent) }; });
    assert.equal(seen.cards, 1, 'one question at a time');
    assert.match(seen.text, /Is the fast scan enough\?/, 'the oldest open question first');
    assert.equal(seen.count, '1 of 2');
    assert.ok(seen.under && seen.inHome, 'the card sits in the one sheet above the message box, never above the latest answer');
    assert.equal(thin, '2 waiting for you');
    assert.equal(seen.helpShown, false, 'no box repeating the question at the bottom');
    if (shots) await p.screenshot({ path: `${shots}/quiet-chat-questions.png` });
    rows = [...rows, { id: 'o9', role: 'operator', text: 'and one more thing', at: Date.now() - 2000 }, { id: 'n9', role: 'note', text: 'ההודעה התקבלה.', at: Date.now() - 1900 }];
    await p.reload(); await p.waitForSelector('.busyline', { timeout: 15000 });
    await p.waitForFunction(() => { const b = document.querySelector('.busyline'); return b && !b.classList.contains('idle'); }, null, { timeout: 15000 });
    assert.match(await p.locator('.busyline .busytext').innerText(), /Working…|Thinking|Getting started/, 'a working sign right after his message, with no reply yet');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); child.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
});
