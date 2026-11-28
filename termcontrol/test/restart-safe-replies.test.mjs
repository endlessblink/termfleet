// Noam 2026-10-20 (paper-bot_dev): "The bot could not answer: The brain stopped (exit 143)" — the
// agents service was restarted while the bot was replying. A restart now lets running replies finish,
// keeps messages that arrive meanwhile, and a reply killed anyway is re-run once with no scary error.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { Bots, runBrain } from '../bridge/bots.mjs';
import { freePort } from './fixtures/free-port.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tc-restart-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = async (bots, id) => { for (let i = 0; i < 400 && bots.running.has(id); i++) await wait(5); };
const ready = () => { const home = tmp(); fs.mkdirSync(path.join(home, '.claude')); fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}'); fs.writeFileSync(path.join(home, 'daemon.sock'), ''); return { home, socket: path.join(home, 'daemon.sock') }; };

test('a brain killed from outside is reported as killed, not as a failed answer', async () => {
  const dir = tmp(), fake = path.join(dir, 'slow-codex.mjs');
  fs.writeFileSync(fake, '#!/usr/bin/env node\nsetTimeout(() => {}, 30000);\n', { mode: 0o755 });
  const p = runBrain({ id: 'abcdefabcdef', name: 'X', provider: 'codex', cwd: dir, sessions: {} }, 'hi', { bins: { codex: fake }, env: { ...process.env, TERMFLEET_GENTLE_BRAINS: '0' } });
  await wait(300);
  execFileSync('pkill', ['-TERM', '-f', fake]);
  const r = await p;
  assert.equal(r.killed, true);
});

test('restart: running reply finishes, a message sent meanwhile is kept and answered after', async () => {
  const dir = tmp();
  let release;
  const answers = [];
  const run = (_bot, text) => new Promise((resolve) => { answers.push(text); if (answers.length === 1) release = () => resolve({ text: 'First answer' }); else resolve({ text: 'Second answer' }); });
  const bots = new Bots({ dir, run, fill: () => null, checks: ready() });
  const { bot } = bots.create({ name: 'Quill', cwd: dir });
  bots.send(bot.id, 'one');
  await wait(20);
  const closing = bots.closeDown({ maxMs: 5000, pause: (ms) => wait(Math.min(ms, 10)) });
  bots.send(bot.id, 'two');               // arrives during the restart
  await wait(30);
  release();
  assert.deepEqual((await closing).unfinished, []);
  assert.equal(answers.length, 1, 'nothing new started while closing');
  assert.deepEqual(bots.queues.get(bot.id), ['two']);
  const after = new Bots({ dir, run, fill: () => null, checks: ready() });  // the new service
  after.resumeInterrupted();
  await settle(after, bot.id);
  const roles = after.view(bot.id).messages.map((m) => [m.role, m.text]);
  assert.deepEqual(roles.filter(([r]) => r === 'bot').map(([, t]) => t), ['First answer', 'Second answer']);
  assert.equal(roles.some(([r]) => r === 'error'), false);
});

test('restart: a reply killed anyway is re-run once after it, no error; killed twice says so plainly', async () => {
  const dir = tmp();
  const kill = async () => ({ killed: true, error: 'The brain stopped (exit 143).', code: 143 });
  const bots = new Bots({ dir, run: (_b, _t, { onStart } = {}) => new Promise((resolve) => { onStart?.(() => {}); setTimeout(() => resolve({ killed: true, error: 'The brain stopped (exit 143).', code: 143 }), 30); }), fill: () => null, checks: ready() });
  const { bot } = bots.create({ name: 'Quill', cwd: dir });
  bots.send(bot.id, 'do the thing');
  await wait(5);
  await bots.closeDown({ maxMs: 2000, pause: (ms) => wait(Math.min(ms, 10)) });
  assert.equal(bots.read(bot.id).inflight.text, 'do the thing', 'kept for after the restart');
  assert.equal(bots.view(bot.id).messages.some((m) => m.role === 'error'), false);
  const texts = [];
  const after = new Bots({ dir, run: async (_b, t) => { texts.push(t); return { text: 'Done after restart' }; }, fill: () => null, checks: ready() });
  after.resumeInterrupted();
  await settle(after, bot.id);
  assert.match(texts[0], /cut off by a restart[\s\S]*do the thing/);
  assert.equal(after.view(bot.id).messages.at(-1).text, 'Done after restart');
  assert.equal(after.view(bot.id).messages.some((m) => m.role === 'error'), false);
  // Killed during the re-run too: the next restart shows one plain line instead of looping.
  const last = new Bots({ dir, run: kill, fill: () => null, checks: ready() });
  const b = last.read(bot.id); b.inflight = { text: 'second job', at: 1, resumed: true }; last.write(b);   // as left by a re-run that was cut too
  last.resumeInterrupted();
  assert.match(last.view(bot.id).messages.at(-1).text, /cut off twice by restarts/);
});

test('a reply killed outside a restart is re-run once in place; only a second kill shows an error', async () => {
  const dir = tmp();
  let n = 0;
  const bots = new Bots({ dir, run: async () => (++n === 1 ? { killed: true, error: 'The brain stopped (exit 143).', code: 143 } : { text: 'Answer on the second try' }), fill: () => null, checks: ready() });
  const { bot } = bots.create({ name: 'Quill', cwd: dir });
  bots.send(bot.id, 'hi');
  await settle(bots, bot.id);
  const msgs = bots.view(bot.id).messages;
  assert.equal(msgs.at(-1).text, 'Answer on the second try');
  assert.equal(msgs.some((m) => m.role === 'error'), false);
  const always = new Bots({ dir, run: async () => ({ killed: true, error: 'The brain stopped (exit 143).', code: 143 }), fill: () => null, checks: ready() });
  always.send(bot.id, 'again');
  await settle(always, bot.id);
  assert.equal(always.view(bot.id).messages.at(-1).role, 'error');
});

// A private bridge process: a throwaway bot mid-reply when it receives the restart signal.
test('private bridge process restart with a throwaway bot mid-reply', { timeout: 120000 }, async t => {
  const root = tmp(), cfg = path.join(root, 'cfg'), home = path.join(root, 'home');
  for (const d of [cfg, home]) fs.mkdirSync(d);
  fs.mkdirSync(path.join(home, '.codex'));
  fs.writeFileSync(path.join(home, '.codex', 'auth.json'), '{}');
  const socket = path.join(root, 'daemon.sock'), daemonRequests = [];
  const daemon = net.createServer(conn => {
    let raw = ''; conn.on('data', b => { raw += b; });
    conn.on('end', () => {
      // A disconnected client may abandon its connection before sending a frame.
      // Nonempty malformed input must still fail, rather than disappear as a probe.
      if (raw.length === 0) { conn.end(); return; }
      const request = JSON.parse(raw); daemonRequests.push(request.type);
      conn.end(JSON.stringify({ type: request.type, reachable: true, sessions: [] }));
    });
  });
  await new Promise(resolve => daemon.listen(socket, resolve));
  t.after(() => daemon.close());
  const fixtureExchange = chunks => new Promise((resolve, reject) => {
    const conn = net.createConnection(socket); let reply = '';
    conn.on('error', reject);conn.on('data', chunk => { reply += chunk; });
    conn.on('end', () => resolve(reply));
    conn.on('connect', () => {
      if (!chunks.length) { conn.end(); return; }
      conn.write(chunks[0]);
      setImmediate(() => conn.end(chunks.slice(1).join('')));
    });
  });
  assert.equal(await fixtureExchange([]), '', 'an abandoned connection is not a daemon command');
  assert.deepEqual(daemonRequests, []);
  assert.equal(JSON.parse(await fixtureExchange(['{"type":', '"status"}'])).type, 'status', 'partial frames are buffered until EOF');
  daemonRequests.length = 0;
  const fake = path.join(root, 'fake-codex.mjs'), count = path.join(root, 'count');
  const services = [];
  // Keep the genuine issuer/validation, but use its explicit private test store.
  // Never borrow or mutate the real user's caller receipts for a throwaway bridge.
  const entry = path.join(root, 'restart-fixture.mjs');
  const canonicalServer = new URL('../bridge/server.mjs', import.meta.url);
  const source = fs.readFileSync(canonicalServer, 'utf8');
  assert.equal(source.split('const botCallerOptions = {};').length, 2);
  // Only the generated entry is writable. Its real dependencies and resources
  // still resolve from the canonical source, which stays mounted read-only.
  const fixtureSource = source.replace('const botCallerOptions = {};',
    'const botCallerOptions = {base:' + JSON.stringify(path.join(root, 'callers')) + '};')
    .replace(/(\bfrom\s+|\bimport\s*(?:\(\s*)?)(['"])(\.{1,2}\/[^'"]+)\2/g,
      (_, prefix, quote, specifier) => prefix + quote + new URL(specifier, canonicalServer).href + quote)
    .replaceAll('import.meta.url', JSON.stringify(canonicalServer.href));
  fs.writeFileSync(entry, fixtureSource);

  fs.writeFileSync(fake, `#!/usr/bin/env node
import fs from 'node:fs';
import {resolveBotCaller} from '${new URL('../../scripts/lib/bot-caller.mjs',import.meta.url).href}';
import {readBotState} from '${new URL('../bridge/bot-stores.mjs',import.meta.url).href}';
const caller=resolveBotCaller(process.env,{base:'${path.join(root,'callers')}'});
if(caller.botFolder!=='${path.join(cfg,'bots')}/'+caller.id)throw Error('Wrong fixture caller');
const current=readBotState(caller.botFolder); // S2.24: the reply in progress has its own store
if(!caller.generationId||caller.generationId!==current.generationId||!caller.issuingTurnId||caller.issuingTurnId!==current.inflight?.issuingTurnId||caller.provider!=='codex')throw Error('Stale fixture caller');
const n = (Number(fs.existsSync('${count}') ? fs.readFileSync('${count}', 'utf8') : 0) || 0) + 1;
fs.writeFileSync('${count}', String(n));
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
out({ type: 'thread.started', thread_id: caller.sessionId || '11111111-1111-4111-8111-111111111111' });
setTimeout(() => {
  out({ type: 'item.completed', item: { type: 'agent_message', text: 'Reply number ' + n } });
  out({ type: 'turn.completed' });
}, Number(process.env.FAKE_MS || 3000));
`, { mode: 0o755 });
  const start = async (extra = {}) => {
    const port = await freePort();
    const child = spawn(process.execPath, [entry], { env: { ...process.env, HOME: home, XDG_DATA_HOME: path.join(root,'data'), XDG_CONFIG_HOME: path.join(root,'config'), XDG_CACHE_HOME: path.join(root,'cache'), TC_BOT_CHECK_HOME: home, TC_CODEX_HOME: home, TERMFLEET_DAEMON_SOCKET: socket, TC_PORT: String(port), TC_CONFIG_DIR: cfg, TC_HOST: '127.0.0.1', TC_BOTS_HOME: home, TC_NO_AGENT_HEALTH: '1', TC_NO_CANARY: '1', TC_NO_TERMINAL_HEALTH: '1', TC_NO_WATCHDOG: '1', TC_NO_AUTO_CLEANUP: '1', TC_NO_AUTO_SLEEP: '1', TC_NO_DOCK_ICON: '1', TC_CODEX_BIN: fake, TC_DESK_STT: '0', TERMFLEET_GENTLE_BRAINS: '0', ...extra }, stdio: 'ignore' });
    services.push(child);
    child.exited = new Promise((r) => child.on('exit', () => r(Date.now())));
    return { port, child };
  };
  const up = async (port) => { for (let i = 0; i < 80; i++) { try { await fetch(`http://127.0.0.1:${port}/login`); return; } catch { await wait(150); } } };
  const browser = await chromium.launch({headless:true});
  const chat = (id) => new Bots({ dir: path.join(cfg, 'bots'), run: async () => ({}) }).messages(id);
  const login = async (port) => {
    const p = await (await browser.newContext()).newPage();
    await p.goto(`http://127.0.0.1:${port}/`);
    await p.evaluate(() => { const e = document.querySelector('#email'); if (e) e.value = 'owner@example.test'; document.querySelector('#password').value = 'a-good-password'; document.querySelector('form').requestSubmit(); });
    await p.waitForFunction(() => document.querySelector('.fleet-tabs'), null, { timeout: 20000, polling: 250 });
    return p;
  };
  const say = (p, id, text) => p.evaluate(async ([botId, t]) => (await fetch('/api/bot/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: botId, text: t }) })).status, [id, text]);
  try {
    // 1) Admission remains open while existing replies drain. Every accepted
    // original must survive for recovery; the sealed boundary is tested separately.
    let s = await start({ FAKE_MS: '3000' }); await up(s.port);
    let p = await login(s.port);
    const id = await p.evaluate(async () => (await (await fetch('/api/bots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Restart throwaway', provider: 'codex' }) })).json()).bot.id);
    await say(p, id, 'first question');
    await wait(800);
    assert.equal(fs.existsSync(count), true, 'fake runner must be established before testing shutdown');
    assert.equal(chat(id).some(m => m.role === 'error'), false, 'fixture setup must not hide a failed bot turn');
    assert.equal(await say(p, id, 'accepted before the restart'), 200);
    const signalled = Date.now();
    s.child.kill('SIGTERM');
    await wait(300);
    assert.equal(await say(p, id, 'asked during the restart'), 200, 'work accepted while the running reply drains must be retained');
    assert.equal(chat(id).filter(m => m.role === 'operator' && m.text === 'asked during the restart').length, 1);
    const exitedAt = await s.child.exited;
    assert.ok(exitedAt - signalled > 1500, 'it waited for the reply before stopping');
    assert.ok(chat(id).some((m) => m.role === 'bot' && m.text === 'Reply number 1'));
    s = await start({ FAKE_MS: '200' }); await up(s.port);
    for (let i = 0; i < 100 && !chat(id).some((m) => m.text === 'Reply number 2'); i++) await wait(100);
    assert.ok(chat(id).some((m) => m.text === 'Reply number 2'), 'the message accepted before shutdown got its answer: ' + JSON.stringify({chat:chat(id),state:JSON.parse(fs.readFileSync(path.join(cfg,'bots',id,'bot.json'),'utf8'))}));
    assert.equal(chat(id).filter(m => m.role === 'operator' && m.text === 'accepted before the restart').length, 1);
    assert.equal(chat(id).filter(m => m.role === 'operator' && m.text === 'asked during the restart').length, 1, 'recovery cannot duplicate an accepted original');
    s.child.kill('SIGTERM'); await s.child.exited;
    // 2) A reply longer than the wait: it is cut, then re-run after the restart with no error in the chat.
    s = await start({ FAKE_MS: '20000', TC_RESTART_WAIT_MS: '500' }); await up(s.port);
    p = await login(s.port);
    await say(p, id, 'a long job');
    await wait(800);
    s.child.kill('SIGTERM'); await s.child.exited;
    try { execFileSync('pkill', ['-KILL', '-f', fake]); } catch { /* already gone */ }   // what systemd does to leftovers
    s = await start({ FAKE_MS: '200' }); await up(s.port);
    for (let i = 0; i < 100 && !chat(id).some((m) => m.text === 'Reply number 4'); i++) await wait(100);
    const tail = chat(id).filter(m => m.role !== 'activity' && !m.entry).slice(-4).map((m) => [m.role, m.text]);
    assert.deepEqual(tail, [['operator', 'a long job'], ['note', 'ההודעה התקבלה.'], ['system', 'Restart throwaway was cut off by a restart and is picking up where it was.'], ['bot', 'Reply number 4']]);
    assert.equal(chat(id).filter(m => m.role === 'operator' && m.text === 'a long job').length, 1, 'restart retains the original exactly once alongside its intake receipt');
    assert.equal(chat(id).some((m) => m.role === 'error'), false);
    assert.ok(daemonRequests.every(type => ['status', 'listSessions'].includes(type)), 'private daemon receives read-only observations only');
    s.child.kill('SIGTERM'); await s.child.exited;
  } finally {
    await browser.close();
    for (const child of services) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await Promise.all(services.map((child) => child.exited));
    try { execFileSync('pkill', ['-KILL', '-f', fake]); } catch { /* none */ }
    fs.rmSync(entry, { force: true });
    fs.rmSync(root, { recursive: true, force: true });
  }
});
