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

test('desktop bot renders a compact matching feed and composer with a quiet send action', { timeout: 120000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-own-ui-'));
  for (const d of ['cfg', 'home']) fs.mkdirSync(path.join(tmp, d));
  fs.writeFileSync(path.join(tmp, 'cfg', 'automatic-actions.paused'), 'isolated fixture');
  const port = 7600 + Math.floor(Math.random() * 300), base = `http://localhost:${port}`;
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: tmp + '/cfg', TC_HOST: '127.0.0.1', TC_BOTS_HOME: tmp + '/home', TC_NO_AGENT_HEALTH: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}/login`); break; } catch { await wait(150); } }
  const browser = await chromium.launch();
  try {
    for (const [phone, width] of [[false, 1400]]) {
      const p = await (await browser.newContext({ viewport: { width, height: 860 }, hasTouch: phone, isMobile: phone })).newPage();
      const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
      await p.goto(base + '/');
      await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
      await p.waitForFunction(() => document.querySelector('.fleet-tabs'), null, { timeout: 20000, polling: 250 });
      const id = await p.evaluate(async () => { const have = (await (await fetch('/api/bots')).json()).bots.find((b) => b.name === 'Own test'); if (have) return have.id; return (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Own test' }) })).json()).bot.id; });
      const sent = [], t0 = Date.now() - 100000;
      // an older card, then an unrelated message from Noam, then a newer card
      const extra = [{ id: 'q1', role: 'bot', text: '', question: { text: 'How should work spread across several bots be managed?', options: ['One manager bot', 'Group chat of bots'], recommended: 0, link:'https://example.test/compare' }, at: t0 }, { id: 'o0', role: 'operator', text: 'something unrelated', at: t0 + 500 }, { id: 'q2', role: 'bot', text: '', question: { text: 'Ship today?', options: ['Yes', 'No'], recommended: 0 }, at: t0 + 900 }];
      await p.route('**/api/bot?*', async (route) => { try { const r = await route.fetch(); const j = await r.json(); j.messages = [...extra, ...sent.map((s, i) => ({ id: 's' + i, role: 'operator', text: s.text, answerTo: s.answerTo, at: t0 + 5000 + i }))]; await route.fulfill({ response: r, json: j }); } catch {} });
      await p.route('**/api/bot/send', async (route) => { sent.push(JSON.parse(route.request().postData())); await route.fulfill({ json: { ok: true } }); });
      await p.goto(base + '/#bot:' + id);
      await openWaitingSheet(p, "[data-qid=\"q1\"] .bot-q-own");
      await p.waitForSelector('[data-qid="q1"] .bot-q-own', { timeout: 15000 });
      const size = await p.evaluate(() => {
        const c=document.querySelector('.bot-composer'),f=document.querySelector('.bot-feed');
        return {composer:c.getBoundingClientRect().width, feed:f.getBoundingClientRect().width,
                round:getComputedStyle(c).borderRadius,
                background:getComputedStyle(c.querySelector('button.send')).backgroundColor};
      });
      assert.ok(size.composer<=640 && size.feed<=640,JSON.stringify(size));
      assert.equal(size.round,'14px');
      assert.equal(size.background,'rgba(0, 0, 0, 0)');
      const compare=p.locator('[data-qid="q1"] .bot-q-link');
      assert.equal(await compare.getAttribute('href'),'https://example.test/compare');
      assert.match(await compare.getAttribute('rel'),/noopener/);
      assert.ok(await compare.locator('.compare-icon').isVisible());
      assert.equal(await compare.locator('.compare-text').isVisible(),false);
      assert.equal(await compare.evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');

      if (phone) await p.tap('[data-qid="q1"] .bot-q-own'); else await p.click('[data-qid="q1"] .bot-q-own');
      assert.equal(await p.evaluate(() => document.activeElement === document.querySelector('[data-qid="q1"] .bot-q-write textarea')), true, 'the box opens inside the card and has the cursor');
      const words = 'למה לא שתי האופציות? manager + group';
      await p.keyboard.type(words);
      await wait(2600);   // a live refresh passes while typing
      const box = await p.evaluate(() => { const t = document.querySelector('[data-qid="q1"] .bot-q-write textarea'); return { value: t.value, dir: getComputedStyle(t).direction, focused: document.activeElement === t }; });
      assert.deepEqual(box, { value: words, dir: 'rtl', focused: true }, 'the words survive a refresh, right-to-left');
      if (phone) {
        const input=p.locator('[data-qid="q1"] .bot-q-write textarea');
        for (const height of [450,860,450]) {
          await p.setViewportSize({width,height}); await input.focus();
          assert.equal(await input.inputValue(),words);
        }
        const submit=p.locator('[data-qid="q1"] .bot-q-write [type=submit]');
        await submit.click();
        await p.setViewportSize({width,height:860});
      } else await p.keyboard.press('Enter');
      await p.waitForFunction(() => document.querySelector('[data-qid="q1"]')?.classList.contains('answered'), null, { timeout: 10000, polling: 200 });
      assert.deepEqual(sent.map((s) => ({ text: s.text, answerTo: s.answerTo })), [{ text: words, answerTo: 'q1' }]);
      const card = await p.evaluate(() => ({ mine: document.querySelector('[data-qid="q1"] .bot-q-mine')?.innerText, newerOpen: !document.querySelector('[data-qid="q2"]').classList.contains('answered') }));
      assert.match(card.mine, /למה לא שתי האופציות/);
      assert.equal(card.newerOpen, true, 'answering one card leaves the other open');
      assert.deepEqual(errors, []);
      const resolve=[];
      await p.route('**/api/bot/question/resolve', async route => {
        resolve.push(route.request().postDataJSON()); await route.fulfill({json:{ok:true}});
      });
      const receipt=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/bot/question/resolve'&&r.ok());
      await p.locator('[data-qid="q2"] [data-resolve-question]').click();
      await receipt;
      assert.deepEqual(resolve.map(x=>x.questionId),['q2']);
      assert.equal(sent.length,1,'marking answered never sends a second reply');
      await p.unrouteAll({ behavior: 'ignoreErrors' });
    }
  } finally { await browser.close(); child.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); }
});
