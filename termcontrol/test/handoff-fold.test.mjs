// Noam 2026-10-24: "הודעות סתם חוזרות על עצמן וממלאות את המסך". A bot sent one message to six
// politic-fighter terminals 4 s apart; each hand-off is recorded once, and the chat showed the same
// line six times. The approved Nov8 chat folds internal work into one line; repeated labels show a count inside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { chatStore } from '../bridge/chat-store.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('the real chat folds repeated handoffs and keeps failed starts distinct in English and Hebrew', { timeout: 90000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-handoff-'));
  const cfg = path.join(tmp, 'cfg'), botsHome = path.join(tmp, 'home');
  for (const d of [cfg, botsHome]) fs.mkdirSync(d, { recursive: true });
  const port = 7300 + Math.floor(Math.random() * 300);
  const bridge = spawn(process.execPath, [fileURLToPath(new URL('../bridge/server.mjs', import.meta.url))], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: cfg, TC_HOST: '127.0.0.1', TC_BOTS_HOME: botsHome, TC_CLAUDE_BIN: '/bin/false', TC_CODEX_BIN: '/bin/false', TC_NO_AGENT_HEALTH: '1', TC_NO_TERMINAL_HEALTH: '1', TERMFLEET_DAEMON_SOCKET: path.join(tmp, 'no-live-daemon.sock') }, stdio: 'ignore' });
  const exited = new Promise(resolve => bridge.once('exit', resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}/login`); break; } catch { await wait(150); } }
    const p = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
    const errors = []; p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() => { localStorage.setItem('termcontrol-fleet-tab', 'bots'); if (!localStorage.getItem('termcontrol-language')) localStorage.setItem('termcontrol-language', 'en'); });
    await p.goto(`http://localhost:${port}/`);
    await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await p.waitForFunction(() => document.querySelector('.bots-home'), null, { timeout: 20000 });
    const botId = await p.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'politic-figther_dev' }) })).json()).bot.id);
    const words = 'Noam (his words attached): why do we stop every time instead of continuing?';
    const lines = [1, 2, 3].map((n) => ({ id: `h${n}`, at: Date.now() + n, role: 'handoff', pane: `terminal-${n}`, to: 'politic-fighter', text: words }));
    lines.push({ id: 'h4', at: Date.now() + 9, role: 'handoff', pane: 'terminal-never-started', to: 'politic-fighter', text: 'NOT started: unsupported command: unknown field effort', usual: { minutes: 2 } });
    const store = chatStore(path.join(cfg, 'bots', botId));
    for (const row of lines) store.append(row);
    await p.evaluate((id) => { location.hash = 'bot:' + id; }, botId);
    for (const [language, summary, success, failure] of [
      ['en', 'Worked · 4 steps', 'Handed to politic-fighter', 'Agent did not start'],
      ['he', 'עבד · 4 צעדים', 'הועבר אל politic-fighter', 'הסוכן לא התחיל'],
    ]) {
      if (language === 'he') { await p.evaluate(() => localStorage.setItem('termcontrol-language', 'he')); await p.reload(); }
      const folded = p.locator('.steps-fold[data-detail-key="work-h1"]');
      await folded.waitFor({ state: 'visible', timeout: 20000 });
      assert.equal(await folded.evaluate(el => el.open), false, 'one collapsed row, no repeated handoff cards');
      assert.ok((await folded.locator('summary').innerText()).includes(summary));
      await folded.locator('summary').click();
      const shown = await folded.locator('li').allInnerTexts();
      assert.deepEqual(shown, [`${success} ×3`, failure]);
      assert.equal(await folded.locator('a,[data-live-pane]').count(), 0, 'failed startup creates no terminal link or live slot');
      assert.doesNotMatch(await folded.innerText(), /unknown field|usually|בדרך כלל/);
    }
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); bridge.kill('SIGKILL'); await exited; fs.rmSync(tmp, { recursive: true, force: true }); }
});
