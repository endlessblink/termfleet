import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Notification registration, presence and client diagnostics share one route door.
export async function handlePushRoutes(req, res, url, { push, readJson, json: respond, maintenanceAdmission, currentUser }) {
  const json = (...args) => { respond(...args); return true; };
  // Phone notifications (TF-096 part 7).
  if (url.pathname === '/api/push/key' && req.method === 'GET') return json(res, 200, { publicKey: push.keys().publicKey });
  // Legacy workers have no recipient identity. Keep their response shape without
  // exposing another registration's title, message or navigation destination.
  if (url.pathname === '/api/push/latest' && req.method === 'GET') return json(res, 200, {
    note: { id: 'termcontrol', title: 'TermControl', body: 'A bot has something for you.', url: '/' },
  });
  const pickup = { '/api/push/pending': 'pending', '/api/push/claim': 'claim', '/api/push/receipt': 'presentationReceipt' }[url.pathname];
  if (pickup && req.method === 'POST') {
    try {
      const body = await readJson(req, 16 * 1024);
      maintenanceAdmission.assertCurrent(req);
      const ownerId = currentUser(req)?.id;
      if (!ownerId) return json(res, 401, { error: 'Sign in before picking up notifications.' });
      return json(res, 200, push[pickup](ownerId, body));
    } catch (error) { return json(res, error.code >= 400 && error.code < 600 ? error.code : 503, { error: error.message }); }
  }
  // S2.93 (Noam R-25932: "this is not clickable"): a tap on a chat button that did nothing, or a send that failed, is recorded by the
  // page so the cause is on file. Only the kind, a short reason and the button's own label; never message text.
  if (url.pathname === '/api/tap-trace' && req.method === 'POST') {
    let row = {};
    try { row = await readJson(req, 2048); } catch { row = {}; }
    const clean = (value, max) => String(value ?? '').replace(/[\r\n]+/g, ' ').slice(0, max);
    const entry = { at: Date.now(), kind: clean(row.kind, 24), why: clean(row.why, 80), button: clean(row.button, 40), where: clean(row.where, 40), width: Number(row.width) || 0 };
    if (['tap-lost', 'send-failed'].includes(entry.kind)) {
      const file = path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'tap-trace.jsonl');
      try { if (fs.existsSync(file) && fs.statSync(file).size > 512 * 1024) fs.renameSync(file, `${file}.1`); fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, { mode: 0o600 }); } catch { /* a trace only */ }
    }
    return json(res, 200, { ok: true });
  }
  if (url.pathname === '/api/presence' && req.method === 'POST') {
    let state = {};
    try { state = await readJson(req, 2048); } catch { state = {}; }
    maintenanceAdmission.assertCurrent(req);
    push.seen();
    // Which browsers run the current page (no content): explains a phone that never signs up.
    const ua = String(req.headers['user-agent'] || '').replace(/[^\w ./;()-]/g, '').slice(0, 120);
    if (!globalThis.__presenceSeen) globalThis.__presenceSeen = new Map();
    if (Date.now() - (globalThis.__presenceSeen.get(ua) || 0) > 60_000) { globalThis.__presenceSeen.set(ua, Date.now()); console.error(`[push] page open: ${ua} | notifications supported: ${state.push ?? '?'}, permission: ${state.permission ?? '?'}, signed up: ${state.signedUp ?? '?'}, home screen app: ${state.homeScreen ?? '?'}, storage: ${state.storage ?? '?'}, tab: ${state.tab || '?'}, page: ${state.page || '?'}`); }
    return json(res, 200, { ok: true });
  }
  if (url.pathname === '/api/page-error' && req.method === 'POST') {
    // A script error from a page we cannot inspect (the PC app's embedded WebKit). Text only.
    let body = {};
    try { body = await readJson(req, 2048); } catch { body = {}; }
    maintenanceAdmission.assertCurrent(req);
    const ua = String(req.headers['user-agent'] || '').replace(/[^\w ./;()-]/g, '').slice(0, 80);
    console.error(`[page error] ${String(body.message || '?').slice(0, 300)} @ ${String(body.where || '?').slice(0, 200)} | ${ua}`);
    return json(res, 200, { ok: true });
  }
  if (url.pathname === '/api/push/report' && req.method === 'POST') {
    let body = {};
    try { body = await readJson(req, 4 * 1024); } catch { /* ignore a bad report */ }
    maintenanceAdmission.assertCurrent(req);
    const step = String(body.step || "?").slice(0, 20);
    const line = `[push] phone ${step.startsWith("attach-") ? `picture ${step.slice(7)}: ${String(body.error || "").slice(0, 200)}` : step.startsWith("paste-") ? `pressed Paste picture: ${step.slice(6)}` : step === "tapped" ? "tapped Turn on notifications" : step === "on" ? "signed up for notifications" : `sign-up failed at "${step}": ${String(body.error || "").slice(0, 200)}`} (home screen app: ${Boolean(body.standalone)}; ${String(body.ua || '').slice(0, 160)})`;
    console.error(line);
    push.noteProblem?.(line);
    return json(res, 200, { ok: true });
  }
  if (url.pathname === '/api/push/subscribe' && req.method === 'POST') {
    let body;
    try { body = await readJson(req, 16 * 1024); } catch (error) { return json(res, error.code || 400, { error: error.message }); }
    maintenanceAdmission.assertCurrent(req);
    const ownerId = currentUser(req)?.id;
    if (!ownerId) return json(res, 401, { error: 'Sign in before registering notifications.' });
    try {
      const result = push.subscribe(body.subscription, { ownerId, pickupVersion: body.pickupVersion });
      return json(res, result.error ? 400 : 200, result);
    } catch (error) { return json(res, error.code >= 400 && error.code < 600 ? error.code : 503, { error: error.message }); }
  }
  return false;
}
