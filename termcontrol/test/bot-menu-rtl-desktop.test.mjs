// Noam 2026-12-09 (picture menu-before.png): on the desktop, in the Hebrew page, a bot message's "…" menu opened out of the
// chat, clipped by it and covered by the side list, so it looked empty. It must open into the chat, fully visible and on top.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawnBridge } from './bridge-harness.mjs';

test('desktop, Hebrew page: a bot message menu opens inside the chat, every row visible and clickable', { timeout: 180000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-menu-rtl-'));
  const configDir = path.join(tmp, 'cfg'), botsHome = path.join(tmp, 'home');
  for (const d of [configDir, botsHome]) fs.mkdirSync(d, { recursive: true });
  const fake = path.join(tmp, 'fake-claude.cjs');
  fs.writeFileSync(fake, '#!/usr/bin/env node\nconsole.log(JSON.stringify({type:"system",subtype:"init",session_id:"11111111-1111-4111-8111-111111111111"}));\nconsole.log(JSON.stringify({type:"result",subtype:"success",result:"תשובה ראשונה מהבוט, "+"ארוכה מספיק כדי למלא את כל רוחב עמודת השיחה. ".repeat(8)}));\n', { mode: 0o755 });
  // A free port from the system: a fixed range collides with other bridges when the whole suite runs at once.
  const listener = net.createServer(); await new Promise((r) => listener.listen(0, '127.0.0.1', r)); const port = listener.address().port; await new Promise((r) => listener.close(r));
  const child = spawnBridge({ env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: configDir, TC_HOST: '127.0.0.1', TC_BOTS_HOME: botsHome, TC_NO_AGENT_HEALTH: '1', TC_CLAUDE_BIN: fake, TC_DESK_STT: '0' } });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}/login`); break; } catch { await wait(150); } }
  const browser = await chromium.launch();
  try {
    const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(`http://localhost:${port}/`);
    await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await p.waitForFunction(() => document.querySelector('.fleet-tabs'), null, { timeout: 20000, polling: 250 });
    const id = await p.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'בדיקת תפריט' }) })).json()).bot.id);
    await p.goto(`http://localhost:${port}/#bot:${id}`);
    await p.waitForFunction(() => document.querySelector('.bot-composer textarea'), null, { timeout: 10000, polling: 250 });
    assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).direction), 'rtl', 'the page is right-to-left');
    await p.evaluate(async (botId) => { await fetch('/api/bot/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: botId, text: 'שלום' }) }); }, id);
    await p.waitForFunction(() => /תשובה ראשונה מהבוט/.test(document.querySelector('main')?.textContent || ''), null, { timeout: 60000, polling: 250 });
    await p.evaluate(() => document.querySelector('.msg.assistant .message-menu > summary').click());
    await p.waitForFunction(() => document.querySelector('.msg.assistant .message-menu[open] > .message-menu-panel'), null, { timeout: 5000, polling: 100 });
    await wait(300);
    const r = await p.evaluate(() => {
      const panel = document.querySelector('.msg.assistant .message-menu[open] > .message-menu-panel');
      const main = document.querySelector('main').getBoundingClientRect(), msg = panel.closest('.msg').getBoundingClientRect(), b = panel.getBoundingClientRect();
      const rows = [...panel.querySelectorAll(':scope > button, :scope .message-details > summary')].filter((e) => e.getClientRects().length);
      const hidden = rows.filter((e) => { const q = e.getBoundingClientRect(); const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !hit || !e.contains(hit); }).map((e) => e.textContent.trim());
      return { inside: b.left >= main.left - 1 && b.right <= main.right + 1, intoMessage: b.left >= msg.left - 1 && b.right <= msg.right + 1, msg: [msg.left, msg.right], rows: rows.length, hidden, panel: [b.left, b.right], main: [main.left, main.right] };
    });
    assert.ok(r.rows > 0, 'the menu has rows');
    assert.ok(r.inside, `the menu stays inside the chat column (menu ${r.panel}, chat ${r.main})`);
    assert.ok(r.intoMessage, `the menu opens into its message, not out of it (menu ${r.panel}, message ${r.msg})`);
    assert.deepEqual(r.hidden, [], 'every row of the menu is on top and clickable');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); child.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); }
});
