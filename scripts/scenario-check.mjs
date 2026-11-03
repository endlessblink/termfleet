#!/usr/bin/env node
// S2.37: a synthetic user. Starts a PRIVATE bridge on a copy of one bot's data with a fake provider, drives the phone page
// headless at phone width, and checks what a person would see. Nothing here touches the live bridge, bots or terminals.
// node scripts/scenario-check.mjs [botId]      prints one "ok"/"FAILED" line per scenario; exit 1 on any failure.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const BOT = process.argv[2] || 'fecef58f219d';
const realConfig = path.join(os.homedir(), '.config/termcontrol');
const tmpRoot = process.env.TF_PRIVATE_TMP || '/media/endlessblink/data/.dev-tmp';
fs.mkdirSync(tmpRoot, { recursive: true });
const tmp = fs.mkdtempSync(path.join(tmpRoot, 'sc-'));
const cp = (a, b) => execFileSync('cp', ['-a', a, b]);
const results = []; let child, browser;
const scenario = async (name, fn) => { try { await fn(); results.push([true, name]); console.log(`ok   ${name}`); } catch (e) { results.push([false, name]); console.log(`FAILED ${name}: ${String(e.message || e).slice(0, 400)}`); } };
try {
  const config = path.join(tmp, 'config'), req = path.join(tmp, 'req'), bin = path.join(tmp, 'bin'), home = path.join(tmp, 'home');
  for (const d of [config, path.join(config, 'bots'), req, bin, home]) fs.mkdirSync(d, { recursive: true });
  cp(path.join(realConfig, 'bots', BOT), path.join(config, 'bots', BOT));
  cp(path.join(realConfig, 'bots', 'provider-state.json'), path.join(config, 'bots', 'provider-state.json'));
  fs.writeFileSync(path.join(bin, 'claude'), `#!/usr/bin/env node
(async()=>{let input='';for await(const part of process.stdin)input+=part;const p=JSON.parse(input);
const event=(kind,body={})=>console.log(JSON.stringify({type:'assistant',message:{content:[{type:'text',text:JSON.stringify({protocol:'tc-run/1',...p.identity,kind,...body})}]}}));
event('received');event('result',{decision:{reply:'Fake answer from the scenario check.'}});})();`, { mode: 0o700 });
  fs.copyFileSync(path.join(bin, 'claude'), path.join(bin, 'codex'));
  const l = net.createServer(); await new Promise((r) => l.listen(0, '127.0.0.1', r)); const port = l.address().port; await new Promise((r) => l.close(r));
  const base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: config, TERMFLEET_REQ_DIR: req, TC_BOTS_HOME: home, TC_NO_AGENT_STATUS: '1', TC_CLAUDE_BIN: path.join(bin, 'claude'), TC_CODEX_BIN: path.join(bin, 'codex'), PATH: `${bin}:${process.env.PATH}`, TC_PROVIDER_STATE_FILE: path.join(config, 'bots', 'provider-state.json'), TC_PAUSE_AUTOMATIC_ACTIONS: '1', TC_NO_WAITING_NOTIFY: '1' } });
  for (let i = 0; i < 120; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  browser = await chromium.launch({ headless: true });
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
    if (await page.locator(`[data-bot="${BOT}"]`).count()) await page.locator(`[data-bot="${BOT}"]`).first().click();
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
finally { await browser?.close(); child?.kill('SIGTERM'); fs.rmSync(tmp, { recursive: true, force: true }); }
const failed = results.filter((r) => !r[0]).length;
console.log(`${results.length - failed} of ${results.length} scenarios passed`);
process.exit(failed ? 1 : 0);
