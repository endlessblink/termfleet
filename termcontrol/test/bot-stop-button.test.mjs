// Noam 2026-10-30: "add also a stop button so that I can stop the agent ... instead of asking it to stop".
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const repo = path.resolve('.');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function startBridge() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-stop-'));
  const configDir = path.join(base, 'cfg'), botsHome = path.join(base, 'home'), uploads = path.join(base, 'up');
  for (const d of [configDir, botsHome, uploads]) fs.mkdirSync(d, { recursive: true });
  // A stand-in Codex brain that works for a minute. No real model is called.
  const brain = path.join(base, 'codex');
  fs.writeFileSync(brain, `#!/bin/sh
echo '{"type":"thread.started","thread_id":"stop-test"}'
sleep 60
echo '{"type":"item.completed","item":{"type":"agent_message","text":"finished anyway"}}'
echo '{"type":"turn.completed"}'
`, { mode: 0o755 });
  const port = 8200 + Math.floor(Math.random() * 300);
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: configDir, TC_HOST: '127.0.0.1', TC_BOTS_HOME: botsHome, TC_UPLOAD_DIR: uploads, TC_CLAUDE_BIN: '/bin/false', TC_CODEX_BIN: brain, TC_NO_AGENT_HEALTH: '1', TERMFLEET_GENTLE_BRAINS: '0' }, stdio: 'ignore' });
  return { port, stop: () => { child.kill('SIGKILL'); fs.rmSync(base, { recursive: true, force: true }); } };
}

for (const [label, context] of [['phone', devices['Pixel 7']], ['PC', { viewport: { width: 1400, height: 900 } }]]) {
  test(`${label}: a working bot shows Stop, and one tap stops it at once`, { timeout: 90000 }, async () => {
    const b = startBridge(), base = `http://localhost:${b.port}`;
    for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${b.port}/login`); break; } catch { await wait(150); } }
    const browser = await chromium.launch();
    try {
      const p = await (await browser.newContext(context)).newPage();
      await p.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
      const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
      await p.goto(base + '/');
      await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
      await p.waitForFunction(() => document.querySelector('.bots-home'), null, { timeout: 20000, polling: 250 });
      const id = await p.evaluate(async () => { const r = await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Stopper', provider: 'codex' }) }); return (await r.json()).bot.id; });
      await p.evaluate((bid) => { location.hash = 'bot:' + bid; }, id);
      await p.waitForSelector('.bot-composer textarea', { timeout: 15000 });
      assert.equal(await p.locator('.bot-composer .bot-stop').isVisible(), false, 'no Stop while idle');
      await p.fill('.bot-composer textarea', 'take your time on this');
      await p.locator('.bot-composer button.send').click();
      await p.waitForSelector('.bot-composer .bot-stop:not([hidden])', { timeout: 20000 });
      const box = await p.locator('.bot-composer .bot-stop').boundingBox();
      assert.ok(box && box.width >= 40 && box.height >= 40, 'Stop is a full-size tap target');
      const tapped = Date.now();
      await p.locator('.bot-composer .bot-stop').click();
      await p.waitForSelector('.bot-composer .bot-stop[hidden]', { state: 'attached', timeout: 15000 });
      assert.ok(Date.now() - tapped < 15000, 'stopped well before the minute-long turn ended');
      const view = await p.evaluate(async (bid) => (await (await fetch('/api/bot?id=' + bid)).json()), id).catch(() => null);
      assert.ok(!view || view.bot?.state !== 'working', 'the bot no longer works');
      assert.ok(!(await p.locator('text=finished anyway').count()), 'the stopped turn never answered');
      assert.deepEqual(errors, []);
    } finally { await browser.close(); b.stop(); }
  });
}
