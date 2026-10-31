import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

// D86: at 85% a card appears by itself; one tap lifts the hold; it disappears when Claude is allowed. Private bridge, headless phone.
test('85% card appears when held, taps through to allow, and goes away', { timeout: 60000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-limit-')); const config = path.join(tmp, 'config'), home = path.join(tmp, 'home'); fs.mkdirSync(config); fs.mkdirSync(home);
  const l = net.createServer(); await new Promise(r => l.listen(0, '127.0.0.1', r)); const port = l.address().port; await new Promise(r => l.close(r));
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { env: { ...process.env, TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: config, TC_BOTS_HOME: home, TC_NO_AGENT_STATUS: '1' }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    let allowed = false; const posts = [];
    await page.route('**/api/claude-approval', route => {
      if (route.request().method() === 'POST') { allowed = true; posts.push(route.request().postData()); }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ allowed, until: allowed ? Date.now() + 3e11 : null, holdUntil: Date.now() + 7200000, usage: 'quota-latched', lastRefusal: null }) });
    });
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    await page.goto(base);
    await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await page.waitForSelector('#limit-card', { timeout: 15000 });
    assert.match(await page.locator('#limit-card').innerText(), /85%/);
    await page.locator('#limit-card [data-claude-hours]').click();
    await page.waitForSelector('#limit-card', { state: 'detached', timeout: 8000 });
    assert.match(posts[0], /87600/);
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); child.kill('SIGTERM'); }
});
