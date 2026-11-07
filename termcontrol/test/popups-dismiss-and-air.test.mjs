import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

// Owner 2026-11-07: "I can't click out of popups" and "everything feels too squashed together, no air to breathe".
// The bell popup must close on a press outside it or on Escape, and the bot list rows must have room (>= 70px tall).
async function harness(run) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-popups-'));
  const config = path.join(tmp, 'config'), home = path.join(tmp, 'home');
  fs.mkdirSync(config); fs.mkdirSync(home);
  const listener = net.createServer(); await new Promise(r => listener.listen(0, '127.0.0.1', r)); const port = listener.address().port; await new Promise(r => listener.close(r));
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { env: { ...process.env, TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: config, TC_BOTS_HOME: home, TC_NO_AGENT_STATUS: '1' }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
    const bots = ['a', 'b', 'c'].map((n, i) => ({ id: String(i).repeat(12), name: n + '-bot', state: 'idle', provider: 'claude' }));
    await page.route('**/api/bots', r => r.request().method() !== 'GET' ? r.continue() : r.fulfill({ contentType: 'application/json', body: JSON.stringify({ botBatch: true, bots, groups: [], archived: [], providers: ['claude', 'codex'], models: { claude: [], codex: [] } }) }));
    await page.goto(base);
    await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await page.waitForSelector('.bots-home .bot-row', { timeout: 20000 });
    await run(page);
  } finally { await browser?.close(); child.kill('SIGTERM'); }
}

test('the bell popup closes on a press outside it and on Escape', { timeout: 60000 }, () => harness(async (page) => {
  await page.click('.waiting-panel>summary');
  assert.equal(await page.evaluate(() => document.querySelector('.waiting-panel').open), true);
  await page.mouse.click(700, 500);
  assert.equal(await page.evaluate(() => document.querySelector('.waiting-panel').open), false, 'outside press closes it');
  await page.click('.waiting-panel>summary');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.querySelector('.waiting-panel').open), false, 'Escape closes it');
}));

test('bot list rows have room to breathe', { timeout: 60000 }, () => harness(async (page) => {
  const heights = await page.evaluate(() => [...document.querySelectorAll('.bots-home .bot-row')].map(e => e.getBoundingClientRect().height));
  assert.ok(heights.length >= 3 && heights.every(h => h >= 70), `rows are at least 70px tall, got ${heights}`);
}));
