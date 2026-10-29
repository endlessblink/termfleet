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
  const bots = new Bots({ dir, fill: () => null, continuationObservation: (_id, event) => ({ identity: event.identity, activeTurn: null, automaticAllowed: gate() }) });
  const { bot } = bots.create({ name: 'Synthetic continuation', cwd: dir });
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
    if (turns === 1) return { text: 'in_progress. Tests pass; isolated repair remains.' };
    assert.match(text, /continuation/i);
    assert.equal(f.state().continuation.attempts, 1, 'budget is durable before execution');
    f.append({ e: 'status', id: 'R-1', at: 3, status: 'done', evidence: '/tmp/synthetic-test-output', open: [] });
    return { text: 'The isolated result was checked against the requested behavior.' };
  };
  await f.drain();
  assert.equal(turns, 2, 'a final reply alone cannot abandon safe remaining work');
  assert.equal(f.state().continuation.state, 'resolved');
  assert.equal(f.state().state, 'delivered');
  const reopened = new Bots({ dir: f.dir, fill: () => null });
  assert.equal(reopened.read(f.bot.id).helperEvents[f.accepted.eventId].continuation.state, 'resolved');
});

test('internal reminder no-change status stays quiet and anti-loop budget retains owed work', async t => {
  const f = fixture(t);
  let turns = 0;
  f.bots.turn = async () => ({ text: ++turns === 1 ? 'in_progress. The requested repair remains.' : 'No update.' });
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
  f.bots.turn = async () => { turns++; return { text: 'in_progress. Safe work remains.' }; };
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
  const restored = new Bots({ dir: f.dir, fill: () => null });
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
