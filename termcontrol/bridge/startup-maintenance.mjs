// Deliberately no normal-server, bot, database, daemon, timer or recovery imports.
// This is a stateless observation process, not a claim about old operation outcomes.
import http from 'node:http';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { readSession } from './accounts.mjs';

function sessionCookie(req) {
  let value;
  for (const part of String(req.headers.cookie || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === 'tc_session') value = decodeURIComponent(part.slice(at + 1).trim());
  }
  return value;
}

export function startMaintenanceServer() {
  const rawPort = process.env.TC_PORT ?? '7810';
  if (!/^(0|[1-9]\d{0,4})$/.test(rawPort) || Number(rawPort) > 65535) throw Error('Invalid maintenance port.');
  const identity = Object.freeze({
    mode: 'startup-maintenance', pid: process.pid, loaded_at: new Date().toISOString(),
    source_sha256: createHash('sha256').update(['start.mjs', 'startup-maintenance.mjs', 'accounts.mjs']
      .map(name => fs.readFileSync(new URL(name, import.meta.url), 'utf8')).join('\n')).digest('hex'),
    normalServerLoaded: false, dispatchEnabled: false, recoveryEnabled: false,
    automaticContinuationEnabled: false, automaticCloseEnabled: false,
    legacyOutcomes: 'unknown',
  });
  const server = http.createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(JSON.stringify(body));
    };
    // No redirects, login/embed/setup/recovery, static app, store summaries or
    // GET routes with hidden writes. Queries do not select data or authority.
    if (req.method !== 'GET' || req.url !== '/api/maintenance/identity') {
      return send(503, { code: 'startup_maintenance', error: 'Startup maintenance is active. This request was not accepted.' });
    }
    let user = null;
    try { user = readSession(sessionCookie(req), Date.now(), { readOnly: true }); } catch { /* fail closed */ }
    if (!user) return send(401, { error: 'unauthorised' });
    return send(200, identity);
  });
  server.listen(Number(rawPort), process.env.TC_HOST || '127.0.0.1', () => {
    console.log('maintenance-listening ' + JSON.stringify({ port: server.address().port }));
  });
  return server;
}
