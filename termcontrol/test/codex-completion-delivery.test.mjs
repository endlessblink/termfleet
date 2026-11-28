import { fixtureCompletionObservation } from './fixtures/completion-admission.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bots } from '../bridge/bots.mjs';
import { checkBotEvents } from '../bridge/bot-events.mjs';
import { completionLifecycle } from '../bridge/adapters/codex.mjs';
import { helperEventIds } from '../bridge/helper-completions.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-codex-completion-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bots = new Bots({ completionObservation: fixtureCompletionObservation, dir, fill: () => null });
  const { bot } = bots.create({ name: 'Completion fixture', cwd: dir });
  bots.append(bot.id,{id:'fixture-owner',role:'operator',text:'Review the isolated helper result.'});
  bots.drain = () => {};
  fs.writeFileSync(path.join(bots.folder(bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'helper', at: 1, task: 'fixture work' }]));
  const pane = { id: 'helper', provider: 'codex', sessionId: 'session-fixture', turn: 'working' };
  const lifecycle = { source: 'fixture-source', cursor: 0, activeTurn: null, completions: [] };
  const files = [];
  const tick = (seen = new Map()) => checkBotEvents({ bots, seen, panes: [pane], readAsk: async () => null, readScreen: async () => '', closeCheck: () => files, readCompletion: () => structuredClone(lifecycle) });
  return { bots, bot, pane, lifecycle, tick, dir, files };
}

const event = (type, turn_id, last_agent_message, timestamp = '2026-10-28T12:00:00Z') => JSON.stringify({ type: 'event_msg', timestamp, payload: { type, turn_id, last_agent_message } }) + '\n';
const identityFor = (bot, kind = 'completion') => ({ botId: bot.id, paneId: 'helper', incarnation: '1', provider: 'codex', sessionId: 'session-fixture', turnId: 'turn-1', kind });
const admit = (f, text = 'exact result') => f.bots.acceptHelperEvent(f.bot.id, { identity: identityFor(f.bot), text, enrollmentKey: 'helper', enrollment: { cursor: 2 } });
const sourcedInput = f => ({ identity: identityFor(f.bot), text: 'result and current screen',
  enrollmentKey: JSON.stringify(['helper', '1', 'codex', 'session-fixture']),
  enrollment: { source: 'fixture-source', cursor: 2, lastResult: {
    turnId: 'turn-1', cursor: 2, result: 'exact findings', source: 'fixture:2',
    startedAt: '2026-11-04T18:00:00Z', completedAt: '2026-11-04T18:01:00Z', blocked: true,
  } } });

test('same completion cannot acknowledge conflicting immutable source evidence', t => {
  for (const field of ['result', 'source', 'cursor']) {
    const f = fixture(t), input = sourcedInput(f);
    f.bots.acceptHelperEvent(f.bot.id, input, { observationOnly: true });
    const file = path.join(f.bots.folder(f.bot.id), 'bot.json'), before = fs.readFileSync(file);
    const conflicting = structuredClone(input);
    conflicting.enrollment.lastResult[field] = field === 'cursor' ? 3 : 'different';
    assert.throws(() => f.bots.acceptHelperEvent(f.bot.id, conflicting), /receipt|evidence|conflict/i, field);
    assert.deepEqual(fs.readFileSync(file), before);
    assert.equal(f.bots.queues.get(f.bot.id)?.length || 0, 0);
  }
});

test('completion receipt ignores changed screen and closeability but preserves original evidence', t => {
  const f = fixture(t), input = sourcedInput(f);
  const first = f.bots.acceptHelperEvent(f.bot.id, input, { observationOnly: true });
  assert.ok(first.receipt, 'acceptance must return the exact saved source receipt');
  const retry = structuredClone(input);
  retry.text = 'a different current screen'; retry.enrollment.lastResult.blocked = false;
  const duplicate = f.bots.acceptHelperEvent(f.bot.id, retry, { observationOnly: true });
  assert.deepEqual(duplicate.receipt, first.receipt);
  assert.equal(f.bots.read(f.bot.id).helperEvents[first.eventId].text, input.text);
});

test('changed owner cannot acknowledge an earlier completion receipt', t => {
  const f = fixture(t), input = sourcedInput(f);
  f.bots.acceptHelperEvent(f.bot.id, input, { observationOnly: true });
  f.bots.append(f.bot.id, { id: 'new-owner', role: 'operator', text: 'Different work now.' });
  const file = path.join(f.bots.folder(f.bot.id), 'bot.json'), before = fs.readFileSync(file);
  assert.throws(() => f.bots.acceptHelperEvent(f.bot.id, input), /owner|authority|receipt/i);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('finishing an older follow preserves a newer follow added before cleanup', async t => {
  const f = fixture(t), file = path.join(f.bots.folder(f.bot.id), 'helpers.json');
  const older = { paneId: 'helper', at: 1, task: 'older work', followed: true };
  const newer = { paneId: 'helper', at: 3, task: 'newer work', followed: true };
  fs.writeFileSync(file, JSON.stringify([older]));
  await f.tick();
  Object.assign(f.lifecycle, { cursor: 2, completions: [{ turnId: 'turn-1', cursor: 2, result: 'result', source: 'fixture:2' }] });
  const end = f.bots.endFollow.bind(f.bots);
  f.bots.endFollow = (...args) => { fs.writeFileSync(file, JSON.stringify([older, newer])); return end(...args); };
  await f.tick();
  const rows = JSON.parse(fs.readFileSync(file));
  assert.ok(rows[0].ended);
  assert.deepEqual(rows[1], newer, 'old completion must not retire newer work');
});

test('legacy event without source receipt cannot acquire acknowledgment from current enrollment', t => {
  const f = fixture(t), input = sourcedInput(f);
  const accepted = admit(f), file = path.join(f.bots.folder(f.bot.id), 'bot.json');
  const before = fs.readFileSync(file);
  assert.throws(() => f.bots.acceptHelperEvent(f.bot.id, input), /receipt|evidence/i);
  assert.deepEqual(fs.readFileSync(file), before);
  assert.equal(f.bots.read(f.bot.id).helperEvents[accepted.eventId].sourceReceipt, undefined);
});

test('false successful write cannot enqueue a missing completion receipt', t => {
  const f = fixture(t);
  f.bots.writeHelperState = () => true;
  assert.throws(() => f.bots.acceptHelperEvent(f.bot.id, sourcedInput(f)), /receipt|readback/i);
  assert.equal(f.bots.queues.get(f.bot.id)?.length || 0, 0);
});

test('ownerless observation preserves historical evidence without acknowledging cleanup or dispatch', t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.bots.folder(f.bot.id), 'chat.jsonl'), '');
  const result = f.bots.acceptHelperEvent(f.bot.id, sourcedInput(f), { observationOnly: true });
  assert.equal(result.ok, false);
  assert.equal(result.receipt, null);
  const saved = f.bots.read(f.bot.id).helperEvents[result.eventId];
  assert.equal(saved.state, 'observed');
  assert.ok(saved.sourceReceipt, 'historical evidence remains durable');
  assert.ok(f.bots.messages(f.bot.id).some(row => row.helperEventId === result.eventId));
  assert.equal(f.bots.queues.get(f.bot.id)?.length || 0, 0);
});

test('duplicate receipt readback must match before queue admission', t => {
  const f = fixture(t), input = sourcedInput(f);
  const accepted = f.bots.acceptHelperEvent(f.bot.id, input, { observationOnly: true });
  const file = path.join(f.bots.folder(f.bot.id), 'helper-events.json'); // S2.24: helper events have their own store
  const write = f.bots.writeHelperState.bind(f.bots);
  f.bots.writeHelperState = (...args) => {
    const ok = write(...args), saved = JSON.parse(fs.readFileSync(file));
    saved.data.helperEvents[accepted.eventId].sourceReceipt.resultDigest = 'conflicting readback';
    fs.writeFileSync(file, JSON.stringify(saved));
    return ok;
  };
  assert.throws(() => f.bots.acceptHelperEvent(f.bot.id, input), /receipt|readback/i);
  assert.equal(f.bots.queues.get(f.bot.id)?.length || 0, 0);
});

test('ambiguous exact follow history is preserved rather than broadly retired', async t => {
  const f = fixture(t), file = path.join(f.bots.folder(f.bot.id), 'helpers.json');
  const followed = { paneId: 'helper', at: 1, task: 'same', followed: true };
  fs.writeFileSync(file, JSON.stringify([followed]));
  await f.tick();
  Object.assign(f.lifecycle, { cursor: 2, completions: [{ turnId: 'turn-1', cursor: 2, result: 'result', source: 'fixture:2' }] });
  const end = f.bots.endFollow.bind(f.bots);
  f.bots.endFollow = (...args) => { fs.writeFileSync(file, JSON.stringify([followed, followed])); return end(...args); };
  await f.tick();
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), [followed, followed]);
});
function fakeBrain(f, run = async () => ({ text: 'I have read the result.' })) {
  f.bots.preflight = () => ({ ok: true });
  f.bots.terminalDigest = () => '';
  f.bots.withSideNotes = (_id, text) => text;
  f.bots.returnIfReset = () => {};
  f.bots.freshStartIfFull = () => {};
  f.bots.turn = run;
}

test('completion has one typed reporting obligation and no ordinary wake', (t) => {
  const f = fixture(t);
  f.bots.automaticOpen = () => true;
  let wakes = 0;
  const wake = f.bots.wake.bind(f.bots);
  f.bots.wake = (...args) => { wakes++; return wake(...args); };
  const accepted = admit(f);
  const state = f.bots.read(f.bot.id), saved = state.helperEvents[accepted.eventId];
  assert.equal(wakes, 0, 'completion must use its durable typed obligation exclusively');
  assert.deepEqual(f.bots.queues.get(f.bot.id), [saved.queueText]);
  assert.match(saved.queueText, /Check what it really did against Noam's own words/);
  assert.match(saved.queueText, /findings themselves/);
  assert.equal(admit(f).eventId, accepted.eventId);
  assert.deepEqual(f.bots.queues.get(f.bot.id), [saved.queueText]);
  const restored = new Bots({ completionObservation: fixtureCompletionObservation, dir: f.dir, fill: () => null });
  restored.drain = () => {};
  restored.resumeInterrupted();
  assert.deepEqual(restored.queues.get(f.bot.id), [saved.queueText], 'restart preserves the same reporting obligation once');
});

test('open automation cannot bypass refused completion admission through an ordinary wake', (t) => {
  const f = fixture(t);
  f.bots.automaticOpen = () => true;
  f.bots.completionObservation = () => null;
  let launches = 0;
  f.bots.drain = () => { launches++; };
  const accepted = admit(f);
  assert.equal(f.bots.read(f.bot.id).helperEvents[accepted.eventId].state, 'observed');
  assert.equal(f.bots.queues.get(f.bot.id)?.length || 0, 0);
  assert.equal(launches, 0, 'unknown completion authority must not launch provider work');
});

test('refused durable acceptance cannot acknowledge or enqueue a completion', (t) => {
  const f = fixture(t);
  f.bots.write = () => false;
  assert.throws(() => admit(f), /persist|durab/i);
  assert.equal(f.bots.read(f.bot.id).helperEvents, undefined);
  assert.equal(f.bots.queues.get(f.bot.id)?.length || 0, 0);
});

test('refused durable queue transition leaves observed completion unscheduled', (t) => {
  const f = fixture(t);
  const accepted = f.bots.acceptHelperEvent(f.bot.id, {
    identity: identityFor(f.bot), text: 'exact result', enrollmentKey: 'helper', enrollment: { cursor: 2 },
  }, { observationOnly: true });
  f.bots.write = () => false;
  assert.equal(f.bots.reconcileHelperEvents(f.bot.id), false, 'queue persistence refusal must be explicit');
  assert.equal(f.bots.read(f.bot.id).helperEvents[accepted.eventId].state, 'observed');
  assert.equal(f.bots.queues.get(f.bot.id)?.length || 0, 0);
});

test('refused duplicate receipt persistence cannot acknowledge the source', (t) => {
  const f = fixture(t);
  const accepted = admit(f);
  const before = fs.readFileSync(path.join(f.bots.folder(f.bot.id), 'bot.json'));
  f.bots.write = () => false;
  assert.throws(() => admit(f), /persist|durab/i);
  assert.deepEqual(fs.readFileSync(path.join(f.bots.folder(f.bot.id), 'bot.json')), before);
  assert.deepEqual(f.bots.queues.get(f.bot.id), [f.bots.read(f.bot.id).helperEvents[accepted.eventId].queueText]);
});

test('refused completion save retains the source cursor and exact follow for retry', async (t) => {
  const f = fixture(t);
  const helpers = path.join(f.bots.folder(f.bot.id), 'helpers.json');
  fs.writeFileSync(helpers, JSON.stringify([{ paneId: 'helper', at: 1, task: 'fixture work', followed: true }]));
  await f.tick();
  const before = fs.readFileSync(path.join(f.bots.folder(f.bot.id), 'bot.json'));
  const followed = fs.readFileSync(helpers);
  Object.assign(f.lifecycle, { cursor: 2, completions: [{ turnId: 'turn-1', cursor: 2, result: 'result', source: 'fixture:2' }] });
  f.bots.write = () => false;
  await assert.rejects(f.tick(), /persist|durab/i);
  assert.deepEqual(fs.readFileSync(path.join(f.bots.folder(f.bot.id), 'bot.json')), before);
  assert.deepEqual(fs.readFileSync(helpers), followed);
  assert.equal(f.bots.queues.get(f.bot.id)?.length || 0, 0);
});

test('actual lifecycle parser enrolls at a byte cursor and preserves exact completed result', (t) => {
  const f = fixture(t), file = path.join(f.dir, 'lifecycle.jsonl');
  fs.writeFileSync(file, event('task_started', 'old') + event('task_complete', 'old', 'prior result') + event('task_started', 'current'));
  const baseline = completionLifecycle(f.pane, null, file);
  assert.equal(baseline.activeTurn, 'current');
  fs.appendFileSync(file, event('task_complete', 'current', 'same output') + event('task_started', 'newer'));
  const observed = completionLifecycle(f.pane, baseline, file);
  assert.equal(observed.completions.length, 1);
  assert.equal(observed.completions[0].turnId, 'current');
  assert.equal(observed.completions[0].result, 'same output');
  assert.equal(observed.activeTurn, 'newer');
  assert.deepEqual(completionLifecycle(f.pane, observed, file).completions, []);
  fs.truncateSync(file, 0);
  assert.match(completionLifecycle(f.pane, observed, file).unresolved, /truncated/);
});

test('missing lifecycle turn IDs and partial records are explicit unresolved sources', (t) => {
  const f = fixture(t), file = path.join(f.dir, 'lifecycle.jsonl');
  fs.writeFileSync(file, event('task_complete', undefined, 'result'));
  assert.match(completionLifecycle(f.pane, null, file).unresolved, /identity is missing/);
  fs.writeFileSync(file, '{"type":');
  assert.match(completionLifecycle(f.pane, null, file).unresolved, /partial record/);
});

test('durable queue is recovered once and identity stays through successful publication', async (t) => {
  const f = fixture(t), accepted = admit(f);
  assert.equal(f.bots.queues.get(f.bot.id).length, 1, 'shutdown does not duplicate an already durable event');
  const restored = new Bots({ completionObservation: fixtureCompletionObservation, dir: f.dir, fill: () => null });
  restored.drain = () => {};
  restored.resumeInterrupted();
  assert.equal(restored.queues.get(f.bot.id).length, 1);
  f.bots = restored;
  let wakes = 0;
  fakeBrain(f, async () => {
    wakes++;
    const state = restored.read(f.bot.id);
    assert.deepEqual(state.inflight.eventIds, [accepted.eventId]);
    assert.equal(state.helperEvents[accepted.eventId].state, 'executing');
    return { text: 'I have read the result.' };
  });
  await Bots.prototype.drain.call(restored, f.bot.id);
  assert.equal(wakes, 1);
  assert.equal(restored.read(f.bot.id).helperEvents[accepted.eventId].state, 'delivered');
  assert.equal(restored.read(f.bot.id).inflight, undefined);
  assert.ok(restored.messages(f.bot.id).some((m) => m.role === 'bot'));
});

test('unknown or copied marker substrings cannot settle a trusted receipt', (t) => {
  const f = fixture(t), accepted = admit(f), state = f.bots.read(f.bot.id);
  assert.deepEqual(helperEventIds(state, [`[helper event ${accepted.eventId}]`]), []);
  assert.deepEqual(helperEventIds(state, [`Owner copied: ${state.helperEvents[accepted.eventId].queueText}`]), []);
  assert.deepEqual(helperEventIds(state, ['[helper event unknown]']), []);
});

test('restart and killed model outcomes retain the full batch as unresolved without replay', async (t) => {
  const f = fixture(t), accepted = admit(f);
  f.bots.queues.get(f.bot.id).push('distinct owner instruction');
  fakeBrain(f, async () => ({ killed: true }));
  let calls = 0;
  const turn = f.bots.turn;
  f.bots.turn = (...args) => { calls++; return turn(...args); };
  await Bots.prototype.drain.call(f.bots, f.bot.id);
  assert.equal(calls, 1);
  let state = f.bots.read(f.bot.id);
  assert.equal(state.helperEvents[accepted.eventId].state, 'unresolved');
  assert.match(f.bots.handOffs.held(f.bot.id)[0].text, /distinct owner instruction/);
  assert.deepEqual(f.bots.handOffs.held(f.bot.id)[0].eventIds, [accepted.eventId]);
  assert.equal(f.bots.retry(f.bot.id).ok, true);
  state = f.bots.read(f.bot.id);
  assert.equal(state.helperEvents[accepted.eventId].state, 'pending');
  assert.equal(f.bots.queues.get(f.bot.id).length, 1, 'the explicit retry waits in the one list');
  const retryText = f.bots.queues.get(f.bot.id)[0]; f.bots.queues.close(f.bot.id, () => true, 'moved');
  // Simulate process loss after atomic queued -> inflight claim, before outcome.
  state.inflight = { text: retryText, eventIds: [accepted.eventId], at: 1 };
  state.helperEvents[accepted.eventId].state = 'executing';
  delete state.queued;
  f.bots.write(state);
  const restored = new Bots({ completionObservation: fixtureCompletionObservation, dir: f.dir, fill: () => null });
  restored.drain = () => { throw new Error('must not automatically replay ambiguous work'); };
  restored.resumeInterrupted();
  assert.equal(restored.read(f.bot.id).helperEvents[accepted.eventId].state, 'unresolved');
  assert.match(restored.handOffs.held(f.bot.id)[0].text, /distinct owner instruction/);
});

test('unchanged Codex result is one durable obligation across working flickers and restart', async (t) => {
  const f = fixture(t);
  await f.tick(); // explicit enrollment cursor
  Object.assign(f.lifecycle, { cursor: 2, completions: [{ turnId: 'turn-1', cursor: 2, result: 'same output', source: 'fixture-source:2' }] });
  f.pane.turn = 'idle';
  await Promise.all([f.tick(), f.tick()]);
  f.pane.turn = 'working'; await f.tick(); await f.tick();
  f.pane.turn = 'idle'; await f.tick();
  const reopened = new Bots({ completionObservation: fixtureCompletionObservation, dir: f.dir, fill: () => null });
  assert.equal(Object.keys(reopened.read(f.bot.id).helperEvents || {}).length, 1);
  assert.equal(reopened.queues.get(f.bot.id).length, 1);
  f.lifecycle.cursor = 4;
  f.lifecycle.completions.push({ turnId: 'turn-2', cursor: 4, result: 'same output', source: 'fixture-source:4' });
  await f.tick();
  assert.equal(Object.keys(f.bots.read(f.bot.id).helperEvents).length, 2, 'identical text in a distinct turn is distinct work');
});

test('admission is atomic, idempotent, and a failed persistence stays retryable', (t) => {
  const { bots, bot } = fixture(t);
  const identity = { botId: bot.id, paneId: 'helper', incarnation: '1', provider: 'codex', sessionId: 'session-fixture', turnId: 'turn-1', kind: 'completion' };
  const original = bots.write.bind(bots);
  bots.write = () => { throw new Error('fault before atomic rename'); };
  assert.throws(() => bots.acceptHelperEvent(bot.id, { identity, text: 'result', enrollmentKey: 'helper', enrollment: { cursor: 2 } }), /fault/);
  assert.equal(bots.read(bot.id).helperEvents, undefined);
  bots.write = original;
  const first = bots.acceptHelperEvent(bot.id, { identity, text: 'result', enrollmentKey: 'helper', enrollment: { cursor: 2 } });
  const second = bots.acceptHelperEvent(bot.id, { identity, text: 'result', enrollmentKey: 'helper', enrollment: { cursor: 2 } });
  assert.equal(first.eventId, second.eventId);
  assert.equal(bots.queues.get(bot.id).length, 1);
});

test('registration ignores prior completed history and newer active work prevents close advice', async (t) => {
  const f = fixture(t);
  Object.assign(f.lifecycle, { cursor: 2, completions: [{ turnId: 'old', cursor: 2, result: 'old', source: 'fixture-source:2' }] });
  await f.tick();
  assert.equal(Object.keys(f.bots.read(f.bot.id).helperEvents || {}).length, 0);
  Object.assign(f.lifecycle, { cursor: 5, activeTurn: 'newer', completions: [{ turnId: 'current', cursor: 4, result: 'exact result', source: 'fixture-source:4' }] });
  await f.tick();
  const [receipt] = Object.values(f.bots.read(f.bot.id).helperEvents);
  assert.doesNotMatch(receipt.text, /termfleet-team close/);
  assert.match(receipt.text, /exact result/);
});

test('a new helper that finishes before the first poll is not mistaken for historical registration', async (t) => {
  const f = fixture(t), file = path.join(f.dir, 'fast.jsonl');
  fs.writeFileSync(file, event('task_started', 'fast') + event('task_complete', 'fast', 'fast result'));
  fs.writeFileSync(path.join(f.bots.folder(f.bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'helper', at: 1, completionEnrollment: { kind: 'new-session', registeredAt: Date.parse('2026-10-28T11:59:59Z') } }]));
  f.pane.turn = 'idle';
  await checkBotEvents({ bots: f.bots, seen: new Map(), panes: [f.pane], readAsk: async () => null, readCompletion: (pane, enrolled) => completionLifecycle(pane, enrolled, file), closeCheck: () => [] });
  assert.equal(Object.keys(f.bots.read(f.bot.id).helperEvents).length, 1);
});

test('unsaved then closeable is one independent event after restarts; approval prevents close advice', async (t) => {
  const f = fixture(t);
  await f.tick();
  f.pane.turn = 'idle';
  f.files.push('unsaved.txt');
  Object.assign(f.lifecycle, { cursor: 2, completions: [{ turnId: 'turn-1', cursor: 2, result: 'same', source: 'fixture:2' }] });
  await f.tick();
  assert.equal(Object.keys(f.bots.read(f.bot.id).helperEvents).length, 1);
  f.files.pop();
  f.pane.attention = { kind: 'permission' };
  await f.tick();
  assert.equal(Object.keys(f.bots.read(f.bot.id).helperEvents).length, 1, 'pending approval cannot authorize closure');
  delete f.pane.attention;
  await f.tick(); await f.tick();
  const restored = new Bots({ completionObservation: fixtureCompletionObservation, dir: f.dir, fill: () => null });
  restored.drain = () => {};
  await checkBotEvents({ bots: restored, seen: new Map(), panes: [f.pane], readAsk: async () => null, readCompletion: () => f.lifecycle, closeCheck: () => [] });
  assert.deepEqual(Object.values(restored.read(f.bot.id).helperEvents).map((e) => e.identity.kind).sort(), ['closeability', 'completion']);
});

test('fault after durable acceptance and before follow retirement retries retirement without a second event', async (t) => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.bots.folder(f.bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'helper', at: 1, followed: true }]));
  await f.tick();
  Object.assign(f.lifecycle, { cursor: 2, completions: [{ turnId: 'turn-1', cursor: 2, result: 'follow result', source: 'fixture:2' }] });
  const end = f.bots.endFollow.bind(f.bots);
  f.bots.endFollow = () => { throw new Error('retirement fault'); };
  await assert.rejects(f.tick(), /retirement fault/);
  assert.equal(Object.keys(f.bots.read(f.bot.id).helperEvents).length, 1);
  f.bots.endFollow = end;
  await f.tick();
  assert.equal(Object.keys(f.bots.read(f.bot.id).helperEvents).length, 1);
  assert.ok(f.bots.helpers(f.bot.id)[0].ended);
});

test('publication failure never settles the event and explicit Retry remains visible', async (t) => {
  const f = fixture(t), accepted = admit(f);
  fakeBrain(f);
  const append = f.bots.append.bind(f.bots);
  f.bots.append = (id, msg) => { if (msg.role === 'bot') throw new Error('publication fault'); return append(id, msg); };
  await Bots.prototype.drain.call(f.bots, f.bot.id);
  const state = f.bots.read(f.bot.id);
  assert.equal(state.helperEvents[accepted.eventId].state, 'unresolved');
  assert.ok(f.bots.handOffs.held(f.bot.id)[0].text.includes('exact result'));
  assert.ok(f.bots.summary(f.bot.id).blocked, 'existing UI exposes the explicit Retry button');
});

test('large lifecycle payloads are bounded before JSON parsing and previews stay small', (t) => {
  const f = fixture(t), file = path.join(f.dir, 'large.jsonl');
  fs.writeFileSync(file, event('task_started', 'current') + event('task_complete', 'current', 'x'.repeat(900_000)));
  const observed = completionLifecycle(f.pane, null, file);
  assert.equal(observed.completions[0].result.length, 2048);
  fs.writeFileSync(file, event('task_started', 'current') + event('task_complete', 'current', 'x'.repeat(1024 * 1024)));
  assert.match(completionLifecycle(f.pane, null, file).unresolved, /safe read bound/);
});

test('post-rename acceptance fault is reconciled on the next poll without restart', async (t) => {
  const f = fixture(t);
  await f.tick();
  Object.assign(f.lifecycle, { cursor: 2, completions: [{ turnId: 'turn-1', cursor: 2, result: 'result', source: 'fixture:2' }] });
  const write = f.bots.writeHelperState.bind(f.bots);
  let fail = true;
  f.bots.writeHelperState = (bot) => {
    const saved = write(bot);
    if (fail && Object.keys(bot.helperEvents || {}).length) { fail = false; throw new Error('fsync outcome fault after rename'); }
    return saved;
  };
  await assert.rejects(f.tick(), /fsync outcome fault/);
  assert.equal(f.bots.queues.get(f.bot.id).length, 0);
  await f.tick();
  assert.equal(f.bots.queues.get(f.bot.id).length, 1);
  assert.equal(Object.keys(f.bots.read(f.bot.id).helperEvents).length, 1);
});

test('preprocessing fault retains event identity and full mixed batch for usable explicit retry', async (t) => {
  const f = fixture(t), accepted = admit(f);
  fakeBrain(f);
  f.bots.queues.get(f.bot.id).push('owner words retained');
  f.bots.terminalDigest = () => { throw new Error('preprocessing fault'); };
  await Bots.prototype.drain.call(f.bots, f.bot.id);
  const state = f.bots.read(f.bot.id);
  assert.equal(state.helperEvents[accepted.eventId].state, 'unresolved');
  assert.match(f.bots.handOffs.held(f.bot.id)[0].text, /owner words retained/);
  const restored = new Bots({ completionObservation: fixtureCompletionObservation, dir: f.dir, fill: () => null });
  restored.drain = () => { throw new Error('must not replay unresolved preprocessing batch'); };
  restored.resumeInterrupted();
  assert.equal(restored.queues.get(f.bot.id)?.length || 0, 0);
  assert.equal(f.bots.retry(f.bot.id).ok, true);
});

test('provider snapshot cannot automatically replay an unresolved helper batch', async (t) => {
  const f = fixture(t), accepted = admit(f), state = f.bots.read(f.bot.id);
  const text = f.bots.queues.get(f.bot.id)[0] + '\nowner payload'; f.bots.queues.close(f.bot.id, () => true, 'moved');
  state.providerSwitch = { previous: { inflight: { text, eventIds: [accepted.eventId] } } };
  delete state.queued;
  state.helperEvents[accepted.eventId].state = 'executing';
  f.bots.write(state);
  f.bots.queues.set(f.bot.id, []);
  f.bots.verifyProviderChange = async () => null;
  await f.bots.finishIdleProviderChange(f.bot.id);
  const held = f.bots.read(f.bot.id);
  assert.equal(held.providerSwitch.previous.inflight, undefined);
  assert.match(f.bots.handOffs.held(f.bot.id)[0].text, /owner payload/);
  assert.equal(f.bots.queues.get(f.bot.id).length, 0);
});

test('queue claim and publication acknowledgment faults never lose a durable obligation', async (t) => {
  for (const phase of ['claim', 'publishing', 'acknowledgment']) {
    const f = fixture(t), accepted = admit(f);
    fakeBrain(f);
    const write = f.bots.write.bind(f.bots);
    let failed = false;
    f.bots.write = (state) => {
      const e = state.helperEvents?.[accepted.eventId];
      const target = phase === 'claim' ? state.inflight && !state.inflight.phase
        : phase === 'publishing' ? state.inflight?.phase === 'publishing' : e?.state === 'delivered';
      if (!failed && target) { failed = true; throw new Error(`fault ${phase}`); }
      return write(state);
    };
    await Bots.prototype.drain.call(f.bots, f.bot.id);
    assert.equal(failed, true, phase);
    const state = f.bots.read(f.bot.id);
    assert.equal(state.helperEvents[accepted.eventId].state, 'unresolved', phase);
    assert.equal(f.bots.handOffs.held(f.bot.id).length, 1, phase);
  }
});

test('a pending provider transfer cannot dispatch initial completion or merge more work', async (t) => {
  const f = fixture(t), first = admit(f);
  fakeBrain(f);
  const state = f.bots.read(f.bot.id);
  state.providerSwitch = { previous: {} };
  f.bots.write(state);
  let second;
  f.bots.verifyProviderChange = async () => {
    second = f.bots.acceptHelperEvent(f.bot.id, { identity: { ...identityFor(f.bot), turnId: 'turn-2' }, text: 'new exact payload during transfer', enrollmentKey: 'helper', enrollment: { cursor: 4 } });
    f.bots.queues.get(f.bot.id).push('owner message during transfer');
    const verified = f.bots.read(f.bot.id);
    delete verified.providerSwitch;
    f.bots.write(verified);
    return null;
  };
  f.bots.callerIssuer = () => ({ token: 'fixture', revoke() {} });
  f.bots.run = async () => ({ error: 'simulated uncertain provider result' });
  f.bots.turn = (id, text) => Bots.prototype.turn.call(f.bots, id, text);
  await Bots.prototype.drain.call(f.bots, f.bot.id);
  assert.equal(second, undefined, 'provider verification cannot run from an unadmitted completion');
  const retained = f.bots.read(f.bot.id);
  assert.equal(retained.helperEvents[first.eventId].state, 'pending');
  assert.equal(f.bots.queues.get(f.bot.id).length, 1);
  assert.equal(retained.inflight, undefined);
});

test('large initial enrollment checkpoints bounded scans without replaying remaining history', async (t) => {
  const f = fixture(t), file = path.join(f.dir, 'history.jsonl');
  const noise = JSON.stringify({ type: 'response_item', payload: { text: 'x'.repeat(64 * 1024) } }) + '\n';
  fs.writeFileSync(file, noise.repeat(145) + event('task_started', 'historical') + event('task_complete', 'historical', 'old result'));
  const tick = () => checkBotEvents({ bots: f.bots, seen: new Map(), panes: [f.pane], readAsk: async () => null, closeCheck: () => [], readCompletion: (pane, enrolled) => completionLifecycle(pane, enrolled, file) });
  await tick();
  const enrollment = Object.values(f.bots.read(f.bot.id).helperEnrollments)[0];
  assert.equal(enrollment.initializing, true);
  assert.ok(enrollment.cursor < fs.statSync(file).size);
  fs.appendFileSync(file, event('task_started', 'new') + event('task_complete', 'new', 'new result'));
  await tick();
  assert.equal(Object.keys(f.bots.read(f.bot.id).helperEvents || {}).length, 0);
  await tick();
  assert.deepEqual(Object.values(f.bots.read(f.bot.id).helperEvents).map((e) => e.identity.turnId), ['new']);
});

test('completion backlog is delivered in bounded batches without advancing past undelivered turns', (t) => {
  const f = fixture(t), file = path.join(f.dir, 'backlog.jsonl');
  fs.writeFileSync(file, Array.from({ length: 11 }, (_, n) => event('task_started', `turn-${n}`) + event('task_complete', `turn-${n}`, 'same')).join(''));
  let cursor = null;
  const turns = [];
  do {
    const observed = completionLifecycle(f.pane, cursor, file);
    assert.ok(observed.completions.length <= 4);
    turns.push(...observed.completions.map((e) => e.turnId));
    cursor = observed;
  } while (cursor.more);
  assert.equal(turns.length, 11);
  assert.equal(new Set(turns).size, 11);
});

test('an initially absent source retries successfully when the lifecycle record becomes available', async (t) => {
  const f = fixture(t), file = path.join(f.dir, 'eventually-visible.jsonl');
  fs.writeFileSync(path.join(f.bots.folder(f.bot.id), 'helpers.json'), JSON.stringify([{ paneId: 'helper', at: 1, completionEnrollment: { kind: 'new-session', registeredAt: Date.parse('2026-10-28T11:59:59Z') } }]));
  const tick = () => checkBotEvents({ bots: f.bots, seen: new Map(), panes: [f.pane], readAsk: async () => null, closeCheck: () => [], readCompletion: (pane, enrolled) => completionLifecycle(pane, enrolled, file) });
  await tick();
  assert.equal(f.bots.summary(f.bot.id).helperDelivery.sources.length, 1);
  fs.writeFileSync(file, event('task_started', 'visible') + event('task_complete', 'visible', 'eventually visible result'));
  await tick();
  assert.equal(Object.keys(f.bots.read(f.bot.id).helperEvents).length, 1);
  assert.equal(f.bots.summary(f.bot.id).helperDelivery.sources.length, 0);
});

const compactedRecord = (bytes=1_567_762, message='') => {
  const row={type:'compacted',payload:{message}};
  row.payload.message+='x'.repeat(bytes-Buffer.byteLength(JSON.stringify(row)));
  return JSON.stringify(row)+'\n';
};
test('bounded large compaction records preserve the actual matched lifecycle and byte cursor',t=>{
 const f=fixture(t),file=path.join(f.dir,'compacted.jsonl');
 fs.writeFileSync(file,event('task_started','current')+compactedRecord(1_567_762,event('task_complete','fake','not authority'))+compactedRecord(2_894_957)+event('task_complete','current','exact result'));
 const observed=completionLifecycle(f.pane,null,file);
 assert.equal(observed.unresolved,undefined);assert.deepEqual(observed.completions.map(row=>row.turnId),['current']);
 assert.equal(observed.completions[0].result,'exact result');assert.equal(observed.cursor,fs.statSync(file).size);
 assert.deepEqual(completionLifecycle(f.pane,observed,file).completions,[]);
});

for(const mode of ['malformed','unknown','oversized-lifecycle','over-four-mib','partial-tail'])test(`large compaction exception keeps ${mode} unresolved`,t=>{
 const f=fixture(t),file=path.join(f.dir,'refused.jsonl');let line=compactedRecord();
 if(mode==='malformed')line=line.slice(0,-3)+'!}\n';
 if(mode==='unknown')line=line.replace('"compacted"','"unknown_type"');
 if(mode==='oversized-lifecycle')line=event('task_complete','current','x'.repeat(1_100_000));
 if(mode==='over-four-mib')line=compactedRecord(4*1024*1024+1);
 if(mode==='partial-tail')line=line.slice(0,-1);
 fs.writeFileSync(file,event('task_started','current')+line+ (mode==='partial-tail'?'':event('task_complete','current','must not publish')));
 const result=completionLifecycle(f.pane,null,file);assert.ok(result.unresolved);assert.equal(result.completions,undefined);
 assert.match(result.unresolved,mode==='malformed'?/unreadable/:mode==='partial-tail'?/partial record/:/safe read bound/);
});
test('partial large compaction can settle later without losing its active turn or admitting fake events',t=>{
 const f=fixture(t),file=path.join(f.dir,'partial-large.jsonl');fs.writeFileSync(file,event('task_started','current'));
 const enrolled=completionLifecycle(f.pane,null,file),line=compactedRecord(1_567_762,event('task_complete','fake','fake'));
 fs.appendFileSync(file,line.slice(0,-1));assert.match(completionLifecycle(f.pane,enrolled,file).unresolved,/partial record/);
 fs.appendFileSync(file,'\n'+event('task_complete','current','real'));
 const completed=completionLifecycle(f.pane,enrolled,file);assert.deepEqual(completed.completions.map(row=>row.turnId),['current']);
});
test('large compaction poll budget resumes exact cursor and preserves source replacement guards',t=>{
 const f=fixture(t),file=path.join(f.dir,'budget.jsonl');fs.writeFileSync(file,event('task_started','current')+compactedRecord(2_894_957).repeat(3)+event('task_complete','current','after budget'));
 const first=completionLifecycle(f.pane,null,file);assert.equal(first.unresolved,undefined);assert.equal(first.more,true);assert.deepEqual(first.completions,[]);assert.equal(first.activeTurn,'current');
 const next=completionLifecycle(f.pane,first,file);assert.equal(next.unresolved,undefined);assert.deepEqual(next.completions.map(row=>row.turnId),['current']);assert.equal(next.more,false);
 assert.deepEqual(completionLifecycle(f.pane,next,file).completions,[]);
 fs.renameSync(file,file+'.old');fs.writeFileSync(file,event('task_complete','current','replacement'));
 assert.match(completionLifecycle(f.pane,next,file).unresolved,/replaced or truncated/);
});
test('large compaction never supplies a missing matching start or missing turn identity',t=>{
 const f=fixture(t),file=path.join(f.dir,'identity.jsonl');
 for(const type of ['unmatched','missing']){fs.writeFileSync(file,compactedRecord()+event('task_complete',type==='unmatched'?'orphan':undefined,'result'));
 assert.match(completionLifecycle(f.pane,null,file).unresolved,type==='unmatched'?/matching active turn/:/identity is missing/);}
});
