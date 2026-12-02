// Noam 2026-10-30: "add also a stop button so that I can stop the agent ... instead of asking it to stop".
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { once } from 'node:events';

const repo = path.resolve('.');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const isRunning = (pid) => {
  try { process.kill(pid, 0); return true; }
  catch (error) { if (error.code === 'ESRCH') return false; throw error; }
};

async function startBridge() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-stop-'));
  const configDir = path.join(base, 'cfg'), botsHome = path.join(base, 'bots'), uploads = path.join(base, 'up'), home = path.join(base, 'home');
  for (const d of [configDir, botsHome, uploads, path.join(home, '.codex')]) fs.mkdirSync(d, { recursive: true });
  // Preflight reads only this disposable login marker, never the operator's login.
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}', { mode: 0o600 });
  const socket = path.join(base, 'daemon.sock');
  const daemon = net.createServer(conn => {
    let raw = '';
    conn.on('data', chunk => { raw += chunk; });
    conn.on('end', () => {
      const request = JSON.parse(raw);
      conn.end(JSON.stringify({ type: request.type, sessions: [], reachable: true }));
    });
  });
  await new Promise(resolve => daemon.listen(socket, resolve));
  // A stand-in Codex brain that works for a minute. No real model is called.
  const brain = path.join(base, 'codex.mjs');
  const started = path.join(base, 'started'), stopped = path.join(base, 'stopped'), finished = path.join(base, 'finished');
  fs.writeFileSync(brain, `#!/usr/bin/env node
import fs from 'node:fs';
process.on('SIGTERM', () => {
  fs.writeFileSync(${JSON.stringify(stopped)}, String(process.pid));
  process.exit(0);
});
fs.appendFileSync(${JSON.stringify(started)}, process.pid + '\\n');
console.log('{"type":"thread.started","thread_id":"stop-test"}');
setTimeout(() => {
  fs.writeFileSync(${JSON.stringify(finished)}, 'finished');
  console.log('{"type":"item.completed","item":{"type":"agent_message","text":"finished anyway"}}');
  console.log('{"type":"turn.completed"}');
}, 60000);
`, { mode: 0o755 });
  const port = 8200 + Math.floor(Math.random() * 300);
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], {
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(base, 'config'), XDG_DATA_HOME: path.join(base, 'data'), XDG_CACHE_HOME: path.join(base, 'cache'),
      TC_PORT: String(port), TC_CONFIG_DIR: configDir, TC_HOST: '127.0.0.1', TC_BOTS_HOME: botsHome, TC_UPLOAD_DIR: uploads,
      TC_BOT_CHECK_HOME: home, TC_CODEX_HOME: home, TERMFLEET_DAEMON_SOCKET: socket,
      TC_CLAUDE_BIN: '/bin/false', TC_CODEX_BIN: brain, TERMFLEET_GENTLE_BRAINS: '0',
      TC_PAUSE_AUTOMATIC_ACTIONS: '1', TC_NO_AGENT_HEALTH: '1', TC_NO_CANARY: '1', TC_NO_TERMINAL_HEALTH: '1',
      TC_NO_WATCHDOG: '1', TC_NO_AUTO_CLEANUP: '1', TC_NO_AUTO_SLEEP: '1', TC_NO_DOCK_ICON: '1' }, stdio: 'ignore',
  });
  return { port, configDir, started, stopped, finished, stop: async () => {
    if (fs.existsSync(started) && !fs.existsSync(stopped) && !fs.existsSync(finished)) {
      for (const pid of fs.readFileSync(started, 'utf8').trim().split('\n').map(Number)) {
        try { process.kill(pid, 'SIGTERM'); } catch { /* already stopped */ }
        for (let i = 0; i < 100 && isRunning(pid); i++) await wait(20);
      }
    }
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit'); child.kill('SIGKILL'); await exited;
    }
    await new Promise(resolve => daemon.close(resolve));
    fs.rmSync(base, { recursive: true, force: true });
  } };
}

for (const [label, context] of [['phone', devices['Pixel 7']], ['PC', { viewport: { width: 1400, height: 900 } }]]) {
  test(`${label}: a working bot shows Stop, and one tap stops it at once`, { timeout: 90000 }, async () => {
    const b = await startBridge(), base = `http://localhost:${b.port}`;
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
      // With an empty draft, the send button is the visible Stop control.
      const stop = p.locator('.bot-composer').getByRole('button', { name: /^(Stop|עצירה)$/ });
      assert.equal(await stop.count(), 0, 'no Stop while idle');
      await p.fill('.bot-composer textarea', 'take your time on this');
      const sent = p.waitForResponse((response) => response.url().endsWith('/api/bot/send') && response.request().method() === 'POST');
      await p.locator('.bot-composer button.send').click();
      assert.equal((await sent).ok(), true, 'the owner request is accepted');
      assert.equal(JSON.parse(fs.readFileSync(path.join(b.configDir, 'bots', id, 'bot.json'), 'utf8')).blocked?.code ?? null, null, 'the isolated fixture passes preflight before Stop is tested');
      for (let i = 0; i < 100 && !fs.existsSync(b.started); i++) await wait(20);
      assert.equal(fs.existsSync(b.started), true, 'the fake provider process actually started');
      const starts = fs.readFileSync(b.started, 'utf8').trim().split('\n');
      assert.equal(starts.length, 1, 'one owner request starts one provider process');
      const brainPid = Number(starts[0]);
      assert.ok(Number.isSafeInteger(brainPid) && brainPid > 1);
      process.kill(brainPid, 0);
      await stop.waitFor({ state: 'visible', timeout: 20000 });
      assert.equal(await stop.count(), 1, 'one visible Stop control');
      const box = await stop.boundingBox();
      assert.ok(box && box.width >= 40 && box.height >= 40, 'Stop is a full-size tap target');
      const tapped = Date.now();
      await stop.click();
      await stop.waitFor({ state: 'hidden', timeout: 15000 });
      assert.ok(Date.now() - tapped < 15000, 'stopped well before the minute-long turn ended');
      for (let i = 0; i < 100 && !fs.existsSync(b.stopped); i++) await wait(20);
      assert.equal(fs.readFileSync(b.stopped, 'utf8'), String(brainPid), 'Stop reaches the running provider process');
      for (let i = 0; i < 100 && isRunning(brainPid); i++) await wait(20);
      assert.equal(isRunning(brainPid), false, 'the provider process exited');
      const view = await p.evaluate(async (bid) => (await (await fetch('/api/bot?id=' + bid)).json()), id);
      assert.equal(view.bot.id, id);
      assert.notEqual(view.bot.state, 'working', 'the bot no longer works');
      assert.equal(fs.existsSync(b.finished), false, 'the provider was cancelled before it finished');
      assert.ok(!(await p.locator('text=finished anyway').count()), 'the stopped turn never answered');
      assert.deepEqual(errors, []);
    } finally { await browser.close(); await b.stop(); }
  });
}
