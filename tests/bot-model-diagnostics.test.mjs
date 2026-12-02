import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { openModelBudget } from '../scripts/lib/bot-model-budget.mjs';
import { createModelGatewayForTest } from '../scripts/lib/bot-model-gateway.mjs';
const routeCounts = ({ stream, ...value }) => value;

async function fixture(t, handler, attemptLimit = 20) {
  const directory = fs.mkdtempSync('/tmp/tf-model-diagnostics-');
  const scope = 'private-diagnostics-fixture';
  const budget = openModelBudget({ ledgerPath: path.join(directory, 'budget.sqlite'), scope });
  const upstream = http.createServer(handler);
  upstream.listen(0, '127.0.0.1'); await once(upstream, 'listening');
  const gateway = createModelGatewayForTest({ budget, privateScope: scope, attemptLimit,
    upstream: `http://127.0.0.1:${upstream.address().port}` });
  const socketPath = path.join(directory, 'gateway.sock');
  gateway.listen(socketPath); await once(gateway, 'listening'); fs.chmodSync(socketPath, 0o600);
  t.after(async () => {
    for (const server of [gateway, upstream]) {
      server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    }
    budget.close(); fs.rmSync(directory, { recursive: true, force: true });
  });
  const request = (route = '/backend-api/codex/responses', method = 'POST') => new Promise((resolve, reject) => {
    const req = http.request({ socketPath, path: route, method,
      headers: { authorization: 'Bearer PRIVATE_HEADER_SENTINEL', 'content-type': 'application/json' } }, res => {
      res.resume(); res.once('end', () => resolve(res.statusCode));
    });
    req.once('error', reject); req.end(method === 'POST' ? '{"private":"PRIVATE_BODY_SENTINEL"}' : undefined);
  });
  return { gateway, upstream, budget, request };
}

test('gateway counts fixed routes and statuses without retaining private request or response data', async t => {
  const statuses = [401, 400, 429, 302]; let forwarded = 0;
  const f = await fixture(t, (req, res) => {
    req.resume();
    res.writeHead(statuses[forwarded++], { location: 'http://127.0.0.1/PRIVATE_REDIRECT_SENTINEL',
      'x-private-header': 'PRIVATE_RESPONSE_HEADER_SENTINEL' });
    res.end('PRIVATE_RESPONSE_BODY_SENTINEL');
  });
  assert.equal(await f.request(), 401);
  assert.equal(await f.request('/backend-api/codex/responses/compact'), 400);
  assert.equal(await f.request(), 429);
  assert.equal(await f.request(), 502);
  assert.equal(await f.request('/backend-api/codex/models?PRIVATE_QUERY_SENTINEL', 'GET'), 403);
  assert.equal(await f.request('/PRIVATE_PATH_SENTINEL'), 403);
  assert.equal(forwarded, 4); assert.equal(f.budget.snapshot().used, 4);
  const diagnostics = f.gateway.modelDiagnostics();
  assert.deepEqual(routeCounts(diagnostics.responses), { received: 3, attempts: 3,
    upstreamStatuses: { 401: 1, 429: 1, 302: 1 }, returnedStatuses: { 401: 1, 429: 1, 502: 1 }, transportFailures: {} });
  assert.deepEqual(routeCounts(diagnostics.compact), { received: 1, attempts: 1,
    upstreamStatuses: { 400: 1 }, returnedStatuses: { 400: 1 }, transportFailures: {} });
  for (const route of ['catalog', 'other']) assert.deepEqual(routeCounts(diagnostics[route]), { received: 1, attempts: 0,
    upstreamStatuses: {}, returnedStatuses: { 403: 1 }, transportFailures: {} });
  assert.ok(!JSON.stringify(diagnostics).includes('PRIVATE_'));
  diagnostics.responses.received = 999;
  diagnostics.responses.transportFailures.PRIVATE_MUTATION = 1;
  assert.equal(f.gateway.modelDiagnostics().responses.received, 3);
  assert.deepEqual(f.gateway.modelDiagnostics().responses.transportFailures, {});
});

test('gateway distinguishes reset and connection failures and keeps failed attempts charged', async t => {
  const f = await fixture(t, (req, res) => { req.resume(); res.socket.destroy(); });
  assert.equal(await f.request(), 502);
  await new Promise(resolve => f.upstream.close(resolve));
  assert.equal(await f.request(), 502);
  const diagnostics = f.gateway.modelDiagnostics().responses;
  assert.deepEqual(routeCounts(diagnostics), { received: 2, attempts: 2, upstreamStatuses: {},
    returnedStatuses: { 502: 2 }, transportFailures: { reset: 1, connect: 1 } });
  assert.equal(f.budget.snapshot().used, 2);
});

test('gateway reports local pilot refusal separately from upstream rate limiting', async t => {
  const f = await fixture(t, (req, res) => { req.resume(); res.writeHead(429); res.end('{}'); }, 1);
  assert.equal(await f.request(), 429); assert.equal(await f.request(), 429);
  assert.deepEqual(routeCounts(f.gateway.modelDiagnostics().responses), { received: 2, attempts: 1,
    upstreamStatuses: { 429: 1 }, returnedStatuses: { 429: 2 }, transportFailures: {} });
  assert.equal(f.budget.snapshot().used, 1);
});

test('stream diagnostics retain bounded event names and lifecycle counts but no SSE data', async t => {
  const pieces = ['ev', 'ent: response.created\n', 'data: {"secret":"PRIVATE_BODY_SENTINEL"}\n\n',
    'event: PRIVATE_EVENT_SENTINEL\n', 'data: event: response.failed\n\n',
    `event: ${'PRIVATE_LONG_SENTINEL'.repeat(20)}\n`, 'event: response.completed\n', 'data: PRIVATE_FINAL_SENTINEL\n\n'];
  const f = await fixture(t, (req, res) => {
    req.resume(); res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const piece of pieces) res.write(piece);
    res.end();
  });
  assert.equal(await f.request(), 200);
  assert.deepEqual(f.gateway.modelDiagnostics().responses.stream, { bytes: Buffer.byteLength(pieces.join('')), ended: 1, closedBeforeEnd: 0,
    events: { 'response.created': 1, other: 1, 'response.completed': 1 } });
  assert.ok(!JSON.stringify(f.gateway.modelDiagnostics()).includes('PRIVATE_'));
});
