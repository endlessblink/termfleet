import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import fs from 'node:fs';
import { chromium } from '@playwright/test';
import { createSiteConsentHttp } from '../bridge/site-consent-http.mjs';

const origin = 'https://control.example.invalid';
async function fixture(t) {
  const calls = [];
  const host = {
    cards: () => ({ status: 200, body: { ok: true, cards: [{ requestId: 'r1', binding: 'b1', expiresAt: Date.now() + 60000 }] } }),
    answer: async (_req, body) => { calls.push(body); return { status: 200, body: { ok: true, code: 'host-answer-sent' } }; },
    status: () => ({ state: 'pending', nativeAccessGranted: false }),
  };
  const route = createSiteConsentHttp({ host, origin, ownerId: 'owner', authenticate: req => req.headers['x-test-user'] ? { id: req.headers['x-test-user'] } : null });
  const server = http.createServer(async (req, res) => {
    if (!await route(req, res, new URL(req.url, 'http://fixture.invalid'))) { res.writeHead(404); res.end(); }
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, options = {}) => fetch(base + path, { ...options, headers: { 'x-test-user': 'owner', ...options.headers } });
  const answer = (body = { requestId: 'r1', binding: 'b1', choice: 'allow' }, options = {}) => request('/api/browser-consent/answer', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), ...options, headers: { origin, 'content-type': 'application/json', ...options.headers } });
  return { calls, request, answer };
}

test('owner reads pending card and page without answering; explicit POST forwards exactly once', async t => {
  const f = await fixture(t);
  const pending = await f.request('/api/browser-consent/pending');
  assert.equal(pending.status, 200); assert.equal((await pending.json()).cards[0].requestId, 'r1');
  const page = await f.request('/browser-consent'); assert.equal(page.status, 200);
  assert.match(await page.text(), /native browser access/i); assert.equal(f.calls.length, 0);
  const answer = await f.answer(); assert.equal(answer.status, 200);
  assert.deepEqual(f.calls, [{ requestId: 'r1', binding: 'b1', choice: 'allow' }]);
});

test('missing or wrong authenticated owner cannot view or answer', async t => {
  const f = await fixture(t);
  for (const user of ['', 'another-owner']) {
    const pending = await f.request('/api/browser-consent/pending', { headers: { 'x-test-user': user } });
    assert.equal(pending.status, user ? 403 : 401);
    const answer = await f.answer(undefined, { headers: { 'x-test-user': user } });
    assert.equal(answer.status, user ? 403 : 401);
  }
  assert.equal(f.calls.length, 0);
});

test('writes require exact configured HTTPS origin, JSON, bounded body and explicit shape', async t => {
  const f = await fixture(t);
  for (const badOrigin of ['', 'https://evil.invalid', 'http://control.example.invalid', origin + '/']) {
    assert.equal((await f.answer(undefined, { headers: { origin: badOrigin, 'x-forwarded-host': 'evil.invalid' } })).status, 403);
  }
  assert.equal((await f.answer(undefined, { headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await f.answer('{')).status, 400);
  assert.equal((await f.answer('x'.repeat(2049))).status, 413);
  for (const body of [null, [], {}, { requestId: 'r1', binding: 'b1', choice: 'remember' }, { requestId: 'r1', binding: 'b1', choice: 'allow', ownerId: 'owner' }]) assert.equal((await f.answer(body)).status, 400);
  assert.equal((await f.request('/api/browser-consent/answer')).status, 405);
  assert.equal((await f.request('/api/browser-consent/pending', { method: 'POST' })).status, 405);
  assert.equal(f.calls.length, 0);
});

test('client is additive, never starts a tool, and offers only explicit one-shot choices', async t => {
  const f = await fixture(t), response = await f.request('/browser-consent.js'), js = await response.text();
  assert.equal(response.status, 200);
  assert.match(js, /showModal/); assert.match(js, /Allow once/); assert.match(js, /Deny/);
  assert.doesNotMatch(js, /innerHTML|\.click\(|\/start|allow-site|window\.open/);
  assert.match(js, /attempted/); assert.match(js, /textContent/);
  assert.equal(f.calls.length, 0);
});

test('configuration refuses insecure or ambiguous origin', () => {
  for (const bad of ['http://control.example.invalid', origin + '/', origin + '/path']) assert.throws(() => createSiteConsentHttp({ host: {}, authenticate: () => null, ownerId: 'owner', origin: bad }));
});

test('isolated popup keeps its focused button across polls and sends nothing until explicit click', async t => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage(), answers = [];
  const card = { requestId: 'isolated-request', binding: 'isolated-binding', tool: 'browser_request_site_access', target: 'reddit.com', expiresAt: Date.now() + 60000 };
  const script = fs.readFileSync(new URL('../app/site-consent.js', import.meta.url), 'utf8');
  await page.route(origin + '/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><p data-site-consent-status></p><script type="module" src="/browser-consent.js"></script>' });
    if (url.pathname === '/browser-consent.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    if (url.pathname === '/api/browser-consent/pending') return route.fulfill({ json: { cards: [card] } });
    if (url.pathname === '/api/browser-consent/answer') { answers.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); }
    return route.abort();
  });
  await page.goto(origin + '/');
  const allow = page.getByRole('button', { name: 'Allow once', exact: true });
  await allow.waitFor({ state: 'visible' });
  assert.equal(answers.length, 0);
  assert.match(await page.getByRole('dialog').textContent(), /grants no native browser access/i);
  await allow.focus();
  await page.waitForTimeout(2200);
  assert.equal(await allow.evaluate(el => document.activeElement === el), true);
  assert.equal(await page.getByRole('dialog').count(), 1);
  assert.equal(answers.length, 0);
  await allow.click();
  await page.waitForFunction(() => document.querySelector('dialog [role="status"]')?.textContent.includes('answer was sent'));
  assert.deepEqual(answers, [{ requestId: card.requestId, binding: card.binding, choice: 'allow' }]);
  assert.equal(await allow.isDisabled(), true);
  await page.waitForTimeout(2200);
  assert.equal(answers.length, 1);
});
