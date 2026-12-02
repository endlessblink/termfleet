import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { viewHref } from '../../../termcontrol/bridge/question-view.mjs';

// Private, synthetic preview verification only. Never connects to live chats.
const root = new URL('./', import.meta.url);
const browser = await chromium.launch({ headless: true });
const errors = [];
const evidence = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', e => { errors.push(e.message); console.error('Browser error:', e.message); });
  const file = new URL('quiet-workspace.html', root);
  const url = process.argv.includes('--public') ? `https://control.in-theflow.com${viewHref(fileURLToPath(file))}` : file.href;
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  assert.deepEqual(errors, [], 'Preview must initialize without script errors');
  const reference = JSON.parse(await fs.readFile(new URL('current-design-reference.json', root), 'utf8'));
  const palette = await page.evaluate(() => {
    const style = selector => {const s=getComputedStyle(document.querySelector(selector));return {background:s.backgroundColor,color:s.color};};
    return {body:style('body'),sidebar:style('.sidebar'),selectedRow:style('.conversation[aria-current=true]'),user:style('.user-message'),answer:style('.agent-message'),composer:style('.composer'),send:style('.send')};
  });
  for (const role of ['body','selectedRow','user','answer','composer','send']) {
    assert.equal(palette[role].background, reference.roles[role].background, `${role} must use the current app's background`);
  }
  assert.equal(palette.sidebar.background, reference.roles.body.background, 'Sidebar must share the current app floor');
  for (const role of ['user','answer','send']) assert.equal(palette[role].color,reference.roles[role].color,`${role} foreground must match current app`);
  for (const [width, height] of [[1440, 1000], [1024, 768], [768, 900], [390, 844], [320, 740]]) {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.locator('[data-id="design"]').click();
    await page.setViewportSize({ width, height });
    for (const state of ['conversation', 'working', 'error', 'empty', 'loading', 'hebrew']) {
      await page.locator('#scenario').selectOption(state);
      const geometry = await page.evaluate(() => ({
        width: innerWidth, docWidth: document.documentElement.scrollWidth,
        bodyHeight: document.body.scrollHeight, height: innerHeight,
        composer: document.querySelector('#composer').getBoundingClientRect().toJSON(),
        title: document.querySelector('#title').getBoundingClientRect().toJSON(),
      }));
      assert(geometry.docWidth <= width, `Horizontal overflow at ${width}/${state}`);
      assert(geometry.bodyHeight <= height + 1, `Body overflow at ${width}/${state}`);
      if (!['empty', 'loading'].includes(state)) {
        assert(geometry.composer.bottom <= height, `Composer offscreen at ${width}/${state}`);
        assert(geometry.composer.top > geometry.title.bottom, 'Composer overlaps header');
      }
      evidence.push({ width, height, state, geometry });
      if (!['empty','loading'].includes(state)) {
        await page.locator('#scroll').evaluate(el => { el.scrollTop = el.scrollHeight; });
        const bounds = await page.locator('.message-actions').evaluate(el => ({ bottom:el.getBoundingClientRect().bottom, boundary:document.getElementById('scroll').getBoundingClientRect().bottom }));
        assert(bounds.bottom <= bounds.boundary, `Final actions unreachable at ${width}/${state}`);
      }
      if ([1440, 390].includes(width)) await page.screenshot({ path: fileURLToPath(new URL(`${width}-${state}.png`, root)) });
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('[data-id="design"]').click();
  await page.locator('#more').click();
  assert(await page.locator('#details').isVisible());
  await page.locator('#close-dialog').click();
  await page.locator('#message').fill('Keep my design draft');
  const enabledSend = await page.locator('#send').evaluate(el => ({background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color}));
  assert.equal(enabledSend.background,reference.roles.send.background,'Enabled send keeps current-app background');
  assert.equal(enabledSend.color,reference.roles.send.color,'Enabled send keeps current-app foreground');
  await page.screenshot({path:fileURLToPath(new URL('1440-enabled-send.png',root))});
  await page.locator('[data-id="notes"]').click();
  await page.locator('#message').fill('Separate notes draft');
  await page.locator('[data-id="design"]').click();
  assert.equal(await page.locator('#message').inputValue(), 'Keep my design draft');
  await page.locator('#scenario').selectOption('error');
  assert(await page.locator('#send').isDisabled());
  await page.locator('#retry').click();
  assert.equal(await page.locator('#message').inputValue(), 'Keep my design draft');
  await page.locator('#send').click();
  assert.equal(await page.locator('.user-message').last().innerText(), 'Keep my design draft');
  await page.locator('#scenario').selectOption('working');
  await page.locator('#stop').click();
  assert(await page.locator('#stop').isHidden());
  await page.locator('#search').fill('desk');
  assert.equal(await page.locator('.conversation').count(), 1);
  await page.locator('#search').fill('no-such-project');
  assert(await page.locator('.empty-search').isVisible());
  await page.locator('#search').fill('');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#back').click();
  assert(await page.locator('.sidebar').isVisible());
  await page.locator('#toast').waitFor({ state: 'hidden' });
  await page.screenshot({ path: fileURLToPath(new URL('390-list.png', root)) });
  await page.locator('[data-id="notes"]').click();
  assert(await page.locator('.sidebar').isHidden());
  assert.equal(await page.locator('#message').inputValue(), 'Separate notes draft');
  assert.deepEqual(errors, []);
  await fs.writeFile(new URL('preview-proof.json', root), JSON.stringify({ scope:'Synthetic headless preview, not production acceptance', passed:true, stylesheetSha256:reference.stylesheetSha256, palette, checks:['Current-app color fidelity for body, sidebar, selection, user, answer, composer, send','30 viewport/state combinations','per-conversation drafts','offline draft preservation','preview send','stop state','search and empty results','phone navigation'], evidence }, null, 2));
  console.log('PASS: current-app color fidelity, 30 responsive state checks, draft isolation, offline draft, send, stop, search, phone navigation; no browser errors.');
} finally { await browser.close(); }
