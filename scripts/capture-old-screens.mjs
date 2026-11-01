#!/usr/bin/env node
// D103: real screenshots of the OLD bot chat screen (desktop and phone width) from a private copy of a bot's data, for external design mockups.
// Nothing here touches the live bridge or any terminal; headless browser only. node scripts/capture-old-screens.mjs <botId> <outDir>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

// Design options drawn on top of the REAL old screen (real chat, real list). Nothing here is shipped; it is for choosing a design.
function applyVariant(v) {
  const css = (t) => { const st = document.createElement('style'); st.textContent = t; document.head.append(st); };
  const bar = document.querySelector('.bot-composer');
  const pill = bar?.querySelector('.bot-model-pill'); if (pill) pill.textContent = 'GPT · Sol 6.1 · High';
  const send = bar?.querySelector('button[type=submit], .bot-send, button[aria-label*="Send" i]');
  const working = document.createElement('div');
  working.style.cssText = 'margin:0 0 8px;padding:6px 12px;border-radius:12px;background:#26262a;color:#c9c9d0;font-size:13px;display:flex;gap:8px;align-items:center';
  working.innerHTML = '<span style="width:8px;height:8px;border-radius:50%;background:#e9a23b;display:inline-block"></span>Working · 2m 14s · checked 3 files';
  if (v === 'a' || v === 'c') {
    if (send) { send.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>'; send.setAttribute('aria-label', 'Stop'); }
    bar?.prepend(working);
  }
  if (v === 'b') {
    css('.bot-composer{border-radius:26px !important;padding:14px 16px !important} .bot-composer .stack textarea{order:-1 !important;flex:1 1 100% !important;min-height:48px;font-size:16px}');
    const ta = bar.querySelector('textarea'); if (ta) ta.placeholder = 'Queue a message…';
    const fold = document.createElement('div');
    fold.style.cssText = 'margin:0 0 8px;padding:8px 12px;border-radius:12px;background:#222226;color:#aeb0b8;font-size:13px';
    fold.textContent = '▸ Ran 4 commands · read 2 files';
    bar.prepend(working); bar.prepend(fold);
    if (send) { send.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>'; }
  }
  if (v === 'c') {
    const strip = document.createElement('div');
    strip.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;padding:8px 16px;border-bottom:1px solid #2c2c31;font-size:13px;color:#c9c9d0';
    strip.innerHTML = ['3 open requests', '1 waiting for you', 'Stop all work'].map((t, i) => `<span style="padding:4px 10px;border-radius:999px;background:${i === 1 ? '#5a3a22' : '#26262a'}">${t}</span>`).join('');
    const main = document.querySelector('main, .main, #main') || document.body; main.insertBefore(strip, main.firstChild?.nextSibling || main.firstChild);
  }
}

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
  // every bot, so the chat list on the left is his real list
  for (const name of fs.readdirSync(path.join(realConfig, 'bots'))) {
    const dir = path.join(realConfig, 'bots', name);
    if (/^[0-9a-f]{12}$/.test(name) && fs.statSync(dir).isDirectory()) execFileSync('cp', ['-a', dir, path.join(config, 'bots', name)]);
  }
  if (!fs.existsSync(path.join(config, 'bots', BOT))) execFileSync('cp', ['-a', fs.existsSync(live) ? live : archived, path.join(config, 'bots', BOT)]);
  for (const f of ['owner-words.jsonl', 'owner-words.key']) { try { execFileSync('cp', ['-a', path.join(realConfig, f), path.join(config, f)]); } catch { /* optional */ } }
  // his real request ledger, so the right panel shows his real requests
  try { execFileSync('cp', ['-a', path.join(os.homedir(), '.local/share/termfleet/requirements/ledger.jsonl'), path.join(req, 'ledger.jsonl')]); } catch { /* optional */ }
  const l = net.createServer(); await new Promise((r) => l.listen(0, '127.0.0.1', r)); const port = l.address().port; await new Promise((r) => l.close(r));
  const base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { cwd: repo, stdio: 'ignore', env: { ...process.env, TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: config, TERMFLEET_REQ_DIR: req, TC_BOTS_HOME: home, TC_NO_AGENT_STATUS: '1', TC_TRIAL_DIR: path.join(tmp, 'trial') } });
  for (let i = 0; i < 120; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  browser = await chromium.launch({ headless: true });
  for (const [name, viewport] of [['desktop', { width: Number(process.env.W) || 1800, height: 940 }], ['phone', { width: 390, height: 800 }]]) {
    const page = await browser.newPage({ viewport });
    await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
    await page.goto(base);
    await page.evaluate(() => { if (!document.querySelector('#email')) return; document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await page.waitForSelector('.bots-home, [data-bot]', { timeout: 8000 }).catch(() => {});
    await page.goto(`${base}/#bot:${BOT}`); await page.waitForTimeout(2500);
    if (process.env.CLEARTEST && name === 'desktop') {
      const lane = (k) => page.locator(`.wp-lane.${k} .wp-req`).count();
      const before = { going: await lane('going'), done: await lane('done') };
      await page.locator('.wp-req [data-wp-clear]').first().click(); await page.waitForTimeout(2500);
      console.log('CLEARTEST', JSON.stringify({ before, after: { going: await lane('going'), done: await lane('done') }, note: await page.locator('.work-fresh').innerText() }));
      await page.locator('.work-fresh').click(); await page.waitForTimeout(2500);
      console.log('UNDOTEST', JSON.stringify({ restored: { going: await lane('going'), done: await lane('done') }, note: await page.locator('.work-fresh').innerText() }));
      await page.locator('.wp-req [data-wp-ask]').first().click(); await page.waitForTimeout(1500);
      console.log('ASKTEST', await page.locator('.work-fresh').innerText());
    }
    if (process.env.OVERFLOW) console.log('OVERFLOW', name, await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: innerWidth })));
    if (process.env.STYLE) console.log(JSON.stringify(await page.evaluate(() => { const e = document.querySelector('.bot-model-pill'); if (!e) return 'no pill'; const c = getComputedStyle(e); return { bg: c.backgroundColor, radius: c.borderRadius, border: c.border, cls: e.className, parent: e.parentElement.className, margin: c.margin }; })));
    await page.screenshot({ path: path.join(outDir, `old-${name}.png`) });
    for (const variant of ['a', 'b', 'c']) {
      try {
        await page.evaluate(applyVariant, variant); await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(outDir, `option-${variant}-${name}.png`) });
      } catch (error) { console.error(`option ${variant} ${name}:`, String(error.message).slice(0, 120)); }
      await page.goto(`${base}/#bot:${BOT}`); await page.reload(); await page.waitForSelector(".bot-composer", { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(1500);
    }
    await page.close();
  }
  console.log(`saved ${outDir}/old-desktop.png and old-phone.png`);
} finally { await browser?.close(); child?.kill('SIGTERM'); fs.rmSync(tmp, { recursive: true, force: true }); }
