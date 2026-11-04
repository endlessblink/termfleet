// Noam 2026-11-02 (step 0 follow-up): the watcher lives OUTSIDE the bridge, so a bridge failure cannot silence it, and the two watch each other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { judge } from '../../scripts/lib/health-watch.mjs';
const M = 60_000; const NOW = 10_000_000;
const ok = { bridgeActive: true, bridgeHeartbeatAt: NOW - 30_000, pendingOps: [] };
test('a healthy system raises nothing', () => assert.deepEqual(judge({ now: NOW, ...ok }), []));
test('a dead bridge, a silent bridge heartbeat and a stuck unsettled operation each raise their own notice', () => {
  assert.deepEqual(judge({ now: NOW, ...ok, bridgeActive: false }).map((p) => p.key), ['bridge-down']);
  assert.deepEqual(judge({ now: NOW, ...ok, bridgeHeartbeatAt: NOW - 4 * M }).map((p) => p.key), ['bridge-silent']);
  const stuck = judge({ now: NOW, ...ok, pendingOps: [{ id: 'abc', at: NOW - 5 * M }] });
  assert.deepEqual(stuck.map((p) => p.key), ['stuck-operation']);
  assert.match(stuck[0].body, /abc|unsettled/i);
});
test('a fresh pending operation is normal and raises nothing', () => assert.deepEqual(judge({ now: NOW, ...ok, pendingOps: [{ id: 'x', at: NOW - 20_000 }] }), []));
// Noam 2026-11-02 "never false positives": the first run of the watcher raised "bridge silent" before the bridge had written its first heartbeat.
import { settle } from '../../scripts/lib/health-watch.mjs';
test('a problem is announced only when two runs in a row see it, and once', () => {
  const p = [{ key: 'bridge-silent', title: 't', body: 'b' }];
  let r = settle({ pending: [], announced: [] }, p);
  assert.deepEqual(r.notify, []); assert.deepEqual(r.state.pending, ['bridge-silent']);
  r = settle(r.state, p); assert.deepEqual(r.notify.map((n) => n.key), ['bridge-silent']);
  r = settle(r.state, p); assert.deepEqual(r.notify, [], 'once');
  r = settle(r.state, []); assert.deepEqual(r.state, { pending: [], announced: [] });
});
// S2.30: browser build-up is an alarm, measured on the real system (normal today: 1 browser service, 18 processes).
test('more than one bot-browser service, or a browser group that has grown past 150 processes, raises one notice', () => {
  const ok = { now: NOW, bridgeActive: true, bridgeHeartbeatAt: NOW - 1000, pendingOps: [] };
  assert.deepEqual(judge({ ...ok, browserUnits: 1, browserProcs: 18 }), []);
  assert.deepEqual(judge({ ...ok, browserUnits: 3, browserProcs: 60 }).map((p) => p.key), ['browser-buildup']);
  assert.deepEqual(judge({ ...ok, browserUnits: 1, browserProcs: 400 }).map((p) => p.key), ['browser-buildup']);
});
// S2.32: a hand edit of the generated plan file is an alarm from the outside watcher.
test('a plan file edited by hand raises one notice naming the line', () => {
  const ok = { now: NOW, bridgeActive: true, bridgeHeartbeatAt: NOW - 1000, pendingOps: [] };
  assert.deepEqual(judge({ ...ok, planDrift: { drift: false } }), []);
  const p = judge({ ...ok, planDrift: { drift: true, firstDifference: 'line 7: database says "a", file says "b"' } });
  assert.deepEqual(p.map((x) => x.key), ['plan-drift']); assert.match(p[0].body, /line 7/);
});
// S2.32 shadow: the ledger and its database copy must agree.
test('the ledger and the task database copy disagreeing by more than 100 events raises one notice', () => {
  const ok = { now: NOW, bridgeActive: true, bridgeHeartbeatAt: NOW - 1000, pendingOps: [] };
  assert.deepEqual(judge({ ...ok, ledgerShadow: { ledger: 55700, db: 55690 } }), []);
  assert.deepEqual(judge({ ...ok, ledgerShadow: { ledger: 55700, db: 50000 } }).map((p) => p.key), ['ledger-shadow-drift']);
});

test('S2.35: a stuck delivery does not claim to hold everything; it alarms later and says what is true', async () => {
  const { judge } = await import('../../scripts/lib/health-watch.mjs');
  const M = 60_000, T = 1_000_000_000_000;
  const base = { now: T, bridgeActive: true, bridgeHeartbeatAt: T };
  assert.equal(judge({ ...base, pendingOps: [{ id: 'd1', at: T - 10 * M, kind: 'delivery' }] }).length, 0, 'ten minutes: still quiet');
  const late = judge({ ...base, pendingOps: [{ id: 'd1', at: T - 40 * M, kind: 'delivery' }] });
  assert.deepEqual(late.map((p) => p.key), ['stuck-delivery']);
  assert.match(late[0].body, /everything else keeps running/);
  assert.deepEqual(judge({ ...base, pendingOps: [{ id: 'x', at: T - 9 * M }] }).map((p) => p.key), ['stuck-operation'], 'any other stuck operation still holds everything');
});
