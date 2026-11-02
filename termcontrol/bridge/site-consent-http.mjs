import fs from 'node:fs';

const CLIENT = fs.readFileSync(new URL('../app/site-consent.js', import.meta.url), 'utf8');
const ROUTES = new Set(['/browser-consent', '/browser-consent.js', '/api/browser-consent/pending', '/api/browser-consent/answer']);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const explicitAnswer = body => object(body) && Object.keys(body).length === 3
  && ['requestId', 'binding', 'choice'].every(key => Object.hasOwn(body, key))
  && typeof body.requestId === 'string' && body.requestId.length > 0 && body.requestId.length <= 200
  && typeof body.binding === 'string' && body.binding.length > 0 && body.binding.length <= 200
  && ['allow', 'deny'].includes(body.choice);

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store',
    'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'" });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
  return true;
}

function readAnswer(req) {
  return new Promise((resolve, reject) => {
    let bytes = 0, chunks = [], settled = false;
    const fail = code => { if (!settled) { settled = true; chunks = []; reject(Object.assign(new Error(code), { code })); } };
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > 2048) return fail('body-too-large');
      if (!settled) chunks.push(chunk);
    });
    req.on('error', () => fail('invalid-body'));
    req.on('aborted', () => fail('invalid-body'));
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('invalid-json'), { code: 'invalid-json' })); }
    });
  });
}

export function siteConsentPage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Site request approval</title>
<style>body{font:18px system-ui;line-height:1.5;max-width:38rem;margin:3rem auto;padding:1rem;color:#18212f;background:#f4f6f8}button{font:inherit}</style></head>
<body><h1>Site request approval</h1><p>This button allows the host to record a request for reddit.com. It does not grant native browser access or allow page reads.</p><p data-site-consent-status role="status">Checking for the exact pending request…</p><script type="module" src="/browser-consent.js"></script></body></html>`;
}

/** Owner-only presentation/answer route. Mount after the normal sign-in gate.
 * GET never starts a runner, tool, native grant or chat action.
 */
export function createSiteConsentHttp({ host, authenticate, ownerId, origin }) {
  const parsed = new URL(origin);
  if (parsed.protocol !== 'https:' || parsed.origin !== origin || typeof ownerId !== 'string' || !ownerId
    || typeof authenticate !== 'function' || !host || typeof host.cards !== 'function'
    || typeof host.answer !== 'function' || typeof host.status !== 'function') throw new TypeError('Exact HTTPS origin, owner and host adapter required.');
  return async function handle(req, res, url) {
    if (!ROUTES.has(url.pathname)) return false;
    let owner;
    try { owner = authenticate(req); } catch { owner = null; }
    if (!owner?.id) return send(res, 401, { ok: false, code: 'owner-auth-required' });
    if (owner.id !== ownerId) return send(res, 403, { ok: false, code: 'wrong-owner' });
    const isAnswer = url.pathname === '/api/browser-consent/answer';
    if (req.method !== (isAnswer ? 'POST' : 'GET')) return send(res, 405, { ok: false, code: 'method-not-allowed' });
    if (isAnswer) {
      if (req.headers.origin !== origin) return send(res, 403, { ok: false, code: 'exact-origin-required' });
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return send(res, 415, { ok: false, code: 'json-required' });
      let body;
      try { body = await readAnswer(req); }
      catch (error) { return send(res, error.code === 'body-too-large' ? 413 : 400, { ok: false, code: error.code }); }
      if (!explicitAnswer(body)) return send(res, 400, { ok: false, code: 'explicit-button-required' });
      try { const result = await host.answer(req, body); return send(res, result.status, result.body); }
      catch { return send(res, 502, { ok: false, code: 'host-answer-uncertain' }); }
    }
    if (url.pathname === '/browser-consent') return send(res, 200, siteConsentPage(), 'text/html; charset=utf-8');
    if (url.pathname === '/browser-consent.js') return send(res, 200, CLIENT, 'text/javascript; charset=utf-8');
    try {
      const result = await host.cards(req);
      return send(res, result.status, result.status === 200 ? { ...result.body, status: host.status() } : result.body);
    } catch { return send(res, 503, { ok: false, code: 'consent-unavailable' }); }
  };
}
