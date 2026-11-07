import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

// Owner 2026-11-07: "I can't click out of popups" and "everything feels too squashed together, no air to breathe".
// Design A ("lets go with A"): names only, extras behind the three dots. The bell popup (behind the dots) must close on a press outside it or on Escape, and the dots menu too.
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
  assert.equal(await page.locator('.fleet-more').count(), 1, 'the three-dots button exists');
  await page.click('.fleet-more');
  await page.click('.waiting-panel>summary');
  assert.equal(await page.evaluate(() => document.querySelector('.waiting-panel').open), true);
  await page.mouse.click(700, 500);
  assert.equal(await page.evaluate(() => document.querySelector('.waiting-panel').open), false, 'outside press closes it');
  assert.equal(await page.evaluate(() => document.body.classList.contains('fleet-more-open')), false, 'and hides the extras');
  await page.click('.fleet-more');
  await page.click('.waiting-panel>summary');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.querySelector('.waiting-panel').open), false, 'Escape closes it');
}));

test('bot rows are names only; the extras stay behind the three dots', { timeout: 60000 }, () => harness(async (page) => {
  assert.equal(await page.locator('.fleet-more').count(), 1, 'the three-dots button exists');
  const shown = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].some(e => e.getClientRects().length > 0);
    return { status: vis('.bots-home .bot-row .room-last'), bell: vis('.fleet-content>.waiting-panel'), usage: vis('.fleet-content>.usage-line'), folder: vis('.fleet-tools .new-folder-row'), links: vis('.bots-home .bots-actions'), more: vis('.fleet-more') };
  });
  assert.deepEqual(shown, { status: false, bell: false, usage: false, folder: false, links: false, more: true });
  await page.click('.fleet-more');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.fleet-content>.waiting-panel')).display), 'block', 'the dots bring the bell back');
}));

test('hook notices stay out of the chat and long questions get structure', { timeout: 60000 }, () => harness(async (page) => {
  assert.equal(await page.evaluate(() => typeof window.__tc?.structureAsk), 'function', 'text helpers exist');
  const out = await page.evaluate(() => ({
    hook: window.__tc.isInternalUserText('<hook_prompt hook_run_id="stop:13">Partial assigned work</hook_prompt>'),
    typed: window.__tc.isInternalUserText('please check the hooks'),
    html: window.__tc.structureAsk('To continue the refresh: create a new key at https://example.test/tokens and save it in the vault under the dev project. Write here when it is saved; do not send the key in the chat.'),
  }));
  assert.equal(out.hook, true); assert.equal(out.typed, false);
  assert.match(out.html, /class="ask-lead"/); assert.equal((out.html.match(/<li/g) || []).length, 3, 'one line per step');
  assert.equal(await page.evaluate(() => window.__tc.structureAsk('Short question?')), '<p dir="auto">Short question?</p>');
}));
