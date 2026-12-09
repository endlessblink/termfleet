import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { repo } from './bridge-harness.mjs';

// Found from this file, not from the folder the tests were started in.
const entry = path.join(repo, 'termcontrol/bridge/start.mjs');
function snapshot(dir) {
  if (!fs.existsSync(dir)) return null;
  return fs.readdirSync(dir).sort().flatMap(name => {
    const f = path.join(dir, name);
    return fs.statSync(f).isDirectory() ? [[name, snapshot(f)]]
      : [[name, crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')]];
  });
}
async function boot(t, { auth = true, mode = '1', guard = true, loader = null, packaged = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-startup-maintenance-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cfg = path.join(dir, 'cfg'); fs.mkdirSync(cfg);
  const botDir = path.join(cfg, 'bots', '012345abcdef'); fs.mkdirSync(botDir, { recursive: true });
  fs.writeFileSync(path.join(botDir, 'bot.json'), JSON.stringify({ id: '012345abcdef',
    sessions: { codex: 'synthetic-session' }, queued: ['first retained', 'second retained'],
    inflight: { text: 'unknown original', resumed: true },
    helperEvents: { original: { state: 'uncertain', receipt: 'unresolved-original' } } }));
  fs.writeFileSync(path.join(botDir, 'chat.jsonl'), '{"id":"original-history","role":"operator","text":"synthetic original"}\n');
  fs.mkdirSync(path.join(cfg, 'automatic-operations'));
  fs.writeFileSync(path.join(cfg, 'automatic-operations', 'original.pending.json'), '{"state":"uncertain","id":"original"}');
  fs.writeFileSync(path.join(cfg, 'automatic-actions.paused'), 'original pause');
  const id = 'synthetic-owner', key = 'synthetic-fixture-key-only';
  if (auth) {
    fs.writeFileSync(path.join(cfg, 'users.json'), JSON.stringify({ users: [{ id, email: 'fixture@example.test' }] }));
    fs.writeFileSync(path.join(cfg, 'session.key'), key, { mode: 0o600 });
  }
  const expires = String(Date.now() + 60000);
  const cookie = `${id}.${expires}.${crypto.createHmac('sha256', key).update(`${id}.${expires}`).digest('hex')}`;
  const preload = path.join(dir, 'deny-effects.mjs');
  fs.writeFileSync(preload, `import fs from 'node:fs';import cp from 'node:child_process';import net from 'node:net';import{syncBuiltinESMExports}from'node:module';
const deny=name=>(...args)=>{console.error('QUARANTINE_FORBIDDEN:'+name);throw Error('QUARANTINE_FORBIDDEN:'+name);};
for(const name of ['writeFile','appendFile','mkdir','rename','unlink','rm','truncate','writeFileSync','appendFileSync','mkdirSync','renameSync','unlinkSync','rmSync','truncateSync','createWriteStream'])fs[name]=deny(name);
for(const name of ['writeFile','appendFile','mkdir','rename','unlink','rm','truncate','open'])fs.promises[name]=deny('promises.'+name);
for(const name of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'])cp[name]=deny(name);
net.connect=deny('net.connect');net.createConnection=deny('net.createConnection');net.Socket.prototype.connect=deny('Socket.connect');syncBuiltinESMExports();
`);
  const env = { ...process.env, TC_CONFIG_DIR: cfg, TC_PORT: '0', TC_HOST: '127.0.0.1' };
  if (mode === null) delete env.TC_STARTUP_MAINTENANCE; else env.TC_STARTUP_MAINTENANCE = mode;
  let selectedEntry = entry;
  if (packaged) {
    const artifact = path.join(dir, 'artifact'); fs.mkdirSync(artifact);
    for (const name of ['start.mjs', 'startup-maintenance.mjs', 'accounts.mjs']) {
      fs.copyFileSync(path.join(path.dirname(entry), name), path.join(artifact, name));
    }
    selectedEntry = path.join(artifact, 'start.mjs');
  }
  const artifactBefore = packaged ? snapshot(path.dirname(selectedEntry)) : null;
  const args = [...(guard ? ['--import', preload] : []), ...(loader ? ['--loader', loader] : []), selectedEntry];
  const before = snapshot(cfg), child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '', errors = '';
  child.stdout.on('data', b => { output += b; }); child.stderr.on('data', b => { errors += b; });
  const exited = new Promise(resolve => child.once('exit', code => resolve(code)));
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM'); await exited; });
  async function ready() {
    for (let i = 0; i < 100; i++) {
      const line = output.split('\n').find(s => s.startsWith('maintenance-listening '));
      if (line) return `http://127.0.0.1:${JSON.parse(line.slice('maintenance-listening '.length)).port}`;
      if (child.exitCode !== null) throw Error(`Fixture failed to boot: ${errors}`);
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw Error(`Fixture did not become ready: ${errors}`);
  }
  return { cfg, before, cookie, ready, exited, artifactBefore, artifact: path.dirname(selectedEntry), output: () => output, errors: () => errors };
}

test('startup mode is explicit and invalid settings fail closed', async () => {
  const { startupMode } = await import(pathToFileURL(entry));
  assert.equal(startupMode(undefined), 'normal');
  assert.equal(startupMode('1'), 'maintenance');
  for (const value of ['', '0', 'true', 'yes', ' 1']) assert.throws(() => startupMode(value));
});

test('isolated maintenance boot preserves every retained byte and refuses all dispatch routes', { timeout: 15000 }, async t => {
  const f = await boot(t), base = await f.ready();
  const browser = await chromium.launch({ headless: true }); t.after(() => browser.close());
  const context = await browser.newContext();
  await context.addCookies([{ name: 'tc_session', value: f.cookie, url: base }]); // Synthetic fixture only.
  const page = await context.newPage();
  const response = await page.goto(base + '/api/maintenance/identity');
  assert.equal(response.status(), 200);
  const identity = JSON.parse(await page.locator('body').innerText());
  assert.equal(identity.mode, 'startup-maintenance'); assert.equal(identity.normalServerLoaded, false);
  assert.equal(identity.dispatchEnabled, false); assert.equal(identity.recoveryEnabled, false);
  assert.equal(identity.legacyOutcomes, 'unknown'); assert.match(identity.source_sha256, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(identity), /fixture@example|synthetic-owner|synthetic-session|first retained|unresolved-original/);
  const routes = ['/api/bot/send', '/api/send', '/api/bots', '/api/bot/delete', '/api/bot-group/delete',
    '/api/rooms', '/api/provider', '/login', '/setup', '/logout', '/embed', '/api/maintenance/identity', '/api/maintenance/disable'];
  for (const route of routes) {
    const r = await context.request.post(base + route, { data: { text: 'attempted new work', id: '012345abcdef' } });
    assert.equal(r.status(), 503, route); assert.equal(r.headers()['set-cookie'], undefined);
    assert.equal((await r.json()).code, 'startup_maintenance');
  }
  for (const route of ['/embed', '/', '/api/bot?id=012345abcdef', '/api/live', '/api/action-evidence?bot_id=012345abcdef']) {
    assert.equal((await context.request.get(base + route)).status(), 503, route);
  }
  await new Promise(resolve => setTimeout(resolve, 3400)); // Ordinary bot-resume timer would have fired.
  assert.deepEqual(snapshot(f.cfg), f.before);
  assert.doesNotMatch(f.errors(), /QUARANTINE_FORBIDDEN/);
});

test('identity requires existing valid session and never creates missing auth state', { timeout: 10000 }, async t => {
  const f = await boot(t, { auth: false }), base = await f.ready();
  for (const cookie of ['', `tc_session=${f.cookie}`, 'tc_session=%ZZ']) {
    const r = await fetch(base + '/api/maintenance/identity', { headers: { cookie } });
    assert.equal(r.status, 401); assert.equal(r.headers.get('set-cookie'), null);
    assert.equal(r.headers.get('cache-control'), 'no-store');
  }
  assert.deepEqual(snapshot(f.cfg), f.before); assert.doesNotMatch(f.errors(), /QUARANTINE_FORBIDDEN/);
});

test('existing auth still rejects forged, expired and non-session credentials', { timeout: 10000 }, async t => {
  const f = await boot(t), base = await f.ready();
  const expired = 'synthetic-owner.1.' + crypto.createHmac('sha256', 'synthetic-fixture-key-only').update('synthetic-owner.1').digest('hex');
  for (const cookie of ['', `tc_session=${f.cookie.slice(0, -1)}Z`, `tc_session=${expired}`, 'tc_session=%ZZ']) {
    const r = await fetch(base + '/api/maintenance/identity', { headers: { cookie } });
    assert.equal(r.status, 401); assert.equal(r.headers.get('set-cookie'), null);
    assert.doesNotMatch(await r.text(), /source_sha256|synthetic-owner|fixture@example/);
  }
  assert.deepEqual(snapshot(f.cfg), f.before); assert.doesNotMatch(f.errors(), /QUARANTINE_FORBIDDEN/);
});

test('invalid mode exits without loading either server or touching records', { timeout: 10000 }, async t => {
  const f = await boot(t, { mode: 'true' });
  assert.notEqual(await f.exited, 0); assert.doesNotMatch(f.output(), /maintenance-listening/);
  assert.deepEqual(snapshot(f.cfg), f.before);
});

test('absent flag selects the unchanged normal server import', { timeout: 10000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-start-loader-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const loader = path.join(dir, 'normal-marker.mjs');
  fs.writeFileSync(loader, `export async function load(url,ctx,next){if(url.endsWith('/bridge/server.mjs'))return{format:'module',shortCircuit:true,source:'console.log("NORMAL_BRANCH_SELECTED")'};return next(url,ctx);}`);
  const f = await boot(t, { mode: null, loader });
  assert.equal(await f.exited, 0); assert.match(f.output(), /NORMAL_BRANCH_SELECTED/);
  assert.deepEqual(snapshot(f.cfg), f.before);
});


test('maintenance branch never attempts the operational server import', { timeout: 10000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-maintenance-trap-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const loader = path.join(dir, 'reject-operational.mjs');
  fs.writeFileSync(loader, `export async function resolve(specifier,ctx,next){if(specifier.endsWith('/server.mjs'))throw Error('OPERATIONAL_IMPORT_FORBIDDEN');return next(specifier,ctx);}`);
  const f = await boot(t, { loader }), base = await f.ready();
  const response = await fetch(base + '/api/maintenance/identity', { headers: { cookie: 'tc_session=' + f.cookie } });
  assert.equal(response.status, 200);
  assert.doesNotMatch(f.errors(), /OPERATIONAL_IMPORT_FORBIDDEN|QUARANTINE_FORBIDDEN/);
  assert.deepEqual(snapshot(f.cfg), f.before);
});

test('three-file artifact serves only maintenance and missing flag fails closed', { timeout: 10000 }, async t => {
  const f = await boot(t, { packaged: true }), base = await f.ready();
  const response = await fetch(base + '/api/maintenance/identity', { headers: { cookie: 'tc_session=' + f.cookie } });
  assert.equal(response.status, 200);
  const names = ['start.mjs', 'startup-maintenance.mjs', 'accounts.mjs'];
  const expected = crypto.createHash('sha256').update(names.map(name => fs.readFileSync(path.join(f.artifact, name), 'utf8')).join('\n')).digest('hex');
  assert.equal((await response.json()).source_sha256, expected);
  assert.deepEqual(fs.readdirSync(f.artifact).sort(), [...names].sort());
  assert.deepEqual(snapshot(f.artifact), f.artifactBefore);
  assert.deepEqual(snapshot(f.cfg), f.before);
  const absent = await boot(t, { packaged: true, mode: null });
  assert.notEqual(await absent.exited, 0);
  assert.match(absent.errors(), /ERR_MODULE_NOT_FOUND/);
  assert.doesNotMatch(absent.output(), /maintenance-listening/);
  assert.deepEqual(snapshot(absent.artifact), absent.artifactBefore);
  assert.deepEqual(snapshot(absent.cfg), absent.before);
});
