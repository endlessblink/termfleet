import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { withNewBaseBot } from '../bridge/trial-list.mjs';

// Owner 2026-11-07 ("make the agents chats the main stars"): on a wide screen the first view opens the top bot by itself.
// That must never change what the owner's own tap does. The race that parked it: once any bot was open, the frozen
// swipe order (botOrder) held the moved bot WITHOUT its trial flag and openBot trusted that copy, so a tap on the moved
// bot opened it in the old screen instead of /app/trial/. Here auto-open is made to land first, every time.
const TRIAL = '92e6640f5c55', PLAIN = 'bbbbbbbbbbbb';
const archived = [{ id: TRIAL, name: 'health-coach_dev', provider: 'claude', color: '#c026d3' }];

async function harness(run, { botsDelay = 0 } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-autoopen-'));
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
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    const bots = withNewBaseBot([{ id: PLAIN, name: 'Plain bot', state: 'idle', provider: 'claude' }], { mode: 'on', bot: TRIAL }, archived, TRIAL);
    await page.route('**/api/bots', async route => {
      if (route.request().method() !== 'GET') return route.continue();
      if (botsDelay) await new Promise(r => setTimeout(r, botsDelay));
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ botBatch: true, bots, groups: [], archived: [], providers: ['claude', 'codex'], models: { claude: [], codex: [] } }) });
    });
    await page.route('**/app/trial/**', route => route.fulfill({ contentType: 'text/html', body: '<title>new chat</title>' }));
    await page.goto(base);
    await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await run(page, base);
    assert.deepEqual(errors, [], 'no page errors');
  } finally { await browser?.close(); child.kill('SIGTERM'); }
}

test('1280px: auto-open lands first, then a tap on the moved bot still opens the new screen', { timeout: 60000 }, () => harness(async (page) => {
  // Deterministic order: wait until auto-open has opened the plain bot (the moved one is never auto-picked).
  await page.waitForFunction((id) => location.hash === '#bot:' + id && document.body.classList.contains('bot-view'), PLAIN, { timeout: 15000 });
  const row = page.locator('.bot-row[data-bot="' + TRIAL + '"]');
  await row.waitFor();
  await row.click();
  await page.waitForURL(/\/app\/trial\/\?bot=92e6640f5c55/, { timeout: 5000 });
}));

test('1280px: once the owner has typed, auto-open stays out of the way', { timeout: 60000 }, () => harness(async (page, base) => {
  // The owner acts on the app page before the (slowed) bot list arrives.
  await page.waitForURL(base + '/');
  await page.waitForFunction(() => document.querySelector('header[role=banner]'));
  await page.keyboard.press('Shift');
  await page.locator('.bot-row[data-bot="' + PLAIN + '"]').waitFor();
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => location.hash), '', 'no bot was opened for him');
}, { botsDelay: 1500 }));

test('1280px: with a bot opened by hand, a tap on the moved bot opens the new screen', { timeout: 60000 }, () => harness(async (page) => {
  // Same latent bug without auto-open: the owner opens a bot himself, then taps the moved one.
  const plain = page.locator('.bot-row[data-bot="' + PLAIN + '"]');
  await plain.waitFor();
  if (!(await page.evaluate((id) => location.hash === '#bot:' + id, PLAIN))) await plain.click();
  await page.waitForFunction((id) => location.hash === '#bot:' + id, PLAIN, { timeout: 15000 });
  await page.locator('.bot-row[data-bot="' + TRIAL + '"]').click();
  await page.waitForTimeout(2500);
  assert.match(page.url(), /\/app\/trial\/\?bot=92e6640f5c55/, 'the moved bot opens on its new screen');
}));
