// Watchpost on the phone, on the REAL bridge (Noam 10 Dec 2026, R-89268: "השרת יחזיק את המפתח, והטלפון לא יראה אותו").
// Before the change the phone server has no Watchpost route or page. A fake Watchpost stands in, so nothing real is touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const KEY = 'made-up-key-for-this-test';
const load = () => { assert.ok(fs.existsSync(path.join(repo, 'termcontrol/bridge/watchpost-http.mjs')), 'the phone server has the Watchpost route'); return import('../bridge/watchpost-http.mjs'); };

test('only the calls the Watchpost screens make are passed on', async () => {
  const { allowedCall } = await load();
  for (const [m, p] of [['GET', '/api/today'], ['GET', '/api/decisions?state=pending'], ['GET', '/api/project-tasks?project=A%20B&open=1'],
    ['POST', '/api/decisions/fq%3A1/answer'], ['POST', '/api/task/R1-3/status?cwd=%2Fa%2Fb'], ['POST', '/api/task/R1-3/comment']]) assert.equal(allowedCall(m, p), p);
  for (const [m, p] of [['GET', '/api/factory/inbox'], ['POST', '/api/today'], ['DELETE', '/api/today'], ['POST', '/api/task/add'], ['GET', '//evil.test/api/today'],
    ['GET', 'http://evil.test/api/today'], ['GET', '/api/../api/today'], ['POST', '/api/task/a%2Fb/status'], ['POST', '/api/task/%2e%2e/status'],
    ['GET', '/api/today\r\nx: y'], ['GET', '/api/today#x'], ['GET', '']]) assert.equal(allowedCall(m, p), null, `${m} ${p}`);
});

test('a key file other users can read is not used', async () => {
  const { watchpostConfig } = await load();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-wp-home-'));
  try {
    for (const d of ['watchpost', 'termfleet']) fs.mkdirSync(path.join(home, '.config', d), { recursive: true });
    fs.writeFileSync(path.join(home, '.config/watchpost/agent.env'), 'export WATCHPOST_URL="http://wp.test:1/"\nWATCHPOST_KEY=old\n');
    assert.deepEqual(watchpostConfig({ home, env: {} }), { base: 'http://wp.test:1', source: 'agent.env', key: '', keyState: 'missing' });
    const file = path.join(home, '.config/termfleet/watchpost-key');
    fs.writeFileSync(file, KEY + '\n'); fs.chmodSync(file, 0o644);
    assert.deepEqual([watchpostConfig({ home, env: {} }).key, watchpostConfig({ home, env: {} }).keyState], ['', 'unsafe']);
    fs.chmodSync(file, 0o600);
    assert.deepEqual([watchpostConfig({ home, env: {} }).key, watchpostConfig({ home, env: {} }).keyState], [KEY, 'ok']);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('the phone server answers the signed-in owner only, adds the key itself and never shows it', async () => {
  const { createWatchpostHttp } = await load();
  const seen = [];
  const fake = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; }).on('end', () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      res.writeHead(req.method === 'POST' ? 404 : 200, { 'content-type': 'application/json' }); res.end('{"pending":2}');
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${fake.address().port}`;
  const ask = async (body, { user = { name: 'owner' }, method = 'POST', at = base, route = 'request' } = {}) => {
    let out;
    const handle = createWatchpostHttp({ readJson: async () => body, json: (_res, status, data) => { out = { status, data }; }, currentUser: () => user, config: () => ({ base: at, source: 'env', key: KEY, keyState: 'ok' }) });
    assert.equal(await handle({ method }, {}, new URL('http://x/api/watchpost/' + route)), true);
    assert.ok(!JSON.stringify(out).includes(KEY), 'the key is never in an answer');
    return out;
  };
  try {
    assert.equal((await ask({ method: 'GET', path: '/api/today' }, { user: null })).status, 401);
    assert.equal((await ask({ method: 'GET', path: '/api/factory/inbox' })).status, 403);
    assert.equal(seen.length, 0, 'refused calls never reach Watchpost');
    assert.deepEqual((await ask({ method: 'GET', path: '/api/decisions?state=pending' })).data, { status: 200, body: '{"pending":2}', base, source: 'env', key: 'ok' });
    assert.equal((await ask({ method: 'POST', path: '/api/decisions/none/answer', body: { answer: 'כן' } })).data.status, 404);
    assert.equal(seen[1].auth, `Bearer ${KEY}`); assert.deepEqual(JSON.parse(seen[1].body), { answer: 'כן' });
    assert.equal((await ask({ method: 'GET', path: '/api/today' }, { at: 'http://127.0.0.1:1' })).data.status, 0, 'no answer is said as no answer');
    // The bots list only ever reads, so its count is a plain GET with nothing else in it.
    const count = (extra) => ask(null, { method: 'GET', route: 'summary', ...extra });
    assert.deepEqual(await count(), { status: 200, data: { setUp: true, pending: 2 } });
    assert.deepEqual((await count({ at: 'http://127.0.0.1:1' })).data, { setUp: true, pending: null });
    assert.deepEqual((await count({ at: '' })).data, { setUp: false, pending: null });
    assert.equal((await count({ user: null })).status, 401); assert.equal((await count({ method: 'POST' })).status, 405);
  } finally { fake.close(); }
});

test('the real bridge has the route and the page, both behind sign-in', { timeout: 60000 }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-wp-bridge-'));
  const home = path.join(tmp, 'home'), configDir = path.join(tmp, 'cfg');
  for (const dir of [home, configDir]) fs.mkdirSync(dir, { recursive: true });
  const port = 7600 + Math.floor(Math.random() * 250), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], {
    env: { ...process.env, HOME: home, TC_PORT: String(port), TC_CONFIG_DIR: configDir, TC_HOST: '127.0.0.1', TC_BOTS_HOME: path.join(home, 'bots'), TC_NO_AGENT_HEALTH: '1', WATCHPOST_URL: 'http://127.0.0.1:1' },
    stdio: 'ignore',
  });
  try {
    let up = false;
    for (let i = 0; i < 120 && !up; i++) { try { await fetch(`${base}/login`); up = true; } catch { await wait(150); } }
    assert.ok(up, 'the bridge started');
    const api = await fetch(`${base}/api/watchpost/request`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"method":"GET","path":"/api/today"}' });
    assert.equal(api.status, 401);
    const page = await fetch(`${base}/app/watchpost/index.html`, { redirect: 'manual' });
    assert.ok([302, 303, 401].includes(page.status), `the page needs sign-in (${page.status})`);
  } finally { child.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('every file the phone page asks for is in the release', () => {
  const dir = path.join(repo, 'termcontrol/app/watchpost');
  assert.ok(fs.existsSync(path.join(dir, 'index.html')), 'the phone app has the Watchpost page');
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), css = fs.readFileSync(path.join(dir, 'index.css'), 'utf8');
  const files = [...html.matchAll(/(?:src|href)="\.\/([^"]+)"/g), ...css.matchAll(/url\(\.\/([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(files.includes('watchpost.js') && files.length >= 4);
  for (const file of files) assert.ok(fs.existsSync(path.join(dir, file)), file);
});

test('the nightly request check is read from TermFleet\'s own file, never from Watchpost (12 Dec 2026)', async () => {
  const { readRequestCheck, createWatchpostHttp, REQUEST_CHECK_FILE, allowedCall } = await load();
  assert.equal(allowedCall('GET', '/api/request-check'), '/api/request-check');
  assert.equal(allowedCall('POST', '/api/request-check'), null);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-wp-rc-'));
  try {
    assert.equal(readRequestCheck({ home }).status, 404);
    const file = path.join(home, REQUEST_CHECK_FILE);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{}');
    assert.equal(readRequestCheck({ home }).status, 204);
    fs.writeFileSync(file, 'nope');
    assert.equal(readRequestCheck({ home }).status, 204);
    const data = { date: '2026-12-12', requests: 13, tracked: 13, added: [], stuck: [] };
    fs.writeFileSync(file, JSON.stringify(data));
    assert.deepEqual(JSON.parse(readRequestCheck({ home }).body), data);
    // Through the route: Watchpost is never called for it.
    let called = 0, answer;
    const handle = createWatchpostHttp({
      readJson: async () => ({ method: 'GET', path: '/api/request-check' }), json: (_res, status, body) => { answer = { status, body }; },
      currentUser: () => 'noam', config: () => ({ base: 'http://wp.test', source: 'env', key: '', keyState: 'missing' }),
      fetchImpl: async () => { called++; throw new Error('no'); }, requestCheck: () => readRequestCheck({ home }),
    });
    assert.equal(await handle({ method: 'POST' }, {}, new URL('http://x/api/watchpost/request')), true);
    assert.equal(called, 0);
    assert.equal(answer.status, 200);
    assert.equal(answer.body.status, 200);
    assert.deepEqual(JSON.parse(answer.body.body), data);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
