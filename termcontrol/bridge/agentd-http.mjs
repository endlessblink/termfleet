import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

/**
 * The new bots, inside the phone app (Noam, 11 Dec 2026: one app for bots, terminals and Watchpost).
 *
 *   /app/bots/...  ->  the bots' own service (agentd) on this computer
 *
 * The signed-in owner only. This server adds the service's key itself, so one sign-in opens everything and the key never
 * reaches the phone. Only the page, its pictures and its /api calls are passed on; the engines' own /internal door is not.
 */
export const BOTS_PREFIX = '/app/bots/';
const PASS = /^(?:|index\.html|sw\.js|manifest\.webmanifest|brand\/[\w.-]+|api\/[^\\]*)$/;
const SEND = ['content-type', 'content-length', 'accept'];
const DROP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'set-cookie']);

/** Read on every call: a changed port or key needs no restart. Null when the service is not set up here. */
export function agentdConfig({ home = os.homedir(), env = process.env } = {}) {
  if (env.TC_CONFIG_DIR && !env.AGENTD_CONFIG_DIR) return null; // a test copy of this server never reaches the real bots
  const dir = env.AGENTD_CONFIG_DIR || path.join(home, '.config/termfleet-agentd');
  try {
    const file = path.join(dir, 'owner-token');
    if (fs.statSync(file).mode & 0o077) return null;
    const token = fs.readFileSync(file, 'utf8').trim();
    let port = 7340;
    try { port = Number(JSON.parse(fs.readFileSync(path.join(dir, 'agents.json'), 'utf8')).port) || port; } catch { /* the service's own default */ }
    return /^[\x21-\x7e]{16,512}$/.test(token) ? { port, token } : null;
  } catch { return null; }
}

/** Returns true when it answered the request. */
export function createAgentdHttp({ json, currentUser, config = agentdConfig }) {
  return async (req, res, url) => {
    if (url.pathname === BOTS_PREFIX.slice(0, -1)) { res.writeHead(302, { location: BOTS_PREFIX }); res.end(); return true; }
    if (!url.pathname.startsWith(BOTS_PREFIX)) return false;
    const target = url.pathname.slice(BOTS_PREFIX.length);
    if (!currentUser(req)) {
      if (target === '') { res.writeHead(302, { location: '/login' }); res.end(); } else json(res, 401, { error: 'unauthorised' });
      return true;
    }
    if (!['GET', 'POST'].includes(req.method) || !PASS.test(target) || /%2e|%2f/i.test(target.split('/').slice(0, 2).join('/'))) { json(res, 404, { error: 'not found' }); return true; }
    const at = config();
    if (!at) { json(res, 404, { error: 'not set up' }); return true; }
    const headers = { authorization: `Bearer ${at.token}` };
    for (const name of SEND) if (req.headers[name]) headers[name] = req.headers[name];
    await new Promise((done) => {
      const ask = http.request({ host: '127.0.0.1', port: at.port, method: req.method, path: '/' + target + url.search, headers }, (answer) => {
        res.writeHead(answer.statusCode, Object.fromEntries(Object.entries(answer.headers).filter(([name]) => !DROP.has(name))));
        res.flushHeaders(); answer.pipe(res); answer.on('close', done);
        answer.on('error', () => res.destroy());
      });
      ask.on('error', () => { if (!res.headersSent) json(res, 502, { error: 'הבוטים לא עונים כרגע' }); else res.destroy(); done(); });
      res.on('close', () => { ask.destroy(); done(); });
      req.pipe(ask);
    });
    return true;
  };
}
