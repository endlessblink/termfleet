import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { Bots } from '../bridge/bots.mjs';
import { captureMessage } from '../bridge/requirements.mjs';
import { projectInteractiveQuestions } from '../bridge/interactive-questions.mjs';
import { changeGeneration } from './fixtures/change-generation.mjs';

const from = { kind: 'agent', id: 'termfleet-repair', name: 'TermFleet repair' };
const requestIds = ['R-1'];
const expected = { generationId: 'fixture-generation', ownerMessageId: 'original-owner', provider: 'codex', requireIdle: true };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-coordinate-'));
  const dir = path.join(root, 'bots'), id = 'aaaaaaaaaaaa', folder = path.join(dir, id);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'bot.json'), JSON.stringify({ id, generationId: expected.generationId, name: 'Fixture', provider: 'claude', active: 'codex', cwd: root, queued: [], sessions: {} }));
  const bots = new Bots({ dir });
  bots.drain = () => {};
  bots.preflight = () => ({ ok: true }); // This fixture tests routing; no real provider or daemon.
  bots.captureRequirements = () => { throw Error('Coordination must not capture owner requests'); };
  bots.onScopeIntake = () => { throw Error('Coordination must not grant scope'); };
  bots.requirementsDir = path.join(root, 'requirements');
  captureMessage({ source: `bot:${id}`, project: 'fixture', msgId: 'original-owner', text: 'Check this bounded fixture request.' }, { dir: bots.reqDir() });
  bots.ownerWordsBase = path.join(root, 'owner-authority-must-remain-absent');
  bots.append(id, { role: 'operator', id: 'original-owner', text: 'Continue the existing authorized work.' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, dir, id, folder, bots };
}

test('coordination preserves owner authority and deduplicates across restart', t => {
  const f = fixture(t), options = { owner: false, from, expected, requestIds, sendId: 'repair-coordinate-once' };
  const first = f.bots.send(f.id, 'Yes', options);
  assert.equal(first.ok, true);
  assert.equal(first.message.role, 'coordination');
  assert.deepEqual(first.message.from, from);
  assert.equal(first.message.answerTo, undefined);
  assert.equal(f.bots.messages(f.id).findLast(row => row.role === 'operator').id, 'original-owner');
  assert.equal(f.bots.queues.get(f.id).length, 1);
  assert.match(f.bots.queues.get(f.id)[0], /Message from the agent TermFleet repair/);
  assert.match(f.bots.queues.get(f.id)[0], /not Noam.*not.*approval/i);
  assert.equal(fs.existsSync(f.bots.ownerWordsBase), false);
  const second = f.bots.send(f.id, 'Changed replay body', options);
  assert.equal(second.repeated, true);
  assert.equal(second.message.id, first.message.id);
  assert.equal(f.bots.queues.get(f.id).length, 1);
  const restarted = new Bots({ dir: f.dir });
  restarted.drain = () => { throw Error('Replay must not dispatch'); };
  assert.equal(restarted.send(f.id, 'Replay after restart', options).repeated, true);
  assert.equal(f.bots.send(f.id, 'Owner replay', { owner: true, sendId: options.sendId }).code, 'send-origin-conflict');
});

for (const extra of [{ owner: true }, { answerTo: 'genuine-question' }, { questionAnswer: 'Yes' }, { scopeIntent: {} }, { images: ['/tmp/a'] }, { replyTo: 'original-owner' }, { listTo: 'list' }]) {
  test(`coordination refuses ${Object.keys(extra).join(',')}`, t => {
    const f = fixture(t), before = f.bots.messages(f.id);
    assert.equal(f.bots.send(f.id, 'Yes', { from, ...extra }).code, 'invalid-coordination');
    assert.deepEqual(f.bots.messages(f.id), before);
    assert.equal(f.bots.queues.size, 0);
  });
}

test('real authenticated coordination route fixes sender and returns metadata only', { timeout: 20000 }, async t => {
  const f = fixture(t), cfg = path.join(f.root, 'cfg');
  fs.mkdirSync(cfg); fs.renameSync(f.dir, path.join(cfg, 'bots'));
  fs.writeFileSync(path.join(cfg, 'automatic-actions.paused'), 'fixture hold');
  const source = process.env.TC_TEST_SOURCE_ROOT || path.resolve(new URL('../..', import.meta.url).pathname);
  const botsUrl = pathToFileURL(path.join(source, 'termcontrol/bridge/bots.mjs')).href;
  const wrapper = path.join(f.root, 'private-bots.mjs'), loader = path.join(f.root, 'private-loader.mjs');
  fs.writeFileSync(wrapper, `export * from ${JSON.stringify(botsUrl + '?coordination-fixture')};\nimport { Bots as Original } from ${JSON.stringify(botsUrl + '?coordination-fixture')};\nexport class Bots extends Original { drain() {} preflight() { return {ok:true}; } }\n`);
  fs.writeFileSync(loader, `import { registerHooks } from 'node:module';\nregisterHooks({resolve(specifier,context,next){const r=next(specifier,context);return r.url===${JSON.stringify(botsUrl)}?{url:${JSON.stringify(pathToFileURL(wrapper).href)},shortCircuit:true}:r;}});\n`);
  const reservation = net.createServer(); await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const port = reservation.address().port; await new Promise(resolve => reservation.close(resolve));
  const child = spawn(process.execPath, ['--import', loader, 'termcontrol/bridge/server.mjs'], { cwd: source, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, TC_CONFIG_DIR: cfg, TC_PORT: String(port), TC_HOST: '127.0.0.1', XDG_DATA_HOME: path.join(f.root, 'data'),
      XDG_RUNTIME_DIR: path.join(f.root, 'runtime'), TERMFLEET_REQ_DIR: path.join(f.root, 'requirements'), TC_PAUSE_AUTOMATIC_ACTIONS: '1',
      TC_NO_AGENT_HEALTH: '1', TC_NO_CANARY: '1', TC_NO_TERMINAL_HEALTH: '1', TC_NO_WATCHDOG: '1', TC_NO_AUTO_CLEANUP: '1',
      TC_NO_AUTO_SLEEP: '1', TC_NO_DOCK_ICON: '1', TC_NO_WAITING_NOTIFY: '1' } });
  let output = ''; child.stdout.on('data', bytes => { output += bytes; }); child.stderr.on('data', bytes => { output += bytes; });
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) { const exited = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGTERM'); await exited; } });
  const origin = `http://127.0.0.1:${port}`;
  for (let n = 0; n < 160 && !output.includes('TermControl bridge on'); n++) { if (child.exitCode !== null) throw Error(output); await delay(25); }
  assert.match(output, /TermControl bridge on/);
  const post = (body, cookie = '', requestOrigin = origin) => fetch(origin + '/api/bot/coordinate', { method: 'POST',
    headers: { 'content-type': 'application/json', origin: requestOrigin, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  assert.equal((await post({ id: f.id, expected, requestIds, text: 'Yes', sendId: 'coord-route-once' })).status, 401);
  const password = 'synthetic-coordinate-password';
  const setup = await fetch(origin + '/setup', { method: 'POST', redirect: 'manual', headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email: 'fixture@example.test', password, confirm: password }) });
  assert.equal(setup.status, 302);
  const cookie = setup.headers.get('set-cookie')?.split(';')[0]; assert.ok(cookie);
  for (const field of ['owner', 'from', 'ownerWords', 'captureRequirements', 'scopeIntent', 'questionAnswer', 'answerTo', 'replyTo', 'images']) {
    assert.equal((await post({ id: f.id, expected, requestIds, text: 'Yes', sendId: 'coord-route-once', [field]: true }, cookie)).status, 400, field);
  }
  assert.equal((await post({ id: f.id, expected, requestIds, text: 'Yes', sendId: 'coord-route-once' }, cookie, 'https://foreign.example')).status, 403);
  const botFile = path.join(cfg, 'bots', f.id, 'bot.json');
  const probed = JSON.parse(fs.readFileSync(botFile, 'utf8'));
  fs.writeFileSync(botFile, JSON.stringify({ ...probed, generationId: 'changed-after-probe' }));
  const stale = await post({ id: f.id, expected, requestIds, text: 'Stale probe', sendId: 'stale-coordinate-once' }, cookie);
  assert.equal(stale.status, 400);
  assert.equal((await stale.json()).code, 'coordination-state-changed');
  fs.writeFileSync(botFile, JSON.stringify(probed));
  const response = await post({ id: f.id, expected, requestIds, text: 'Yes', sendId: 'coord-route-once' }, cookie);
  assert.equal(response.status, 200);
  const receipt = await response.json();
  assert.deepEqual(Object.keys(receipt).sort(), ['botId', 'messageId', 'ok', 'queued', 'repeated', 'sendId'].sort());
  assert.equal(receipt.botId, f.id); assert.equal(receipt.sendId, 'coord-route-once'); assert.equal(receipt.repeated, false);
  fs.appendFileSync(path.join(cfg, 'bots', f.id, 'chat.jsonl'), JSON.stringify({id:'genuine-question',role:'bot',question:{text:'Approve?',options:['Yes','No']}})+'\n');
  const replay = await (await post({ id: f.id, expected, requestIds, text: 'Changed replay', sendId: 'coord-route-once' }, cookie)).json();
  assert.equal(replay.messageId, receipt.messageId); assert.equal(replay.repeated, true);
  const rows = fs.readFileSync(path.join(cfg, 'bots', f.id, 'chat.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.filter(row => row.role === 'coordination').length, 1);
  assert.deepEqual(rows.find(row => row.role === 'coordination').from, from);
  assert.equal(rows.findLast(row => row.role === 'operator').id, 'original-owner');
  assert.equal(projectInteractiveQuestions(rows).find(row => row.id === 'genuine-question').status, 'pending');
  assert.equal(fs.readFileSync(path.join(cfg, 'automatic-actions.paused'), 'utf8'), 'fixture hold');
  assert.equal(fs.readFileSync(path.join(f.root, 'requirements', 'ledger.jsonl'), 'utf8').trim().split('\n').length, 1, 'coordination cannot capture another owner request');
});

for (const state of ['running', 'inflight', 'retry', 'providerSwitch', 'failedProviderSwitch', 'blocked', 'memoryQueue', 'generation', 'provider', 'owner']) {
  test(`coordination refuses changed preflight: ${state}`, t => {
    const f = fixture(t), bot = f.bots.read(f.id), before = f.bots.messages(f.id);
    if (state === 'owner') f.bots.append(f.id, { role: 'operator', id: 'new-owner', text: 'New scope' });
    else if (state === 'running') f.bots.running.set(f.id, {});
    else if (state === 'memoryQueue') f.bots.queues.set(f.id, ['other work']);
    else if (state === 'generation') changeGeneration(f.bots, bot, 'other-generation');
    else if (state === 'provider') { bot.active = 'claude'; f.bots.write(bot); }
    else { bot[state] = { text: 'other work' }; f.bots.write(bot); }
    assert.equal(f.bots.send(f.id, 'Coordinate once', { from, expected, requestIds, sendId: 'fresh-coordinate-once' }).code, 'coordination-state-changed');
    assert.deepEqual(f.bots.messages(f.id).filter(m => !m.entry), state === 'owner' ? [...before, f.bots.messages(f.id).at(-1)] : before);
  });
}
for (const outcome of [{ killed: true }, { limit: 'fixture limit' }, { error: 'fixture error' }, { text: 'Done' }]) {
  test(`coordination attempts one fixed-provider turn: ${Object.keys(outcome)[0]}`, async t => {
    const f = fixture(t); let calls = 0;
    f.bots.resolveQuestion(f.id, 'genuine-question', 'answered');
    f.bots.drain = Bots.prototype.drain.bind(f.bots);
    f.bots.preflight = () => ({ ok: true });
    f.bots.fill = () => 0;
    f.bots.turn = async () => { calls++; assert.equal(f.bots.read(f.id).active, 'codex'); return outcome; };
    f.bots.switchTo = () => { throw Error('Coordination must never switch provider'); };
    const receipt = f.bots.send(f.id, 'Coordinate once', { from, expected, requestIds, sendId: 'one-shot-coordinate' });
    assert.equal(receipt.ok, true);
    for (let n = 0; n < 100 && f.bots.running.has(f.id); n++) await delay(5);
    assert.equal(calls, 1);
    assert.equal(f.bots.read(f.id).retry, undefined);
    assert.equal(f.bots.read(f.id).inflight, undefined);
    assert.equal(f.bots.queues.get(f.id)?.length || 0, 0);
  });
}

for (const reason of ['unavailable', 'full']) {
  test(`coordination refuses execution without fallback: ${reason}`, t => {
    const f = fixture(t); let calls = 0;
    f.bots.resolveQuestion(f.id, 'genuine-question', 'answered');
    f.bots.drain = Bots.prototype.drain.bind(f.bots);
    f.bots.preflight = () => ({ ok: reason !== 'unavailable' });
    f.bots.fill = () => reason === 'full' ? 99 : 0;
    f.bots.turn = () => { calls++; throw Error('No invocation allowed'); };
    f.bots.switchTo = () => { throw Error('No fallback allowed'); };
    f.bots.send(f.id, 'Coordinate once', { from, expected, requestIds, sendId: 'one-shot-preflight' });
    assert.equal(calls, 0);
    assert.equal(f.bots.read(f.id).retry, undefined);
  });
}
test('a crashed coordination turn cannot replay on restart', t => {
  const f = fixture(t), bot = f.bots.read(f.id);
  bot.inflight = { text: 'uncertain coordination', coordination: true };
  f.bots.write(bot);
  f.bots.drain = () => { throw Error('Uncertain coordination must not resume'); };
  f.bots.list = () => [{ id: f.id }];
  f.bots.resumeInterrupted();
  assert.equal(f.bots.read(f.id).inflight, undefined);
  assert.equal(f.bots.queues.get(f.id)?.length || 0, 0);
});

test('a genuine pending approval prevents coordination execution', t => {
  const f = fixture(t); let calls = 0;
  f.bots.append(f.id, {role:'bot', id:'genuine-question', question:{text:'Approve the external action?',options:['Yes','No']}});
  f.bots.drain = Bots.prototype.drain.bind(f.bots);
  f.bots.preflight = () => ({ ok: true }); f.bots.fill = () => 0;
  f.bots.turn = () => { calls++; throw Error('Pending approval must hold'); };
  const receipt=f.bots.send(f.id, 'Coordinate once', { from, expected, requestIds, sendId: 'pending-coordination' });
  assert.equal(receipt.code,'coordination-not-ready');
  assert.equal(f.bots.messages(f.id).some(row=>row.role==='coordination'),false);
  assert.equal(calls, 0);
  assert.equal(projectInteractiveQuestions(f.bots.messages(f.id))[0].status, 'pending');
});

test('settling coordination never clears a replacement turn or inflight claim', async t => {
  const f = fixture(t), replacement = { task: 'new authorized work' };
  f.bots.resolveQuestion(f.id, 'genuine-question', 'answered');
  f.bots.drain = Bots.prototype.drain.bind(f.bots);
  f.bots.preflight = () => ({ ok: true }); f.bots.fill = () => 0;
  f.bots.turn = async () => {
    const fresh = f.bots.read(f.id);
    fresh.inflight = { text: 'replacement work', coordinationTurnId: 'replacement-claim' };
    f.bots.write(fresh);
    f.bots.running.set(f.id, replacement);
    return { stopped: true };
  };
  f.bots.send(f.id, 'Coordinate once', { from, expected, requestIds, sendId: 'replacement-coordinate' });
  await delay(5);
  assert.equal(f.bots.running.get(f.id), replacement);
  assert.equal(f.bots.read(f.id).inflight.coordinationTurnId, 'replacement-claim');
});

for (const mode of ['clean', 'unrelated', 'stop', 'closing', 'generation']) test(`new owner input is durable and resumes only its exact queue: ${mode}`, async t => {
  const f = fixture(t); let settle, handoffs = 0, handed;
  f.bots.resolveQuestion(f.id, 'genuine-question', 'answered');
  f.bots.captureRequirements = () => [];
  f.bots.preflight = () => ({ ok: true }); f.bots.fill = () => 0;
  f.bots.turn = () => new Promise(resolve => { settle = resolve; });
  f.bots.drain = id => {
    if (!settle) return Bots.prototype.drain.call(f.bots, id);
    handoffs++; handed = [...f.bots.queues.get(id)];
  };
  f.bots.send(f.id, 'Coordinate once', { from, expected, requestIds, sendId: 'coord-before-owner' });
  const owner = f.bots.send(f.id, 'Here is my newer instruction', { owner: true, sendId: 'new-owner-during-coord' });
  assert.equal(owner.ok, true);
  const persisted = [...f.bots.queues.get(f.id)];
  assert.ok(persisted?.length);
  assert.deepEqual(persisted, f.bots.queues.get(f.id));
  if (mode === 'unrelated') f.bots.queues.get(f.id).push('unrelated automatic work');
  if (mode === 'stop') f.bots.stop(f.id);
  if (mode === 'closing') f.bots.closing = true;
  if (mode === 'generation') { changeGeneration(f.bots, f.bots.read(f.id), 'replacement-generation'); }
  settle({ text: 'Stale bounded result after newer owner input' }); await delay(5);
  assert.equal(f.bots.messages(f.id).some(row => row.role === 'bot' && /Stale bounded result/.test(row.text || '')), false, 'new owner input invalidates publication even when cancellation returns text');
  assert.equal(handoffs, mode === 'clean' ? 1 : 0);
  if (mode === 'clean') assert.deepEqual(handed, persisted);
  assert.deepEqual(f.bots.queues.get(f.id), mode === 'stop' ? [] : mode === 'unrelated' ? [...persisted, 'unrelated automatic work'] : persisted);
});

test('coordination refuses absent, empty, duplicate, missing and foreign request scopes before append', t => {
  const f = fixture(t), before = f.bots.messages(f.id);
  const foreign = captureMessage({ source: 'bot:bbbbbbbbbbbb', project: 'fixture', msgId: 'foreign-owner', text: 'Preserve foreign work.' }, { dir: f.bots.reqDir() })[0];
  for (const ids of [null, [], ['R-1', 'R-1'], ['R-999999'], [foreign.id]]) {
    assert.equal(f.bots.send(f.id, 'Bounded check', { from, expected, requestIds: ids, sendId: 'invalid-scope-once' }).code, 'coordination-scope-invalid');
    assert.deepEqual(f.bots.messages(f.id), before);
  }
});
test('a repeated coordination cannot claim a different request restriction', t => {
  const f = fixture(t), options = { from, expected, requestIds, sendId: 'scope-bound-once' };
  assert.equal(f.bots.send(f.id, 'Original bounded check', options).ok, true);
  assert.equal(f.bots.send(f.id, 'Widen the check', { ...options, requestIds: ['R-1', 'R-20645'] }).code, 'send-scope-conflict');
  assert.equal(f.bots.messages(f.id).filter(row => row.role === 'coordination').length, 1);
});

test('explicit Stop suppresses a completed bounded result without a new owner message', async t => {
  const f = fixture(t); let settle;
  f.bots.resolveQuestion(f.id, 'genuine-question', 'answered');
  f.bots.preflight = () => ({ ok: true }); f.bots.fill = () => 0;
  f.bots.turn = () => new Promise(resolve => { settle = resolve; });
  f.bots.drain = Bots.prototype.drain.bind(f.bots);
  f.bots.send(f.id, 'Coordinate once', { from, expected, requestIds, sendId: 'stop-before-result' });
  assert.equal(typeof settle, 'function');
  f.bots.stop(f.id); settle({ text: 'Stale bounded result after explicit Stop' }); await delay(5);
  assert.equal(f.bots.messages(f.id).some(row => row.role === 'bot' && /Stale bounded result/.test(row.text || '')), false);
  assert.equal(f.bots.read(f.id).inflight, undefined);
  assert.equal(f.bots.running.has(f.id), false);
});
