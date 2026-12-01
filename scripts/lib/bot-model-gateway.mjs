import http from 'node:http';
import https from 'node:https';
import { assertModelBudget } from './bot-model-budget.mjs';

const PRODUCTION_ORIGIN = 'https://chatgpt.com';
const ROUTES = new Set(['/backend-api/codex/responses', '/backend-api/codex/responses/compact']);
const REQUEST_HEADERS = new Set([
  'authorization', 'chatgpt-account-id', 'content-type', 'accept', 'content-length',
  'openai-beta', 'originator', 'version', 'session_id', 'conversation_id',
  'x-codex-turn-state', 'x-codex-beta-features', 'x-codex-client-metadata',
]);
const RESPONSE_HEADERS = new Set(['content-type', 'cache-control', 'x-request-id', 'x-codex-turn-state']);

function headersFrom(headers, allowed) {
  return Object.fromEntries(Object.entries(headers).filter(([key]) => allowed.has(key)));
}

function refuse(res, status) {
  res.writeHead(status, { 'content-type': 'application/json', connection: 'close' });
  res.end(JSON.stringify({ error: 'model_gateway_refused', status }));
}

function gateway({ budget, privateScope }, origin) {
  assertModelBudget(budget, privateScope);
  const transport = origin.protocol === 'https:' ? https : http;
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || !ROUTES.has(req.url) || req.headers.upgrade) {
      refuse(res, 403);
      return;
    }
    try {
      if (!budget.reserve().accepted) { refuse(res, 429); return; }
    } catch { refuse(res, 503); return; }
    // Exactly one upstream attempt per reservation. Node's request API neither
    // follows redirects nor retries. No caller headers may change the destination.
    let upstream;
    try {
      upstream = transport.request(new URL(req.url, origin), {
        method: 'POST', headers: headersFrom(req.headers, REQUEST_HEADERS), agent: false,
      }, response => {
        if (response.statusCode >= 300 && response.statusCode < 400) {
          response.destroy();
          refuse(res, 502);
          return;
        }
        res.writeHead(response.statusCode, headersFrom(response.headers, RESPONSE_HEADERS));
        response.on('error', () => res.destroy());
        response.pipe(res);
      });
    } catch { refuse(res, 502); return; }
    upstream.on('error', () => {
      if (!res.headersSent) refuse(res, 502);
      else res.destroy();
    });
    upstream.setTimeout(120_000, () => upstream.destroy());
    req.on('aborted', () => upstream.destroy());
    req.on('error', () => upstream.destroy());
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  });
  const rejectSocket = (_req, socket) => {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  };
  server.on('upgrade', rejectSocket);
  server.on('connect', rejectSocket);
  server.on('clientError', (_error, socket) => {
    if (!socket.writableEnded) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  });
  return server;
}

/** Does not listen automatically. Bind only the private campaign socket/namespace.
 * This gateway is not a sandbox: the parent must prevent all alternate egress,
 * host helper/socket access, and access to its process, code, and budget ledger.
 * Bodies and credentials are streamed in memory; nothing logs or persists them.
 */
export function createModelGateway(options = {}) {
  if (Object.hasOwn(options, 'upstream')) throw new Error('Production upstream cannot be overridden');
  return gateway(options, new URL(PRODUCTION_ORIGIN));
}

/** Explicit fake-upstream fixture only. Never select this through production env/config. */
export function createModelGatewayForTest(options = {}) {
  const origin = new URL(options.upstream);
  if (origin.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(origin.hostname)
    || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('Fake upstream must be a loopback HTTP origin');
  }
  return gateway(options, origin);
}
