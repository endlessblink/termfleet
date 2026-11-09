import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { ListFolders } from '../bridge/list-folders.mjs';

// Noam 2026-11-09 (R-25946): "needs to enable folders in the agents view / labels I can fold".
// The bots list gets his own folders: made and filled from a bot's right-click menu, folded by a click on the
// name, remembered on the bridge (phone and PC agree), and a folded folder still shows when a bot inside needs him.
// Set BOT_FOLDERS_SHOTS=<dir> to also save pictures of each state.
const SHOTS = process.env.BOT_FOLDERS_SHOTS || '';
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };

const now = Date.now(), ago = (min) => new Date(now - min * 60_000).toISOString();
const BOTS = [
  { id: 'a00000000001', name: 'Orchestrator', state: 'working', activity: 'Checking the release', activitySince: now - 90_000, provider: 'claude', color: '#d97757', lastAt: ago(1) },
  { id: 'a00000000002', name: 'Personal assistant', state: 'idle', provider: 'claude', color: '#7aa2a0', lastAt: ago(14) },
  { id: 'a00000000003', name: 'Diet bot', state: 'idle', provider: 'claude', color: '#8cc79a', lastAt: ago(52) },
  { id: 'a00000000004', name: 'Exercise bot', state: 'needs-you', blocked: { ask: 'Which plan this week?' }, provider: 'codex', color: '#5aa9e6', lastAt: ago(8) },
  { id: 'a00000000005', name: 'Paper bot', state: 'idle', provider: 'claude', color: '#c9a35a', lastAt: ago(190) },
  { id: 'a00000000006', name: 'Bina bot', state: 'idle', provider: 'claude', color: '#b58ad6', lastAt: ago(260) },
  { id: 'a00000000007', name: 'Botson', state: 'idle', provider: 'codex', color: '#d98aa3', lastAt: ago(1500) },
  { id: 'a00000000008', name: 'Lead finder', state: 'idle', provider: 'claude', color: '#9aa7d9', lastAt: ago(3000) },
];

test('store: bot folders are kept apart from the terminal chats folders', () => {
  const store = new ListFolders(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bot-folders-')), 'list-folders.json'));
  store.apply('me', { op: 'create', name: 'Studio' });
  let s = store.apply('me', { scope: 'bots', op: 'create', name: 'Health', pane: 'a00000000003' });
  assert.deepEqual((s.botFolders || []).map((f) => f.name), ['Health'], 'a bot folder is its own kind of folder');
  assert.deepEqual(s.folders.map((f) => f.name), ['Studio']);
  const health = s.botFolders[0].id;
  assert.equal(s.botMembers.a00000000003, health);
  assert.deepEqual(s.members, {});
  // the same name is free in the other list; a second one in the same list is refused in plain words
  store.apply('me', { scope: 'bots', op: 'create', name: 'Studio' });
  assert.throws(() => store.apply('me', { scope: 'bots', op: 'create', name: 'health' }), /already a folder called/);
  s = store.apply('me', { scope: 'bots', op: 'collapse', id: health, collapsed: true });
  assert.equal(s.botFolders[0].collapsed, true);
  s = store.apply('me', { scope: 'bots', op: 'move', pane: 'a00000000004', folder: health });
  s = store.apply('me', { scope: 'bots', op: 'order', id: health, direction: 'down' });
  assert.deepEqual(s.botFolders.map((f) => f.name), ['Studio', 'Health']);
  // a terminal-folder id is not a bot folder
  assert.throws(() => store.apply('me', { scope: 'bots', op: 'rename', id: s.folders[0].id, name: 'X' }), /no longer exists/);
  s = store.apply('me', { scope: 'bots', op: 'remove', id: health });
  assert.deepEqual(s.botMembers, {}, 'removing a folder only unfiles its bots');
  assert.deepEqual(s.folders.map((f) => f.name), ['Studio'], 'the terminal folders were never touched');
  // a store written before bot folders existed still reads
  fs.writeFileSync(store.file, JSON.stringify({ old: { folders: [], members: {} } }));
  assert.deepEqual(store.read('old').botFolders, []);
  assert.equal(store.apply('old', { scope: 'bots', op: 'create', name: 'First' }).botFolders.length, 1);
});

async function harness(run, { width = 1280, height = 860, bots = BOTS } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-botfolders-'));
  const config = path.join(tmp, 'config'), home = path.join(tmp, 'home');
  fs.mkdirSync(config); fs.mkdirSync(home);
  const listener = net.createServer(); await new Promise((r) => listener.listen(0, '127.0.0.1', r)); const port = listener.address().port; await new Promise((r) => listener.close(r));
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { env: { ...process.env, TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: config, TC_BOTS_HOME: home, TC_NO_AGENT_STATUS: '1' }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width, height } });
    await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
    const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('**/api/bots', (route) => route.request().method() !== 'GET' ? route.continue()
      : route.fulfill({ contentType: 'application/json', body: JSON.stringify({ botBatch: true, bots, groups: [], archived: [], providers: ['claude', 'codex'], models: { claude: [], codex: [] } }) }));
    await page.goto(base);
    await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await page.locator('.bots-list .bot-row').first().waitFor({ timeout: 20000 });
    await run(page, base);
    assert.deepEqual(errors, [], 'no page errors');
  } finally { await browser?.close(); child.kill('SIGTERM'); }
}

// The page's script is a module, so the test talks to the bridge the way the page does and then reloads.
const state = (page) => page.evaluate(async () => (await fetch('/api/list-folders')).json());
const change = async (page, body) => {
  const out = await page.evaluate(async (b) => { const r = await fetch('/api/list-folders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { ok: r.ok, body: await r.json() }; }, body);
  assert.ok(out.ok, JSON.stringify(out.body));
  await page.reload();
  await page.locator('.bots-list .bot-row').first().waitFor({ state: 'attached', timeout: 20000 });
  return out.body;
};
const folded = async (page, name, want) => { for (let i = 0; i < 60; i++) { if (Boolean((await state(page)).botFolders.find((f) => f.name === name)?.collapsed) === want) return; await page.waitForTimeout(100); } assert.fail(`${name} never became ${want ? 'folded' : 'open'} on the bridge`); };
const namesIn = (page, sel) => page.locator(sel).evaluateAll((els) => els.map((el) => el.querySelector('.room-name').textContent.trim()));

test('desktop: make a folder from a bot, fold it, and it stays folded', { timeout: 90000 }, () => harness(async (page) => {
  // no folders yet: the list is exactly the plain list
  assert.equal(await page.locator('.bot-folder').count(), 0);
  assert.equal(await page.locator('.bots-list > .bot-row').count(), BOTS.length);
  await shot(page, '1-before');

  // right-click a bot -> Move to folder… -> name it -> it is made and the bot is inside
  await page.locator('.bot-row[data-bot=a00000000003]').click({ button: 'right' });
  await page.locator('.pane-menu').waitFor();
  assert.equal(await page.locator('.pane-menu [data-move-folder]').count(), 1, 'a bot\'s menu offers Move to folder');
  await page.locator('.pane-menu [data-move-folder]').click();
  await page.locator('.list-sheet input').fill('Health');
  await shot(page, '2-move-to-folder');
  await page.locator('.list-sheet .sheet-primary').click();
  const health = page.locator('.bot-folder', { has: page.locator('.bf-name', { hasText: 'Health' }) });
  await health.waitFor();
  assert.deepEqual(await namesIn(page, '.bot-folder .bot-row'), ['Diet bot']);
  assert.equal(await page.locator('.bots-list > .bot-row').count(), BOTS.length - 1, 'the other bots stay on top, unfiled');

  // a second bot joins the existing folder from the same menu
  await page.locator('.bot-row[data-bot=a00000000004]').click({ button: 'right' });
  await page.locator('.pane-menu [data-move-folder]').click();
  await page.locator('.list-sheet .choice', { hasText: 'Health' }).click();
  await page.locator('.bot-folder .bot-row[data-bot=a00000000004]').waitFor();
  assert.equal((await health.locator('.bf-count').textContent()).trim(), '2');

  // two more folders for the picture
  const work = await change(page, { scope: 'bots', op: 'create', name: 'Work', pane: 'a00000000005' });
  await change(page, { scope: 'bots', op: 'move', pane: 'a00000000008', folder: work.botFolders.find((f) => f.name === 'Work').id });
  const all = await change(page, { scope: 'bots', op: 'create', name: 'Teaching', pane: 'a00000000006' });
  assert.equal(all.folders.length, 0, 'no terminal folder was made');
  await page.locator('.bot-folder').nth(2).waitFor();
  await page.mouse.move(700, 500);
  await shot(page, '3-folders-open');

  // open folder: the bot's own dot speaks, the folder shows none
  assert.equal(await health.locator('.bf-signal').isVisible(), false);
  // fold by clicking the name; the dot for "needs you" moves up to the folder
  await health.locator('.bot-folder-head').click();
  await folded(page, 'Health', true);
  assert.equal(await health.locator('.bot-row').first().isVisible(), false);
  assert.equal(await health.locator('.bf-signal[data-signal=needs]').isVisible(), true, 'a folded folder still says a bot needs him');
  await page.locator('.bot-folder', { has: page.locator('.bf-name', { hasText: 'Teaching' }) }).locator('.bot-folder-head').click();
  await folded(page, 'Teaching', true);
  await page.mouse.move(700, 500);
  await shot(page, '4-folded');

  // keyboard: the label is a real control
  await health.locator('.bot-folder-head').focus();
  await page.keyboard.press('Enter');
  await folded(page, 'Health', false);
  await page.keyboard.press('Enter');
  await folded(page, 'Health', true);

  // it is remembered on the bridge: a fresh load is still folded
  await page.reload();
  await health.waitFor({ timeout: 20000 });
  assert.equal(await health.evaluate((el) => el.open), false);
  assert.equal(await page.locator('.bot-folder', { has: page.locator('.bf-name', { hasText: 'Work' }) }).evaluate((el) => el.open), true);

  // searching opens a folded folder for its hit and never saves that
  await page.locator('.fleet-search-open').click();
  await page.locator('.fleet-search').fill('diet');
  await page.locator('.bot-folder .bot-row[data-bot=a00000000003]').waitFor({ state: 'visible' });
  assert.equal(await page.locator('.bot-folder', { has: page.locator('.bf-name', { hasText: 'Work' }) }).isVisible(), false, 'folders with no hit step aside');
  await page.locator('.fleet-search').fill('');
  await page.waitForFunction(() => !document.querySelector('.bot-folder[data-collapsed]').open);
  assert.equal((await state(page)).botFolders.find((f) => f.name === 'Health').collapsed, true);

  // the folder's own menu: rename, reorder, remove; removing only unfiles
  await health.locator('.bot-folder-head').hover();
  await health.locator('.bf-more').click();
  await shot(page, '5-folder-menu');
  assert.equal(await page.locator('.list-sheet [data-hide]').count(), 0);
  await page.locator('.list-sheet [data-remove]').click();
  await page.locator('.list-sheet').waitFor({ state: 'detached' });
  assert.equal((await state(page)).botFolders.some((f) => f.name === 'Health'), false);
  await page.locator('.bots-list > .bot-row[data-bot=a00000000003]').waitFor();
  await page.locator('.bots-list > .bot-row[data-bot=a00000000004]').waitFor();
}));

test('phone width: folders fold the same way and the options button is always there', { timeout: 90000 }, () => harness(async (page) => {
  const made = await change(page, { scope: 'bots', op: 'create', name: 'Health', pane: 'a00000000003' });
  assert.equal(made.botFolders?.length, 1, 'the bridge keeps bot folders');
  await change(page, { scope: 'bots', op: 'move', pane: 'a00000000004', folder: made.botFolders[0].id });
  await change(page, { scope: 'bots', op: 'create', name: 'Work', pane: 'a00000000005' });
  const health = page.locator('.bot-folder').first();
  await health.waitFor();
  const box = await health.locator('.bot-folder-head').boundingBox();
  assert.ok(box.height >= 40, 'the label is tall enough to tap');
  assert.ok(box.x >= 0 && box.x + box.width <= 390, 'nothing runs off the side');
  await health.locator('.bot-folder-head .bf-name').click();
  await folded(page, 'Health', true);
  await shot(page, '6-phone');
}, { width: 390, height: 780 }));
