import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import { createMaintenanceAdmission, maintenanceRefusal } from '../bridge/maintenance-admission.mjs';

// Exercise the actual server callback without importing its timers, live stores,
// provider launchers or signal handlers. All HTTP and retained data are fixtures.
const source = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
const callback = source.slice(source.indexOf('let inFlight = 0;'), source.indexOf('// Liveness needs two looks'));

async function fixture(t, { hold = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-shutdown-admission-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'retained.json');
  const retained = JSON.stringify({ queued: ['first original', 'second original'],
    conversation: 'synthetic-conversation', uncertain: ['unknown-result'] });
  fs.writeFileSync(file, retained);
  const calls = [];
  let complete;
  const held = new Promise(resolve => { complete = resolve; });
  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const handle = async (req, res) => {
    calls.push(req.url);
    if (req.url === '/accepted' && hold) await held;
    if (req.url === '/api/bot/send') fs.writeFileSync(file, 'UNEXPECTED MUTATION');
    if (req.url === '/error') throw Error('synthetic failure');
    json(res, 200, { accepted: true });
  };
  const maintenanceAdmission = createMaintenanceAdmission();
  const ctx = vm.createContext({ http, handle, json, maintenanceAdmission, maintenanceRefusal, console: { error() {} } });
  const harness = vm.runInContext(callback + '\n({server, stop:()=>{stopping=true;}, state:()=>({inFlight, streams:streams.size})})', ctx);
  const { server } = harness;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  t.after(async () => { complete(); agent.destroy(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const request = (url, { method = 'GET', reuse = true } = {}) => new Promise((resolve, reject) => {
    let socket;
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: url,
      method, agent: reuse ? agent : false }, res => {
      let text = '';
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, socket }));
    });
    req.on('socket', s => { socket = s; }); req.on('error', reject); req.end();
  });
  return { ...harness, calls, request, complete, retained, read: () => fs.readFileSync(file, 'utf8') };
}

for (const reuse of [false, true]) test(`shutdown refuses ${reuse ? 'existing keep-alive' : 'fresh'} requests before dispatch`, async t => {
  const f = await fixture(t);
  const warm = reuse ? await f.request('/warm') : null;
  f.stop();
  const reply = await f.request('/api/bot/send', { method: 'POST', reuse });
  assert.equal(reply.status, 503);
  if (reuse) assert.equal(reply.socket, warm.socket, 'request used the already-open socket');
  assert.equal(reply.headers.connection, 'close');
  assert.equal(reply.headers['cache-control'], 'no-store');
  assert.equal(JSON.parse(reply.text).code, 'server_stopping');
  assert.deepEqual(f.calls, reuse ? ['/warm'] : []);
  assert.equal(f.read(), f.retained, 'queue, identities and unresolved outcome bytes preserved');
  assert.equal(f.state().inFlight, 0);
});

test('new event streams and diagnostic reads are refused without registering work', async t => {
  const f = await fixture(t); f.stop();
  for (const url of ['/api/session-events?id=synthetic', '/api/action-evidence?bot_id=synthetic']) {
    assert.equal((await f.request(url, { reuse: false })).status, 503);
    assert.equal(f.state().inFlight, 0); assert.equal(f.state().streams, 0);
  }
  assert.deepEqual(f.calls, []); assert.equal(f.read(), f.retained);
});

test('previously admitted request remains accounted until its response completes', async t => {
  const f = await fixture(t, { hold: true });
  const reply = f.request('/accepted', { reuse: false });
  while (!f.calls.length) await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.state().inFlight, 1); f.stop();
  assert.equal((await f.request('/api/bot/send', { method: 'POST', reuse: false })).status, 503);
  assert.equal(f.state().inFlight, 1);
  f.complete(); assert.equal((await reply).status, 200);
  assert.equal(f.state().inFlight, 0); assert.deepEqual(f.calls, ['/accepted']);
  assert.equal(f.read(), f.retained);
});

test('normal request failure still uses existing error handling', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/error')).status, 500);
  assert.equal(f.state().inFlight, 0);
});

// Noam 2026-11-02 10:20 ("Server is shutting down. This request was not accepted"): a restart used to refuse his messages for the whole wait for running bot replies (up to 5 minutes; 2 min 12 s seen).
test('a restart keeps accepting his messages while running replies finish, and refuses only once it is really stopping', () => {
  const body = source.slice(source.indexOf('async function shutdownGracefully'), source.indexOf("process.on('SIGTERM'"));
  const closeDown = body.indexOf('await bots.closeDown');
  const flag = body.indexOf('stopping = true');
  assert.ok(closeDown > 0 && flag > closeDown, 'admission is refused only after the running replies have finished');
  assert.match(body.slice(flag), /saveQueue/, 'messages accepted during the wait are saved to the queue after admission closes');
  assert.match(body, /draining/);
});
