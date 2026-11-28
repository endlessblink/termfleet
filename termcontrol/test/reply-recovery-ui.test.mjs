import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { Bots } from '../bridge/bots.mjs';

test('phone and desktop preserve complete prompts and rejected drafts with working copy after reload and reconnect', { timeout: 60000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-reply-recovery-ui-'));
  const configDir = path.join(dir, 'config'), botsHome = path.join(dir, 'home');
  fs.mkdirSync(configDir); fs.mkdirSync(botsHome);
  const port = 19000 + Math.floor(Math.random() * 1000), base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: configDir, TC_HOST: '127.0.0.1', TC_BOTS_HOME: botsHome, TC_NO_AGENT_HEALTH: '1', TC_NO_WATCHDOG: '1', TC_PAUSE_AUTOMATIC_ACTIONS: '1' }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
    browser = await chromium.launch({ headless: true });
    const p = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
    await p.addInitScript(() => {
      localStorage.setItem('termcontrol-fleet-tab', 'bots');
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.__copied.push(text); } }, configurable: true });
    });
    await p.goto(base);
    await p.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'synthetic-password'; document.querySelector('form').requestSubmit(); });
    await p.waitForSelector('.bots-home');
    const created = await p.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Reply recovery fixture' }) })).json()));
    assert.ok(created.bot, JSON.stringify({ created, files: fs.readdirSync(configDir, { recursive: true }) }));
    const id = created.bot.id;
    const bots = new Bots({ dir: path.join(configDir, 'bots') });
    const prompt = '```text\nGoal: Preserve the entire requested prompt\nTask: Keep this literal\n' + 'Every original instruction survives reload and reconnect.\n'.repeat(180) + '[done: R-123]\n```';
    const entry = bots.append(id, { role: 'bot', text: prompt });
    const rejected = bots.holdReply(id, { draft: prompt, reason: 'The delivered version could not be verified; verify the affected route before claiming completion.', stage: 'fixture' });
    for (const width of [1440, 390]) {
      await p.setViewportSize({ width, height: 1050 });
      await p.goto(base + '/#bot:' + id);
      for (const connection of ['initial', 'reload', 'reconnect']) {
        if (connection === 'reload') await p.reload();
        if (connection === 'reconnect') {
          await p.context().setOffline(true);
          await p.context().setOffline(false);
          await p.reload();
        }
        const message = p.locator(`[data-mid="${entry.id}"]`);
        await message.waitFor();
        assert.equal(await message.locator('[data-copy-text]').getAttribute('data-copy-text'), prompt);
        assert.equal(await message.locator('pre').first().textContent(), prompt.slice(prompt.indexOf('\n') + 1, prompt.lastIndexOf('```')));
        await message.locator('.message-menu > summary').click();
        await message.locator('.copy-message:not([data-copy-source])').click();
        assert.equal(await p.evaluate(() => window.__copied.at(-1)), prompt);
        const held = p.locator(`[data-mid="${rejected.id}"]`);
        await held.waitFor();
        assert.match(await held.locator('.bubble').innerText(), /could not be verified/);
        await held.locator('.message-menu > summary').click();
        const original = held.locator('.message-details').filter({ has: p.locator('[data-copy-source]') });
        await original.locator('summary').click();
        assert.equal(await original.locator('pre').innerText(), prompt);
        await original.locator('[data-copy-source]').click();
        assert.equal(await p.evaluate(() => window.__copied.at(-1)), prompt);
        assert.equal(await p.locator(`[data-mid="${entry.id}"]`).count(), 1);
        assert.equal(await p.locator(`[data-mid="${rejected.id}"]`).count(), 1);
      }
      if (process.env.TC_SHOT_DIR) {
        fs.mkdirSync(process.env.TC_SHOT_DIR, { recursive: true });
        await p.screenshot({ path: path.join(process.env.TC_SHOT_DIR, `reply-recovery-${width}.png`), fullPage: true });
      }
    }
  } finally {
    await browser?.close(); server.kill('SIGTERM');
    await new Promise(resolve => server.exitCode !== null ? resolve() : server.once('exit', resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
