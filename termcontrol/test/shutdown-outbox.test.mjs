import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const app = fileURLToPath(new URL('../app/', import.meta.url));
for (const width of [390, 1400]) test(`shutdown refusal keeps owner text unaccepted and manual resend explicit at ${width}px`, { timeout: 20000 }, async t => {
  const server = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://fixture').pathname;
    const file = path.resolve(app, name === '/' ? 'index.html' : name.replace(/^\/app\//, ''));
    if (!file.startsWith(app) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.setHeader('content-type', file.endsWith('.html') ? 'text/html' : 'text/javascript');
    res.end(fs.readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const browser = await chromium.launch({ headless: true }); t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 860 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(4000);
  const base = `http://127.0.0.1:${server.address().port}`, sends = [], errors = [];
  const bot = { id: 'shutdown-fixture', name: 'Synthetic chat', provider: 'codex', state: 'idle', helpers: [] };
  const messages = [], text = 'טקסט שלא התקבל\nKeep this exact second line';
  await page.route('**/*', async route => {
    const req = route.request(), u = new URL(req.url());
    if (u.origin !== base) return route.abort();
    if (!u.pathname.startsWith('/api/')) return route.continue();
    if (u.pathname === '/api/bot/send') {
      sends.push(req.postDataJSON());
      if (sends.length === 1) return route.fulfill({ status: 503, json: { code: 'server_stopping', error: 'Server is shutting down. This request was not accepted.' } });
      const sent = sends.at(-1);
      messages.push({ id: 'synthetic-accepted', role: 'operator', text: sent.text, sendId: sent.sendId, at: Date.now() });
      return route.fulfill({ json: { ok: true } });
    }
    if (req.method() !== 'GET') return route.fulfill({ json: { ok: true } });
    const body = u.pathname === '/api/bot' ? { bot, messages, requirements: [], asks: [], details: {}, tryNow: [] }
      : { bots: [bot], groups: [], panes: [], folders: [], skills: [], items: [], routines: [], asks: [] };
    return route.fulfill({ json: body });
  });
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(base + '/#bot:shutdown-fixture');
  await page.locator('.bot-composer textarea').fill(text);
  await page.locator('.bot-composer button.send').click();
  const failed = page.locator('.bot-failed-send');
  await failed.waitFor();
  assert.match(await failed.innerText(), /Not sent/);
  assert.match(await failed.innerText(), /This request was not accepted/);
  assert.equal(await failed.locator('.bubble').innerText(), text);
  assert.equal(await failed.locator('[data-resend]').isVisible(), true);
  assert.equal(await failed.locator('[data-edit]').isVisible(), true);
  await page.waitForTimeout(2300); // Includes the normal chat refresh; no automatic resend.
  assert.equal(sends.length, 1); assert.equal(messages.length, 0);
  await failed.locator('[data-resend]').click();
  await page.waitForFunction(() => !document.querySelector('.bot-failed-send'));
  assert.equal(sends.length, 2); assert.deepEqual(sends[1], sends[0], 'explicit retry retains original text and send identity');
  assert.equal(messages.length, 1); assert.equal(messages[0].text, text);
  assert.deepEqual(errors, []);
  // The existing outbox is memory-only; this test makes no reload durability claim.
});
