import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createFileContinuationRunner } from '../bridge/continuation-file-runner.mjs';
import { captureContinuation } from '../bridge/helper-continuation.mjs';
import { loadStrictRequirementsLedger } from '../bridge/bot-requirements-command.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'file-continuation-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const id = 'aaaaaaaaaaaa', generation = '11111111-1111-4111-8111-111111111111', now = 10000;
  const owner = { id: 'owner-a', role: 'operator', text: 'Repair the isolated checkout and save the local change.' };
  const identity = { botId: id, paneId: 'pane-a', incarnation: '100', provider: 'codex', sessionId: 'session-a', turnId: 'turn-a', kind: 'completion' };
  const rows = [{ e: 'capture', id: 'R-1', source: `bot:${id}`, words: owner.text, msgId: owner.id, at: 1000 },
    { e: 'assign', id: 'R-1', pane: 'pane-a', delivery: 'delivery-a', at: 5000 },
    { e: 'status', id: 'R-1', status: 'partial', open: ['Finish local edit.'], at: 6000 }];
  fs.writeFileSync(path.join(dir, 'ledger.jsonl'), rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  const items = [...loadStrictRequirementsLedger(dir).items.values()];
  const event = { state: 'delivered', identity, continuation: captureContinuation(identity, items, owner.id) };
  let state = { id, generationId: generation, provider: 'claude', active: 'claude', cwd: dir,
    callerToken: 'never-forward', requirementsContext: { token: 'never-forward' }, steerFolder: dir,
    helperEvents: { event }, queued: [] };
  const messages = [owner], bots = { running: new Map(), queues: new Map(), sides: new Map(), continuationReviews: new Map(),
    reqDir: () => dir, messages: () => structuredClone(messages), read: () => structuredClone(state), bins: {},
    writeHelperState(bot) { const file = path.join(dir, 'bot.json'); fs.writeFileSync(file, JSON.stringify(bot));
      const fd = fs.openSync(file, 'r'); fs.fsyncSync(fd); fs.closeSync(fd); state = structuredClone(bot); } };
  const binding = { version: 1, kind: 'original-assignment-scope-v1', origin: 'controlled-e2e',
    authorizationLabel: 'Exact isolated local coding request', botId: id, generationId: generation, ownerRef: owner.id,
    ownerTextSha256: hash(owner.text), requestIds: ['R-1'], requestRevisions: [{ id: 'R-1', msgId: owner.id, status: 'new', statusAt: 1000, latestAssignment: null }],
    project: { id: 'project-a', checkout: dir }, scope: { version: 1, kind: 'scoped-local-coding-v1', checkout: dir, writableRoots: [dir],
      network: false, plugins: false, hooks: false, mcp: false, delegation: false, postExitShell: false },
    authorizationGranted: true, executionAllowed: false, executionEnforced: false };
  const grant = { ...binding, bindingSha256: hash(binding), at: 2000 };
  const observed = { version: 1, observedAt: now, sourceRevision: 'revision-a', botGeneration: generation, identity,
    ownerMessageId: owner.id, items, activeTurn: null, paused: false, draining: false, cancelled: false,
    project: { id: 'project-a', checkout: dir, realpath: dir },
    executionBlockers: Object.fromEntries(['questions', 'denials', 'deliveries'].map(kind => [kind, { state: 'clear', refs: [] }])),
    reviewText: 'Current assigned file change remains unfinished.' };
  let calls = 0;
  const options = { bots, observe: async () => structuredClone(observed), findGrant: async () => structuredClone(grant),
    providerGate() {}, now: () => now, pollMs: 5,
    async run(bot, prompt, opts) {
      calls++;
      assert.equal(state.helperEvents.event.fileContinuation.state, 'claimed');
      assert.equal(bot.callerToken, undefined); assert.equal(bot.requirementsContext, undefined); assert.equal(bot.steerFolder, undefined);
      assert.equal(opts.extras.continuationFiles.sessionId, state.helperEvents.event.fileContinuation.claimId);
      return { code: 0, text: 'Saved local change.' };
    } };
  return { id, dir, bots, options, observed, messages, get state() { return state; }, set state(v) { state = v; }, get calls() { return calls; } };
}

test('durable claim precedes execution; duplicate and restart never run again or settle requests', async t => {
  const f = fixture(t), original = fs.readFileSync(path.join(f.dir, 'ledger.jsonl'), 'utf8');
  assert.deepEqual(await createFileContinuationRunner(f.options).execute(f.id, 'event'), { state: 'produced-unverified' });
  assert.equal(f.state.helperEvents.event.fileContinuation.report.visibility, 'internal');
  assert.equal(f.calls, 1);
  assert.deepEqual(await createFileContinuationRunner(f.options).execute(f.id, 'event'), { state: 'refused', reasonCode: 'claim-already-spent' });
  assert.equal(f.calls, 1); assert.equal(f.bots.running.size, 0);
  assert.equal(fs.readFileSync(path.join(f.dir, 'ledger.jsonl'), 'utf8'), original);
});

for (const kind of ['provider', 'queue', 'side', 'inflight', 'unknown', 'storage', 'claim-storage', 'claim-lost', 'owner-race', 'prior-crash', 'scope', 'pending-question', 'provider-denied', 'observation', 'quarantine']) {
  test(`refuses ${kind} before a provider effect`, async t => {
    const f = fixture(t);
    if (kind === 'provider') f.state.provider = 'codex';
    if (kind === 'queue') f.bots.queues.set(f.id, ['retained work']);
    if (kind === 'side') f.bots.sides.set(f.id, { busy: true });
    if (kind === 'inflight') f.state.inflight = { issuingTurnId: 'busy' };
    if (kind === 'unknown') f.observed.executionBlockers.deliveries = { state: 'unknown', refs: [], reason: 'No coverage' };
    if (kind === 'storage') fs.appendFileSync(path.join(f.dir, 'ledger.jsonl'), '{broken}\n');
    if (kind === 'claim-storage') f.bots.writeHelperState = () => { throw Error('EROFS'); };
    if (kind === 'claim-lost') f.bots.writeHelperState = () => {};
    if (kind === 'owner-race') f.options.findGrant = async () => { f.messages.push({ id: 'owner-new', role: 'operator', text: 'Stop.' }); return null; };
    if (kind === 'prior-crash') f.state.helperEvents.event.fileContinuation = { state: 'claimed', claimId: 'spent' };
    if (kind === 'scope') f.options.findGrant = async () => null;
    if (kind === 'pending-question') f.messages.push({ role: 'terminal-ask', id: 'q1', settled: false });
    if (kind === 'provider-denied') f.options.providerGate = () => { throw Error('secret provider prompt /private/path'); };
    if (kind === 'observation') f.options.observe = async () => { throw Error('private transcript /private/path'); };
    if (kind === 'quarantine') fs.appendFileSync(path.join(f.dir, 'ledger.jsonl'), JSON.stringify({ v: 1, e: 'archive-stale', at: 7000, recordedAt: 7000,
      before: 6000, keepIds: [], note: 'Unsupported old retirement.', by: 'historical-fixture' }) + '\n');
    const reasons = { provider: 'unsupported-provider', queue: 'unsettled-work', side: 'unsettled-work', inflight: 'unsettled-work',
      unknown: 'paused-or-unavailable-observation', storage: 'storage-unavailable', 'claim-storage': 'storage-unavailable',
      'owner-race': 'authority-changed', 'prior-crash': 'claim-already-spent', scope: 'original-scope-unavailable',
      'pending-question': 'pending-question', 'provider-denied': 'provider-launch-denied', observation: 'paused-or-unavailable-observation', quarantine: 'historical-authority-quarantined' };
    assert.deepEqual(await createFileContinuationRunner(f.options).execute(f.id, 'event'), kind === 'claim-lost'
      ? { state: 'stale' } : { state: 'refused', reasonCode: reasons[kind] });
    assert.equal(f.calls, 0); assert.equal(f.bots.running.size, 0);
  });
}

for (const change of ['pause', 'owner', 'queue', 'cancel', 'claim-key', 'claim-budget']) test(`stops the running effect on ${change} and retains pending work`, async t => {
  const f = fixture(t); let stopped = 0;
  f.options.run = async (_bot, _prompt, opts) => new Promise(resolve => {
    opts.onStart(() => { stopped++; resolve({ stopped: true }); });
    if (change === 'pause') f.observed.paused = true;
    if (change === 'owner') f.messages.push({ id: 'new-owner', role: 'operator', text: 'Different request.' });
    if (change === 'queue') f.bots.queues.set(f.id, ['new request']);
    if (change === 'cancel') f.bots.running.get(f.id).stop();
    if (change === 'claim-key') f.state.helperEvents.event.fileContinuation.key = 'changed';
    if (change === 'claim-budget') f.state.helperEvents.event.fileContinuation.attempts = 2;
  });
  assert.deepEqual(await createFileContinuationRunner(f.options).execute(f.id, 'event'), { state: change.startsWith('claim-') ? 'stale' : 'cancelled' });
  assert.equal(stopped, 1); assert.equal(f.bots.running.size, 0);
  if (change === 'queue') assert.deepEqual(f.bots.queues.get(f.id), ['new request']);
});

test('concurrent execute shares the normal bot lane and has one durable effect', async t => {
  const f = fixture(t); let release;
  f.options.providerGate = () => new Promise(resolve => { release = resolve; });
  const runner = createFileContinuationRunner(f.options), pending = runner.execute(f.id, 'event');
  while (!release) await new Promise(resolve => setTimeout(resolve, 1));
  assert.deepEqual(await runner.execute(f.id, 'event'), { state: 'refused', reasonCode: 'unsettled-work' });
  release(); assert.equal((await pending).state, 'produced-unverified'); assert.equal(f.calls, 1);
});

test('only host slot stamp returns fresh owner handoff metadata without draining or consuming its queue', async t => {
  const f = fixture(t);
  f.options.run = async (_bot, _prompt, opts) => new Promise(resolve => {
    opts.onStart(() => resolve({ stopped: true }));
    f.messages.push({ id: 'fresh-owner', role: 'operator', text: 'Next request.' });
    f.bots.queues.set(f.id, ['Next request.']);
    const slot = f.bots.running.get(f.id);
    slot.newOwnerMessageId = 'fresh-owner'; slot.stop();
  });
  assert.deepEqual(await createFileContinuationRunner(f.options).execute(f.id, 'event'), { state: 'cancelled', newOwnerMessageId: 'fresh-owner' });
  assert.deepEqual(f.bots.queues.get(f.id), ['Next request.']);
  assert.equal(f.bots.running.size, 0);
});

test('queue handoff metadata needs both trusted owner and array stamps', async t => {
  for (const stamp of ['owner-array', 'array-only', 'invalid-array']) {
    const f = fixture(t);
    f.options.run = async (_bot, _prompt, opts) => new Promise(resolve => {
      opts.onStart(() => resolve({ stopped: true }));
      const slot = f.bots.running.get(f.id);
      if (stamp !== 'array-only') slot.newOwnerMessageId = 'fresh-owner';
      slot.newOwnerQueue = stamp === 'invalid-array' ? 'mixed unverified work' : ['Exact fresh owner work'];
      slot.stop();
    });
    const result = await createFileContinuationRunner(f.options).execute(f.id, 'event');
    if (stamp === 'owner-array') assert.deepEqual(result.newOwnerQueue, ['Exact fresh owner work']);
    else assert.equal(Object.hasOwn(result, 'newOwnerQueue'), false);
  }
});

test('fresh owner actually terminates an isolated local fixture process before a later write', { timeout: 5000 }, async t => {
  const f = fixture(t), script = path.join(f.dir, 'offline-process.mjs');
  fs.writeFileSync(script, `import fs from 'node:fs';\nconsole.log('ready');\nsetTimeout(() => fs.writeFileSync('late-write', 'should not run'), 1000);\n`);
  let signal;
  f.options.run = async (_bot, _prompt, opts) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], { cwd: f.dir, env: {}, stdio: ['ignore', 'pipe', 'pipe'] });
    opts.onStart(() => child.kill('SIGTERM'));
    child.on('error', reject);
    child.stdout.once('data', () => f.messages.push({ id: 'owner-stop', role: 'operator', text: 'Stop this work.' }));
    child.on('close', (code, receivedSignal) => { signal = receivedSignal; resolve({ code, killed: !!receivedSignal }); });
  });
  assert.equal((await createFileContinuationRunner(f.options).execute(f.id, 'event')).state, 'cancelled');
  assert.equal(signal, 'SIGTERM'); assert.equal(fs.existsSync(path.join(f.dir, 'late-write')), false);
});
