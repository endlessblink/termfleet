// The new bots inside the phone app, on the REAL bridge (Noam, 11 Dec 2026). A stand-in service answers, so no bot is touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '..', '..');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const KEY = 'made-up-service-key-for-this-test';

test('a key file other users can read is not used', async () => {
  const { agentdConfig } = await import('../bridge/agentd-http.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-agentd-home-')), dir = path.join(home, '.config/termfleet-agentd');
  try {
    assert.equal(agentdConfig({ home, env: {} }), null);
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'owner-token'), KEY + '\n'); fs.chmodSync(path.join(dir, 'owner-token'), 0o644);
    assert.equal(agentdConfig({ home, env: {} }), null);
    fs.chmodSync(path.join(dir, 'owner-token'), 0o600);
    assert.deepEqual(agentdConfig({ home, env: {} }), { port: 7340, token: KEY });
    assert.equal(agentdConfig({ home, env: { TC_CONFIG_DIR: '/tmp/a-test-copy' } }), null, 'a test copy never reaches the real bots');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('one sign-in opens the bots, the key stays on the computer, and the engines\' door stays shut', { timeout: 60000 }, async () => {
  const seen = [], streams = [];
  const service = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; }).on('end', () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, cookie: req.headers.cookie, body });
      if (req.url === '/api/events') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('event: hello\ndata: {}\n\n'); streams.push(res); return; }
      res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': `agentd=${KEY}` }); res.end('{"agents":[]}');
    });
  });
  await new Promise((r) => service.listen(0, '127.0.0.1', r));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-agentd-')), home = path.join(tmp, 'home'), configDir = path.join(tmp, 'cfg'), agentd = path.join(tmp, 'agentd');
  for (const dir of [home, configDir, agentd]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(agentd, 'owner-token'), KEY, { mode: 0o600 });
  fs.writeFileSync(path.join(agentd, 'agents.json'), JSON.stringify({ port: service.address().port }));
  const port = 7900 + Math.floor(Math.random() * 90), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(repo, 'termcontrol/bridge/server.mjs')], {
    env: { ...process.env, HOME: home, TC_PORT: String(port), TC_CONFIG_DIR: configDir, TC_HOST: '127.0.0.1', TC_BOTS_HOME: path.join(home, 'bots'), TC_NO_AGENT_HEALTH: '1', WATCHPOST_URL: 'http://127.0.0.1:1', AGENTD_CONFIG_DIR: agentd }, stdio: 'ignore' });
  try {
    let up = false;
    for (let i = 0; i < 120 && !up; i++) { try { await fetch(`${base}/login`); up = true; } catch { await wait(150); } }
    assert.ok(up, 'the bridge started');
    assert.ok([302, 303, 401].includes((await fetch(`${base}/app/bots/`, { redirect: 'manual' })).status));
    assert.ok([302, 303, 401].includes((await fetch(`${base}/app/bots/api/agents`, { redirect: 'manual' })).status));
    assert.equal(seen.length, 0, 'nothing reaches the bots before sign-in');
    const made = await fetch(`${base}/setup`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email: 'owner@example.test', password: 'made-up-for-this-test' }) });
    const cookie = made.headers.get('set-cookie')?.split(';')[0]; assert.ok(cookie, 'signed in');
    const ask = (p, o = {}) => fetch(base + '/app/bots/' + p, { redirect: 'manual', ...o, headers: { cookie, ...o.headers } });
    const list = await ask('api/agents');
    assert.equal(list.status, 200); assert.deepEqual(await list.json(), { agents: [] });
    assert.equal(list.headers.get('set-cookie'), null, 'the service\'s key never reaches the phone');
    assert.deepEqual([seen[0].url, seen[0].auth, seen[0].cookie], ['/api/agents', `Bearer ${KEY}`, undefined]);
    await ask('api/agents/story/messages', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"text":"שלום"}' });
    assert.deepEqual([seen[1].method, seen[1].url, seen[1].body], ['POST', '/api/agents/story/messages', '{"text":"שלום"}']);
    for (const p of ['internal/tool', '..%2finternal/tool', 'api%2f..%2finternal/tool', 'other']) assert.equal((await ask(p, { method: 'POST', body: '{}' })).status, 404, p);
    assert.equal((await ask('api/agents/story/stop', { method: 'POST', headers: { origin: 'https://evil.test' }, body: '{}' })).status, 403, 'another site cannot act');
    assert.equal(seen.length, 2, 'refused calls never reach the bots');
    const abort = new AbortController(), events = await ask('api/events', { signal: abort.signal });
    assert.match(new TextDecoder().decode((await events.body.getReader().read()).value), /event: hello/, 'live updates arrive as they happen');
    abort.abort();
    for (let i = 0; i < 40 && !streams[0].destroyed; i++) await wait(50);
    assert.ok(streams[0].destroyed, 'closing the screen closes the live updates');
    service.closeAllConnections(); await new Promise((r) => service.close(r));
    assert.equal((await ask('api/agents')).status, 502, 'a stopped service is said as not answering');
  } finally { child.kill('SIGKILL'); service.closeAllConnections(); service.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
});
