import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright';

const moduleFile = new URL('../app/startup-questions.mjs', import.meta.url);
const cssFile = new URL('../app/startup-questions.css', import.meta.url);

test('approved startup components wait for successful owner actions', { timeout: 60000 }, async () => {
  const api = fs.existsSync(moduleFile) ? await import(moduleFile) : {};
  assert.equal(typeof api.renderStartupQuestion, 'function', 'the approved question needs a renderer');
  assert.equal(typeof api.renderStartupSetting, 'function', 'the approved setting needs a renderer');
  const server = http.createServer((req, res) => {
    if (req.url === '/component.mjs') { res.setHeader('content-type', 'text/javascript'); return res.end(fs.readFileSync(moduleFile)); }
    if (req.url === '/component.css') { res.setHeader('content-type', 'text/css'); return res.end(fs.readFileSync(cssFile)); }
    res.setHeader('content-type', 'text/html');
    res.end('<!doctype html><html lang="he" dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/component.css"><body style="margin:16px;background:#0a0a0b"><div id="question"></div><div id="setting" style="margin-top:24px"></div><script type="module">import * as api from "/component.mjs";window.api=api;</script></body></html>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const base = `http://127.0.0.1:${server.address().port}`;
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    await page.goto(base);
    await page.waitForFunction(() => Boolean(window.api));
    await page.evaluate(() => {
      window.changes = [];
      window.setting = window.api.renderStartupSetting(document.querySelector('#setting'), undefined, {
        project: '/projects/termfleet', onChange: async next => { window.changes.push(next); return { ok: true }; },
      });
      window.approvals = 0;
      window.question = window.api.renderStartupQuestion(document.querySelector('#question'), {
        id: 'question-1', provider: 'Claude', project: 'termfleet', kind: 'folder-trust',
      }, {
        onApprove: () => { window.approvals++; return new Promise(resolve => { window.approveResolve = resolve; }); },
        onDefer: async () => ({ ok: true }),
      });
    });
    assert.equal(await page.getByRole('switch').getAttribute('aria-checked'), 'false');
    assert.equal(await page.getByRole('button', { name: 'רק בפרויקט הזה', exact: true }).count(), 0);
    await page.getByRole('switch').click();
    assert.equal(await page.getByRole('switch').getAttribute('aria-checked'), 'true');
    await page.getByRole('button', { name: 'רק בפרויקט הזה', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.changes), [
      { enabled: true, scope: 'all', project: null },
      { enabled: true, scope: 'project', project: '/projects/termfleet' },
    ]);
    await page.getByRole('button', { name: 'לא עכשיו', exact: true }).click();
    assert.match(await page.locator('#question').innerText(), /הסוכן ממשיך לחכות/);
    await page.getByRole('button', { name: 'לאשר', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'לאשר', exact: true }).isDisabled(), true);
    assert.equal(await page.evaluate(() => window.approvals), 1);
    await page.evaluate(() => window.approveResolve({ error: 'לא נשלח' }));
    await page.waitForFunction(() => document.querySelector('#question [role=alert]')?.textContent === 'לא נשלח');
    assert.equal(await page.getByRole('button', { name: 'לאשר', exact: true }).isEnabled(), true);
    await page.getByRole('button', { name: 'לאשר', exact: true }).click();
    await page.evaluate(() => window.approveResolve({ ok: true }));
    await page.waitForFunction(() => document.querySelector('#question').textContent.includes('האישור נשלח'));
    assert.equal(await page.getByRole('button', { name: 'לאשר', exact: true }).count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.evaluate(() => {
      window.setting.destroy();
      window.setting = window.api.renderStartupSetting(document.querySelector('#setting'), undefined, {
        onChange: async () => { throw Error('לא נשמר'); },
      });
    });
    await page.getByRole('switch').click();
    await page.waitForFunction(() => document.querySelector('#setting [role=alert]')?.textContent === 'לא נשמר');
    assert.equal(await page.getByRole('switch').getAttribute('aria-checked'), 'false');
    assert.equal(await page.getByRole('switch').isEnabled(), true);
    await page.evaluate(() => {
      window.setting.destroy();
      window.setting = window.api.renderStartupSetting(document.querySelector('#setting'), { enabled: true, scope: 'all' }, {
        onChange: async () => ({ ok: true }),
      });
      window.question.destroy();
      window.question = window.api.renderStartupQuestion(document.querySelector('#question'), {
        id: 'question-2', provider: '<img src=x onerror=alert(1)>', project: 'termfleet', kind: 'hooks-review', hookCount: 3,
      });
    });
    assert.equal(await page.getByRole('button', { name: 'רק בפרויקט הזה', exact: true }).isDisabled(), true);
    assert.equal(await page.locator('#question img').count(), 0, 'record content is text, never markup');
    assert.match(await page.locator('#question').innerText(), /נוספו או השתנו 3 כלים אוטומטיים/);
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `no overflow at ${width}`);
    }
    await page.evaluate(() => {
      window.setting.destroy(); window.changes = [];
      window.setting = window.api.renderStartupSetting(document.querySelector('#setting'), { enabled: false, scope: 'project', project: '/projects/desk' }, {
        project: '/projects/desk', onChange: async next => { window.changes.push(next); return { ok: true }; },
      });
    });
    await page.getByRole('switch').click();
    assert.deepEqual(await page.evaluate(() => window.changes), [{ enabled: true, scope: 'project', project: '/projects/desk' }], 'reenabling preserves the saved project scope');
    await page.evaluate(() => {
      window.setting.destroy(); window.changes = [];
      window.setting = window.api.renderStartupSetting(document.querySelector('#setting'), { enabled: false, scope: 'project', project: '/projects/desk' }, {
        project: '/projects/termfleet', onChange: async next => { window.changes.push(next); return { ok: true }; },
      });
    });
    assert.equal(await page.getByRole('switch').isDisabled(), true, 'a different project cannot silently change the saved scope');
    assert.match(await page.locator('#setting [role=status]').innerText(), /\/projects\/desk/);
    assert.equal(await page.getByRole('button', { name: 'רק בפרויקט הזה', exact: true }).getAttribute('aria-pressed'), 'false');
    await page.getByRole('button', { name: 'רק בפרויקט הזה', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.changes), [{ enabled: true, scope: 'project', project: '/projects/termfleet' }]);
    assert.equal(await page.getByRole('switch').isEnabled(), true);
    await page.evaluate(() => { window.setting.destroy(); window.question.destroy(); });
    assert.equal(await page.locator('#question').innerHTML(), '');
    assert.equal(await page.locator('#setting').innerHTML(), '');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});
