#!/usr/bin/env node
// D103: real screenshots of the OLD bot chat screen (desktop and phone width) from a private copy of a bot's data, for external design mockups.
// Nothing here touches the live bridge or any terminal; headless browser only. node scripts/capture-old-screens.mjs <botId> <outDir>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const BOT = process.argv[2] || '92e6640f5c55';
const outDir = path.resolve(process.argv[3] || path.join(repo, 'docs/design/chat-mockups/base'));
fs.mkdirSync(outDir, { recursive: true });
const realConfig = path.join(os.homedir(), '.config/termcontrol');
const tmpRoot = process.env.TF_PRIVATE_TMP || '/media/endlessblink/data/.dev-tmp';
const tmp = fs.mkdtempSync(path.join(tmpRoot, 'shot-'));
let child, browser;
try {
  const config = path.join(tmp, 'config'), req = path.join(tmp, 'req'), home = path.join(tmp, 'home');
  for (const d of [path.join(config, 'bots'), req, home]) fs.mkdirSync(d, { recursive: true });
  const live = path.join(realConfig, 'bots', BOT), archived = path.join(realConfig, 'bots', 'archived', BOT);
  execFileSync('cp', ['-a', fs.existsSync(live) ? live : archived, path.join(config, 'bots', BOT)]);
  for (const f of ['owner-words.jsonl', 'owner-words.key']) { try { execFileSync('cp', ['-a', path.join(realConfig, f), path.join(config, f)]); } catch { /* optional */ } }
  const l = net.createServer(); await new Promise((r) => l.listen(0, '127.0.0.1', r)); const port = l.address().port; await new Promise((r) => l.close(r));
  const base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { cwd: repo, stdio: 'ignore', env: { ...process.env, TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: config, TERMFLEET_REQ_DIR: req, TC_BOTS_HOME: home, TC_NO_AGENT_STATUS: '1', TC_TRIAL_DIR: path.join(tmp, 'trial') } });
  for (let i = 0; i < 120; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  browser = await chromium.launch({ headless: true });
  for (const [name, viewport] of [['desktop', { width: 1800, height: 940 }], ['phone', { width: 390, height: 800 }]]) {
    const page = await browser.newPage({ viewport });
    await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
    await page.goto(base);
    await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await page.waitForSelector('.bots-home, [data-bot]');
    await page.goto(`${base}/#bot:${BOT}`); await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(outDir, `old-${name}.png`) });
    await page.close();
  }
  console.log(`saved ${outDir}/old-desktop.png and old-phone.png`);
} finally { await browser?.close(); child?.kill('SIGTERM'); fs.rmSync(tmp, { recursive: true, force: true }); }
