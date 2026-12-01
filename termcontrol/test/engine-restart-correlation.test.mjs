import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chatStore } from '../bridge/chat-store.mjs';
import { CodexEngines } from '../bridge/codex-engine.mjs';
import { runBrain } from '../bridge/bot-run.mjs';

const driver = fileURLToPath(new URL('./fixtures/restart-correlated-bridge.mjs', import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function launch(root, mode) {
  const child = spawn(process.execPath, [driver, root, mode], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, TC_NO_TERMINAL_HEALTH: '1' } });
  let output = ''; child.stdout.on('data', chunk => { output += chunk; }); child.stderr.on('data', chunk => { output += chunk; });
  const done = new Promise(resolve => child.on('close', code => resolve({ code, output })));
  return { child, done };
}
async function prepared(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-engine-restart-'));
  fs.writeFileSync(path.join(root, 'options.json'), JSON.stringify(options));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = launch(root, 'start');
  t.after(() => first.child.kill('SIGKILL'));
  const file = path.join(root, 'provider.json'), until = Date.now() + 4000;
  while (Date.now() < until) { if (fs.existsSync(file) && read(file).starts === 1) break; await wait(10); }
  assert.equal(fs.existsSync(file) && read(file).starts, 1, 'first provider mutation reached');
  const id = fs.readFileSync(path.join(root, 'bot-id'), 'utf8');
  const execution = () => chatStore(path.join(root, 'bots', id)).text().split('\n').filter(Boolean).map(JSON.parse).find(row => row.execution)?.execution;
  if (!options.lostAck) { while (!execution()?.turnId && Date.now() < until) await wait(10); assert.ok(execution()?.turnId, 'the returned provider identity is durably bound before this crash case'); }
  else assert.equal(execution()?.turnId, undefined, 'the lost start ACK never reached the bridge');
  fs.writeFileSync(path.join(root, 'original-execution.json'), JSON.stringify(execution()));
  first.child.kill('SIGKILL'); await first.done;
  return root;
}
for (const record of [false, true]) {
test(`full bridge recreation after lost ACK recovers the original useful answer once (${record ? 'record inbox' : 'file'})`, { timeout: 15000 }, async t => {
  const root = await prepared(t, { record, lostAck: true }), next = await launch(root, 'recover').done;
  assert.equal(next.code, 0, next.output);
  const state = read(path.join(root, 'provider.json')), result = read(path.join(root, 'result.json'));
  assert.equal(state.starts, 1, 'never submit another provider turn after bridge restart');
  assert.equal(state.mutations, 1, 'the original action happens once');
  assert.deepEqual(result.rows.filter(row => row.role === 'bot' && !row.side).map(row => row.text), ['The requested calculation is 42.']);
  assert.equal(result.rows.filter(row => row.entry === 'waiting').every(row => row.state === 'answered'), true);
  assert.equal(result.bot.inflight, undefined);
  assert.equal(fs.readFileSync(path.join(root, 'caller-issuance.log'), 'utf8').trim().split('\n').length, 1, 'recovery never remints caller authority');
  const original = read(path.join(root, 'original-execution.json'));
  assert.equal(result.rows.find(row => row.execution)?.execution.issuingTurnId, original.issuingTurnId);
});
test(`crash after reply append before settlement recovers without duplicate reply or action (${record ? 'record inbox' : 'file'})`, { timeout: 20000 }, async t => {
  const root = await prepared(t, { record }), crash = await launch(root, 'append-crash').done;
  assert.equal(crash.code, 73, crash.output);
  const next = await launch(root, 'recover').done; assert.equal(next.code, 0, next.output);
  const state = read(path.join(root, 'provider.json')), result = read(path.join(root, 'result.json'));
  assert.equal(state.starts, 1);
  assert.equal(state.mutations, 1);
  assert.equal(result.rows.filter(row => row.role === 'bot' && !row.side).length, 1);
  assert.equal(result.rows.filter(row => row.entry === 'waiting').every(row => row.state === 'answered'), true);
  assert.equal(result.bot.inflight, undefined);
  if (record) {
    const id = fs.readFileSync(path.join(root, 'bot-id'), 'utf8');
    assert.ok(fs.readdirSync(path.join(root, 'bots', id, 'record', 'inbox')).some(name => name.endsWith('.json')), 'deduplication sees durable pending inbox without a writer');
  }
});
}
for (const mode of ['pause', 'stop', 'generation', 'provider', 'model', 'source', 'cancel', 'workflow', 'missing', 'ambiguous', 'in-progress', 'wrong-turn']) {
  test(`restart ${mode} cannot replay or publish the original execution`, { timeout: 15000 }, async t => {
    const root = await prepared(t), next = await launch(root, mode).done;
    assert.equal(next.code, 0, next.output);
    const state = read(path.join(root, 'provider.json')), result = read(path.join(root, 'result.json'));
    assert.equal(state.starts, 1); assert.equal(state.mutations, 1);
    assert.equal(result.rows.filter(row => row.role === 'bot' && !row.side).length, 0);
    const waiting = result.rows.filter(row => row.entry === 'waiting');
    assert.equal(waiting.length, 1, 'retain the exact obligation, never a prefixed replacement');
    assert.notEqual(waiting[0].state, 'answered');
    assert.equal(waiting[0].execution.state, ['stop', 'generation', 'provider', 'model', 'source', 'cancel'].includes(mode) ? 'revoked' : 'dispatched');
  });
}
test('the existing quiet sweep delivers a later provider completion without another owner message', { timeout: 15000 }, async t => {
  const root = await prepared(t), next = await launch(root, 'progress-completes').done;
  assert.equal(next.code, 0, next.output);
  const state = read(path.join(root, 'provider.json')), result = read(path.join(root, 'result.json'));
  assert.equal(state.starts, 1); assert.equal(state.mutations, 1);
  assert.equal(state.methods.filter(method => method === 'thread/turns/list').length, 2);
  assert.equal(result.rows.filter(row => row.enginePublication).length, 1);
  assert.equal(result.bot.inflight, undefined);
});
for (const [mode, code] of [['append-crash', 73], ['commitment-crash', 74], ['wake-crash', 75]]) {
  test(`${mode}: the original reply's promised next step survives and runs exactly once`, { timeout: 20000 }, async t => {
    const root = await prepared(t, { next: true }), crash = await launch(root, mode).done;
    assert.ok(read(path.join(root, 'original-execution.json')).cause?.of, JSON.stringify(read(path.join(root, 'original-execution.json'))));
    assert.equal(crash.code, code, crash.output);
    const next = await launch(root, 'recover').done; assert.equal(next.code, 0, next.output);
    const state = read(path.join(root, 'provider.json')), result = read(path.join(root, 'result.json'));
    assert.equal(state.starts, 2, 'original turn plus one explicitly scoped continuation');
    assert.equal(state.inputs.filter(input => input.includes('[Commitment ')).length, 1);
    assert.equal(state.inputs.some(input => input.includes('cut off by a restart')), false);
    assert.equal(result.rows.filter(row => row.role === 'commitment').length, 1);
    assert.equal(result.rows.find(row => row.role === 'commitment').state, 'done');
    assert.equal(result.rows.filter(row => row.publicationContinuation).length, 1);
    assert.equal(result.rows.filter(row => row.role === 'bot' && !row.side).length, 2);
    assert.equal(result.bot.inflight, undefined);
  });
}
test('engine dispatch waits for durable correlation readback; failed persistence never falls back', { timeout: 10000 }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-engine-persist-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const engines = new CodexEngines({ startMs: 500, turnStartMs: 500 }); t.after(() => engines.stopAll());
  const log = path.join(root, 'engine.log'), fake = fileURLToPath(new URL('./fixtures/fake-codex-engine.mjs', import.meta.url));
  const bot = { id: 'durability-probe', name: 'Durability probe', provider: 'codex', cwd: root, sessions: {} };
  const options = { engines, bins: { codex: fake }, logPath: path.join(root, 'run.log'), timeoutMs: 2000, onUsage: () => {},
    env: { ...process.env, TC_CODEX_ENGINE: 'all', TERMFLEET_GENTLE_BRAINS: '0', TC_CONFIG_DIR: root, FAKE_ENGINE_LOG: log } };
  let entered, release;
  const preparing = new Promise(resolve => { entered = resolve; }), persisted = new Promise(resolve => { release = resolve; });
  const running = runBrain(bot, 'one', { ...options, engineExecution: { prepared: async () => { entered(); await persisted; }, accepted: identity => assert.ok(identity.turnId) } });
  await preparing;
  assert.equal(fs.readFileSync(log, 'utf8').includes('turn 1'), false, 'no dispatch while durable persistence is pending');
  release(); assert.equal((await running).error, null);
  const before = fs.readFileSync(log, 'utf8');
  const refused = await runBrain(bot, 'two', { ...options, engineExecution: { prepared: async () => { throw Error('readback did not match'); } } });
  assert.equal(refused.enginePending, true);
  const after = fs.readFileSync(log, 'utf8').slice(before.length);
  assert.equal(after.includes('turn '), false); assert.equal(after.includes('exec'), false, 'no one-shot fallback after ambiguous persistence');
});
for (const record of [false, true]) for (const batch of [false, true]) {
  test(`crash during exact batch settlement completes on restart (${record ? 'record inbox' : 'file'}, ${batch ? 'two entries' : 'one entry'})`, { timeout: 20000 }, async t => {
    const root = await prepared(t, { record, batch }), crash = await launch(root, 'settlement-crash').done;
    assert.equal(crash.code, 76, crash.output);
    const next = await launch(root, 'recover').done; assert.equal(next.code, 0, next.output);
    const state = read(path.join(root, 'provider.json')), result = read(path.join(root, 'result.json'));
    assert.equal(state.starts, 1); assert.equal(state.mutations, 1);
    assert.equal(result.rows.filter(row => row.enginePublication).length, 1);
    const entries = result.rows.filter(row => row.entry === 'waiting');
    assert.equal(entries.length, batch ? 2 : 1); assert.ok(entries.every(row => row.state === 'answered'));
    assert.equal(entries.find(row => row.execution).execution.state, 'settled');
    assert.equal(result.bot.inflight, undefined);
  });
}
for (const [prepareCrash, code] of [['leader', 77], ['follower', 78], ['inflight', 79]]) {
  test(`crash while preparing ${prepareCrash} reopens the exact undispatched batch`, { timeout: 15000 }, async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-engine-prepare-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.writeFileSync(path.join(root, 'options.json'), JSON.stringify({ prepareCrash, batch: true }));
    const first = await launch(root, 'start').done; assert.equal(first.code, code, first.output);
    assert.equal(read(path.join(root, 'provider.json')).starts, 0, 'no provider dispatch before the durable fence');
    const id = fs.readFileSync(path.join(root, 'bot-id'), 'utf8');
    const rowsBefore = chatStore(path.join(root, 'bots', id)).text().split('\n').filter(Boolean).map(JSON.parse);
    const entryIds = rowsBefore.filter(row => row.entry === 'waiting').map(row => row.id);
    const next = await launch(root, 'recover').done; assert.equal(next.code, 0, next.output);
    const state = read(path.join(root, 'provider.json')), result = read(path.join(root, 'result.json'));
    assert.equal(state.starts, 1); assert.equal(state.mutations, 1);
    assert.deepEqual(result.rows.filter(row => row.entry === 'waiting').map(row => row.id), entryIds);
    assert.ok(result.rows.filter(row => row.entry === 'waiting').every(row => row.state === 'answered'));
    assert.equal(result.rows.filter(row => row.enginePublication).length, 1);
    assert.equal(result.bot.inflight, undefined);
  });
}
test('a stopped old execution does not block a separately admitted new request', { timeout: 15000 }, async t => {
  const root = await prepared(t), next = await launch(root, 'stop-next').done; assert.equal(next.code, 0, next.output);
  const state = read(path.join(root, 'provider.json')), result = read(path.join(root, 'result.json'));
  assert.equal(state.starts, 2); assert.ok(state.inputs[1].includes('Calculate eight times eight.'));
  assert.equal(state.inputs[1].includes('cut off by a restart'), false);
  assert.equal(result.rows.find(row => row.execution)?.execution.state, 'revoked');
  assert.equal(result.rows.filter(row => row.enginePublication).length, 1);
});
test('pause remains resumable and unpause recovers without another provider turn', { timeout: 15000 }, async t => {
  const root = await prepared(t), paused = await launch(root, 'pause').done; assert.equal(paused.code, 0, paused.output);
  const next = await launch(root, 'unpause').done; assert.equal(next.code, 0, next.output);
  assert.equal(read(path.join(root, 'provider.json')).starts, 1);
  assert.equal(read(path.join(root, 'result.json')).rows.filter(row => row.enginePublication).length, 1);
});
test('a crash after a held draft preserves its one correction obligation', { timeout: 15000 }, async t => {
  const root = await prepared(t, { held: true }), crash = await launch(root, 'held-crash').done;
  assert.equal(crash.code, 80, crash.output);
  const next = await launch(root, 'recover').done; assert.equal(next.code, 0, next.output);
  const state = read(path.join(root, 'provider.json')), result = read(path.join(root, 'result.json'));
  assert.equal(state.starts, 2, 'original plus the existing bounded correction');
  assert.equal(result.rows.filter(row => row.correctionOf).length, 1);
  assert.equal(result.rows.filter(row => row.role === 'bot' && !row.side).length, 1);
  assert.equal(result.rows.find(row => row.execution).state, 'held');
  assert.equal(result.rows.find(row => row.execution).execution.state, 'settled');
});
