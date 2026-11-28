// Noam 2026-11-07: "the create new bot flow is getting cut off, maybe we should break it to 3
// stages?" The New bot window is Bot, Brain, Folder: Next checks the name, Enter moves on, Back
// keeps what was typed, Create only on the last step, Esc cancels. At a PC and a phone size the
// sheet stays inside the window: never wider than it, never taller, and only its middle scrolls.
import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import { openBotMenu, openSnapshot, CHAT_HEAD } from './helpers/chat-head.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openNewBot } from './fixtures/list-menu.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const shots = process.env.TC_SHOTS_DIR || '';

const fits = () => {
  const d = document.querySelector('dialog.room-dialog[open]'), r = d.getBoundingClientRect(), body = d.querySelector('.sheet-body');
  return {
    left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: document.documentElement.clientWidth, vh: innerHeight,
    dialogScrolls: d.scrollHeight > d.clientHeight + 1 || d.scrollWidth > d.clientWidth + 1,
    bodyOverflowY: getComputedStyle(body).overflowY,
    sideways: [...d.querySelectorAll('.room-step:not([hidden]) *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.right > r.right + 0.5 || b.left < r.left - 0.5); }).map((e) => e.className || e.tagName)[0] || false,
  };
};

for (const [label, viewport, mobile] of [['pc', { width: 1280, height: 720 }, false], ['wide', { width: 1440, height: 900 }, false], ['phone', { width: 390, height: 844 }, true], ['small', { width: 320, height: 568 }, true]]) {
  test(`${label} ${viewport.width}: a new bot is made in three steps and the sheet fits the window`, { timeout: 120000 }, async () => {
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
      await p.waitForSelector('.fleet-new-bot', { timeout: 15000 });

      // Esc cancels and leaves nothing behind.
      await openNewBot(p);
      await p.waitForSelector('dialog.room-dialog[open]');
      await p.keyboard.press('Escape');
      await p.waitForFunction(() => !document.querySelector('dialog.room-dialog'));

      await openNewBot(p);
      await p.waitForSelector('dialog.room-dialog[open]');
      const state = () => p.evaluate(() => ({
        now: document.querySelector('.sheet-step[aria-current=step]')?.dataset.step,
        marks: [...document.querySelectorAll('.sheet-step-mark')].map((m) => m.textContent),
        shown: [...document.querySelectorAll('.room-step')].filter((s) => !s.hidden).map((s) => s.dataset.step),
        buttons: [...document.querySelectorAll('.room-actions button')].filter((b) => !b.hidden).map((b) => b.className),
      }));
      assert.deepEqual(await state(), { now: '1', marks: ['1', '2', '3'], shown: ['1'], buttons: ['room-cancel', 'room-next'] });
      let f = await p.evaluate(fits);
      assert.ok(f.left >= 0 && f.right <= f.vw && f.top >= 0 && f.bottom <= f.vh, `step 1 inside the window: ${JSON.stringify(f)}`);
      if (shots) await p.screenshot({ path: path.join(shots, `new-bot-${viewport.width}-1.png`) });

      // Next with no name stays on step 1.
      await p.click('.room-next');
      assert.equal((await state()).now, '1', 'a name is needed first');
      // Enter moves on once there is a name.
      await p.fill('input[name=name]', 'Steps test');
      await p.press('input[name=name]', 'Enter');
      assert.deepEqual(await state(), { now: '2', marks: ['✓', '2', '3'], shown: ['2'], buttons: ['room-back', 'room-next'] });
      f = await p.evaluate(fits);
      assert.ok(f.right <= f.vw && f.bottom <= f.vh && f.sideways === false, `step 2 inside the window: ${JSON.stringify(f)}`);
      const pillsWrap = await p.evaluate(() => getComputedStyle(document.querySelector('.backup-pills')).flexWrap);
      assert.equal(pillsWrap, 'wrap', 'credit backup choices wrap, never scroll sideways');
      await p.click('.brain-card:has(input[value=codex])');
      await p.click('.backup-pill:has(input[value=none])');
      if (shots) await p.screenshot({ path: path.join(shots, `new-bot-${viewport.width}-2.png`) });

      // Back keeps what was typed and chosen.
      await p.click('.room-back');
      assert.equal(await p.inputValue('input[name=name]'), 'Steps test');
      await p.click('.room-next');
      assert.equal(await p.evaluate(() => document.querySelector('input[name=provider]:checked').value), 'codex');
      await p.click('.room-next');
      assert.deepEqual(await state(), { now: '3', marks: ['✓', '✓', '3'], shown: ['3'], buttons: ['room-back', 'room-create'] });
      // The folder is open on step 3 without a tap, own folder chosen by default.
      await p.waitForSelector('.folder-recent button');
      assert.equal(await p.getAttribute('.folder-own', 'aria-pressed'), 'true');
      const chips = await p.$$eval('.folder-recent button', (bs) => bs.map((b) => ({ title: b.title, right: b.getBoundingClientRect().right })));
      assert.ok(chips.length >= 7);
      assert.ok(chips.every((c) => c.title.startsWith('/')), 'each chip carries its full path as a tooltip');
      f = await p.evaluate(fits);
      assert.ok(f.left >= 0 && f.right <= f.vw && f.top >= 0 && f.bottom <= f.vh, `step 3 inside the window: ${JSON.stringify(f)}`);
      assert.equal(f.sideways, false, 'nothing on step 3 sticks out sideways');
      assert.equal(f.dialogScrolls, false, 'the sheet itself never scrolls');
      assert.equal(f.bodyOverflowY, 'auto', 'only the middle scrolls');
      assert.ok(chips.every((c) => c.right <= f.right), 'recent chips wrap inside the sheet');
      if (shots) await p.screenshot({ path: path.join(shots, `new-bot-${viewport.width}-3.png`) });
      // Pick a recent project, then go back to its own folder; the footer stays put while the body scrolls.
      await p.click('.folder-recent button[title$="/known-app"]');
      assert.equal(await p.getAttribute('.folder-own', 'aria-pressed'), 'false');
      await p.click('.folder-own');
      assert.equal(await p.inputValue('input[name=cwd]'), '');
      await p.click('.folder-recent button[title$="/paper-bot"]');
      const footerStays = await p.evaluate(() => { const body = document.querySelector('.sheet-body'), foot = document.querySelector('.room-actions'), before = foot.getBoundingClientRect().top; body.scrollTop = body.scrollHeight; return Math.abs(foot.getBoundingClientRect().top - before) < 1; });
      assert.ok(footerStays, 'the Create button stays where it is while the folder list scrolls');

      await p.click('.room-create');
      await p.waitForFunction(() => location.hash.startsWith('#bot:'), null, { timeout: 15000 });
      const made = await p.evaluate(async () => (await (await fetch('/api/bots')).json()).bots.find((b) => b.name === 'Steps test'));
      assert.equal(made.provider, 'codex');
      assert.equal(made.fallback, null, '"Just wait" is stored as no backup');
      assert.equal(made.cwd, path.join(projects, 'paper-bot'));

      // The edit sheet stays one page and fits too.
      await openBotMenu(p); await p.click('.bot-menu-sheet [data-act=settings]'); await p.click('.bot-menu-sheet [data-act=edit]');   // edit lives in bot settings (approved 7-row menu)
      await p.waitForSelector('dialog.room-dialog[open]');
      assert.equal(await p.locator('.sheet-steps').count(), 0, 'no steps when editing');
      f = await p.evaluate(fits);
      assert.ok(f.left >= 0 && f.right <= f.vw && f.top >= 0 && f.bottom <= f.vh && !f.dialogScrolls, `edit sheet inside the window: ${JSON.stringify(f)}`);
      if (shots) await p.screenshot({ path: path.join(shots, `edit-bot-${viewport.width}.png`) });
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
      child.kill();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
}
