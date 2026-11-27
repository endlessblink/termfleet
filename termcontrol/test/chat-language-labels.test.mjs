// S2.96 (Noam R-26015, 10 Nov screenshot): in a chat he writes in Hebrew, the labels around the question card were English
// ("Write my own answer", "Already answered", "Your answers", "Worked · 1 steps") because labels followed the app-wide
// setting. Labels inside a chat follow that chat's language.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const repo = path.resolve('.');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('labels inside a chat follow the chat language: Hebrew chat gets Hebrew labels, English chat keeps English, in an English app', { timeout: 150000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-chatlang-')); for (const d of ['cfg', 'home']) fs.mkdirSync(path.join(tmp, d));
  const port = 8900 + Math.floor(Math.random() * 200), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: tmp + '/cfg', TC_HOST: '127.0.0.1', TC_BOTS_HOME: tmp + '/home', TC_NO_AGENT_HEALTH: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { await fetch(`${base}/login`); break; } catch { await wait(150); } }
  const browser = await chromium.launch();
  try {
    const p = await (await browser.newContext({ viewport: { width: 1100, height: 860 }, locale: 'en-US' })).newPage();
    await p.goto(base + '/');
    await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await p.waitForFunction(() => document.querySelector('.fleet-tabs') && window.__tc?.chatLocaleOf, null, { timeout: 20000, polling: 250 });
    assert.deepEqual(await p.evaluate(() => [window.__tc.chatLocaleOf([{ role: 'operator', text: 'hello' }, { role: 'bot', text: 'שלום' }, { role: 'operator', text: 'כן, מכות אמינות' }]), window.__tc.chatLocaleOf([{ role: 'operator', text: 'כן' }, { role: 'operator', text: 'go ahead' }]), window.__tc.chatLocaleOf([])]), ['he', 'en', null]);
    // TF-225 (coach chat 27 Nov): a routine's or the system's English instruction is not his message; labels follow what he typed.
    assert.deepEqual(await p.evaluate(() => [
      window.__tc.chatLocaleOf([{ role: 'operator', origin: 'owner', text: 'כבר פירטתי ארוחות בעבר' }, { role: 'operator', origin: 'system', text: 'Animation reminder for Noam. Read-only count.' }]),
      window.__tc.chatLocaleOf([{ role: 'operator', origin: 'owner', text: 'מה המצב?' }, { role: 'operator', origin: 'routine', routine: { id: 'r' }, text: 'Daily check: report the count.' }]),
      window.__tc.chatLocaleOf([{ role: 'operator', origin: 'owner', text: 'please check' }, { role: 'operator', origin: 'agent', text: 'בדיקה' }]),
      window.__tc.chatLocaleOf([{ role: 'operator', origin: 'system', text: 'Only a routine wrote here.' }])]), ['he', 'he', 'en', null], 'chat labels follow only what he typed');
    const id = await p.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Language test' }) })).json()).bot.id);
    const t0 = Date.now() - 100000;
    let hebrew = true;
    const rows = () => [
      { id: 'o1', role: 'operator', text: hebrew ? 'כן, מכות ומשקל אמינים ושימוש יצירתי בסביבה' : 'yes, believable hits and weight', at: t0 },
      { id: 'q1', role: 'bot', text: hebrew ? 'הקרב יהיה בעל משקל.' : 'The fight will have weight.', at: t0 + 100, question: { text: hebrew ? 'כמה חמורות הפציעות?' : 'How serious should the injuries be?', options: hebrew ? ['כאב ותשישות', 'אכזרי'] : ['Pain and exhaustion', 'Brutal'] } },
    ];
    await p.route('**/api/bot?*', async (route) => { try { const r = await route.fetch(); const j = await r.json(); j.messages = rows(); await route.fulfill({ response: r, json: j }); } catch {} });
    await p.goto(base + '/#bot:' + id);
    await p.waitForSelector('.bot-question', { timeout: 15000 });
    const he = await p.locator('.bot-question').innerText();
    assert.doesNotMatch(he, /Write my own answer|Already answered/, 'no English labels on a Hebrew chat\'s card');
    assert.match(he.replace(/כמה חמורות הפציעות\?|כאב ותשישות|אכזרי/g, ''), /[֐-׿]{3,}/, 'the card\'s own labels are Hebrew');
    hebrew = false;
    await p.reload(); await p.waitForSelector('.bot-question', { timeout: 15000 });
    await p.waitForFunction(() => /How serious/.test(document.querySelector('.bot-question')?.innerText || ''), null, { timeout: 15000 });
    const en = await p.locator('.bot-question').innerText();
    assert.doesNotMatch(en, /[֐-׿]/, 'an English chat keeps English labels');
  } finally { await browser.close(); child.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
});
