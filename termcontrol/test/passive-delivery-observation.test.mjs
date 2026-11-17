import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createAutomaticActionBarrier } from '../bridge/automation-pause.mjs';
import * as receipts from '../bridge/delivery-reconciliation.mjs';
import { createEventLog } from '../bridge/events-db.mjs';

test('passive observation can record evidence during pause but cannot inherit delivery admission', async () => {
  const automatic = createAutomaticActionBarrier({ env: { TC_PAUSE_AUTOMATIC_ACTIONS: '1' } });
  assert.equal(typeof automatic.observe, 'function', 'passive observation admission is missing');
  let effects = 0;
  const result = await automatic.observe(async () => {
    assert.equal(automatic.status().active.length, 1);
    assert.equal(automatic.run(() => ++effects).notSent, true);
    assert.equal(automatic.delivery({ source_id: 'fixture', pane_id: 'terminal-fixture' }, () => ++effects).notSent, true);
    return 'receipt-only';
  });
  assert.equal(result, 'receipt-only');
  assert.equal(effects, 0);
  assert.equal(automatic.status().active.length, 0);
  assert.deepEqual(automatic.status().retained, []);
});

test('drain waits for an admitted observation and refuses later observations', async () => {
  const automatic = createAutomaticActionBarrier({ env: { TC_PAUSE_AUTOMATIC_ACTIONS: '1' } });
  assert.equal(typeof automatic.observe, 'function', 'passive observation admission is missing');
  let release;
  const observation = automatic.observe(() => new Promise(resolve => { release = resolve; }));
  const early = await automatic.drain({ timeoutMs: 0 });
  assert.equal(early.settled, false);
  assert.equal(early.active.length, 1);
  let reads = 0;
  assert.equal(automatic.observe(() => ++reads).notSent, true);
  assert.equal(reads, 0);
  release();
  await observation;
  assert.equal((await automatic.drain({ timeoutMs: 0 })).settled, true);
});

test('observation strips an enclosing execution context instead of borrowing its delivery exception', async () => {
  const env = {}, automatic = createAutomaticActionBarrier({ env });
  let effects = 0;
  await automatic.run(async () => {
    env.TC_PAUSE_AUTOMATIC_ACTIONS = '1';
    await automatic.observe(async () => {
      assert.equal(automatic.delivery({ source_id: 'fixture', pane_id: 'terminal-fixture' }, () => ++effects).notSent, true);
    });
  });
  assert.equal(effects, 0);
});

test('failed diagnostic reads do not manufacture uncertain executions or poison shutdown', async () => {
  const automatic = createAutomaticActionBarrier({ env: { TC_PAUSE_AUTOMATIC_ACTIONS: '1' } });
  assert.equal(typeof automatic.observe, 'function', 'passive observation admission is missing');
  assert.throws(() => automatic.observe(() => { throw Error('read failed'); }), /read failed/);
  await assert.rejects(automatic.observe(async () => { throw Error('async read failed'); }), /async read failed/);
  assert.deepEqual(automatic.status().retained, []);
  assert.equal((await automatic.drain({ timeoutMs: 0 })).settled, true);
});

test('paused observer persists an exact late receipt across reopen without changing any request or queue', async t => {
  assert.equal(typeof receipts.createDeliveryObserver, 'function', 'the passive polling entry is missing');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-passive-receipt-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'session.jsonl'), database = path.join(dir, 'events.db');
  const pane = { id: 'terminal-exact', provider: 'codex', sessionId: 'session-exact', alive: true };
  const queued = { bot_id: 'aaaaaaaaaaaa', source_id: 'D-aabbccdd:queued', action_id: 'D-aabbccdd',
    terminal_id: pane.id, session_id: pane.sessionId, kind: 'delivery', state: 'queued', request_ids: ['R-1'] };
  const authority = { requests: [{ id: 'R-1', status: 'partial' }], queue: ['retained input'], questions: ['real-approval'] };
  const before = JSON.stringify(authority);
  fs.writeFileSync(file, JSON.stringify({ type: 'session_meta', payload: { id: pane.sessionId } }) + '\n'
    + JSON.stringify({ timestamp: new Date(2000).toISOString(), type: 'event_msg',
      payload: { type: 'user_message', message: 'PRIVATE [delivery D-aabbccdd]' } }) + '\n');
  let store = createEventLog({ file: database, now: () => 1000 });
  store.recordActionEvidence(queued);
  const automatic = createAutomaticActionBarrier({ env: { TC_PAUSE_AUTOMATIC_ACTIONS: '1' } });
  const reconcile = receipts.createDeliveryReconciler({ pending: f => store.pendingActionDeliveries(f),
    record: event => store.recordActionEvidence(event),
    recordForPane: () => ({ file, provider: pane.provider, sessionId: pane.sessionId }) });
  const tick = receipts.createDeliveryObserver({ automatic, currentPanes: async () => ({ daemon: true, panes: [pane] }),
    reconcile: panes => reconcile(panes, 3000) });
  await tick();
  await tick();
  store.close();
  store = createEventLog({ file: database, now: () => 3000 });
  t.after(() => store.close());
  const events = store.queryActionEvidence({ bot_id: queued.bot_id, request_id: 'R-1' });
  assert.deepEqual(events.map(row => row.state), ['received', 'queued']);
  assert.doesNotMatch(JSON.stringify(events), /PRIVATE|session.jsonl/);
  assert.equal(JSON.stringify(authority), before);
  assert.equal(automatic.paused, true);
  assert.deepEqual(automatic.status().retained, []);
});

test('overlapping ticks share no work and a drain arriving during discovery prevents reconciliation', async () => {
  assert.equal(typeof receipts.createDeliveryObserver, 'function', 'the passive polling entry is missing');
  const automatic = createAutomaticActionBarrier({ env: {} });
  let finish, reads = 0, writes = 0;
  const tick = receipts.createDeliveryObserver({ automatic,
    currentPanes: () => { reads++; return new Promise(resolve => { finish = resolve; }); },
    reconcile: () => ++writes });
  const first = tick();
  await tick();
  assert.equal(reads, 1);
  automatic.beginDrain();
  finish({ daemon: true, panes: [] });
  await first;
  assert.equal(writes, 0);
  assert.equal((await automatic.drain({ timeoutMs: 0 })).settled, true);
  await tick();
  assert.equal(reads, 1);
});

test('daemon unavailability never fabricates a receipt and failed discovery can be retried', async () => {
  assert.equal(typeof receipts.createDeliveryObserver, 'function', 'the passive polling entry is missing');
  const automatic = createAutomaticActionBarrier({ env: { TC_PAUSE_AUTOMATIC_ACTIONS: '1' } });
  let reads = 0, writes = 0;
  const tick = receipts.createDeliveryObserver({ automatic, currentPanes: async () => {
    if (++reads === 1) throw Error('unavailable');
    return { daemon: false, panes: [] };
  }, reconcile: () => ++writes });
  await assert.rejects(tick(), /unavailable/);
  await tick();
  assert.equal(reads, 2);
  assert.equal(writes, 0);
});

test('successful receipt observation retains an interrupted delivery byte for byte and pauses nothing', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-passive-retained-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'interrupted.pending.json');
  const pending = JSON.stringify({ version: 1, id: 'interrupted', kind: 'delivery', state: 'pending',
    label: 'preexisting delivery', reference: { source_id: 'original', pane_id: 'terminal-original' }, at: 1000 });
  fs.writeFileSync(file, pending);
  const automatic = createAutomaticActionBarrier({ env: {}, operationsDir: dir });
  const before = automatic.status();
  let recorded = 0;
  const tick = receipts.createDeliveryObserver({ automatic,
    currentPanes: async () => ({ daemon: true, panes: [] }), reconcile: () => ++recorded });
  await tick();
  assert.equal(recorded, 1);
  assert.equal(automatic.paused, false);
  assert.equal(automatic.status().reason, null);
  assert.equal(automatic.status().retained.length, 1);
  assert.deepEqual(automatic.status().retained, before.retained);
  assert.deepEqual(automatic.status().deliveries, before.deliveries);
  assert.equal(fs.readFileSync(file, 'utf8'), pending);
  assert.deepEqual(fs.readdirSync(dir), ['interrupted.pending.json']);
  assert.equal((await automatic.drain({ timeoutMs: 0 })).settled, false);
});

test('actual server cadence observes during pause and is cancelled by drain without running bot events', async () => {
  const automatic = createAutomaticActionBarrier({ env: { TC_PAUSE_AUTOMATIC_ACTIONS: '1' } });
  const source = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  const start = source.indexOf('const observeDeliveryReceipts =');
  assert.ok(start >= 0, 'server must wire the passive observer');
  // Only the receipt observer's own wiring: the server now wires a second observer right after it.
  const entry = source.slice(start, source.indexOf('const observeHelperCompletions =', start));
  let callback, cancelled = false, reads = 0, records = 0;
  const timer = { unref() {} };
  vm.runInNewContext(entry, { automatic, createDeliveryObserver: receipts.createDeliveryObserver,
    currentPanes: async () => { reads++; return { daemon: true, panes: [] }; },
    reconcileDeliveries: () => ++records,
    setInterval(fn, ms) { assert.equal(ms, 30_000); callback = fn; return timer; },
    clearInterval(value) { assert.equal(value, timer); cancelled = true; },
    console: { error() { assert.fail('Unexpected observation error'); } },
  });
  callback();
  await new Promise(setImmediate);
  assert.equal(reads, 1);
  assert.equal(records, 1);
  assert.equal((await automatic.drain({ timeoutMs: 0 })).settled, true);
  assert.equal(cancelled, true);
  callback();
  await new Promise(setImmediate);
  assert.equal(reads, 1);
});
