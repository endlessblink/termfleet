// The card is on the screen, the question closes underneath, he taps it: the card comes back closed, nothing says "Not sent".
import { openWaiting as openWaitingSheet } from './fixtures/waiting-home.mjs';   // S2.161 C: open cards live in the one waiting sheet
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { Bots } from '../bridge/bots.mjs';

const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

test('a card that closed after it was drawn is redrawn closed on a tap; words written on it are never dropped', { timeout: 90000 }, async (t) => {
  const tmp = fs.mkdtempSync('/tmp/tf-qcr-'), configDir = path.join(tmp, 'cfg');
  for (const d of ['cfg', 'home', 'req']) fs.mkdirSync(path.join(tmp, d));
  const s = net.createServer(); await new Promise((r) => s.listen(0, '127.0.0.1', r)); const port = s.address().port; await new Promise((r) => s.close(r));
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { cwd, stdio: 'ignore', env: { ...process.env, HOME: path.join(tmp, 'home'), TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: configDir, TC_BOTS_HOME: path.join(tmp, 'home'),
    XDG_DATA_HOME: path.join(tmp, 'home/.local/share'), XDG_RUNTIME_DIR: tmp, TERMFLEET_REQUIREMENTS_DIR: path.join(tmp, 'req'), TC_CODEX_BIN: '/bin/false', TC_CLAUDE_BIN: '/bin/false', TC_PAUSE_AUTOMATIC_ACTIONS: '1', TC_NO_AGENT_HEALTH: '1', TC_NO_WATCHDOG: '1' } });
  let browser;
  t.after(async () => { await browser?.close(); child.kill('SIGKILL'); await delay(200); fs.rmSync(tmp, { recursive: true, force: true }); });
  for (let i = 0; i < 80; i++) { try { await fetch(base + '/login'); break; } catch { await delay(150); } }
  browser = await chromium.launch({ headless: true, env: { ...process.env, PWDEBUG: '' } });
  const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => location.protocol === 'http:' && localStorage.setItem('termcontrol-fleet-tab', 'bots'));
  await page.goto(base);
  await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
  await page.waitForSelector('.bots-home');
  const id = await page.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Redraw' }) })).json()).bot.id);
  const store = new Bots({ dir: path.join(configDir, 'bots') });
  const ask = (text) => store.append(id, { role: 'bot', text: '', question: { text, options: ['Red', 'Blue'] } });
  const card = (qid) => page.locator(`[data-qid="${qid}"]`).first();
  const closes = (qid) => page.waitForFunction((q) => document.querySelector(`[data-qid="${q}"].answered`) && !document.querySelector(`[data-qid="${q}"] button[data-answer]:not([disabled])`), qid, { timeout: 10000 }).then(() => true, () => false);
  let hold = false;
  await page.route('**/api/bot?**', async (route) => { while (hold) await delay(50); await route.continue().catch(() => {}); });
  // a tap
  const one = ask('Which colour?');
  await page.goto(base + '/#bot:' + id); await openWaitingSheet(page, "[data-answer=\"Blue\"]"); await card(one.id).locator('[data-answer="Blue"]').waitFor();
  hold = true;
  store.append(id, { role: 'operator', origin: 'owner', text: 'red, from the phone' });
  await card(one.id).locator('[data-answer="Blue"]').click();
  await delay(1500); hold = false;
  assert.equal(await closes(one.id), true, 'the card is redrawn closed');
  assert.match(await card(one.id).innerText(), /red, from the phone/, 'the closed card shows what answered it');
  assert.doesNotMatch(await page.locator('main').innerText(), /Not sent|לא נשלח|already closed/);
  assert.equal(store.messages(id).filter((m) => m.text === 'Blue').length, 0, 'the refused tap is not a message');
  // words
  const two = ask('Which folder?');
  await openWaitingSheet(page, ".bot-q-own:not([data-resolve-question])");
  await card(two.id).locator('.bot-q-own:not([data-resolve-question])').waitFor();
  await card(two.id).locator('.bot-q-own:not([data-resolve-question])').click();
  await card(two.id).locator('textarea').fill('the one on the desk');
  hold = true;
  store.append(id, { role: 'operator', origin: 'owner', text: 'never mind' });
  await card(two.id).locator('[type=submit]').click();
  await delay(1500); hold = false;
  assert.equal(await closes(two.id), true, 'the card is redrawn closed');
  assert.doesNotMatch(await page.locator('main').innerText(), /Not sent|לא נשלח|already closed/);
  assert.equal(store.messages(id).filter((m) => m.role === 'operator' && m.text === 'the one on the desk').length, 1, 'his words reached the bot once');
  assert.deepEqual(errors, []);
});
