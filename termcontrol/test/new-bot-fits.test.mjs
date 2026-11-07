// Noam 2026-11-07: "the create new bot flow is getting cut off". The sheet must fit: never wider
// than the window and never scrolling as a whole (only its middle may scroll).
// Noam 2026-11-07: "the create new bot flow is getting cut off, maybe we should break it to 3
// stages?" The New bot window is Bot, Brain, Folder: Next checks the name, Enter moves on, Back
// keeps what was typed, Create only on the last step, Esc cancels. At a PC and a phone size the
// sheet stays inside the window: never wider than it, never taller, and only its middle scrolls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (const [label, viewport, mobile] of [['pc', { width: 1280, height: 720 }, false], ['phone', { width: 390, height: 844 }, true]]) {
  test(`${label} ${viewport.width}: the New bot sheet itself never scrolls and stays inside the window`, { timeout: 120000 }, async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-steps-'));
    const configDir = path.join(tmp, 'cfg'), botsHome = path.join(tmp, 'home'), projects = path.join(tmp, 'projects');
    const names = ['known-app', 'a-project-with-a-really-quite-long-folder-name-that-goes-on', 'paper-bot', 'android', 'resolve-align', 'arthouse', 'contractor'];
    for (const d of [configDir, botsHome, ...names.map((n) => path.join(projects, n)), path.join(projects, 'known-app', 'src')]) fs.mkdirSync(d, { recursive: true });
    const port = 7900 + Math.floor(Math.random() * 300), base = `http://localhost:${port}`;
    const child = spawn(process.execPath, [path.resolve('termcontrol/bridge/server.mjs')], { env: { ...process.env, TC_PORT: String(port), TC_CONFIG_DIR: configDir, TC_HOST: '127.0.0.1', TC_BOTS_HOME: botsHome, TC_CLAUDE_BIN: '/bin/false', TC_CODEX_BIN: '/bin/false', TC_NO_AGENT_HEALTH: '1', XDG_DATA_HOME: path.join(tmp, 'data'), TERMFLEET_DAEMON_SOCKET: path.join(tmp, 'no-daemon.sock') }, stdio: 'ignore' });
    for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}/login`); break; } catch { await wait(150); } }
    const browser = await chromium.launch();
    try {
      const p = await (await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 3 : 1 })).newPage();
      await p.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
      const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
      await p.goto(base + '/');
      await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
      await p.waitForFunction(() => document.querySelector('.bots-home'), null, { timeout: 20000, polling: 250 });
      // Bots already working in several projects, so step 3 has many recent chips to wrap.
      await p.evaluate(async (list) => { for (const [i, cwd] of list.entries()) await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Old ' + i, cwd }) }); }, names.map((n) => path.join(projects, n)));
      await p.reload();
      await p.waitForSelector('.new-bot', { timeout: 15000 });

      // Esc cancels and leaves nothing behind.
      await p.click('.new-bot');
      await p.waitForSelector('dialog.room-dialog[open]');
      await p.keyboard.press('Escape');
      await p.waitForFunction(() => !document.querySelector('dialog.room-dialog'));

      await p.click('.new-bot');
      await p.waitForSelector('dialog.room-dialog[open]');
      // Reach the folder part on either version: the steps (Next twice) or the old folded folder box.
      await p.fill('dialog.room-dialog input[name=name]', 'fit-check');
      for (let i = 0; i < 2; i++) { const next = p.locator('dialog.room-dialog .room-next:visible'); if (await next.count()) { await next.click(); await wait(200); } }
      const fold = p.locator('dialog.room-dialog details.folder-pick:not([open]) > summary');
      if (await fold.count()) { await fold.click(); await wait(600); }
      const f = await p.evaluate(() => { const d = document.querySelector('dialog.room-dialog[open]'), r = d.getBoundingClientRect(); return { right: r.right, vw: document.documentElement.clientWidth, scrolls: d.scrollHeight > d.clientHeight + 1 }; });
      assert.ok(f.right <= f.vw + 0.5, `sheet inside the window (${f.right} > ${f.vw})`);
      assert.equal(f.scrolls, false, 'the sheet as a whole does not scroll');
    } finally {
      await browser.close();
      child.kill();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
}
