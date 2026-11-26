import { fixtureCompletionObservation } from './fixtures/completion-admission.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { record, captureMessage } from '../bridge/requirements.mjs';

function fixture(t, { gate = () => true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-continuation-integration-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bots = new Bots({ completionObservation: fixtureCompletionObservation, dir, fill: () => null, continuationObservation: (_id, event) => ({ identity: event.identity, activeTurn: null, automaticAllowed: gate() }) });
  const { bot } = bots.create({ name: 'Synthetic continuation', cwd: dir });
  bots.append(bot.id,{id:'synthetic-request',role:'operator',text:'Repair, test and verify the isolated issue.'});
  bots.drain = () => {};
  bots.preflight = () => ({ ok: true });
  bots.terminalDigest = () => '';
  bots.liveNow = () => null;
  bots.withSideNotes = (_id, text) => text;
  bots.returnIfReset = () => {};
  bots.freshStartIfFull = () => {};
  const append = (...events) => record(events, { dir: bots.reqDir() });
  captureMessage({ project: 'synthetic', source: `bot:${bot.id}`, msgId: 'synthetic-request', at: 1, text: 'Repair, test and verify the isolated issue.' }, { dir: bots.reqDir() });
  append({ e: 'assign', id: 'R-1', at: 2, pane: 'helper', delivery: 'D-original' });
  const identity = { botId: bot.id, paneId: 'helper', incarnation: '1', provider: 'codex', sessionId: 'synthetic-session', turnId: 'finished-turn', kind: 'completion' };
  const accepted = bots.acceptHelperEvent(bot.id, { identity, text: 'in_progress. Exact HEAD tests pass; safe repair remains.', enrollmentKey: 'enrollment', enrollment: { cursor: 2, activeTurn: null } });
  const state = () => bots.read(bot.id).helperEvents[accepted.eventId];
  return { bots, bot, dir, append, state, accepted, identity, drain: () => Bots.prototype.drain.call(bots, bot.id) };
}

test('safe-next-step premature stop gets one durable parent continuation and verified disposition', async t => {
  const f = fixture(t);
  let turns = 0;
  f.bots.turn = async (_id, text) => {
    turns++;
    if (turns === 1) return { text: 'Not done yet: Tests pass; isolated repair remains.' };
    assert.match(text, /continuation/i);
    assert.equal(f.state().continuation.attempts, 1, 'budget is durable before execution');
    f.append({ e: 'status', id: 'R-1', at: 3, status: 'done', evidence: '/tmp/synthetic-test-output', open: [] });
    return { text: 'The isolated result was checked against the requested behavior.' };
  };
  await f.drain();
  assert.equal(turns, 2, 'a final reply alone cannot abandon safe remaining work');
  assert.equal(f.state().continuation.state, 'resolved');
  assert.equal(f.state().state, 'delivered');
  const reopened = new Bots({ completionObservation: fixtureCompletionObservation, dir: f.dir, fill: () => null });
  assert.equal(reopened.read(f.bot.id).helperEvents[f.accepted.eventId].continuation.state, 'resolved');
});

test('internal reminder no-change status stays quiet and anti-loop budget retains owed work', async t => {
  const f = fixture(t);
  let turns = 0;
  f.bots.turn = async () => ({ text: ++turns === 1 ? 'Not done yet: The requested repair remains.' : 'No update.' });
  await f.drain();
  assert.equal(turns, 2);
  assert.equal(f.state().continuation.state, 'owed');
  assert.equal(f.state().continuation.attempts, 1);
  assert.equal(f.state().continuation.exhausted, true);
  assert.ok(f.bots.summary(f.bot.id).helperDelivery.continuations.some(item => item.state === 'owed' && item.exhausted));
  assert.ok(!f.bots.messages(f.bot.id).some(m => m.role === 'bot' && m.text === 'No update.'));
  f.bots.reconcileHelperEvents(f.bot.id);
  await f.drain();
  assert.equal(turns, 2, 'polling does not reset the durable retry budget');
});

test('actual pending owner question blocks continuation and remains visible', async t => {
  const f = fixture(t);
  let turns = 0;
  f.bots.turn = async () => {
    turns++;
    f.bots.append(f.bot.id, { role: 'bot', text: '', question: { text: 'Which approved repair scope?', options: ['One', 'Two'] } });
    return { text: 'A decision is needed before the next change.' };
  };
  await f.drain();
  assert.equal(turns, 1);
  assert.equal(f.state().continuation.state, 'blocked');
  assert.ok(f.bots.messages(f.bot.id).some(m => m.question));
});

test('new owner correction invalidates the old decision without resolving the assignment', async t => {
  const f = fixture(t);
  let turns = 0;
  f.bots.turn = async () => {
    turns++;
    f.bots.append(f.bot.id, { role: 'operator', text: 'Keep the repair read-only for now.' });
    return { text: 'The new constraint is retained.' };
  };
  await f.drain();
  assert.equal(turns, 1);
  assert.equal(f.state().continuation.state, 'superseded');
});

test('changed assignment is not mistaken for verified resumption or resolution', async t => {
  const f = fixture(t);
  let turns = 0;
  f.bots.turn = async () => {
    turns++;
    f.append({ e: 'assign', id: 'R-1', at: 4, pane: 'other-helper', delivery: 'D-new:queued' });
    return { text: 'The new delivery is queued.' };
  };
  await f.drain();
  assert.equal(turns, 1);
  assert.equal(f.state().continuation.state, 'reassigned');
});

test('host pause gate preserves obligation without automatically running another turn', async t => {
  const f = fixture(t, { gate: () => false });
  let turns = 0;
  f.bots.turn = async () => { turns++; return { text: 'Not done yet: Safe work remains.' }; };
  await f.drain();
  assert.equal(turns, 1);
  assert.equal(f.state().continuation.state, 'owed');
  assert.equal(f.state().continuation.attempts, 0);
});

test('uncertain model outcome preserves existing no-replay semantics', async t => {
  const f = fixture(t);
  let turns = 0;
  f.bots.turn = async () => { turns++; return { error: 'Synthetic interrupted provider' }; };
  await f.drain();
  assert.equal(turns, 1);
  assert.equal(f.state().state, 'unresolved');
  const restored = new Bots({ completionObservation: fixtureCompletionObservation, dir: f.dir, fill: () => null });
  restored.drain = () => { throw Error('no blind replay'); };
  restored.resumeInterrupted();
  assert.equal(restored.read(f.bot.id).helperEvents[f.accepted.eventId].state, 'unresolved');
});

test('owed disposition survives budget exhaustion until a later verified ledger result', async t => {
  const f = fixture(t);
  let turns = 0;
  f.bots.turn = async () => { turns++; return { text: 'No update.' }; };
  await f.drain();
  assert.equal(turns, 2);
  assert.equal(f.state().continuation.state, 'owed');
  f.append({ e: 'status', id: 'R-1', at: 5, status: 'done', evidence: '/tmp/synthetic-later-verification', open: [] });
  f.bots.queues.get(f.bot.id).push('[Synthetic external result observation]');
  await f.drain();
  assert.equal(turns, 3, 'ordinary later work is processed without resetting the review budget');
  assert.equal(f.state().continuation.state, 'resolved');
  assert.equal(f.state().continuation.attempts, 1);
});

test('missing host observation cannot authorize continuation from an old enrollment', async t => {
  const f = fixture(t);
  f.bots.continuationObservation = () => null;
  let turns = 0;
  f.bots.turn = async () => { turns++; return { text: 'Safe work remains.' }; };
  await f.drain();
  assert.equal(turns, 1);
  assert.equal(f.state().continuation.state, 'unknown');
  assert.equal(f.state().continuation.attempts, 0);
});

test('canonical manual wait without a question receipt retains uncertainty and never retries', async t => {
  const f = fixture(t);
  let turns = 0;
  f.bots.turn = async () => {
    turns++;
    f.append({ e: 'status', id: 'R-1', at: 3, status: 'waiting', note: 'Existing exact activation approval is required.', open: ['Owner approval remains pending.'] });
    return { text: 'The existing approval gate remains in effect.' };
  };
  await f.drain();
  assert.equal(turns, 1);
  assert.equal(f.state().continuation.state, 'unknown');
  assert.equal(f.state().continuation.attempts, 0);
  assert.ok(f.bots.messages(f.bot.id).some(message => message.text === 'The existing approval gate remains in effect.'));
});

test('late host authority schedules a delivered unfinished obligation once across restart and duplicate ticks', async t => {
  let allowed = false;
  const f = fixture(t, { gate: () => allowed });
  let turns = 0;
  f.bots.turn = async () => { turns++; return { text: 'Safe assigned work remains.' }; };
  await f.drain();
  assert.equal(f.state().state, 'delivered');
  assert.equal(f.state().continuation.attempts, 0);
  const reopened = new Bots({ completionObservation: fixtureCompletionObservation, dir: f.dir, fill: () => null,
    continuationObservation: (_id, event) => ({ identity: event.identity, activeTurn: null, automaticAllowed: allowed }) });
  for (const name of ['drain', 'preflight', 'terminalDigest', 'liveNow', 'withSideNotes', 'returnIfReset', 'freshStartIfFull']) reopened[name] = f.bots[name];
  assert.equal(typeof reopened.reconcileHelperContinuations, 'function', 'late continuation reconciliation is missing');
  assert.equal(reopened.reconcileHelperContinuations(f.bot.id).queued, 0);
  allowed = true;
  assert.equal(reopened.reconcileHelperContinuations(f.bot.id).queued, 1);
  assert.equal(reopened.reconcileHelperContinuations(f.bot.id).queued, 0);
  assert.equal(f.state().continuation.attempts, 1);
  assert.equal(reopened.queues.get(f.bot.id).length, 1);
  assert.equal(reopened.queues.get(f.bot.id).length, 1);
  const restored = new Bots({ completionObservation: fixtureCompletionObservation, dir: f.dir, fill: () => null,
    continuationObservation: (_id, event) => ({ identity: event.identity, activeTurn: null, automaticAllowed: allowed }) });
  for (const name of ['drain', 'preflight', 'terminalDigest', 'liveNow', 'withSideNotes', 'returnIfReset', 'freshStartIfFull']) restored[name] = f.bots[name];
  restored.reconcileHelperEvents(f.bot.id);
  assert.equal(restored.reconcileHelperContinuations(f.bot.id).queued, 0);
  assert.equal(restored.queues.get(f.bot.id).length, 1);
  restored.turn = async () => {
    turns++;
    f.append({ e: 'status', id: 'R-1', at: 4, status: 'done', open: [], evidence: '/tmp/synthetic-late-reviewed-result' });
    return { text: 'The assigned result was independently checked.' };
  };
  await Bots.prototype.drain.call(restored, f.bot.id);
  assert.equal(turns, 2);
  assert.equal(f.state().continuation.state, 'resolved');
  assert.equal(f.state().continuation.attempts, 1);
});

for (const change of ['question', 'assignment', 'owner', 'identity', 'unknown', 'waiting', 'cancelled', 'unresolved', 'executing', 'held', 'exhausted', 'blocked-provider']) {
  test(`late authority never resurrects ${change} work`, async t => {
    let allowed = false;
    const f = fixture(t, { gate: () => allowed });
    let turns = 0;
    f.bots.turn = async () => { turns++; return { text: 'Safe assigned work remains.' }; };
    await f.drain();
    if (change === 'question') f.bots.append(f.bot.id, { role: 'bot', text: '', question: { text: 'Which approved result?', options: ['One', 'Two'] } });
    if (change === 'assignment') f.append({ e: 'assign', id: 'R-1', at: 4, pane: 'other-helper', delivery: 'D-new:queued' });
    if (change === 'owner') f.bots.append(f.bot.id, { role: 'operator', text: 'Keep this task read-only.' });
    if (change === 'identity') f.bots.continuationObservation = (_id, event) => ({ identity: { ...event.identity, sessionId: 'different-session' }, activeTurn: null, automaticAllowed: true });
    if (change === 'unknown') f.bots.continuationObservation = () => null;
    if (change === 'waiting') f.append({ e: 'status', id: 'R-1', at: 4, status: 'waiting', note: 'Existing exact owner approval is required.', open: ['Owner approval.'] });
    if (['cancelled', 'unresolved', 'executing', 'held', 'exhausted', 'blocked-provider'].includes(change)) {
      const bot = f.bots.read(f.bot.id), event = bot.helperEvents[f.accepted.eventId];
      if (['cancelled', 'unresolved', 'executing'].includes(change)) event.state = change;
      if (change === 'held') f.bots.handOffs.hold(f.bot.id, { eventIds: [f.accepted.eventId], text: event.queueText, reason: 'Unknown result', at: 4 });
      if (change === 'exhausted') event.continuation.attempts = 1;
      if (change === 'blocked-provider') bot.blocked = { code: 'provider-context', ask: 'Explicit retry required' };
      f.bots.writeHelperState(bot);
    }
    allowed = true;
    assert.equal(typeof f.bots.reconcileHelperContinuations, 'function', 'late continuation reconciliation is missing');
    assert.equal(f.bots.reconcileHelperContinuations(f.bot.id).queued, 0);
    assert.equal((f.bots.queues.get(f.bot.id) || []).length, 0);
    assert.equal(turns, 1);
  });
}

test('stopping after delivery cancels an unspent unfinished continuation before later authority arrives', async t => {
  let allowed = false;
  const f = fixture(t, { gate: () => allowed });
  f.bots.turn = async () => ({ text: 'Safe assigned work remains.' });
  await f.drain();
  f.bots.stop(f.bot.id);
  assert.equal(f.state().state, 'delivered', 'Stop preserves the transport receipt');
  assert.equal(f.state().continuation.state, 'cancelled', 'Stop cancels the unspent continuation');
  allowed = true;
  assert.equal(f.bots.reconcileHelperContinuations(f.bot.id).queued, 0);
});

test('a correction after late queueing is rechecked before claim without spending a provider turn', async t => {
  let allowed = false;
  const f = fixture(t, { gate: () => allowed });
  let turns = 0;
  f.bots.turn = async () => { turns++; return { text: 'Safe assigned work remains.' }; };
  await f.drain();
  allowed = true;
  assert.equal(typeof f.bots.reconcileHelperContinuations, 'function', 'late continuation reconciliation is missing');
  assert.equal(f.bots.reconcileHelperContinuations(f.bot.id).queued, 1);
  f.bots.append(f.bot.id, { role: 'operator', text: 'Cancel this repair.' });
  await f.drain();
  assert.equal(turns, 1);
  assert.equal(f.state().continuation.state, 'superseded');
});

test('a durable-write success followed by failure cannot reset the late review budget or lose its outbox', async t => {
  let allowed = false;
  const f = fixture(t, { gate: () => allowed });
  f.bots.turn = async () => ({ text: 'Safe assigned work remains.' });
  await f.drain();
  allowed = true;
  const persist = f.bots.writeHelperState.bind(f.bots);
  f.bots.writeHelperState = bot => { persist(bot); throw Error('synthetic loss after persistence'); };
  assert.throws(() => f.bots.reconcileHelperContinuations(f.bot.id), /loss after persistence/);
  assert.equal(f.state().state, 'pending');
  assert.equal(f.state().continuation.attempts, 1);
  assert.equal((f.bots.queues.get(f.bot.id) || []).length, 0);
  const restored = new Bots({ completionObservation: fixtureCompletionObservation, dir: f.dir, fill: () => null,
    continuationObservation: (_id, event) => ({ identity: event.identity, activeTurn: null, automaticAllowed: true }) });
  restored.drain = () => {};
  restored.reconcileHelperEvents(f.bot.id);
  restored.reconcileHelperEvents(f.bot.id);
  assert.equal(restored.queues.get(f.bot.id).length, 1);
  assert.equal(restored.reconcileHelperContinuations(f.bot.id).queued, 0);
  assert.equal(f.state().continuation.attempts, 1);
});

test('stopping retains an already evidenced resolved helper receipt', async t => {
  const f = fixture(t);
  f.bots.turn = async () => {
    f.append({ e: 'status', id: 'R-1', at: 4, status: 'done', open: [], evidence: '/tmp/synthetic-verified-result' });
    return { text: 'The assigned result was independently checked.' };
  };
  await f.drain();
  assert.equal(f.state().continuation.state, 'resolved');
  const before = structuredClone(f.state());
  f.bots.stop(f.bot.id);
  assert.deepEqual(f.state(), before);
});

test('late results from a stopped enrollment stay cancelled after newer owner input and restart', t => {
  const f = fixture(t);
  f.bots.stop(f.bot.id);
  f.bots.append(f.bot.id, { role: 'operator', id: 'new-owner-request', text: 'Continue a separately assigned request.' });
  const restarted = new Bots({ dir: f.dir, fill: () => null, completionObservation: fixtureCompletionObservation });
  let wakes = 0;
  restarted.automaticOpen = () => true;
  restarted.wake = () => { wakes++; };
  restarted.drain = () => { throw Error('Stopped enrollment may not execute'); };
  const result = restarted.acceptHelperEvent(f.bot.id, { identity: { ...f.identity, turnId: 'late-turn' }, text: 'Historical helper result', enrollmentKey: 'enrollment', enrollment: { cursor: 3 } });
  const event = restarted.read(f.bot.id).helperEvents[result.eventId];
  assert.equal(event.executionCancelled, true);
  assert.equal(event.continuation.state, 'cancelled');
  assert.equal(wakes, 0);
  assert.equal(restarted.completionEventPermitted(f.bot.id, event), false);
});
