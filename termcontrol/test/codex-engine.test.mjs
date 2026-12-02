// S2.95 (Noam R-25979): an always-on engine per bot, so a message does not reload the whole conversation first.
// A pretend engine only; no real AI. The one-shot run stays the safety net.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBrain } from '../bridge/bots.mjs';
import { CodexEngines, execItem, engineEnabledFor } from '../bridge/codex-engine.mjs';
import { applyTurnEnv, writeTurnEnv, TURN_ENV_FILE } from '../../scripts/lib/turn-env.mjs';

const fake = fileURLToPath(new URL('./fixtures/fake-codex-engine.mjs', import.meta.url));
function setup(t, mode = 'ok', flag = 'all') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-engine-'));
  const engines = new CodexEngines();
  t.after(() => { engines.stopAll(); fs.rmSync(dir, { recursive: true, force: true }); });
  const log = path.join(dir, 'engine.log');
  const bot = { id: 'bot1', name: 'Engine bot', provider: 'codex', cwd: dir, sessions: { codex: 'thread-1' } };
  const events = [], usage = [];
  const options = { bins: { codex: fake }, engines, logPath: path.join(dir, 'last-run.log'), onEvent: (e) => events.push(e), onUsage: (...a) => usage.push(a),
    env: { ...process.env, TC_CODEX_ENGINE: flag, TERMFLEET_GENTLE_BRAINS: '0', FAKE_ENGINE_MODE: mode, FAKE_ENGINE_LOG: log, TC_CONFIG_DIR: dir } };
  const lines = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []);
  const stages = () => fs.readFileSync(path.join(dir, 'turn-timing.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).stage);
  return { dir, engines, bot, options, events, usage, lines, stages };
}

test('two turns: the conversation is loaded once, the answers, steps and token counts arrive as before', async (t) => {
  const f = setup(t);
  const first = await runBrain({ ...f.bot, callerToken: 'tok-1' }, 'first message', f.options);
  assert.equal(first.error, null); assert.match(first.text, /^Engine answer 1: [\s\S]*first message$/);
  const second = await runBrain({ ...f.bot, callerToken: 'tok-2', model: 'm-x' }, 'second message', f.options);
  assert.match(second.text, /^Engine answer 2: /);
  const log = f.lines();
  assert.equal(log.filter((l) => l.startsWith('start')).length, 1, 'one engine for both turns');
  assert.equal(log.filter((l) => l.startsWith('resume')).length, 1, 'the conversation is loaded once, not per message');
  assert.equal(log.filter((l) => l === 'exec').length, 0, 'the one-shot run was not used');
  assert.ok(log.filter((l) => l.startsWith('turn')).every((l) => /env=file token=absent/.test(l)), 'per-message values are not frozen into the engine');
  assert.match(log.find((l) => l.startsWith('turn 2')), /model=m-x/);
  assert.ok(f.events.some((e) => e.session === 'thread-1'), 'the conversation id is reported');
  assert.ok(f.events.some((e) => e.activity === 'Checking who is working'), 'a step shows as activity');
  assert.ok(f.events.some((e) => e.action?.name === 'command_execution'), 'a finished step is logged');
  assert.ok(!f.events.some((e) => /NOT MINE/.test(e.text || '')), 'another conversation is ignored');
  assert.deepEqual(f.usage.map((u) => [u[3], u[4]]), [[100, 7], [200, 14]], 'token counts are the running totals, as the one-shot run reports them');
  assert.deepEqual(f.stages().filter((s) => /engine|thread/.test(s)), ['engine-turn', 'brain-thread-started', 'engine-turn', 'brain-thread-started']);
  // This turn's access token is where the bot's commands read it, replaced every turn.
  const env = { TERMFLEET_BOT_ID: 'bot1', [TURN_ENV_FILE]: path.join(f.dir, 'turn-env.json'), TERMFLEET_BOT_CALLER_TOKEN: 'stale' };
  assert.equal(applyTurnEnv(env), true); assert.equal(env.TERMFLEET_BOT_CALLER_TOKEN, 'tok-2');
});

test('a bot not switched on runs the one-shot way; so does one whose engine cannot load the conversation', async (t) => {
  const off = setup(t, 'ok', '0');
  assert.equal((await runBrain(off.bot, 'hello', off.options)).text, 'One-shot answer.');
  assert.deepEqual(off.lines(), ['exec']);
  const broken = setup(t, 'refuse-resume');
  const result = await runBrain(broken.bot, 'hello', broken.options);
  assert.equal(result.text, 'One-shot answer.', 'the same turn still gets its answer');
  assert.ok(broken.stages().includes('engine-fallback'));
  assert.equal(broken.engines.engines.size, 0, 'the failed engine is gone, so it never shares the conversation with the one-shot run');
});

test('Stop interrupts and keeps the engine; an unexplained crash cannot authorize repeating accepted work', async (t) => {
  const f = setup(t, 'hang');
  let stop; const running = runBrain(f.bot, 'long job', { ...f.options, onStart: (fn) => { stop = fn; } });
  for (let i = 0; i < 200 && !f.lines().some((l) => l.startsWith('turn 1')); i++) await new Promise((r) => setTimeout(r, 10));
  stop();
  const stopped = await running;
  assert.equal(stopped.stopped, true);
  assert.ok(f.lines().includes('interrupt'));
  assert.equal(f.engines.engines.size, 1, 'the engine stays for the next message');
  const d = setup(t, 'die-mid-turn');
  const died = await runBrain(d.bot, 'job', d.options);
  assert.equal(died.killed, undefined, 'do not trigger the automatic new-turn retry');
  assert.ok(died.error);
  assert.equal(d.lines().filter(line => line.startsWith('turn ')).length, 1);
});

test('a message stopped by a standing rule before the model saw it ends with the reason, never as a silent empty answer', async (t) => {
  const f = setup(t, 'blocked');
  const result = await runBrain(f.bot, 'hello', f.options);
  assert.equal(result.text, '');
  assert.match(String(result.error), /stopped before the bot saw it: The caller could not be confirmed/);
});

for (const mode of ['lost-ack-completed', 'lost-ack-active']) {
  test(`${mode}: recover the original accepted work without executing it twice`, async (t) => {
    const f = setup(t, mode);
    f.engines.turnStartMs = 80;
    const result = await runBrain(f.bot, 'perform this once', f.options);
    assert.equal(f.lines().filter(line => line === 'exec').length, 0, 'no fallback after dispatch');
    assert.equal(f.lines().filter(line => line.startsWith('turn ')).length, 1, 'only one submitted turn');
    assert.equal(result.error, null);
    assert.equal(result.text, 'Original work completed.');
    assert.equal(f.events.filter(event => event.text === 'Original work completed.').length, 1);
  });
}

test('lost start receipt merges the tool start and saved completion before closing the turn', async (t) => {
  const f = setup(t, 'lost-ack-tool');
  f.engines.turnStartMs = 80;
  const result = await runBrain(f.bot, 'perform this once', f.options);
  assert.equal(result.error, null);
  assert.equal(result.text, 'Original work completed.');
  const lifecycle = f.events.flatMap(event => event.step?.id === 'recovered-tool' ? ['started'] : event.outcome?.id === 'recovered-tool' ? ['completed'] : []);
  assert.deepEqual(lifecycle, ['started', 'completed'], 'saved completion must settle the actual buffered tool start');
  assert.equal(f.events.filter(event => event.action?.id === 'recovered-tool').length, 1, 'completed tool evidence is retained once');
  assert.equal(f.lines().filter(line => line.startsWith('turn ')).length, 1);
  assert.ok(!f.lines().includes('exec'), 'recovery does not rerun the task');
});

for (const mode of ['lost-ack-missing', 'lost-ack-wrong-client']) {
  test(`${mode}: uncertain acceptance cannot replay work or steal another request's result`, async (t) => {
    const f = setup(t, mode);
    f.engines.turnStartMs = 80;
    const result = await runBrain(f.bot, 'perform this once', f.options);
    assert.equal(f.lines().filter(line => line === 'exec').length, 0, 'no fallback after dispatch');
    assert.equal(result.text, '');
    assert.ok(result.error);
  });
}

test('late events from another turn in the same conversation cannot complete this request', async (t) => {
  const f = setup(t, 'late-prior-turn');
  const result = await runBrain(f.bot, 'current request', f.options);
  assert.equal(result.error, null);
  assert.match(result.text, /^Engine answer 1:/);
  assert.ok(!f.events.some(event => event.text === 'WRONG OLD ANSWER'));
});

test('stopping while the engine is opening cannot submit the request afterward', async (t) => {
  const f = setup(t);
  const result = await runBrain(f.bot, 'cancel before starting', { ...f.options, onStart: stop => stop() });
  assert.equal(result.stopped, true);
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.ok(!f.lines().some(line => line.startsWith('turn ')), 'no turn after cancellation');
  assert.ok(!f.lines().includes('exec'), 'no fallback after cancellation');
});

test('engine crash after completed work recovers the saved original result without resubmission', async (t) => {
  const f = setup(t, 'die-after-work');
  const result = await runBrain(f.bot, 'complete once', f.options);
  assert.equal(result.error, null);
  assert.equal(result.text, 'Work survived the engine restart.');
  assert.equal(f.lines().filter(line => line.startsWith('turn ')).length, 1);
  assert.equal(f.lines().filter(line => line === 'exec').length, 0);
});

test('concurrent requests to one bot queue without mixing results or per-request authority', async (t) => {
  const f = setup(t, 'queue-probe');
  const launch = name => runBrain({ ...f.bot, callerToken: 'synthetic-caller', requirementsContext: { turnId: name, generationId: 'test-generation', url: 'http://example.invalid' } }, name, { ...f.options, timeoutMs: 1500 });
  const results = await Promise.all([launch('request-a'), launch('request-b')]);
  assert.deepEqual(results.map(result => result.text), ['request-a', 'request-b']);
  assert.ok(results.every(result => result.error === null));
  assert.ok(f.lines().includes('identity-at-start request-a request-a'));
  assert.ok(f.lines().includes('identity-at-end request-a request-a'));
  assert.ok(f.lines().includes('identity-at-start request-b request-b'));
  assert.ok(f.lines().includes('identity-at-end request-b request-b'));
  assert.equal(f.lines().filter(line => line === 'exec').length, 0);
});

test('cancelling during engine opening does not kill the next queued request', async (t) => {
  const f = setup(t, 'slow-open');
  let stop;
  const first = runBrain(f.bot, 'cancel this one', { ...f.options, onStart: fn => { stop = fn; }, timeoutMs: 1500 });
  for (let i = 0; i < 100 && !f.lines().some(line => line.startsWith('start ')); i++) await new Promise(resolve => setTimeout(resolve, 5));
  const second = runBrain(f.bot, 'keep this one', { ...f.options, timeoutMs: 1500 });
  stop();
  const [cancelled, completed] = await Promise.all([first, second]);
  assert.equal(cancelled.stopped, true);
  assert.equal(completed.error, null);
  assert.match(completed.text, /keep this one$/);
  assert.equal(f.lines().filter(line => line.startsWith('turn ')).length, 1);
  assert.equal(f.lines().filter(line => line === 'exec').length, 0);
});

test('the pure pieces: item shapes, the on/off file, and the per-message file rules', (t) => {
  assert.deepEqual(execItem({ type: 'commandExecution', id: 'c', command: 'ls', status: 'declined', exitCode: null }), { id: 'c', type: 'command_execution', command: 'ls', aggregated_output: '', exit_code: null, status: 'declined' });
  assert.deepEqual(execItem({ type: 'mcpToolCall', id: 'm', server: 'browser', tool: 'open', status: 'inProgress' }), { id: 'm', type: 'mcp_tool_call', server: 'browser', tool: 'open', arguments: {}, status: 'in_progress', error: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-engine-pure-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(engineEnabledFor('b1', { env: {}, file: path.join(dir, 'missing.json') }), false, 'off unless listed');
  fs.writeFileSync(path.join(dir, 'engine.json'), JSON.stringify({ bots: ['b1'] }));
  assert.equal(engineEnabledFor('b1', { env: {}, file: path.join(dir, 'engine.json') }), true);
  assert.equal(engineEnabledFor('b2', { env: {}, file: path.join(dir, 'engine.json') }), false);
  assert.equal(engineEnabledFor('b1', { env: { TC_CODEX_ENGINE: '0' }, file: path.join(dir, 'engine.json') }), false, 'one switch turns it off for everyone');
  const file = path.join(dir, 'turn-env.json');
  writeTurnEnv(file, 'b1', { TERMFLEET_BOT_CALLER_TOKEN: 'tok', TERMFLEET_BOT_TURN_ID: 'turn-9', PATH: '/not/copied' });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).env.PATH, undefined, 'only the per-message names are written');
  const mine = { TERMFLEET_BOT_ID: 'b1', [TURN_ENV_FILE]: file, TERMFLEET_BOT_GENERATION_ID: 'old' };
  assert.equal(applyTurnEnv(mine), true); assert.equal(mine.TERMFLEET_BOT_TURN_ID, 'turn-9'); assert.equal(mine.TERMFLEET_BOT_GENERATION_ID, undefined, 'a value this turn does not carry never survives from an older turn');
  const other = { TERMFLEET_BOT_ID: 'b2', [TURN_ENV_FILE]: file }; assert.equal(applyTurnEnv(other), false, 'another bot\'s file is ignored'); assert.equal(other.TERMFLEET_BOT_CALLER_TOKEN, undefined);
  fs.chmodSync(file, 0o644); assert.equal(applyTurnEnv({ TERMFLEET_BOT_ID: 'b1', [TURN_ENV_FILE]: file }), false, 'a file others can read is ignored');
  assert.equal(applyTurnEnv({ TERMFLEET_BOT_ID: 'b1' }), false, 'no file named: nothing changes (every one-shot bot)');
});
