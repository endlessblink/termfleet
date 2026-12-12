// Factory decision cards (Noam 8 Dec 2026, freeze exception "חריגה מההקפאה: כרטיס ישיר"): the factory runner posts a
// decision, Noam taps it on the phone, the runner reads the tap back. No bot, no AI turn in between.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { FactoryDecisions, ensureFactoryKey, validateDecision } from '../bridge/factory-decisions.mjs';
import { createFactoryDecisionsHttp } from '../bridge/factory-decisions-http.mjs';
import { factoryCardMessage, factoryRowHtml } from '../app/factory-view.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'factory-'));
const card = (extra = {}) => ({ id: 'TEST-1', title: 'בדיקה', text: 'כרטיס בדיקה',
  options: [{ value: 'approve', label: 'כן' }, { value: 'reject', label: 'לא' }], ...extra });

async function readJson(req, max) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > max) throw Object.assign(new Error('Request too large.'), { code: 413 }); }
  try { return JSON.parse(raw || '{}'); } catch { throw Object.assign(new Error('Invalid request.'), { code: 400 }); }
}
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

async function bridge({ signedIn = true } = {}) {
  const dir = tmp(), keyFile = path.join(dir, 'termfleet', 'factory-key');
  const pushes = [], aiTurns = [];
  const store = new FactoryDecisions({ dir, notify: (note) => { pushes.push(note); return Promise.resolve(); } });
  const handle = createFactoryDecisionsHttp({ store, key: () => ensureFactoryKey(keyFile), readJson, json, currentUser: () => (signedIn ? { id: 'noam' } : null) });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === '/api/bot/send') { aiTurns.push(url.pathname); return json(res, 200, {}); }
    if (!(await handle(req, res, url))) json(res, 404, {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port, key = ensureFactoryKey(keyFile);
  const call = async (method, p, { body, headers = {}, withKey = true } = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { 'content-type': 'application/json', ...(withKey ? { 'x-termfleet-factory-key': key } : {}), ...headers }, body: body && JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  // fetch() cannot set Host; the tunnel case needs a raw request.
  const rawStatus = (headers) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/factory/decisions', headers: { 'content-type': 'application/json', 'x-termfleet-factory-key': key, ...headers } }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject); req.end(JSON.stringify(card()));
  });
  return { call, rawStatus, store, pushes, aiTurns, keyFile, handle, close: () => server.close() };
}

test('the key is made once, 32 random bytes in base64url, readable by the owner only', () => {
  const file = path.join(tmp(), 'termfleet', 'factory-key');
  const key = ensureFactoryKey(file);
  assert.match(key, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(ensureFactoryKey(file), key);
});

test('auth: no key, a wrong key and a request that is not from this computer are all refused', async () => {
  const b = await bridge();
  try {
    assert.equal((await b.call('POST', '/api/factory/decisions', { body: card(), withKey: false })).status, 401);
    assert.equal((await b.call('POST', '/api/factory/decisions', { body: card(), withKey: false, headers: { 'x-termfleet-factory-key': 'wrong' } })).status, 401);
    assert.equal((await b.call('GET', '/api/factory/decisions/TEST-1', { withKey: false })).status, 401);
    // Through the phone tunnel: the connection is local but it names another host or carries a forwarding header.
    assert.equal(await b.rawStatus({ host: 'control.in-theflow.com' }), 403);
    assert.equal((await b.call('POST', '/api/factory/decisions', { body: card(), headers: { 'x-forwarded-for': '203.0.113.9' } })).status, 403);
    assert.equal((await b.call('POST', '/api/factory/decisions', { body: card(), headers: { 'cf-connecting-ip': '203.0.113.9' } })).status, 403);
    // A connection from another machine.
    let status;
    const res = { writeHead: (code) => { status = code; }, end() {} };
    await b.handle({ method: 'GET', headers: {}, socket: { remoteAddress: '192.168.1.20' } }, res, new URL('http://127.0.0.1:7810/api/factory/decisions'));
    assert.equal(status, 403);
    assert.equal(b.store.all().length, 0);
    assert.equal(b.pushes.length, 0);
  } finally { b.close(); }
});

test('2-4 options, the value pattern, title and text limits are enforced', () => {
  assert.ok(validateDecision(card()).card);
  assert.match(validateDecision(card({ options: [{ value: 'approve', label: 'כן' }] })).error, /2 to 4/);
  const five = ['approve', 'reject', 'retry', 'drop', 'own'].map((value) => ({ value, label: value }));
  assert.match(validateDecision(card({ options: five })).error, /2 to 4/);
  assert.ok(validateDecision(card({ options: five.slice(0, 4) })).card);
  assert.ok(validateDecision(card({ options: [{ value: 'route:desk', label: 'a' }, { value: 'route:a.b_c-9', label: 'b' }] })).card);
  for (const value of ['ok', 'route:', 'route:has space', `route:${'x'.repeat(65)}`, 'APPROVE', 'approve ']) {
    assert.ok(validateDecision(card({ options: [{ value, label: 'a' }, { value: 'reject', label: 'b' }] })).error, value);
  }
  assert.ok(validateDecision(card({ title: 'x'.repeat(81) })).error);
  assert.ok(validateDecision(card({ text: 'x'.repeat(1201) })).error);
  assert.ok(validateDecision(card({ recommended: 2 })).error);
  assert.ok(validateDecision(card({ link: 'http://example.com' })).error);
  assert.ok(validateDecision(card({ link: 'https://example.com/x', recommended: 0 })).card);
});

test('the same id again returns the existing card: one card, one push', async () => {
  const b = await bridge();
  try {
    const first = await b.call('POST', '/api/factory/decisions', { body: card() });
    assert.equal(first.status, 201);
    assert.deepEqual(first.body, { id: 'TEST-1', state: 'pending', answer: null });
    for (let i = 0; i < 3; i++) {
      const again = await b.call('POST', '/api/factory/decisions', { body: card({ title: 'changed' }) });
      assert.equal(again.status, 200);
      assert.deepEqual(again.body, { id: 'TEST-1', state: 'pending', answer: null });
    }
    assert.equal(b.store.all().length, 1);
    assert.equal(b.store.all()[0].title, 'בדיקה');
    assert.equal(b.pushes.length, 1);
    assert.equal(b.pushes[0].url, '/#factory');
    assert.equal((await b.call('POST', '/api/factory/decisions', { body: card({ options: [] }) })).status, 400);
  } finally { b.close(); }
});

test('answer round trip: a tap is read back by the runner, and no AI turn starts', async () => {
  const b = await bridge();
  try {
    await b.call('POST', '/api/factory/decisions', { body: card() });
    assert.equal((await b.call('GET', '/api/factory/decisions/NOPE')).status, 404);
    const tap = await b.call('POST', '/api/factory/answer', { body: { id: 'TEST-1', value: 'approve' }, withKey: false });
    assert.equal(tap.status, 200);
    const read = await b.call('GET', '/api/factory/decisions/TEST-1');
    assert.equal(read.body.state, 'answered');
    assert.equal(read.body.answer.value, 'approve');
    assert.equal(read.body.answer.label, 'כן');
    assert.equal(typeof read.body.answer.at, 'number');
    assert.equal((await b.call('POST', '/api/factory/answer', { body: { id: 'TEST-1', value: 'reject' }, withKey: false })).status, 409);
    assert.equal((await b.call('GET', '/api/factory/decisions/TEST-1')).body.answer.value, 'approve');
    const answered = await b.call('GET', '/api/factory/decisions?state=answered');
    assert.deepEqual(answered.body.decisions.map((d) => d.id), ['TEST-1']);
    assert.equal(b.aiTurns.length, 0);
    // The log is append-only JSON lines: one card line, one answer line.
    const lines = fs.readFileSync(b.store.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual(lines.map((l) => l.type), ['card', 'answer']);
  } finally { b.close(); }
});

test('"write my own" is stored as { value: "own", label: his words }; an answer not on the card is refused', async () => {
  const b = await bridge();
  try {
    await b.call('POST', '/api/factory/decisions', { body: card({ id: 'REQ-12' }) });
    assert.equal((await b.call('POST', '/api/factory/answer', { body: { id: 'REQ-12', value: 'retry' }, withKey: false })).status, 400);
    assert.equal((await b.call('POST', '/api/factory/answer', { body: { id: 'REQ-12', value: 'own', text: '  ' }, withKey: false })).status, 400);
    assert.equal((await b.call('POST', '/api/factory/answer', { body: { id: 'REQ-12', value: 'own', text: 'רק אחרי הבדיקות' }, withKey: false })).status, 200);
    const read = await b.call('GET', '/api/factory/decisions/REQ-12');
    assert.equal(read.body.answer.value, 'own');
    assert.equal(read.body.answer.label, 'רק אחרי הבדיקות');
    assert.equal(b.aiTurns.length, 0);
  } finally { b.close(); }
});

test('"Already answered" on the card dismisses it; the phone routes need sign-in', async () => {
  const b = await bridge();
  try {
    await b.call('POST', '/api/factory/decisions', { body: card() });
    assert.equal((await b.call('POST', '/api/factory/answer', { body: { id: 'TEST-1', dismiss: true }, withKey: false })).status, 200);
    assert.equal((await b.call('GET', '/api/factory/decisions/TEST-1')).body.state, 'dismissed');
  } finally { b.close(); }
  const out = await bridge({ signedIn: false });
  try {
    assert.equal((await out.call('GET', '/api/factory/cards', { withKey: false })).status, 401);
    assert.equal((await out.call('POST', '/api/factory/answer', { body: { id: 'TEST-1', value: 'approve' }, withKey: false })).status, 401);
  } finally { out.close(); }
});

test('the phone draws a factory card with the existing question card shape', () => {
  const m = factoryCardMessage({ id: 'REQ-12', title: 'desk: מוכן לשחרור', text: 'פרטים', at: 1, state: 'pending', answer: null, recommended: 0, link: 'https://x.test/a',
    options: [{ value: 'approve', label: 'שחרר לאוויר' }, { value: 'reject', label: 'לא עכשיו' }] });
  assert.deepEqual(m.question, { text: 'desk: מוכן לשחרור\n\nפרטים', options: ['שחרר לאוויר', 'לא עכשיו'], recommended: 0, link: 'https://x.test/a' });
  assert.equal(m.role, 'bot');
  assert.equal(m.questionResolution, null);
  const done = factoryCardMessage({ id: 'R', title: 't', at: 1, state: 'answered', answer: { value: 'own', label: 'מילים שלי' }, options: [{ value: 'approve', label: 'a' }, { value: 'reject', label: 'b' }] });
  assert.deepEqual(done.questionResolution, { state: 'answered', text: 'מילים שלי' });
  const he = (en, h) => h, esc = (s) => String(s);
  assert.equal(factoryRowHtml(null, { ui: he, esc }), '');
  assert.match(factoryRowHtml({ pending: 2, total: 3 }, { ui: he, esc }), /מפעל[\s\S]*2 החלטות מחכות לך/);
});

test('the factory view and routes never reach a bot or start a turn', () => {
  for (const file of ['../app/factory-view.mjs', '../app/factory/factory-page.mjs', '../app/factory/factory-model.mjs', '../bridge/factory-decisions-http.mjs', '../bridge/factory-decisions.mjs']) {
    const src = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\/api\/bot\/|bots\.send|sendToPane|from '\.\/bots\.mjs'/, file);
  }
});
