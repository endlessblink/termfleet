import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots, brainCommand } from '../bridge/bots.mjs';
import { captureMessage, record, loadLedger } from '../bridge/requirements.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-restricted-review-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let launches = 0, ordinary = 0, calls = 0;
  const bots = new Bots({ dir, fill: () => null, providerGate: () => {},
    run: async (_bot, prompt, options) => {
      launches++;
      assert.doesNotMatch(prompt, /Repair the isolated issue\.|Build verification remains\./, 'ledger words and open text are not copied into the review prompt');
      assert.equal(options.extras.validateHandoff, true);
      assert.equal(options.extras.continuationReview, true);
      return { text: JSON.stringify({ disposition: 'continue', proposedStep: 'Run the scoped build.' }) };
    } });
  const { bot } = bots.create({ name: 'Restricted review', cwd: dir });
  bots.append(bot.id, { role: 'operator', text: 'Repair and verify this isolated checkout.' });
  const ownerMessageId = bots.messages(bot.id).at(-1).id;
  captureMessage({ source: `bot:${bot.id}`, project: 'test', msgId: ownerMessageId, text: 'Repair the isolated issue.' }, { dir: bots.reqDir() });
  record([{ e: 'assign', id: 'R-1', at: 100, pane: 'pane-a', delivery: 'delivery-a' },
    { e: 'status', id: 'R-1', status: 'partial', at: 101, open: ['Build verification remains.'] }], { dir: bots.reqDir() });
  bots.drain = () => { ordinary++; };
  const identity = { botId: bot.id, paneId: 'pane-a', incarnation: '100', provider: 'codex', sessionId: 'session-a', turnId: 'turn-a', kind: 'completion' };
  const accepted = bots.acceptHelperEvent(bot.id, { identity, text: 'The scoped edit is saved; verification remains.', enrollmentKey: 'enrollment-a', enrollment: { cursor: 10 } });
  const current = bots.read(bot.id);
  current.helperEvents[accepted.eventId].state = 'delivered';
  delete current.queued;
  bots.writeHelperState(current); bots.queues.set(bot.id, []); ordinary = 0;
  const blockers = () => Object.fromEntries(['questions', 'denials', 'deliveries'].map(key => [key, { state: 'unknown', refs: [], reason: 'Coverage is explicitly unavailable in this fixture.' }]));
  let observation = () => ({ version: 1, observedAt: Date.now(), sourceRevision: 'revision-a', botGeneration: bots.read(bot.id).generationId, identity, ownerMessageId,
    items: [...loadLedger({ dir: bots.reqDir() }).items.values()], activeTurn: null, paused: false, draining: false,
    executionBlockers: blockers(), reviewText: 'Sanitized current worker result: build verification remains.' });
  bots.continuationReviewObservation = async () => { calls++; return observation(); };
  return { bots, bot, identity, accepted, dir, ownerMessageId, setObservation: fn => { observation = fn; },
    observe: () => observation(), counts: () => ({ launches, ordinary, calls }),
    state: () => bots.read(bot.id).helperEvents[accepted.eventId] };
}

test('unknown execution authority can receive one restricted review, whose advice never becomes work', async t => {
  const f = fixture(t);
  assert.equal(typeof f.bots.reviewHelperContinuation, 'function');
  const result = await f.bots.reviewHelperContinuation(f.bot.id, f.accepted.eventId);
  assert.equal(result.state, 'reviewed');
  assert.equal(result.advice.executionAuthorized, false);
  assert.equal(result.advice.disposition, 'continue');
  assert.equal(f.counts().ordinary, 0);
  assert.equal(f.counts().launches, 1);
  assert.deepEqual(f.bots.queues.get(f.bot.id), []);
  assert.equal(f.state().continuation.attempts, 0, 'execution budget and permission remain untouched');
  assert.equal(f.state().review.attempts, 1);
  await f.bots.reviewHelperContinuation(f.bot.id, f.accepted.eventId);
  assert.equal(f.counts().launches, 1);
});

for (const change of ['paused', 'draining', 'owner', 'session', 'assignment', 'stale', 'missing-blocker-coverage', 'cancelled']) {
  test(`restricted review refuses ${change} identity or admission`, async t => {
    const f = fixture(t), snapshot = f.observe();
    if (change === 'paused' || change === 'draining') snapshot[change] = true;
    if (change === 'owner') snapshot.ownerMessageId = 'different-owner-message';
    if (change === 'session') snapshot.identity = { ...snapshot.identity, sessionId: 'other-session' };
    if (change === 'assignment') snapshot.items[0].assigned[0] = { pane: 'other-pane', at: 102, delivery: 'other-delivery' };
    if (change === 'stale') snapshot.observedAt = Date.now() - 60_000;
    if (change === 'missing-blocker-coverage') delete snapshot.executionBlockers.denials;
    if (change === 'cancelled') { const b = f.bots.read(f.bot.id); b.helperEvents[f.accepted.eventId].state = 'cancelled'; f.bots.writeHelperState(b); }
    f.setObservation(() => snapshot);
    const result = await f.bots.reviewHelperContinuation(f.bot.id, f.accepted.eventId);
    assert.equal(result.state, 'refused');
    assert.equal(f.counts().launches, 0);
    assert.equal(f.counts().ordinary, 0);
  });
}

test('revision changes during observation or running discard the review without ordinary fallback', async t => {
  const f = fixture(t), snapshot = f.observe();
  f.bots.run = async () => {
    snapshot.sourceRevision = 'changed-during-review';
    return { text: JSON.stringify({ disposition: 'continue', proposedStep: 'Run the scoped build.' }) };
  };
  f.setObservation(() => structuredClone(snapshot));
  const result = await f.bots.reviewHelperContinuation(f.bot.id, f.accepted.eventId);
  assert.equal(result.state, 'stale');
  assert.equal(f.state().review.advice, undefined);
  assert.equal(f.counts().ordinary, 0);
});

test('tool events and malformed provider output never produce authorized advice', async t => {
  const f = fixture(t);
  f.bots.run = async (_bot, _text, options) => {
    options.onEvent({ action: 'attempted-tool' });
    return { text: JSON.stringify({ disposition: 'continue', proposedStep: 'Run something.', executionAuthorized: true }) };
  };
  assert.equal((await f.bots.reviewHelperContinuation(f.bot.id, f.accepted.eventId)).state, 'failed');
  assert.equal(f.counts().ordinary, 0);
  assert.equal(f.state().review.advice, undefined);
});

test('actual restricted review refuses unproven CLI confinement regardless of feature flag', () => {
  const previous = process.env.TC_ENABLE_CONTINUATION_REVIEW;
  process.env.TC_ENABLE_CONTINUATION_REVIEW = '1';
  try {
    assert.throws(() => brainCommand({ provider:'codex', cwd: '/tmp', sessions: {} },
      'snapshot', { extras: { validateHandoff: true, continuationReview: true } }), /restricted_.*isolation/);
    const claude = brainCommand({provider:'claude',sessions:{claude:{id:'11111111-1111-4111-8111-111111111111'}}},
      'snapshot',{extras:{validateHandoff:true,continuationReview:true}});
    for (const flag of ['--safe-mode','--restricted','--disable-slash-commands','--strict-mcp-config']) assert.ok(claude.args.includes(flag));
    assert.equal(claude.args[claude.args.indexOf('--tools')+1],'');
    assert.equal(claude.args[claude.args.indexOf('--setting-sources')+1],'');
    assert.equal(claude.args[claude.args.indexOf('--settings')+1],'{"disableAllHooks":true}');
    assert.equal(claude.args[claude.args.indexOf('--mcp-config')+1],'{"mcpServers":{}}');
    assert.equal(claude.args.includes('--bare'),false,'preserve login auth; do not switch to API-key auth');
  } finally {
    if (previous === undefined) delete process.env.TC_ENABLE_CONTINUATION_REVIEW;
    else process.env.TC_ENABLE_CONTINUATION_REVIEW = previous;
  }
});

test('a pending question arriving during review invalidates advice even with an unchanged host snapshot', async t => {
  const f = fixture(t);
  f.bots.run = async () => {
    f.bots.append(f.bot.id, { role: 'bot', text: '', question: { text: 'Which approved build?', options: ['One', 'Two'] } });
    return { text: JSON.stringify({ disposition: 'continue', proposedStep: 'Run the build.' }) };
  };
  assert.equal((await f.bots.reviewHelperContinuation(f.bot.id, f.accepted.eventId)).state, 'stale');
  assert.equal(f.state().review.advice, undefined);
});

test('Stop during a restricted review cancels its result and does not resume ordinary work', async t => {
  const f = fixture(t);
  let stops = 0;
  f.bots.run = async (_bot, _text, options) => {
    options.onStart(() => { stops++; });
    f.bots.stop(f.bot.id);
    return { text: JSON.stringify({ disposition: 'continue', proposedStep: 'Run the build.' }) };
  };
  assert.equal((await f.bots.reviewHelperContinuation(f.bot.id, f.accepted.eventId)).state, 'stale');
  assert.equal(stops, 1);
  // Since c0e3a85f Stop keeps the fact that the result was delivered and cancels what would follow from it.
  assert.equal(f.state().state, 'delivered');
  assert.equal(f.state().executionCancelled, true);
  assert.equal(f.state().continuation.state, 'cancelled');
  assert.equal(f.state().review.advice, undefined);
  assert.equal(f.counts().ordinary, 0);
});

test('claimed review survives restart as spent uncertainty and never replays', async t => {
  const f = fixture(t);
  let finish;
  f.bots.run = () => new Promise(resolve => { finish = resolve; });
  const running = f.bots.reviewHelperContinuation(f.bot.id, f.accepted.eventId);
  while (!finish) await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.state().review.state, 'claimed');
  let runs = 0;
  const reopened = new Bots({ dir: f.dir, fill: () => null, providerGate: () => {}, run: () => { runs++; } });
  reopened.continuationReviewObservation = f.bots.continuationReviewObservation;
  assert.equal((await reopened.reviewHelperContinuation(f.bot.id, f.accepted.eventId)).state, 'refused');
  assert.equal(runs, 0);
  finish({ text: JSON.stringify({ disposition: 'unknown', missingEvidence: ['No execution admission proof.'] }) });
  await running;
  assert.equal(f.state().review.attempts, 1);
});

test('failed claim persistence cannot launch a provider or enter the ordinary queue', async t => {
  const f = fixture(t);
  f.bots.writeHelperState = () => { throw Error('synthetic storage failure'); };
  assert.equal((await f.bots.reviewHelperContinuation(f.bot.id, f.accepted.eventId)).state, 'refused');
  assert.equal(f.counts().launches, 0);
  assert.equal(f.counts().ordinary, 0);
});

test('malformed advice is rejected even without a tool event', async t => {
  const f = fixture(t);
  f.bots.run = async () => ({ text: JSON.stringify({ disposition: 'continue', proposedStep: 'Run the build.', executionAuthorized: true }) });
  assert.equal((await f.bots.reviewHelperContinuation(f.bot.id, f.accepted.eventId)).state, 'failed');
  assert.equal(f.state().review.advice, undefined);
});

test('revision changes between preparation and claim spend no review or provider launch', async t => {
  const f = fixture(t), snapshot = f.observe();
  let reads = 0;
  f.setObservation(() => ({ ...snapshot, sourceRevision: ++reads === 1 ? 'before' : 'after' }));
  assert.equal((await f.bots.reviewHelperContinuation(f.bot.id, f.accepted.eventId)).state, 'refused');
  assert.equal(f.state().review, undefined);
  assert.equal(f.counts().launches, 0);
});

test('a lost durability acknowledgment retains a spent claim without launching or retrying', async t => {
  const f = fixture(t), write = f.bots.writeHelperState.bind(f.bots);
  f.bots.writeHelperState = bot => { write(bot); throw Error('synthetic loss after persistence'); };
  assert.equal((await f.bots.reviewHelperContinuation(f.bot.id, f.accepted.eventId)).state, 'refused');
  assert.equal(f.state().review.state, 'claimed');
  assert.equal(f.state().review.attempts, 1);
  f.bots.writeHelperState = write;
  assert.equal((await f.bots.reviewHelperContinuation(f.bot.id, f.accepted.eventId)).state, 'refused');
  assert.equal(f.counts().launches, 0);
});
