import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { openModelBudget } from '../scripts/lib/bot-model-budget.mjs';
import { createModelGateway, createModelGatewayForTest } from '../scripts/lib/bot-model-gateway.mjs';

const scope = 'private-budget-test';
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bot-budget-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'budget.sqlite');
}
async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}
function request(url, { method = 'POST', path = '/backend-api/codex/responses', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, path, headers, agent: false }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.on('connect', (res, socket) => { socket.destroy(); resolve(res.statusCode); });
    req.end(method === 'POST' ? '{}' : undefined);
  });
}

test('requires private scope; policy ceiling and persisted cap cannot be raised', t => {
  const ledgerPath = fixture(t);
  assert.throws(() => openModelBudget({ ledgerPath }), /scope/i);
  const budget = openModelBudget({ ledgerPath, scope, limit: 20000 });
  assert.deepEqual(budget.snapshot(), { scope, limit: 10000, used: 0 });
  budget.close();
  const lower = openModelBudget({ ledgerPath, scope, limit: 2 });
  assert.equal(lower.reserve().accepted, true);
  lower.close();
  const resumed = openModelBudget({ ledgerPath, scope, limit: 10000 });
  assert.deepEqual(resumed.snapshot(), { scope, limit: 2, used: 1 });
  resumed.close();
  assert.throws(() => openModelBudget({ ledgerPath, scope: 'private-other' }), /scope/i);
});

test('reservations survive abrupt process exit and simultaneous independent writers', async t => {
  const ledgerPath = fixture(t);
  const budget = openModelBudget({ ledgerPath, scope, limit: 19 });
  budget.close();
  const moduleUrl = new URL('../scripts/lib/bot-model-budget.mjs', import.meta.url).href;
  const code = `import {openModelBudget} from ${JSON.stringify(moduleUrl)};
    const b=openModelBudget({ledgerPath:process.argv[1],scope:process.argv[2],limit:19});
    for(let i=0;i<12;i++) b.reserve(); process.exit(0);`;
  await Promise.all(Array.from({ length: 4 }, () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code, ledgerPath, scope], { stdio: 'ignore' });
    child.on('error', reject);
    child.on('exit', status => status === 0 ? resolve() : reject(new Error(`fixture exit ${status}`)));
  })));
  const reopened = openModelBudget({ ledgerPath, scope, limit: 19 });
  assert.equal(reopened.snapshot().used, 19);
  assert.equal(reopened.reserve().accepted, false);
  reopened.close();
});

test('the hard policy ceiling refuses attempt 10001 even with a larger requested cap', t => {
  const ledgerPath = fixture(t);
  const budget = openModelBudget({ ledgerPath, scope, limit: 999999 });
  t.after(() => budget.close());
  // Seed only this disposable fixture to avoid 9,999 unnecessary durable writes.
  const fixtureDb = new DatabaseSync(ledgerPath);
  fixtureDb.exec('UPDATE model_budget SET used=9999');
  fixtureDb.close();
  assert.deepEqual(budget.reserve(), { accepted: true, attempt: 10000 });
  assert.deepEqual(budget.reserve(), { accepted: false });
  assert.equal(budget.snapshot().used, 10000);
});

test('streams allowed response and compact requests with auth but no caller-controlled destination', async t => {
  const budget = openModelBudget({ ledgerPath: fixture(t), scope, limit: 2 });
  t.after(() => budget.close());
  const seen = [];
  const upstream = await listen(t, http.createServer((req, res) => {
    seen.push({ path: req.url, host: req.headers.host, auth: req.headers.authorization });
    req.resume();
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: {}\n\n');
  }));
  const url = await listen(t, createModelGatewayForTest({ budget, privateScope: scope, upstream }));
  for (const path of ['/backend-api/codex/responses', '/backend-api/codex/responses/compact']) {
    assert.equal(await request(url, { path, headers: { host: 'evil.invalid', authorization: 'Bearer fake-marker' } }), 200);
  }
  assert.deepEqual(seen.map(row => row.path), ['/backend-api/codex/responses', '/backend-api/codex/responses/compact']);
  assert.ok(seen.every(row => row.auth === 'Bearer fake-marker' && row.host === new URL(upstream).host));
  assert.equal(budget.snapshot().used, 2);
});

test('gateway counts each retry, refuses concurrent overflow, and preserves exhausted restart', async t => {
  const ledgerPath = fixture(t);
  let forwarded = 0;
  const upstream = await listen(t, http.createServer((req, res) => {
    forwarded++;
    req.resume();
    res.writeHead(503).end('retry');
  }));
  const budget = openModelBudget({ ledgerPath, scope, limit: 7 });
  t.after(() => budget.close());
  const url = await listen(t, createModelGatewayForTest({ budget, privateScope: scope, upstream }));
  const statuses = await Promise.all(Array.from({ length: 30 }, () => request(url)));
  assert.equal(statuses.filter(s => s === 503).length, 7);
  assert.equal(statuses.filter(s => s === 429).length, 23);
  assert.equal(forwarded, 7);
  const resumed = openModelBudget({ ledgerPath, scope, limit: 9999 });
  t.after(() => resumed.close());
  const nextUrl = await listen(t, createModelGatewayForTest({ budget: resumed, privateScope: scope, upstream }));
  assert.equal(await request(nextUrl), 429);
  assert.equal(forwarded, 7);
});

test('fixed routes, scope, HTTP-only harness, and redirect refusal fail closed', async t => {
  const budget = openModelBudget({ ledgerPath: fixture(t), scope, limit: 8 });
  t.after(() => budget.close());
  assert.throws(() => createModelGateway({ budget }), /scope/i);
  assert.throws(() => createModelGateway({ budget, privateScope: scope, upstream: 'https://evil.invalid' }), /upstream/i);
  assert.throws(() => createModelGatewayForTest({ budget, privateScope: scope, upstream: 'http://example.com' }), /loopback/i);
  let forwarded = 0;
  const upstream = await listen(t, http.createServer((req, res) => {
    forwarded++;
    req.resume();
    res.writeHead(307, { location: 'https://evil.invalid' }).end();
  }));
  const url = await listen(t, createModelGatewayForTest({ budget, privateScope: scope, upstream }));
  for (const options of [
    { method: 'GET' }, { path: '/v1/responses' }, { path: '/backend-api/codex/responses?x=1' },
    { path: '/backend-api/codex/responses/../responses' },
    { headers: { connection: 'Upgrade', upgrade: 'websocket' } },
    { method: 'CONNECT', path: '/backend-api/codex/responses' },
  ]) assert.equal(await request(url, options), 403);
  assert.equal(forwarded, 0);
  assert.equal(budget.snapshot().used, 0);
  assert.equal(await request(url), 502);
  assert.equal(forwarded, 1);
  assert.equal(budget.snapshot().used, 1);
});

test('uncertain upstream failure stays charged and credentials or bodies are not persisted', async t => {
  const ledgerPath = fixture(t);
  const budget = openModelBudget({ ledgerPath, scope, limit: 1 });
  t.after(() => budget.close());
  let forwarded = 0;
  const upstream = await listen(t, http.createServer((req) => { forwarded++; req.socket.destroy(); }));
  const url = await listen(t, createModelGatewayForTest({ budget, privateScope: scope, upstream }));
  assert.equal(await request(url, { headers: { authorization: 'Bearer fake-private-marker' } }), 502);
  assert.equal(await request(url), 429);
  assert.equal(forwarded, 1);
  assert.deepEqual(budget.snapshot(), { scope, limit: 1, used: 1 });
  assert.equal(readFileSync(ledgerPath).includes(Buffer.from('fake-private-marker')), false);
});

test('small pilot limits bound concurrent attempts without reducing or resetting the campaign budget', async t => {
  const ledgerPath = fixture(t);
  const budget = openModelBudget({ ledgerPath, scope, limit: 10000 });
  t.after(() => budget.close());
  let forwarded = 0;
  const upstream = await listen(t, http.createServer((req, res) => {
    forwarded++; req.resume(); res.writeHead(503).end('uncertain');
  }));
  const url = await listen(t, createModelGatewayForTest({ budget, privateScope: scope, upstream, attemptLimit: 2 }));
  const statuses = await Promise.all(Array.from({ length: 8 }, () => request(url)));
  assert.equal(statuses.filter(status => status === 503).length, 2);
  assert.equal(statuses.filter(status => status === 429).length, 6);
  assert.equal(forwarded, 2);
  assert.deepEqual(budget.snapshot(), { scope, limit: 10000, used: 2 });
  const resumed = openModelBudget({ ledgerPath, scope });
  t.after(() => resumed.close());
  const next = await listen(t, createModelGatewayForTest({ budget: resumed, privateScope: scope, upstream, attemptLimit: 1 }));
  assert.equal(await request(next), 503);
  assert.equal(await request(next), 429);
  assert.deepEqual(resumed.snapshot(), { scope, limit: 10000, used: 3 });
  for (const attemptLimit of [0, -1, 1.5, 10001, NaN]) {
    assert.throws(() => createModelGateway({ budget, privateScope: scope, attemptLimit }), /attempt limit/i);
  }
});
