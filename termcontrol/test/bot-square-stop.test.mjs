// Noam 2026-10-31: "the square button" — while the bot works and nothing is typed, the send arrow becomes
// a square Stop that halts the generation; typing something brings the normal send arrow back.
import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const repo = path.resolve('.');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('send arrow becomes the square Stop while the bot works, and Stop reaches the bridge', { timeout: 120000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-square-'));
  const configDir = path.join(tmp, 'cfg'), botsHome = path.join(tmp, 'home');
  for (const d of [configDir, botsHome]) fs.mkdirSync(d, { recursive: true });
  const port = 7900 + Math.floor(Math.random() * 600), base = `http://localhost:${port}`;
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: configDir, TC_HOST: '127.0.0.1', TC_BOTS_HOME: botsHome, TC_NO_AGENT_HEALTH: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}/login`); break; } catch { await wait(150); } }
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const p = await context.newPage();
    const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
    await p.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
    await p.goto(base + '/');
    await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await p.waitForFunction(() => document.querySelector('.bots-home'), null, { timeout: 20000, polling: 250 });
    const id = await p.evaluate(async () => { const r = await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Square test' }) }); return (await r.json()).bot.id; });
    let working = true;
    let mode = 'working';
    const stops = [];
    await p.route(/\/api\/bot\?id=/, async (route) => {
      const response = await route.fetch().catch(() => null); if (!response) return route.abort().catch(() => {});
      const data = await response.json();
      Object.assign(data.bot, { state: mode === 'pending' || mode === 'thinking' ? 'pending' : working ? 'working' : 'idle', activity: mode === 'thinking' ? 'Thinking' : null });
      if (mode === 'pending') data.messages = [{ id: 'm1', role: 'bot', text: 'earlier answer', at: 1_700_000_000_000 }, { id: 'm2', role: 'operator', text: 'test', at: 1_700_000_100_000 }];
      await route.fulfill({ response, json: data }).catch(() => {});
    });
    await p.route(/\/api\/bot\/stop/, async (route) => { stops.push(route.request().postDataJSON()); working = false; await route.fulfill({ json: { ok: true } }); });
    await p.goto(base + '/#bot:' + id);
    await p.waitForSelector('.composer .send', { timeout: 15000 });
    // Working and nothing typed: the square Stop.
    await p.waitForFunction(() => document.querySelector('.composer .send.stopping'), null, { timeout: 15000 });
    const stopping = await p.evaluate(() => { const b = document.querySelector('.composer .send'); return { label: b.getAttribute('aria-label'), disabled: b.disabled, square: b.querySelector('path')?.getAttribute('d') }; });
    assert.equal(stopping.label, 'Stop');
    assert.equal(stopping.disabled, false);
    assert.match(stopping.square, /^M7 7h10v10H7z/);
    // Typing brings the normal send arrow back (a new message, not a stop).
    await p.fill('.composer textarea', 'one more thing');
    await p.waitForFunction(() => !document.querySelector('.composer .send.stopping'), null, { timeout: 5000 });
    assert.equal(await p.evaluate(() => document.querySelector('.composer .send').getAttribute('aria-label')), 'Send');
    await p.fill('.composer textarea', '');
    await p.waitForFunction(() => document.querySelector('.composer .send.stopping'), null, { timeout: 5000 });
    // Pressing the square stops the generation through the existing bridge route.
    await p.click('.composer .send.stopping');
    await p.waitForFunction(() => !document.querySelector('.composer .send.stopping'), null, { timeout: 15000 });
    assert.deepEqual(stops, [{ id }]);
    // Pending state (open tasks) with a message of his that has no reply yet: the bot counts as busy, so the square shows.
    mode = 'pending'; working = false;
    await p.waitForFunction(() => document.querySelector('.composer .send.stopping') && document.querySelector('.bot-avatar.head.working'), null, { timeout: 15000 });
    // Even only thinking (activity set, nothing unanswered): the square shows.
    mode = 'thinking';
    await p.route(/\/api\/bot\?id=/, async (route) => { const response = await route.fetch().catch(() => null); if (!response) return route.abort().catch(() => {}); const data = await response.json(); Object.assign(data.bot, { state: 'pending', activity: 'Thinking' }); data.messages = [{ id: 'm1', role: 'operator', text: 'hi', at: 1_700_000_000_000 }, { id: 'm2', role: 'bot', text: 'ok', at: 1_700_000_100_000 }]; await route.fulfill({ response, json: data }).catch(() => {}); });
    await p.waitForFunction(() => document.querySelector('.composer .send.stopping'), null, { timeout: 15000 });
    assert.deepEqual(errors, []);
  } finally { await browser.close().catch(() => {}); child.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); }
});
