#!/usr/bin/env node
// S2.37: a synthetic user. Starts a PRIVATE bridge with invented bot records and a fake provider, drives the phone page
// headless at phone width, and checks what a person would see. Nothing here touches the live bridge, bots or terminals.
// node scripts/scenario-check.mjs [botId]      prints one "ok"/"FAILED" line per scenario; exit 1 on any failure.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { privateBridgeEnvironment } from './lib/private-bridge-environment.mjs';
import { enterPrivateHarness } from './lib/private-process-boundary.mjs';

const boundaryRoot = enterPrivateHarness('tf-sc-');
if (!boundaryRoot) process.exit(process.exitCode ?? 1);

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const BOT = process.argv[2] || 'aaaaaaaaaaaa';
if (!/^[a-f0-9]{12}$/.test(BOT)) throw Error('Scenario fixture identity must be twelve hexadecimal characters.');
const tmpRoot = process.env.TF_PRIVATE_TMP || os.tmpdir();
fs.mkdirSync(tmpRoot, { recursive: true });
const tmp = boundaryRoot;
const results = []; let child, browser;
const scenario = async (name, fn) => { try { await fn(); results.push([true, name]); console.log(`ok   ${name}`); } catch (e) { results.push([false, name]); console.log(`FAILED ${name}: ${String(e.message || e).slice(0, 400)}`); } };
try {
  const config = path.join(tmp, 'config'), req = path.join(tmp, 'req'), bin = path.join(tmp, 'bin'), home = path.join(tmp, 'home');
  for (const d of [config, path.join(config, 'bots'), req, bin, home]) fs.mkdirSync(d, { recursive: true });
  const botDir = path.join(config, 'bots', BOT), cwd = path.join(tmp, 'workspace');
  fs.mkdirSync(botDir); fs.mkdirSync(cwd);
  const bot = { id: BOT, generationId: randomUUID(), name: 'Synthetic scenario fixture', job: 'Private scenario checks', rules: '',
    provider: 'claude', active: 'claude', fallback: null, cwd, createdAt: Date.now(), sessions: { claude: { id: randomUUID(), started: false }, codex: null }, watches: [] };
  fs.writeFileSync(path.join(botDir, 'bot.json'), JSON.stringify(bot));
  fs.writeFileSync(path.join(botDir, 'helpers.json'), '[]');
  fs.writeFileSync(path.join(botDir, 'chat.jsonl'), JSON.stringify({ id: randomUUID(), at: Date.now(), role: 'bot', text: 'Synthetic scenario conversation.' }) + '\n');
  fs.writeFileSync(path.join(config, 'bots', 'provider-state.json'), JSON.stringify({ version: 1, bots: {} }));
  fs.writeFileSync(path.join(bin, 'claude'), `#!/usr/bin/env node
(async()=>{let input='';for await(const part of process.stdin)input+=part;const p=JSON.parse(input);
const event=(kind,body={})=>console.log(JSON.stringify({type:'assistant',message:{content:[{type:'text',text:JSON.stringify({protocol:'tc-run/1',...p.identity,kind,...body})}]}}));
event('received');event('result',{decision:{reply:'Fake answer from the scenario check.'}});})();`, { mode: 0o700 });
  fs.copyFileSync(path.join(bin, 'claude'), path.join(bin, 'codex'));
  const l = net.createServer(); await new Promise((r) => l.listen(0, '127.0.0.1', r)); const port = l.address().port; await new Promise((r) => l.close(r));
  const base = `http://127.0.0.1:${port}`;
  const env = { ...privateBridgeEnvironment(tmp, { port, config, req, bin, home }), TC_CLAUDE_BIN: path.join(bin, 'claude'), TC_CODEX_BIN: path.join(bin, 'codex') };
  child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'], env });
  for (let i = 0; i < 120; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  browser = await chromium.launch({ headless: true, env, ...(process.env.TF_PRIVATE_CHROMIUM_EXECUTABLE ? { executablePath: process.env.TF_PRIVATE_CHROMIUM_EXECUTABLE } : {}) });
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
  await page.goto(base);
  await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
  await page.waitForSelector('.bots-home', { timeout: 20000 });

  const usage = []; page.on('request', (r) => { if (r.url().includes('/api/usage')) usage.push(r.method() + ' ' + r.url()); });
  page.on('requestfailed', (r) => { if (r.url().includes('/api/usage')) usage.push('FAILED ' + (r.failure()?.errorText || '')); });
  page.on('response', (r) => { if (r.url().includes('/api/usage')) usage.push('status ' + r.status()); });
  await scenario('phone: the bot list shows the bot', async () => { if (await page.locator(`[data-bot="${BOT}"]`).count() < 1) throw new Error('no row'); });
  await scenario('phone: a damaged sibling does not hide a healthy bot and recovery needs no reload', async () => {
    const sibling = BOT === 'bbbbbbbbbbbb' ? 'cccccccccccc' : 'bbbbbbbbbbbb';
    const dir = path.join(config,'bots',sibling);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir,'bot.json'),'{');
    const refresh = () => page.evaluate(() => window.dispatchEvent(new Event('online')));
    const retry = page.locator('[data-retry-bots]');
    try {
      await refresh();
      await retry.waitFor({state:'visible',timeout:5000});
      if (!await page.locator(`[data-bot="${BOT}"]`).first().isVisible()) throw Error('healthy sibling hidden');
    } finally {
      fs.renameSync(dir,path.join(tmp,'damaged-synthetic-record'));
    }
    await refresh();
    await retry.waitFor({state:'hidden',timeout:5000});
    if (!await page.locator(`[data-bot="${BOT}"]`).first().isVisible()) throw Error('healthy bot lost on recovery');
  });
  await scenario('phone: opening a bot shows its chat', async () => {
    await page.locator(`[data-bot="${BOT}"]`).first().click();
    await page.waitForTimeout(2500);
    if (process.env.SC_DEBUG) console.log('DEBUG tag', await page.locator(`[data-bot="${BOT}"]`).first().evaluate((e) => e.tagName + ' ' + e.className), 'beacon in page:', (await page.content()).includes('/api/usage'));
    const text = await page.evaluate(() => document.body.innerText);
    if (text.length < 50) throw new Error('page nearly empty: ' + text);
  });
  await scenario('phone: taps are recorded by the usage trace (S2.37 recorder works end to end)', async () => {
    await page.waitForTimeout(1500);
    const file = path.join(config, 'phone-usage.jsonl');
    const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
    if (!lines.length) throw new Error('no taps recorded; requests seen: ' + JSON.stringify(usage));
    const row = JSON.parse(lines[0]);
    if (!row.control || !row.at) throw new Error('row has no control: ' + lines[0]);
    if (/innerText|text/.test(Object.keys(row).join())) throw new Error('row carries text');
  });
  await scenario('phone: a question with answer choices shows its choices and a tap sends the answer (TF-078)', async () => {
    const chat = path.join(config, 'bots', BOT, 'chat.jsonl');
    fs.appendFileSync(chat, JSON.stringify({ id: 'scenario-q1', at: Date.now(), role: 'bot', text: 'Scenario question: may I continue?', question: { text: 'Scenario: allow the test?', options: ['Allow', 'Not now'] } }) + '\n');
    await page.reload();
    const row = page.locator(`[data-bot="${BOT}"]`).first();
    if (await row.isVisible()) await row.click();
    // S2.161 decision A: an open question waits in the one sheet above the message box; open it to reach the card.
    const waitingLine = page.locator('.wait-home:not([hidden]) .wm-rest').first();
    await waitingLine.waitFor({ timeout: 15000 });
    await waitingLine.click();
    const allow = page.getByRole('button', { name: 'Allow', exact: true }).last();
    await allow.waitFor({ timeout: 15000 });
    if (!(await page.getByRole('button', { name: 'Not now', exact: true }).last().isVisible())) throw new Error('second choice not visible');
    await allow.click();
    await page.waitForTimeout(2500);
    const rows = fs.readFileSync(chat, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    if (!rows.some((r) => r.role === 'operator' && /^Allow\b/.test(String(r.text || '')))) throw new Error('tapping Allow did not record the answer');
  });
  await scenario('phone: no page errors', async () => { if (errors.length) throw new Error(errors.join(' | ')); });
} catch (e) { console.log('FAILED setup: ' + String(e.message || e).slice(0, 400)); results.push([false, 'setup']); }
finally {
  await browser?.close();
  if (child && child.exitCode === null && child.signalCode === null) { const exited = once(child, 'exit'); child.kill('SIGTERM'); await exited; }
  // The outer process removes the owned mount source after the entire child exits.
}
const failed = results.filter((r) => !r[0]).length;
console.log(`${results.length - failed} of ${results.length} scenarios passed`);
process.exit(failed ? 1 : 0);
