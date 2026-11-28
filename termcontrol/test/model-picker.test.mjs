import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

// D93: a pill in the bot composer opens "Select model"; picking a model or an effort changes the bot; the pill follows.
test('model pill opens the Select model sheet, an effort tap changes the bot and the pill shows it', { timeout: 60000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-picker-')); const config = path.join(tmp, 'config'), home = path.join(tmp, 'home'); fs.mkdirSync(config); fs.mkdirSync(home);
  const l = net.createServer(); await new Promise(r => l.listen(0, '127.0.0.1', r)); const port = l.address().port; await new Promise(r => l.close(r));
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { env: { ...process.env, TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: config, TC_BOTS_HOME: home, TC_NO_AGENT_STATUS: '1', TC_PROVIDER_STATE_FILE: path.join(config, 'bots', 'provider-state.json') }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
    await page.goto(base);
    await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await page.waitForSelector('.bots-home');
    const bot = await page.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Picker bot' }) })).json()).bot);
    await page.reload();
    await page.locator(`[data-bot="${bot.id}"]`).click();
    await page.waitForSelector('.bot-model-pill');
    await page.waitForFunction(() => /Claude/.test(document.querySelector('.bot-model-pill')?.textContent || ''), null, { timeout: 15000 });
    await page.locator('.bot-model-pill').click();
    await page.waitForSelector('.mp-sheet');
    const sheet = await page.locator('.mp-sheet').innerText();
    assert.match(sheet, /Select model/); assert.match(sheet, /Sonnet/); assert.match(sheet, /Effort/);
    assert.doesNotMatch(sheet, /Haiku/, 'only relevant models');
    // Back closes the sheet and leaves us in the same chat (phone Back button)
    const hashBefore = await page.evaluate(() => location.hash);
    await page.goBack();
    await page.waitForSelector('.mp-wrap', { state: 'detached', timeout: 5000 });
    assert.equal(await page.evaluate(() => location.hash), hashBefore, 'still in the same chat');
    assert.equal(await page.locator('.bot-model-pill').count(), 1, 'the chat composer is still there');
    await page.locator('.bot-model-pill').click();
    await page.waitForSelector('.mp-sheet');
    await page.locator('.mp-eff[data-e="high"]').click();
    await page.waitForSelector('.mp-wrap', { state: 'detached' });
    const effort = await page.evaluate(async (id) => (await (await fetch('/api/bots')).json()).bots.find(b => b.id === id).effort, bot.id);
    assert.equal(effort, 'high');
    await page.waitForFunction(() => /High/.test(document.querySelector('.bot-model-pill')?.textContent || ''), null, { timeout: 15000 });
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); child.kill('SIGTERM'); }
});
