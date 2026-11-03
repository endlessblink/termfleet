import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from '@playwright/test';

const origin = 'https://consent-recovery.invalid';
for (const outcome of ['refused', 'uncertain', 'sent', 'pending']) {
  test(`consent ${outcome}: Close dismisses without retry or access`, async t => {
    const browser = await chromium.launch({ headless: true });
    t.after(() => browser.close());
    const page = await browser.newPage();
    let answers = 0;
    const card = { requestId: 'private-request', binding: 'private-binding', tool: 'browser_request_site_access', target: 'reddit.com', expiresAt: Date.now() + 60000 };
    const script = fs.readFileSync(new URL('../app/site-consent.js', import.meta.url), 'utf8');
    await page.route(origin + '/**', async route => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<button id="chat">Chat</button><p data-site-consent-status></p><script type="module" src="/browser-consent.js"></script>' });
      if (pathname === '/browser-consent.js') return route.fulfill({ contentType: 'text/javascript', body: script });
      if (pathname === '/api/browser-consent/pending') return route.fulfill({ json: { cards: [card] } });
      if (pathname === '/api/browser-consent/answer') {
        answers++;
        if (outcome === 'uncertain') return route.abort();
        return route.fulfill({ status: outcome === 'refused' ? 409 : 200, json: { ok: outcome !== 'refused', code: outcome === 'refused' ? 'request-no-longer-current' : 'host-answer-sent' } });
      }
      throw new Error(`Unexpected operation: ${pathname}`);
    });
    await page.goto(origin + '/');
    const allow = page.getByRole('button', { name: 'Allow once', exact: true });
    await allow.waitFor();
    assert.equal(answers, 0);
    if (outcome !== 'pending') {
      await allow.click();
      await page.waitForFunction(() => !document.querySelector('dialog [role="status"]').textContent.includes('Sending'));
      assert.equal(await allow.isDisabled(), true);
      assert.equal(await page.getByRole('button', { name: 'Deny', exact: true }).isDisabled(), true);
    }
    const close = page.getByRole('button', { name: 'Close', exact: true });
    await close.waitFor({ timeout: 2000 });
    assert.equal(await close.isEnabled(), true);
    await close.click();
    assert.equal(await page.getByRole('dialog').count(), 0);
    // Modal inertness is removed; the normal application becomes interactive.
    await page.getByRole('button', { name: 'Chat', exact: true }).click({ timeout: 1000 });
    await page.waitForTimeout(2200);
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(answers, outcome === 'pending' ? 0 : 1);
    assert.match(await page.locator('[data-site-consent-status]').textContent(), /closed|dismissed/i);
  });
}
