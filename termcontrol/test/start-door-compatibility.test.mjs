// Mixed versions use the real committed route/client and private loopback stubs.
// No bot store, caller receipt, native publisher, keeper or provider is accessed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

// Captured verbatim from the named commit, so the test also works in shallow or exported checkouts.
const legacy = JSON.parse(fs.readFileSync(new URL('./fixtures/start-door-43854d4b.json', import.meta.url), 'utf8'));
const oldRoute = legacy.route.join(''), oldClientSource = legacy.client.join('');
for (const key of ['route', 'client']) assert.equal(createHash('sha256').update(legacy[key].join('')).digest('hex'), legacy.sha256[key]);
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const launchId = '11111111-1111-4111-8111-111111111111';

function handler(version, bots) {
  const json = (res, status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
  const readJson = async req => { let raw = ''; for await (const bytes of req) raw += bytes; return JSON.parse(raw); };
  const resolveBotCaller = () => ({ botId: 'abcdef012345', issuingTurnId: 'private-turn' });
  if (version === 'old') {
    // Execute the exact previously committed route, with only its external dependencies stubbed.
    const run = new AsyncFunction('req', 'res', 'url', 'bots', 'json', 'readJson', 'resolveBotCaller',
      'isLocalhost', 'isLocalConnection', 'BOT_CALLER_TOKEN_ENV', 'botCallerOptions',
      `${oldRoute}\nreturn json(res,404,{ok:false});`);
    return (req, res) => run(req, res, new URL(req.url, 'http://127.0.0.1'), bots, json, readJson, resolveBotCaller, true, true, 'TERMFLEET_BOT_CALLER_TOKEN', {});
  }
  const source = fs.readFileSync(new URL('../bridge/bot-start-route.mjs', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('/**')).replace('export async function handleBotStart', 'return async function handleBotStart');
  const run = new Function('resolveBotCaller', 'BOT_CALLER_TOKEN_ENV', body)(resolveBotCaller, 'TERMFLEET_BOT_CALLER_TOKEN');
  return (req, res) => req.url === '/api/bot/start'
    ? run(req, res, { bots, json, readJson, isLocalhost: true, isLocalConnection: true, botCallerOptions: {} })
    : json(res, 404, { ok: false });
}

async function fixture(t, { client = 'new', server = 'new', acknowledgment, malformed = false } = {}) {
  const root = fs.mkdtempSync('/tmp/tf-sdc-');
  const entries = [], requests = [], prepared = [];
  const bots = {
    askStart: () => { const id = `start-${entries.length + 1}`; entries.push(id); return { ok: true, id }; },
    prepareStart: (_caller, body) => { prepared.push(body); return acknowledgment ?? { ok: true, retained: true, id: body.id, launchId: body.request.requestId }; },
    settleStart: () => true,
  };
  const route = handler(server, bots), service = http.createServer((req, res) => {
    requests.push(req.url);
    if (malformed && requests.length === 2) { req.resume(); res.writeHead(200); res.end('{broken-json'); return; }
    Promise.resolve(route(req, res)).catch(error => { res.writeHead(500); res.end(JSON.stringify({ ok: false, reason: error.message })); });
  });
  await new Promise(resolve => service.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => service.close(resolve)); fs.rmSync(root, { recursive: true, force: true }); });
  const oldClient = path.join(root, 'old-start-door.mjs');
  fs.writeFileSync(oldClient, oldClientSource);
  const worker = path.join(root, 'client.mjs');
  fs.writeFileSync(worker, `const door=await import(process.argv[2]);
const env={TERMFLEET_BOT_CALLER_TOKEN:'a'.repeat(64),TERMFLEET_BOT_BRIDGE_URL:process.argv[3]};
const asked=door.askStart({form:'task',provider:'codex',task:'Private task'},env);
const prepared=door.prepareStart?door.prepareStart({request:{requestId:${JSON.stringify(launchId)}},task:'Private task',why:'Private choice'},env):null;
const wouldPublish=Boolean(asked&&!asked.refused&&(!door.prepareStart||prepared?.ok===true));
if(wouldPublish)door.settleStart('started',{pane:'private-pane'},env);
console.log(JSON.stringify({asked,prepared,wouldPublish}));`);
  const module = client === 'old' ? pathToFileURL(oldClient).href : new URL('../../scripts/lib/start-door.mjs', import.meta.url).href;
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [worker, module, `http://127.0.0.1:${service.address().port}`],
      { cwd: root, env: { PATH: '/usr/bin:/bin', TC_CONFIG_DIR: path.join(root, 'config') }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = ''; const timer = setTimeout(() => child.kill('SIGKILL'), 12000);
    child.stdout.on('data', bytes => { out += bytes; }); child.stderr.on('data', bytes => { err += bytes; });
    child.once('close', code => { clearTimeout(timer); try { assert.equal(code, 0, err); resolve(JSON.parse(out.trim())); } catch (error) { reject(error); } });
  });
  return { result, entries, requests, prepared };
}

for (const client of ['old', 'new']) for (const server of ['old', 'new']) {
  test(`${client} client with ${server} bridge never creates a second start`, { timeout: 15000 }, async t => {
    const f = await fixture(t, { client, server });
    assert.deepEqual(f.entries, ['start-1']);
    assert.equal(f.result.wouldPublish, client === 'old' || server === 'new');
    if (client === 'new' && server === 'old') {
      assert.equal(f.result.prepared.ok, false);
      assert.match(f.result.prepared.reason, /Invalid start request/);
      assert.equal(f.prepared.length, 0);
    }
  });
}

for (const acknowledgment of [
  { ok: true },
  { ok: true, retained: true, id: 'start-2', launchId },
  { ok: true, retained: true, id: 'start-1', launchId: 'other-launch' },
  { ok: true, retained: false },
  { ok: true, retained: false, id: 'start-2', launchId },
  { ok: true, retained: false, id: 'start-1', launchId: 'other-launch' },
]) test(`unbound acknowledgment is refused: ${JSON.stringify(acknowledgment)}`, { timeout: 15000 }, async t => {
  const f = await fixture(t, { acknowledgment });
  assert.equal(f.result.prepared.ok, false);
  assert.equal(f.result.wouldPublish, false);
  assert.deepEqual(f.entries, ['start-1']);
});

test('a protected-path acknowledgment names the exact same start and launch', { timeout: 15000 }, async t => {
  const f = await fixture(t, { acknowledgment: { ok: true, retained: false, id: 'start-1', launchId } });
  assert.equal(f.result.wouldPublish, true);
  assert.equal(f.result.prepared.retained, false, 'Compatibility is not a retained intent or a retry grant.');
});

test('malformed preparation JSON is refused without publication or another start', { timeout: 15000 }, async t => {
  const f = await fixture(t, { malformed: true });
  assert.equal(f.result.prepared.ok, false);
  assert.equal(f.result.wouldPublish, false);
  assert.deepEqual(f.entries, ['start-1']);
});

test('runtime source identity includes every changed launch module', () => {
  const source = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  const begin = source.indexOf('source_sha256: createHash('), end = source.indexOf('].map(name => fs.readFileSync', begin);
  assert.ok(begin > 0 && end > begin);
  const list = source.slice(begin, end);
  for (const name of ['start-requests.mjs', 'bot-start-route.mjs', '../../scripts/lib/child-task.mjs', '../../scripts/lib/start-door.mjs', '../../scripts/termfleet-child.mjs', 'bots.mjs', 'server.mjs'])
    assert.ok(list.includes(`'${name}'`), `Runtime hash must cover ${name}`);
});
