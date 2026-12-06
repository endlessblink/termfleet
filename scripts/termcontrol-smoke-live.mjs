#!/usr/bin/env node
// Layer 2 (E2E Dogfood Gate): Zero-Mock Live Smoke Gate for TermControl.
// Starts the REAL termcontrol/bridge/server.mjs against an isolated temp config/data
// directory and the REAL Codex CLI (zero mocks, never touches live bots).
// Verifies real Hebrew turn -> real file read -> cross-turn session memory ->
// zero raw protocol tag leaks -> zero auth/turn errors.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TURN_TIMEOUT_MS = 120_000;

async function freePort() {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const { port } = srv.address();
  await new Promise((r) => srv.close(r));
  return port;
}

async function waitForBotReply(origin, cookie, botId, prevBotCount, timeoutMs = TURN_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  let lastView = null;
  while (Date.now() < deadline) {
    const res = await fetch(`${origin}/api/bot?id=${encodeURIComponent(botId)}`, { headers: { cookie } });
    assert.equal(res.status, 200, `/api/bot must return 200, got ${res.status}`);
    const view = await res.json();
    lastView = view;
    const botReplies = (view.messages || []).filter((m) => m.role === 'bot' && !m.side);
    const errors = (view.messages || []).filter((m) => m.role === 'error' || m.role === 'needs-you');
    if (errors.length) {
      throw new Error(`Bot hit error/needs-you during live turn: ${JSON.stringify(errors.map((e) => ({ role: e.role, text: e.text })))}`);
    }
    if (botReplies.length > prevBotCount && view.bot?.state !== 'working') {
      return { view, reply: botReplies.at(-1), count: botReplies.length };
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for real Codex reply. Last state: ${JSON.stringify(lastView?.bot?.state)}, messages: ${(lastView?.messages || []).length}`);
}

async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-dogfood-smoke-'));
  const cfg = path.join(root, 'config');
  const botHome = path.join(root, 'bot-home');
  const cwd = path.join(root, 'workspace');
  fs.mkdirSync(cfg, { recursive: true });
  fs.mkdirSync(botHome, { recursive: true });
  fs.mkdirSync(cwd, { recursive: true });
  fs.writeFileSync(path.join(cwd, 'notes.txt'), 'Project code: SENTINEL_48291\n');

  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  let child = null;
  let serverOut = '';

  try {
    child = spawn(process.execPath, [path.join(ROOT, 'termcontrol', 'bridge', 'server.mjs')], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        TC_CONFIG_DIR: cfg,
        TC_BOTS_HOME: botHome,
        TC_HOST: '127.0.0.1',
        TC_PORT: String(port),
        // Keep real HOME / ~/.codex auth for zero-mock Codex execution, isolate all TermControl state.
        TERMFLEET_REQ_DIR: path.join(root, 'requests'),
        XDG_CACHE_HOME: path.join(root, 'cache'),
        TC_NO_AGENT_HEALTH: '1',
        TC_NO_CANARY: '1',
        TC_NO_TERMINAL_HEALTH: '1',
        TC_NO_WATCHDOG: '1',
        TC_NO_AUTO_CLEANUP: '1',
        TC_NO_AUTO_SLEEP: '1',
        TC_NO_DOCK_ICON: '1',
        TC_NO_WAITING_NOTIFY: '1',
      },
    });
    child.stdout.on('data', (b) => { serverOut += b; });
    child.stderr.on('data', (b) => { serverOut += b; });
    for (let i = 0; i < 200 && !serverOut.includes('TermControl bridge on'); i++) {
      if (child.exitCode !== null) throw new Error(`Server exited early (${child.exitCode}):\n${serverOut.slice(-1500)}`);
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.match(serverOut, /TermControl bridge on/, 'bridge must start');

    // 1. Real auth setup
    const setup = await fetch(`${origin}/setup`, {
      method: 'POST',
      redirect: 'manual',
      headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        email: 'smoke@example.test',
        password: 'dogfood-smoke-password-1234',
        confirm: 'dogfood-smoke-password-1234',
      }),
    });
    assert.equal(setup.status, 302, 'setup must redirect with session cookie');
    const cookie = setup.headers.get('set-cookie').split(';')[0];

    // 2. Create real Codex bot in isolated workspace
    const created = await fetch(`${origin}/api/bots`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: 'Smoke-Live-QA', provider: 'codex', fallback: 'none', cwd }),
    });
    assert.equal(created.status, 200, 'bot creation must succeed');
    const { bot } = await created.json();

    // 3. Turn 1: Real Hebrew request requiring real file read
    const send1 = await fetch(`${origin}/api/bot/send`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        id: bot.id,
        text: 'קרא את הקובץ notes.txt בתיקייה שלך וכתוב לי בעברית במשפט אחד מה המספר שמופיע בו.',
        sendId: 'smoke-turn-1',
      }),
    });
    assert.equal(send1.status, 200, `turn 1 send failed: ${await send1.clone().text()}`);
    const turn1 = await waitForBotReply(origin, cookie, bot.id, 0);
    const text1 = String(turn1.reply.renderText ?? turn1.reply.text ?? '');
    assert.match(text1, /[\u0590-\u05ff]/, `turn 1 must reply in Hebrew, got: ${text1}`);
    assert.match(text1, /48291/, `turn 1 must read real sentinel 48291 from notes.txt, got: ${text1}`);
    assert.doesNotMatch(text1, /\[\/?(?:question|checklist|done-when|order-done)\]|\[done:/i, `turn 1 leaked raw protocol tag: ${text1}`);

    // 4. Turn 2: Cross-turn session persistence check
    const send2 = await fetch(`${origin}/api/bot/send`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        id: bot.id,
        text: 'מה היה המספר שמצאת בהודעה הקודמת? ענה בעברית במשפט קצר אחד.',
        sendId: 'smoke-turn-2',
      }),
    });
    assert.equal(send2.status, 200, `turn 2 send failed: ${await send2.clone().text()}`);
    const turn2 = await waitForBotReply(origin, cookie, bot.id, turn1.count);
    const text2 = String(turn2.reply.renderText ?? turn2.reply.text ?? '');
    assert.match(text2, /[\u0590-\u05ff]/, `turn 2 must reply in Hebrew, got: ${text2}`);
    assert.match(text2, /48291/, `turn 2 must remember 48291 across turns, got: ${text2}`);
    assert.doesNotMatch(text2, /\[\/?(?:question|checklist|done-when|order-done)\]|\[done:/i, `turn 2 leaked raw protocol tag: ${text2}`);

    console.log('PASS: TermControl Zero-Mock Live Smoke Gate (real Codex CLI, 2 Hebrew turns, real file read + session memory, 0 errors, 0 tag leaks).');
  } finally {
    if (child && child.exitCode === null) {
      const exited = new Promise((r) => child.once('exit', r));
      child.kill('SIGTERM');
      await exited;
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('FAIL: TermControl Zero-Mock Live Smoke Gate:', err?.stack || err);
  process.exit(1);
});
