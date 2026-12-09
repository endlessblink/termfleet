// Noam 2026-10-21 (politic-figther_dev chat): "ה go ahead היה צריך להיות כפתור". A bot ended
// with "Waiting for Noam: your go-ahead to start the sample from the interview." and he had to
// type "Go ahead". Now a bot message that ends waiting for his go-ahead/approval (and has no
// question card) shows "Go ahead" / "Not yet" under it; a tap sends that text as his own plain
// message to that bot, once only; the buttons settle after a tap or once he has replied.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import './english-interface.mjs';   // written before the one-language switch: it checks the English interface
import { spawnBridge } from './bridge-harness.mjs';
import { openWaiting as openWaitingSheet } from './fixtures/waiting-home.mjs';   // S2.161 C: open cards live in the one waiting sheet
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shots = process.env.TC_SHOTS_DIR || '';

test('the recommended dot never sits over the option text, in Hebrew or English', { timeout: 150000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-goahead-'));
  for (const d of ['cfg', 'home']) fs.mkdirSync(path.join(tmp, d));
  const port = 7900 + Math.floor(Math.random() * 300), base = `http://127.0.0.1:${port}`;
  const child = spawnBridge({ env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: tmp + '/cfg', TC_HOST: '127.0.0.1', TC_BOTS_HOME: tmp + '/home', TC_NO_AGENT_HEALTH: '1' } });
  for (let i = 0; i < 80; i++) { try { await fetch(`${base}/login`); break; } catch { await wait(150); } }
  const browser = await chromium.launch();
  try {
    for (const [phone, width] of [[true, 390], [false, 1400]]) {
      const p = await (await browser.newContext({ viewport: { width, height: 860 }, hasTouch: phone, isMobile: phone })).newPage();
      const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
      await p.goto(base + '/');
      await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
      await p.waitForFunction(() => document.querySelector('.fleet-tabs'), null, { timeout: 20000, polling: 250 });
      const id = await p.evaluate(async () => { const have = (await (await fetch('/api/bots')).json()).bots.find((b) => b.name === 'Go ahead test'); if (have) return have.id; return (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Go ahead test' }) })).json()).bot.id; });
      const sent = [], t0 = Date.now() - 100000;
      const extra = [{ id: 'q1', role: 'bot', text: 'שאלה', question: { text: 'האם הסרטון הארוך ימשיך את הסיפור הקיים?', options: ['כן, להרחיב את אותו סיפור', 'עוד לא החלטתי'], recommended: 0 }, at: t0 + 100 },
        { id: 'q2', role: 'bot', text: 'Question', question: { text: 'Which video would you like to change?', options: ['I will share a link', 'I will describe the video'], recommended: 0 }, at: t0 + 200 }];

      await p.route('**/api/bot?*', async (route) => { try { const r = await route.fetch(); const j = await r.json(); j.messages = [...extra, ...[].map((s, i) => ({ id: 's' + i, role: 'operator', text: s.text, at: t0 + 5000 + i }))]; await route.fulfill({ response: r, json: j }); } catch {} });
      await p.goto(base + '/#bot:' + id);
      // S2.161 C: open question cards are no longer drawn in the chat; each opens in the one waiting sheet, one matter at a
      // time. Step to each question there and measure its recommended answer where he sees it.
      const gaps = [];
      for (const qid of ['q1', 'q2']) {
        const sel = `.bot-question[data-qid="${qid}"] .bot-q-opts button.recommended`;
        assert.ok(await openWaitingSheet(p, sel), `question ${qid} with its recommended answer shows in the waiting sheet`);
        gaps.push(...await p.evaluate((s) => [...document.querySelectorAll(`.wait-home ${s}`)].filter((b) => b.getClientRects().length).map((b) => { const r = document.createRange(); r.selectNodeContents(b.firstChild); const t = r.getBoundingClientRect(), bb = b.getBoundingClientRect(), rtl = getComputedStyle(b).direction === 'rtl'; return { rtl, gap: rtl ? (bb.right - 12) - t.right : t.left - (bb.left + 12) }; }), sel));
      }
      assert.equal(gaps.length, 2, 'both recommended answers are measured');
      console.log('DOT_GAPS', JSON.stringify(gaps));
      for (const g of gaps) assert.ok(g.gap >= 0, `the dot must not sit over the text (${JSON.stringify(g)})`);
      assert.ok(gaps.some((g) => g.rtl) && gaps.some((g) => !g.rtl), 'both a right-to-left and a left-to-right option are measured');
    }
  } finally { await browser.close(); child.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); }
});
