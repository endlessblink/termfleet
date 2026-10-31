import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { withNewBaseBot } from '../bridge/trial-list.mjs';

// S2.6a (Noam 31 Oct 21:11, "Healthbot doesnt exists now"): a bot that moved to the new chat base must stay in the list
// and open the new screen. Checked on a private bridge and a headless phone, never on a live bot.
const ID = '92e6640f5c55';
const archived = [{ id: ID, name: 'health-coach_dev', provider: 'claude', color: '#c026d3' }];

test('the list keeps a moved bot, flags it, and leaves everything else alone', () => {
  const other = { id: 'aaaaaaaaaaaa', name: 'Other', state: 'idle' };
  assert.deepEqual(withNewBaseBot([other], { mode: 'off', bot: ID }, archived, ID), [other]);
  const on = withNewBaseBot([other], { mode: 'on', bot: ID }, archived, ID);
  assert.equal(on.length, 2);
  assert.equal(on[1].name, 'health-coach_dev'); assert.equal(on[1].trial, true);
  assert.deepEqual(withNewBaseBot([other, { id: ID, name: 'x' }], { mode: 'on', bot: ID }, archived, ID).filter((b) => b.trial).map((b) => b.id), [ID]);
});

for (const width of [390, 1280]) test(`${width}px: the moved bot shows in the phone list and tapping it opens the new screen`, { timeout: 60000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-newbase-'));
  const config = path.join(tmp, 'config'), home = path.join(tmp, 'home');
  fs.mkdirSync(config); fs.mkdirSync(home);
  const listener = net.createServer(); await new Promise(r => listener.listen(0, '127.0.0.1', r)); const port = listener.address().port; await new Promise(r => listener.close(r));
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { env: { ...process.env, TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: config, TC_BOTS_HOME: home, TC_NO_AGENT_STATUS: '1' }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width, height: 860 } });
    await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    // what the live server sends once the move is on: a normal bot plus the moved one, built by the real function
    const moved = withNewBaseBot([{ id: 'bbbbbbbbbbbb', name: 'Plain bot', state: 'idle', provider: 'claude' }], { mode: 'on', bot: ID }, archived, ID);
    await page.route('**/api/bots', route => route.request().method() === 'GET' ? route.fulfill({ contentType: 'application/json', body: JSON.stringify({ botBatch: true, bots: moved, groups: [], archived: [], providers: ['claude', 'codex'], models: { claude: [], codex: [] } }) }) : route.continue());
    let opened = null;
    await page.route('**/app/trial/**', route => { opened = route.request().url(); return route.fulfill({ contentType: 'text/html', body: '<title>new chat</title>' }); });
    await page.goto(base);
    await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await page.waitForSelector('.bots-home');
    const row = page.locator('[data-bot="' + ID + '"]');
    assert.equal(await row.count(), 1, 'the moved bot is in the list');
    assert.match(await row.innerText(), /health-coach_dev/);
    assert.equal(await page.locator('[data-bot="bbbbbbbbbbbb"]').count(), 1, 'other bots are still there');
    await row.click();
    await page.waitForURL(/\/app\/trial\//, { timeout: 5000 });
    assert.match(opened || '', /\/app\/trial\//);
    assert.deepEqual(errors, [], 'no page errors');
  } finally { await browser?.close(); child.kill('SIGTERM'); }
});
