import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { fixture, tinyPicture, approvedPicture, sleep, until } from './fixture.mjs';

async function browserPage(t, f, viewport = { width: 1400, height: 940 }) {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport });
  await context.addCookies([{ name: 'tc_session', value: f.cookie.slice('tc_session='.length), url: f.base }]);
  const page = await context.newPage(); const errors = [];
  // This suite isolates the chat view. The real switch is exercised through
  // the signed-in integration browser test, not this runner-only fixture.
  await page.route('**/api/trial-chat/switch', route => route.fulfill({ json: { mode: 'on', enabled: true, canStart: false, reasons: [] } }));
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(f.base + '/app/trial/');
  await page.getByRole('textbox', { name: 'Message', exact: true }).waitFor();
  await until(() => page.getByRole('textbox', { name: 'Message', exact: true }).isEnabled());
  t.after(() => assert.deepEqual(errors, []));
  return page;
}

test('Start lists every refusal and polls copying progress while its response is pending', async t => {
  const f = await fixture(t), page = await browserPage(t, f);
  const reasons = ['The old chat is still working.', 'A helper is still open: Private helper.'];
  let state = { mode: 'off', enabled: false, canStart: false, reasons }, posts = 0, finish;
  await page.unroute('**/api/trial-chat/switch');
  await page.route('**/api/trial-chat/switch', async route => {
    if (route.request().method() === 'POST') {
      posts++;
      await new Promise(resolve => { finish = resolve; });
      return route.fulfill({ status: 409, json: { ...state, error: 'Start was refused.', reasons: ['The copied history changed.', 'The result could not be checked.'] } });
    }
    return route.fulfill({ json: state });
  });
  await page.reload();
  const control = page.getByRole('region', { name: 'Trial control' });
  for (const reason of reasons) await control.getByText(reason, { exact: true }).waitFor();
  assert.equal(await control.getByRole('button', { name: 'Start trial on this chat' }).isDisabled(), true);
  state = { mode: 'off', enabled: false, canStart: true, reasons: [] };
  await until(() => control.getByRole('button', { name: 'Start trial on this chat' }).isEnabled());
  await control.getByRole('button', { name: 'Start trial on this chat' }).click();
  await until(() => !!finish);
  try {
    state = { mode: 'preparing', enabled: false, canStart: false, reasons: [], progress: { phase: 'copying', completed: 4, total: 25 } };
    await until(async () => (await control.textContent()).includes('Copying history: 4 of 25'));
    assert.equal(await control.getByRole('button', { name: 'Starting…', exact: true }).isDisabled(), true);
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Keep this draft until Start finishes');
    assert.equal(await page.getByRole('button', { name: 'Send message', exact: true }).isDisabled(), true);
    state = { mode: 'off', enabled: false, canStart: true, reasons: [] };
  } finally { finish(); }
  await until(async () => (await control.getAttribute('data-state')) === 'refused');
  const refusal = await control.getByRole('alert').textContent();
  assert.match(refusal, /Start was refused/);
  assert.match(refusal, /The copied history changed/);
  assert.match(refusal, /The result could not be checked/);
  assert.equal(posts, 1);
});

test('phone picture and text drafts survive reload, send shows independent ticks, Stop ends real fake runner', async t => {
  const f = await fixture(t, { hang: true }), page = await browserPage(t, f, { width: 390, height: 844 });
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('תוכנית Workout 12:30');
  await page.locator('input[type=file]').setInputFiles({ name: 'workout.png', mimeType: 'image/png', buffer: Buffer.from(tinyPicture.data.split(',')[1], 'base64') });
  await page.locator('.draft-picture img').waitFor();
  await until(async () => (await page.locator('.draft-note').textContent()) === 'Draft saved on this device');
  await page.reload();
  await until(async () => (await page.getByRole('textbox', { name: 'Message', exact: true }).inputValue()) === 'תוכנית Workout 12:30');
  assert.equal(await page.locator('.draft-picture img').count(), 1);
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await page.locator('.message.owner .preview img').waitFor();
  await until(async () => (await page.locator('.message.owner .meta .receipt').getAttribute('aria-label')) === 'Sent · agent received');
  assert.equal(await page.locator('.message.owner .caption .receipt').getAttribute('aria-label'), 'Sent · agent receipt not known');
  assert.equal(await page.locator('.message.owner p').getAttribute('dir'), 'auto');
  await page.locator('.preview').click(); await page.locator('dialog[open]').waitFor(); await page.getByRole('button', { name: 'Close preview' }).click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await until(async () => (await page.locator('.work-copy').textContent()).startsWith('Stopped'));
  assert.equal(f.runner.processes.size, 0);
  assert.equal(await page.locator('[data-running=true]').count(), 0);
  assert.equal((await f.runner.view()).stopped, true);
});

test('older history pages from core, new messages do not move the reader or replace unchanged message nodes', async t => {
  const f = await fixture(t);
  const buried = await f.runner.write(f.runner.bot, 'question', { text: 'An older question still needs an answer' });
  for (let i = 0; i < 85; i++) await f.runner.write(f.runner.bot, 'message', { text: `Earlier answer ${i} · שלום health-coach\n${'A useful plan. '.repeat(14)}` });
  const page = await browserPage(t, f);
  assert.ok(await page.locator('.message').count() < 85);
  assert.equal(await page.locator('.requests .request').count(), 1);
  assert.match(await page.locator('.requests').textContent(), /An older question still needs an answer/);
  assert.equal(await page.getByRole('button', { name: 'Stop', exact: true }).count(), 0);
  // Refreshing only the latest page must remove a settled older question, even
  // though its original history page has never been loaded into the browser.
  await f.runner.write(f.runner.owner, 'dismiss', { reason: 'Settled for the fixture' }, buried.id);
  await until(async () => await page.locator('.requests .request').count() === 0);
  await page.locator('.feed').evaluate(node => { node.scrollTop = 160; });
  const anchor = await page.locator('.message').nth(2).getAttribute('data-entry');
  const initial = await page.locator(`[data-entry="${anchor}"]`).evaluate(node => { window.savedTrialNode = node; return node.getBoundingClientRect().top; });
  await f.runner.write(f.runner.bot, 'message', { text: 'A new answer below.' });
  await page.getByRole('button', { name: 'New below' }).waitFor();
  assert.ok(Math.abs(await page.locator(`[data-entry="${anchor}"]`).evaluate(node => node.getBoundingClientRect().top) - initial) < 2);
  assert.equal(await page.locator(`[data-entry="${anchor}"]`).evaluate(node => node === window.savedTrialNode), true);
  const count = await page.locator('.message').count();
  await page.getByRole('button', { name: 'Earlier messages', exact: true }).dispatchEvent('click');
  await until(async () => (await page.locator('.message').count()) > count);
  assert.ok(Math.abs(await page.locator(`[data-entry="${anchor}"]`).evaluate(node => node.getBoundingClientRect().top) - initial) < 2);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.getByRole('button', { name: 'Toggle requests' }).click();
  await page.reload();
  await page.getByRole('textbox', { name: 'Message', exact: true }).waitFor();
  assert.equal(await page.locator('.requests').isVisible(), false);
});

test('stale activity stops animating while Stop stays available; internal notices stay folded or absent', async t => {
  const f = await fixture(t, { hang: true });
  await f.api('/message', { id: randomUUID(), text: 'Work on my plan', pictures: [] });
  await until(() => f.runner.processes.size > 0);
  await f.runner.write(f.runner.bot, 'handoff', { text: 'INTERNAL_HELPER_INSTRUCTIONS' }, null, { recipient: 'helper' });
  await f.runner.write(f.runner.bot, 'guard', { text: 'INTERNAL_GUARD_WARNING' });
  const page = await browserPage(t, f);
  await until(async () => await page.locator('[data-running=true]').count() === 1);
  assert.equal(await page.locator('.handoff p').isVisible(), false);
  assert.equal(await page.getByText('INTERNAL_GUARD_WARNING', { exact: true }).count(), 0);
  await page.clock.install({ time: Date.now() }); await page.clock.fastForward(35000);
  await until(async () => await page.locator('[data-running=true]').count() === 0);
  assert.match(await page.locator('.work-copy').textContent(), /Not sure.*last report/);
  assert.equal(await page.getByRole('button', { name: 'Stop', exact: true }).isVisible(), true);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await until(async () => (await f.runner.view()).stopped);
});

test('uncertain send keeps the picture draft across reload and never automatically retries', async t => {
  const f = await fixture(t), page = await browserPage(t, f);
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Keep my exact draft');
  await page.locator('input[type=file]').setInputFiles({ name: 'saved.png', mimeType: 'image/png', buffer: Buffer.from(tinyPicture.data.split(',')[1], 'base64') });
  await page.locator('.draft-picture img').waitFor(); let sends = 0;
  await page.route('**/api/trial-chat/message', route => { sends++; return route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }); });
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
  await page.getByText('Delivery is not confirmed. Your draft is kept. Check the conversation before sending again.').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Send message', exact: true }).isDisabled(), true);
  await page.reload(); await page.getByRole('button', { name: 'Keep editing this draft' }).waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Message', exact: true }).inputValue(), 'Keep my exact draft');
  assert.equal(await page.locator('.draft-picture img').count(), 1); assert.equal(sends, 1);
  assert.equal((await f.runner.view()).entries.filter(e => e.kind === 'owner-message').length, 0);
});

async function seedDesign(f) {
  const owner = async (text, received = true) => {
    const e = await f.runner.message(text);
    if (received) await f.runner.write(f.runner.bot, 'state', { state: 'received', reason: 'Fixture provider receipt' }, e.id);
    await f.runner.write(f.runner.owner, 'state', { state: 'closed', reason: 'Fixture turn ended' }, e.id);
    return e;
  };
  await owner('אפשר לנקות את העיצוב של הצ׳אט? לשמור על המראה של Grok Bot, רק בלי כל הודעות המערכת באמצע.');
  await f.runner.write(f.runner.bot, 'message', { text: 'כן. השיחה תישאר נקייה, וההתקדמות תופיע בשורה אחת, והפרטים יהיו מאחורי Details. אכין שלוש אפשרויות לבחירה.' });
  const message = await owner('גם ב־health-coach: תמונה אמיתית בתצוגה מקדימה, וכפתור Stop כשמשהו עובד. הנה דוגמה.');
  const picture = approvedPicture(), bytes = Buffer.from(picture.data.split(',')[1], 'base64'), path = join(f.directory, 'fixture-image.png');
  writeFileSync(path, bytes);
  const id = randomUUID();
  await f.runner.write(f.runner.owner, 'attachment', { id, file: path, digest: createHash('sha256').update(bytes).digest('hex'), mime: picture.type, name: picture.name }, message.id, { id });
  await f.runner.write(f.runner.owner, 'receipt', {}, id);
  await owner('תראה לי שלוש אפשרויות, גם בטלפון.', false);
  const work = await f.runner.write(f.runner.bot, 'request', { text: 'שלוש אפשרויות לעיצוב הצ׳אט', next: 'Next: choose a design', ownerVisible: true });
  await f.runner.write(f.runner.bot, 'state', { state: 'working', reason: 'Fixture is working' }, work.id);
  await f.runner.write(f.runner.bot, 'progress', { text: 'Preparing phone layouts', step: 2, total: 3 }, work.id);
  await f.runner.write(f.runner.bot, 'request', { text: 'תצוגה מקדימה לצלילי האימון', next: 'Try Soft bell in health-coach', ownerVisible: true });
}
test('approved design A sizes and headless screenshots on desktop and phone', async t => {
  const f = await fixture(t); await seedDesign(f);
  const evidence = process.env.TC_TRIAL_EVIDENCE || '/tmp/termcontrol-trial-chat-evidence'; mkdirSync(evidence, { recursive: true });
  const results = [];
  for (const viewport of [{ width: 1400, height: 940 }, { width: 390, height: 844 }]) {
    const page = await browserPage(t, f, viewport);
    await page.locator('.preview img').waitFor();
    await until(() => page.locator('.preview img').evaluate(image => image.complete && image.naturalWidth > 0));
    await page.evaluate(() => document.fonts.ready); await sleep(150);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const boxes = await page.evaluate(() => Object.fromEntries(['sidebar', 'header', 'composer', 'requests'].map(name => { const node = document.querySelector('.' + name), rect = node.getBoundingClientRect(); return [name, { x: rect.x, y: rect.y, width: rect.width, height: rect.height, visible: getComputedStyle(node).display !== 'none' }]; })));
    assert.equal(boxes.header.height, viewport.width > 700 ? 76 : 64);
    assert.equal(boxes.composer.x, viewport.width > 700 ? 284 : 12);
    assert.equal(boxes.composer.width, viewport.width > 700 ? 808 : 366);
    if (viewport.width > 700) { assert.equal(boxes.sidebar.width, 256); assert.equal(boxes.requests.width, 280); }
    const path = join(evidence, viewport.width > 700 ? 'desktop.png' : 'phone.png');
    await page.screenshot({ path }); results.push({ viewport, path, boxes });
    await page.close();
  }
  writeFileSync(join(evidence, 'geometry.json'), JSON.stringify(results, null, 2));
});
