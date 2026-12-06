import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';
import { localAppModule } from './fixtures/local-app-modules.mjs';

const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const pane = (id) => ({ id, sessionId: id, runtimeRunId: 'fixture-run-' + id, title: 'Managed ' + id,
  project: 'Project ' + id, provider: 'codex', alive: true, turn: 'idle', updatedAt: Date.now() });

test('mobile managed chat keeps uncertain text on reconnect without resending', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    let sendCount = 0, inventoryCount = 0, releaseSend;
    const feedReads = [];
    const holdSend = new Promise(resolve => { releaseSend = resolve; });
    const panes = [pane('a'), pane('b')];
    await page.route('**/*', async route => {
      const module = localAppModule(route);
      if (module) return module;
      const request = route.request(), url = new URL(request.url());
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
      if (url.pathname === '/api/panes') {
        inventoryCount++;
        return route.fulfill({ json: { daemon: true, panes, view: 'manual' } });
      }
      if (url.pathname === '/api/feed') {
        feedReads.push(url.searchParams.get('pane'));
        return route.fulfill({json: { pane: panes.find(p => p.id === url.searchParams.get('pane')),
          events: [{ kind: 'assistant', text: 'Synthetic baseline', at: 10 }], reachedStart: true, producing: false }});
      }
      if (url.pathname === '/api/send') {
        sendCount++;
        assert.deepEqual([request.postDataJSON().pane, request.postDataJSON().text], ['a', 'My fixture message']);
        await holdSend;
        return route.abort('connectionreset');
      }
      return route.fulfill({json: {}});
    });
    await page.goto('https://termcontrol.test/');
    await page.locator('.pane[data-id="a"]').click();
    await page.locator('.composer textarea').fill('My fixture message');
    await page.locator('.send').click();
    const outbox = page.locator('.terminal-outbox');
    await outbox.waitFor({timeout: 4000});
    assert.match(await outbox.innerText(), /My fixture message/);
    assert.equal(await outbox.getAttribute('data-phase'), 'sending');
    releaseSend();
    await page.waitForSelector('.terminal-outbox[data-phase="uncertain"]');
    const before = inventoryCount;
    const beforeFeed = feedReads.length;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    for (let i = 0; i < 100 && inventoryCount <= before; i++) await new Promise(r => setTimeout(r, 25));
    assert.ok(inventoryCount > before, 'reconnect refreshes inventory');
    for (let i = 0; i < 100 && feedReads.length <= beforeFeed; i++) await new Promise(r => setTimeout(r, 25));
    assert.ok(feedReads.length > beforeFeed, 'online refreshes the active chat without page resume');
    assert.ok(feedReads.slice(beforeFeed).every(id => id === 'a'));
    assert.equal(await outbox.getAttribute('data-phase'), 'uncertain');
    assert.match(await outbox.innerText(), /My fixture message/);
    assert.equal(sendCount, 1);
    await page.locator('[data-chat-step="1"]').click();
    await page.waitForFunction(() => document.querySelector('.composer')?.dataset.recipient === 'b');
    const afterSwitch = feedReads.length;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    for (let i = 0; i < 100 && feedReads.length <= afterSwitch; i++) await new Promise(r => setTimeout(r, 25));
    assert.ok(feedReads.length > afterSwitch, 'online still refreshes after switch');
    assert.ok(feedReads.slice(afterSwitch).every(id => id === 'b'), 'the old pane has no stale reconnect listener');
    assert.equal(await outbox.count(), 0);
    assert.equal(sendCount, 1);
  } finally {
    await browser.close();
  }
});
