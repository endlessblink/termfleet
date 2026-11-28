import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { Bots } from '../bridge/bots.mjs';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { freePort } from './fixtures/free-port.mjs';

test('phone and desktop retain the exact helper finish row and copyable report through reload and reconnect', { timeout: 60000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-helper-finished-ui-'));
  const config = path.join(root, 'config'), home = path.join(root, 'home');
  fs.mkdirSync(config); fs.mkdirSync(home);
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { env: { ...process.env,
    TC_PORT: String(port), TC_CONFIG_DIR: config, TC_HOST: '127.0.0.1', TC_BOTS_HOME: home,
    TC_NO_AGENT_HEALTH: '1', TC_NO_WATCHDOG: '1', TC_PAUSE_AUTOMATIC_ACTIONS: '1' }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise(resolve => setTimeout(resolve, 100)); } }
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
    await page.addInitScript(() => {
      localStorage.setItem('termcontrol-fleet-tab', 'bots');
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.__copied.push(text); } }, configurable: true });
    });
    await page.goto(base);
    await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'synthetic-password'; document.querySelector('form').requestSubmit(); });
    await page.waitForSelector('.bots-home');
    const created = await page.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Helper finish fixture' }) })).json()));
    assert.ok(created.bot);
    const id = created.bot.id, bots = new Bots({ dir: path.join(config, 'bots') });
    bots.drain = () => { throw Error('Fixture observation cannot execute a provider'); };
    bots.append(id, { role: 'operator', id: 'fixture-owner', text: 'Review this helper turn.' });
    const pane = { id: 'fixture-worker', provider: 'codex', sessionId: 'fixture-session', alive: true, state: 'working', turn: 'idle', producing: true };
    fs.writeFileSync(path.join(bots.folder(id), 'helpers.json'), JSON.stringify([{ paneId: pane.id, provider: pane.provider, at: 1, followed: true,
      completionEnrollment: { source: 'fixture-lifecycle', cursor: 0 } }]));
    await checkBotEvents({ bots, seen: new Map(), panes: [pane], readAsk: async () => null,
      readCompletion: () => ({ source: 'fixture-lifecycle', cursor: 10, activeTurn: null,
        completions: [{ turnId: 'fixture-ended-turn', cursor: 10, source: 'fixture-lifecycle:10', result: 'Synthetic helper result' }] }) });
    const row = bots.messages(id).find(item => item.system === 'finished' && item.pane === pane.id);
    assert.ok(row?.helperCompletionId, 'UI fixture must use the actual accepted lifecycle projection');
    const reportText = 'Synthetic helper report: the turn ended; its result remains unverified.\n\n```text\n[done: R-123]\nThis is literal report data.\n```';
    const report = bots.append(id, { role: 'bot', text: reportText });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1050 });
      await page.goto(base + '/#bot:' + id);
      for (const connection of ['initial', 'reload', 'reconnect']) {
        if (connection === 'reload') await page.reload();
        if (connection === 'reconnect') { await page.context().setOffline(true); await page.context().setOffline(false); await page.reload(); }
        // Approved chat design (17 Nov): the finished turn is drawn once, as its task card; the short finish line is not repeated under it.
        // Direction A (R-35695): a task with nothing found is one row; either form carries the same task-card key.
        const visibleRow = page.locator(`[data-task-card="${row.helperCompletionId}"]`);
        await visibleRow.waitFor({ state: 'visible' });
        assert.equal(await visibleRow.count(), 1);
        assert.match(await visibleRow.innerText(), /not checked yet/i);
        assert.equal(await page.locator('.bot-event').filter({ hasText: row.text }).count(), 0);
        const message = page.locator(`[data-mid="${report.id}"]`);
        await message.waitFor();
        await message.locator('.message-menu > summary').click();
        await message.locator('.copy-message:not([data-copy-source])').click();
        assert.equal(await page.evaluate(() => window.__copied.at(-1)), reportText);
      }
    }
  } finally {
    await browser?.close(); server.kill('SIGTERM');
    await new Promise(resolve => server.exitCode !== null ? resolve() : server.once('exit', resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
