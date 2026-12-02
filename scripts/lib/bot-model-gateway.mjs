import http from 'node:http';
import https from 'node:https';
import { assertModelBudget, MAX_MODEL_ATTEMPTS } from './bot-model-budget.mjs';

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

function routeCategory(url) {
  const pathname = typeof url === 'string' ? url.split('?')[0] : '';
  if (pathname === '/backend-api/codex/responses') return 'responses';
  if (pathname === '/backend-api/codex/responses/compact') return 'compact';
  if (pathname === '/backend-api/codex/models') return 'catalog';
  return 'other';
}

function transportCategory(error) {
  const code = typeof error?.code === 'string' ? error.code : '';
  if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) return 'dns';
  if (['ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH'].includes(code)) return 'connect';
  if (['ETIMEDOUT', 'ESOCKETTIMEDOUT'].includes(code)) return 'timeout';
  if (['ECONNRESET', 'EPIPE'].includes(code)) return 'reset';
  if (code.startsWith('ERR_TLS_') || code.startsWith('ERR_SSL_')
    || ['CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'].includes(code)) return 'tls';
  return 'unknown';
}

function increment(counts, category) { counts[category] = (counts[category] ?? 0) + 1; }
function statusCategory(status) { return Number.isInteger(status) && status >= 100 && status <= 599 ? String(status) : 'unknown'; }

const STREAM_EVENTS = new Set(['response.created', 'response.in_progress', 'response.output_item.added', 'response.output_item.done',
  'response.completed', 'response.failed', 'response.incomplete', 'error']);
function streamObserver(stream) {
  let prefix = '', event = '', matched = false, skip = false;
  return chunk => {
    stream.bytes += chunk.length;
    // Inspect only bounded SSE event-name headers. Skip every data line before
    // reading its payload: model output, arguments and response bodies are never retained.
    for (const byte of chunk) {
      if (byte === 10) {
        if (matched && !skip) increment(stream.events, STREAM_EVENTS.has(event.trim()) ? event.trim() : 'other');
        prefix = ''; event = ''; matched = false; skip = false;
      } else if (!skip) {
        if (!matched) {
          prefix += String.fromCharCode(byte);
          if (!'event:'.startsWith(prefix)) { skip = true; prefix = ''; }
          else if (prefix === 'event:') { matched = true; prefix = ''; }
        } else if (event.length < 80) event += String.fromCharCode(byte);
        else { skip = true; event = ''; }
      }
    }
  };
}

function gateway({ budget, privateScope, attemptLimit = MAX_MODEL_ATTEMPTS }, origin) {
  assertModelBudget(budget, privateScope);
  if (!Number.isSafeInteger(attemptLimit) || attemptLimit < 1 || attemptLimit > MAX_MODEL_ATTEMPTS) throw new Error('Invalid gateway attempt limit');
  // A small pilot can stop early without permanently lowering the cumulative
  // campaign cap. Replacing this gateway never resets the durable global count.
  let attempts = 0;
  const diagnostics = Object.fromEntries(['responses', 'compact', 'catalog', 'other'].map(route => [route,
    { received: 0, attempts: 0, upstreamStatuses: {}, returnedStatuses: {}, transportFailures: {},
      stream: { bytes: 0, ended: 0, closedBeforeEnd: 0, events: {} } }]));
  const transport = origin.protocol === 'https:' ? https : http;
  const server = http.createServer((req, res) => {
    const diagnostic = diagnostics[routeCategory(req.url)]; diagnostic.received++;
    res.once('finish', () => increment(diagnostic.returnedStatuses, statusCategory(res.statusCode)));
    let failureRecorded = false;
    const failed = category => { if (!failureRecorded) { failureRecorded = true; increment(diagnostic.transportFailures, category); } };
    if (req.method !== 'POST' || !ROUTES.has(req.url) || req.headers.upgrade) {
      refuse(res, 403);
      return;
    }
    try {
      if (attempts >= attemptLimit || !budget.reserve().accepted) { refuse(res, 429); return; }
      attempts++;
      diagnostic.attempts++;
    } catch { refuse(res, 503); return; }
    // Exactly one upstream attempt per reservation. Node's request API neither
    // follows redirects nor retries. No caller headers may change the destination.
    let upstream;
    try {
      upstream = transport.request(new URL(req.url, origin), {
        method: 'POST', headers: headersFrom(req.headers, REQUEST_HEADERS), agent: false,
      }, response => {
        increment(diagnostic.upstreamStatuses, statusCategory(response.statusCode));
        if (response.statusCode >= 300 && response.statusCode < 400) {
          response.destroy();
          refuse(res, 502);
          return;
        }
        res.writeHead(response.statusCode, headersFrom(response.headers, RESPONSE_HEADERS));
        response.on('data', streamObserver(diagnostic.stream));
        response.once('end', () => { diagnostic.stream.ended++; });
        response.once('close', () => { if (!response.readableEnded) diagnostic.stream.closedBeforeEnd++; });
        response.on('error', error => { failed(transportCategory(error)); res.destroy(); });
        response.pipe(res);
      });
    } catch { failed('request_setup'); refuse(res, 502); return; }
    upstream.on('error', error => {
      failed(transportCategory(error));
      if (!res.headersSent) refuse(res, 502);
      else res.destroy();
    });
    upstream.setTimeout(120_000, () => { failed('timeout'); upstream.destroy(); });
    req.on('aborted', () => { failed('client_abort'); upstream.destroy(); });
    req.on('error', () => { failed('client_error'); upstream.destroy(); });
    res.on('close', () => { if (!res.writableFinished) failed('client_abort'); upstream.destroy(); });
    req.pipe(upstream);
  });
  const rejectSocket = (_req, socket) => {
    diagnostics.other.received++; increment(diagnostics.other.returnedStatuses, '403');
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  };
  server.on('upgrade', rejectSocket);
  server.on('connect', rejectSocket);
  server.on('clientError', (_error, socket) => {
    diagnostics.other.received++; increment(diagnostics.other.returnedStatuses, '400');
    if (!socket.writableEnded) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  });
  // Only fixed category names and numeric counts leave the gateway. No raw URL,
  // exception message, body, header, account identifier, or token is retained.
  Object.defineProperty(server, 'modelDiagnostics', { value: () => JSON.parse(JSON.stringify(diagnostics)) });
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
