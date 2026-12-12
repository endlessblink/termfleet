import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Watchpost on the phone (Noam, 10 Dec 2026: "השרת יחזיק את המפתח, והטלפון לא יראה אותו").
 *
 *   POST /api/watchpost/request   { method, path, body? }  ->  { status, body, base, source, key }
 *   GET  /api/watchpost/summary   ->  { setUp, pending }   for the bots list, which only ever reads; pending is null when Watchpost does not answer
 *
 * The signed-in owner only. The bridge holds the write key and calls Watchpost itself, so the key never reaches the
 * phone: `key` in the answer is only its state ("ok" | "missing" | "unsafe"). Only the calls the panel makes are
 * passed on (CALLS). Address and key come from where the desktop plugin reads them (src-tauri/src/watchpost_api.rs):
 * WATCHPOST_URL, else ~/.config/watchpost/agent.env; the key only from ~/.config/termfleet/watchpost-key, and only
 * while that file is private to its owner.
 */
const CALLS = [
  ['GET', /^\/api\/(today|decisions|projects|project-tasks|task-statuses|request-check)$/],
  ['GET', /^\/api\/factory\/floor$/],   // the factory tab reads the floor (Noam, 12 Dec 2026)
  ['POST', /^\/api\/decisions\/[^/]+\/answer$/],
  ['POST', /^\/api\/task\/[^/]+\/(status|comment)$/],
];

/** The path to call when the panel may make this call, else null. */
export function allowedCall(method, target) {
  const text = String(target || '');
  if (!text.startsWith('/api/') || text.length > 300 || /[\s\\\u0000-\u001f]/.test(text)) return null;
  let url;
  try { url = new URL(text, 'http://watchpost.invalid'); } catch { return null; }
  // A path that changes when parsed ("..", "//host") is not one the panel sends.
  if (url.host !== 'watchpost.invalid' || url.pathname + url.search !== text || /%2e|%2f/i.test(url.pathname)) return null;
  return CALLS.some(([m, re]) => m === method && re.test(url.pathname)) ? text : null;
}

function cleanBase(value) {
  const v = String(value || '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '');
  return /^https?:\/\/[^\s]+$/.test(v) && v.length <= 200 ? v : '';
}

/** Read on every call: a changed address or key needs no restart. */
export function watchpostConfig({ home = os.homedir(), env = process.env } = {}) {
  let base = cleanBase(env.WATCHPOST_URL), source = base ? 'env' : '';
  if (!base) {
    let text = '';
    try { text = fs.readFileSync(path.join(home, '.config/watchpost/agent.env'), 'utf8'); } catch { /* not set up */ }
    const line = text.split('\n').map((l) => l.trim().replace(/^export\s+/, '')).filter((l) => l.startsWith('WATCHPOST_URL=')).pop();
    base = cleanBase(line?.slice('WATCHPOST_URL='.length)); source = base ? 'agent.env' : '';
  }
  let key = '', keyState = 'missing';
  try {
    const file = path.join(home, '.config/termfleet/watchpost-key');
    if (fs.statSync(file).mode & 0o077) keyState = 'unsafe';
    else {
      const text = fs.readFileSync(file, 'utf8').trim();
      if (/^[\x21-\x7e]{1,512}$/.test(text)) { key = text; keyState = 'ok'; }
    }
  } catch { /* missing */ }
  return { base, source, key, keyState };
}

/**
 * The nightly request check (Noam, 12 Dec 2026) is TermFleet's own file on this computer, not Watchpost's, so the
 * bridge answers GET /api/request-check from it (as src-tauri/src/watchpost_api.rs does on the desktop).
 * 404 when there is none; 204 when it is empty, too big or not an object.
 */
export const REQUEST_CHECK_FILE = '.local/share/termfleet/request-check.json';
export function readRequestCheck({ home = os.homedir() } = {}) {
  let text;
  try { text = fs.readFileSync(path.join(home, REQUEST_CHECK_FILE), 'utf8'); } catch { return { status: 404, body: '' }; }
  if (text.length > 64 * 1024) return { status: 204, body: '' };
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length ? { status: 200, body: text } : { status: 204, body: '' };
  } catch { return { status: 204, body: '' }; }
}

/** Returns true when it answered the request. */
export function createWatchpostHttp({ readJson, json, currentUser, config = watchpostConfig, fetchImpl = fetch, requestCheck = readRequestCheck }) {
  async function callWatchpost(method, target, body) {
    const { base, source, key, keyState } = config();
    const reply = { status: 0, body: '', base, source, key: keyState };
    if (method === 'GET' && target === '/api/request-check') return { ...reply, ...requestCheck() };
    if (base) {
      try {
        const answer = await fetchImpl(base + target, {
          method, redirect: 'error', signal: AbortSignal.timeout(8000),
          headers: { accept: 'application/json', ...(method === 'POST' ? { 'content-type': 'application/json' } : {}), ...(key ? { authorization: `Bearer ${key}` } : {}) },
          body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
        });
        reply.body = await answer.text(); reply.status = answer.status;
      } catch { reply.status = 0; reply.body = ''; /* Watchpost did not answer: the panel says so */ }
    }
    return reply;
  }
  async function summary() {
    const reply = await callWatchpost('GET', '/api/decisions?state=pending');
    let pending = null;
    if (reply.status === 200) try { pending = Number(JSON.parse(reply.body).pending) || 0; } catch { /* not an answer */ }
    return { setUp: Boolean(reply.base), pending };
  }
  return async (req, res, url) => {
    if (url.pathname !== '/api/watchpost/request' && url.pathname !== '/api/watchpost/summary') return false;
    if (!currentUser(req)) { json(res, 401, { error: 'unauthorised' }); return true; }
    if (url.pathname === '/api/watchpost/summary') {
      if (req.method !== 'GET') json(res, 405, { error: 'GET only.' }); else json(res, 200, await summary());
      return true;
    }
    if (req.method !== 'POST') { json(res, 405, { error: 'POST only.' }); return true; }
    let ask;
    try { ask = await readJson(req, 16 * 1024); } catch (error) { json(res, error.code || 400, { error: error.message }); return true; }
    const method = String(ask?.method || 'GET').toUpperCase(), target = allowedCall(method, ask?.path);
    if (!target) { json(res, 403, { error: 'This call is not allowed.' }); return true; }
    json(res, 200, await callWatchpost(method, target, ask.body)); return true;
  };
}
