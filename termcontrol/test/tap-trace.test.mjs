// S2.93 (Noam R-25932, 9 Nov: "this is not clickable" on the Go ahead buttons; three replays of his real chat could not reproduce it).
// A press on a chat answer button that never becomes a click is now recorded with the reason the page can see; a normal tap records nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const repo = path.resolve('.');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('the page installs its lost-tap recorder', () => {
  const app = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
  assert.match(app, /function tapLostReason\(button,x,y\)/);
});

test('a press whose button is redrawn before the click is recorded as lost; a normal tap is not', { timeout: 150000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-tap-')); for (const d of ['cfg', 'home']) fs.mkdirSync(path.join(tmp, d));
  const port = 9700 + Math.floor(Math.random() * 200), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: tmp + '/cfg', TC_HOST: '127.0.0.1', TC_BOTS_HOME: tmp + '/home', TC_NO_AGENT_HEALTH: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { await fetch(`${base}/login`); break; } catch { await wait(150); } }
  const browser = await chromium.launch({ headless: true });
  try {
    const p = await (await browser.newContext({ viewport: { width: 1000, height: 800 } })).newPage();
    await p.goto(base + '/');
    await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await p.waitForFunction(() => document.querySelector('.fleet-tabs') && window.__tc?.tapLostReason, null, { timeout: 20000, polling: 250 });
    await p.evaluate(() => { const host = document.createElement('div'); host.id = 'tap-host'; host.style.cssText = 'position:fixed;top:120px;left:300px;z-index:99999'; host.innerHTML = '<div class="bot-goahead"><button type="button" data-go="yes" id="tap-a">Go ahead</button></div>'; document.body.append(host); });
    const box = await p.locator('#tap-a').boundingBox();
    // A normal tap: nothing recorded.
    await p.mouse.click(box.x + 10, box.y + 10); await wait(1800);
    const file = path.join(tmp, 'cfg', 'tap-trace.jsonl');
    assert.equal(fs.existsSync(file), false, 'a tap that clicked is not recorded');
    // The button is redrawn between press and release: the click never arrives.
    await p.mouse.move(box.x + 10, box.y + 10); await p.mouse.down();
    await p.evaluate(() => { document.querySelector('#tap-host').innerHTML = '<div class="bot-goahead"><button type="button" data-go="yes" id="tap-b">Go ahead</button></div>'; });
    // The real authenticated bridge must delegate this request to the extracted
    // route; a filename or source-text match would not prove that wiring.
    const recorded = p.waitForResponse(response => new URL(response.url()).pathname === '/api/tap-trace' && response.request().method() === 'POST');
    await p.mouse.move(5, 5); await p.mouse.up(); await wait(2200);
    const response = await recorded;
    assert.equal(response.status(), 200);
    const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].kind, 'tap-lost'); assert.equal(rows[0].why, 'redrawn under the finger'); assert.equal(rows[0].button, 'Go ahead');
  } finally { await browser.close(); child.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
});
