import './english-interface.mjs';   // checks the English interface (the app is Hebrew unless the switch says English)
import { openWaiting } from './helpers/chat-head.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

// Owner 2026-11-07: "I can't click out of popups" and "everything feels too squashed together, no air to breathe".
// Design A ("lets go with A"): names only, extras behind the three dots. The bell popup (behind the dots) must close on a press outside it or on Escape, and the dots menu too.
async function harness(run) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-popups-'));
  const config = path.join(tmp, 'config'), home = path.join(tmp, 'home');
  fs.mkdirSync(config); fs.mkdirSync(home);
  const listener = net.createServer(); await new Promise(r => listener.listen(0, '127.0.0.1', r)); const port = listener.address().port; await new Promise(r => listener.close(r));
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['termcontrol/bridge/server.mjs'], { env: { ...process.env, TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: config, TC_BOTS_HOME: home, TC_NO_AGENT_STATUS: '1' }, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 80; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise(r => setTimeout(r, 150)); } }
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    await page.addInitScript(() => localStorage.setItem('termcontrol-fleet-tab', 'bots'));
    const bots = ['a', 'b', 'c'].map((n, i) => ({ id: String(i).repeat(12), name: n + '-bot', state: i === 1 ? 'working' : i === 2 ? 'working' : 'idle', provider: 'claude', ...(i === 1 ? { helperProgress: { steps: { done: 2, total: 5 } } } : {}) }));
    await page.route('**/api/bots', r => r.request().method() !== 'GET' ? r.continue() : r.fulfill({ contentType: 'application/json', body: JSON.stringify({ botBatch: true, bots, groups: [], archived: [], providers: ['claude', 'codex'], models: { claude: [], codex: [] } }) }));
    await page.route('**/api/waiting', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ items: [{ key: 'k1', kind: 'answer', source: 'bot', who: 'a-bot', what: 'A question?', todo: 'Answer it', go: '#bot:000000000000' }] }) }));
    await page.goto(base);
    await page.evaluate(() => { document.querySelector('#email').value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await page.waitForSelector('.bots-home .bot-row', { timeout: 20000 });
    await run(page);
  } finally { await browser?.close(); child.kill('SIGTERM'); }
}

test('the bell popup closes on a press outside it and on Escape', { timeout: 60000 }, () => harness(async (page) => {
  assert.equal(await page.locator('.fleet-more').count() > 0, true, 'the three-dots button exists');
  // v3 header A (R-34998): the bell lives inside "more"; the panel opens from there.
  await page.waitForSelector('.fleet-content>.waiting-panel', { state: 'attached', timeout: 5000 }).catch(() => {});
  await openWaiting(page);
  assert.equal(await page.evaluate(() => document.querySelector('.waiting-panel').open), true);
  await page.mouse.click(700, 500);
  assert.equal(await page.evaluate(() => document.querySelector('.waiting-panel').open), false, 'outside press closes it');
  await openWaiting(page);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.querySelector('.waiting-panel').open), false, 'Escape closes it');
}));

test('bot rows are names only; the three dots open a floating menu that moves nothing', { timeout: 60000 }, () => harness(async (page) => {
  assert.equal(await page.locator('.fleet-more').count() > 0, true, 'the three-dots button exists');
  const vis = (sel) => page.evaluate((q) => [...document.querySelectorAll(q)].some(e => e.getClientRects().length > 0), sel);
  assert.equal(await vis('.bots-home .bot-row .room-last'), false, 'no status line under the names');
  assert.equal(await vis('.bots-home>.bots-actions'), false, 'footer links are not in the list');
  const lanes = () => page.evaluate(() => ['.fleet-tabs', '.fleet-tools', '.bots-list'].map(q => { const r = document.querySelector(q).getBoundingClientRect(); return [q, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(' '); }));
  const before = await lanes();
  await page.locator('.fleet-more:visible').first().click();
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.fleet-menu').count(), 1, 'the dots open a floating menu');
  assert.deepEqual(await lanes(), before, 'opening the menu leaves both lanes and the list where they were');
  const labels = await page.$$eval('.fleet-menu .fm-item', els => els.map(e => e.textContent.trim()));
  assert.ok(labels.includes('Select bots') && labels.includes('Removed bots'), `menu has the bot actions, got ${labels}`);
  await page.mouse.click(700, 500);
  assert.equal(await page.locator('.fleet-menu').count(), 0, 'outside press closes the menu');
  await page.locator('.fleet-more:visible').first().click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.fleet-menu').count(), 0, 'Escape closes the menu');
}));

// 28 Nov (rows.html "סרגל ותפריט", his button yes): the chat header keeps New and one "⋯" (this bot's menu). The list-level
// Manage menu left the chat; every one of its items has a door in the bots list (checked at 375 px before it was removed).
test('the agent screen header has New with the same actions and no second "⋯"', { timeout: 60000 }, () => harness(async (page) => {
  await page.locator('.bots-home .bot-row').first().click();
  await page.waitForTimeout(2500);
  assert.equal(await page.locator('.head-new').count(), 1, 'the header has a New button');
  await page.click('.head-new');
  const create = await page.$$eval('.fleet-menu .fm-item', els => els.map(e => e.textContent.trim()));
  assert.deepEqual(create, ['New bot', 'New group', 'New agent', 'New folder', 'New room']);
  assert.equal(await page.locator('.head-manage').count(), 0, 'no list-level Manage in a chat');
}));

test('hook notices stay out of the chat and long questions get structure', { timeout: 60000 }, () => harness(async (page) => {
  assert.equal(await page.evaluate(() => typeof window.__tc?.structureAsk), 'function', 'text helpers exist');
  const out = await page.evaluate(() => ({
    hook: window.__tc.isInternalUserText('<hook_prompt hook_run_id="stop:13">Partial assigned work</hook_prompt>'),
    typed: window.__tc.isInternalUserText('please check the hooks'),
    html: window.__tc.structureAsk('To continue the refresh: create a new key at https://example.test/tokens and save it in the vault under the dev project. Write here when it is saved; do not send the key in the chat.'),
  }));
  assert.equal(out.hook, true); assert.equal(out.typed, false);
  assert.match(out.html, /class="ask-lead"/); assert.equal((out.html.match(/<li/g) || []).length, 3, 'one line per step');
  assert.equal(await page.evaluate(() => window.__tc.structureAsk('Short question?')), '<p dir="auto">Short question?</p>');
}));

test('chat look C: no sender labels, 17px text, a pinned question box', { timeout: 60000 }, () => harness(async (page) => {
  const out = await page.evaluate(() => {
    document.body.classList.add('chat', 'bot-view');
    const main = document.getElementById('main');
    main.innerHTML = '<div class="bot-feed"><article class="msg assistant" aria-label="health-coach_dev"><div class="bubble richbubble">Hello</div></article></div><section class="askbox"><div class="askbody"><p>Question?</p></div></section>';
    const msg = main.querySelector('.msg'), bubble = main.querySelector('.bubble'), ask = main.querySelector('.askbox');
    return { label: getComputedStyle(msg, '::before').display, size: getComputedStyle(bubble).fontSize, sticky: getComputedStyle(ask).position };
  });
  assert.equal(out.label, 'none', 'no sender label before each message');
  assert.equal(out.size, '17px', 'readable text size');
  assert.equal(out.sticky, 'sticky', 'the question stays above the message box');
}));

test('buttons are slightly rounded rectangles, never pills', { timeout: 60000 }, () => harness(async (page) => {
  const radii = await page.evaluate(() => [...document.querySelectorAll('button')].filter(b => b.getClientRects().length).map(b => [b.className || b.textContent.trim().slice(0, 20), parseFloat(getComputedStyle(b).borderTopLeftRadius)]));
  assert.ok(radii.length >= 4, 'there are visible buttons to check');
  const bad = radii.filter(([, r]) => r > 8);
  assert.deepEqual(bad, [], 'no button is rounder than 8px');
}));

test('every working row has a slim progress bar: filled by steps, or moving with no percentage', { timeout: 60000 }, () => harness(async (page) => {
  const bars = await page.evaluate(() => [...document.querySelectorAll('.bots-home .bot-row')].map(r => { const b = r.querySelector('.bot-progress'); return b ? { indeterminate: b.classList.contains('indet'), fill: b.firstElementChild.style.transform } : null; }));
  assert.equal(bars[0], null, 'an idle bot has no bar');
  assert.deepEqual(bars[1], { indeterminate: false, fill: 'scaleX(0.4)' }, '2 of 5 steps fills 40%');
  assert.deepEqual(bars[2], { indeterminate: true, fill: '' }, 'no task list: a moving bar with no percentage');
}));

test('the question card has no disabled parts, outlined choices, and leaves the message box in view', { timeout: 60000 }, () => harness(async (page) => {
  const out = await page.evaluate(() => {
    document.body.classList.add('chat', 'bot-view');
    const main = document.getElementById('main');
    main.innerHTML = '<div class="bot-feed"></div><section class="askbox"><div class="askbody"><div class="answer-tools"><button type="button" class="typeinstead" disabled>Custom answer unavailable</button></div><div class="opts"><button type="button">Yes</button><button type="button">No</button></div></div></section><form class="composer bot-composer"><button type="button" class="pending-answer">Show answer choices</button></form>';
    const tools = main.querySelector('.answer-tools'), btn = main.querySelector('.opts button'), pending = main.querySelector('.pending-answer');
    return { tools: getComputedStyle(tools).display, fill: getComputedStyle(btn).backgroundColor, pending: getComputedStyle(pending).display };
  });
  assert.equal(out.tools, 'none', 'the disabled custom answer is not shown');
  assert.equal(out.fill, 'rgba(0, 0, 0, 0)', 'choices are outlined, not filled');
  assert.equal(out.pending, 'none', 'no second button taking the message box place');
}));
