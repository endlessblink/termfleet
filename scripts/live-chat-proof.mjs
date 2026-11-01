#!/usr/bin/env node
// "Seen it" gate (Noam 2026-11-02): proof that a change is visible in his REAL live chat, not just in tests.
// Opens the live bridge page headless (private browser, never his screen), screenshots it, and passes only if every --expect text is on screen.
// Usage: node scripts/live-chat-proof.mjs --bot <id|name> --expect "<text on screen>" [--expect "..."] [--url http://127.0.0.1:7810]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2); const get = (k) => { const out = []; args.forEach((a, i) => { if (a === `--${k}`) out.push(args[i + 1]); }); return out; };
const [bot] = get('bot'); const expects = get('expect'); const base = (get('url')[0] || 'http://127.0.0.1:7810').replace(/\/$/, '');
if (!bot || !expects.length) { console.error('Need --bot <id> and at least one --expect "<text that must be visible>"'); process.exit(2); }
const dir = path.join(here, '..', 'docs', 'proofs'); fs.mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(`${base}/#bot:${bot}`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(2500);
  const text = await page.evaluate(() => document.body.innerText);
  const missing = expects.filter((e) => !text.includes(e));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const png = path.join(dir, `live-${bot}-${stamp}.png`);
  await page.screenshot({ path: png });
  const sha = crypto.createHash('sha256').update(fs.readFileSync(png)).digest('hex');
  let release = '';
  try { release = fs.readlinkSync(path.join(process.env.HOME, '.cache/termfleet/releases/current')); } catch { /* unknown */ }
  fs.writeFileSync(`${png}.proof.json`, JSON.stringify({ at: Date.now(), bot, url: `${base}/#bot:${bot}`, expects, missing, sha256: sha, release, passed: missing.length === 0 }, null, 1));
  if (missing.length) { console.error(`NOT SEEN on the live screen: ${missing.map((m) => `"${m}"`).join(', ')}\nScreenshot: ${png}`); process.exit(1); }
  console.log(`SEEN on the live screen. Proof: ${png}`);
} finally { await browser.close(); }
