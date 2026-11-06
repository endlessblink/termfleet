// S2.25: the rule for who is owed a report is one pure function over the durable chat rows. This replay compares it with the
// expressions it replaced, over every combination of pane state, follow and recorded rows, including a restart (no memory).
import test from 'node:test';
import assert from 'node:assert/strict';
import { reportOwed, reportRowSince, finishRowSince } from '../bridge/owed-reports.mjs';

const oldRowSince = (rows, paneId, h) => rows.some((m) => m.pane === paneId && m.system && Number(m.at) > Number(h.at));
const oldOwed = (rows, paneId, h, state, before) => state === 'idle' && h.followed && Number(h.at) > 0 && !oldRowSince(rows, paneId, h) && before !== 'working';
const oldWakeOwed = (rows, paneId, h, state, before) => state === 'idle' && h.followed && before !== 'working' && rows.some((m) => m.pane === paneId && ['finished', 'blocked'].includes(m.system) && Number(m.at) > Number(h.at));

const PANE = 'terminal-a';
const ROWSETS = {
  none: [],
  oldFinish: [{ pane: PANE, system: 'finished', at: 50 }],
  newFinish: [{ pane: PANE, system: 'finished', at: 150 }],
  newBlocked: [{ pane: PANE, system: 'blocked', at: 150 }],
  newOtherSystem: [{ pane: PANE, system: 'denied', at: 150 }],
  otherPane: [{ pane: 'terminal-b', system: 'finished', at: 150 }],
  chatOnly: [{ pane: PANE, role: 'agent', at: 150 }],
  stringTimes: [{ pane: PANE, system: 'finished', at: '150' }],
};

test('the pure rule gives the same answers as the inline expressions over every combination', () => {
  let cases = 0;
  for (const state of ['idle', 'working', 'waiting'])
    for (const before of ['idle', 'working', 'waiting'])
      for (const followed of [true, false])
        for (const at of [0, 100])
          for (const [name, rows] of Object.entries(ROWSETS)) {
            const h = { paneId: PANE, followed, at };
            const got = reportOwed({ rows, paneId: PANE, follow: h, state, beforeState: before });
            const label = `${name} state=${state} before=${before} followed=${followed} at=${at}`;
            assert.equal(got.rowSince, oldRowSince(rows, PANE, h), `rowSince ${label}`);
            assert.equal(got.rowOwed, oldOwed(rows, PANE, h, state, before), `rowOwed ${label}`);
            assert.equal(got.wakeOwed, oldWakeOwed(rows, PANE, h, state, before), `wakeOwed ${label}`);
            cases++;
          }
  assert.equal(cases, 3 * 3 * 2 * 2 * Object.keys(ROWSETS).length);
});

test('restart: a followed idle agent with no row since the follow is owed a row, and one with a finish row is owed its wake', () => {
  const follow = { followed: true, at: 100 };
  assert.deepEqual(reportOwed({ rows: [], paneId: PANE, follow, state: 'idle', beforeState: 'idle' }), { rowSince: false, rowOwed: true, wakeOwed: false });
  const withRow = reportOwed({ rows: ROWSETS.newFinish, paneId: PANE, follow, state: 'idle', beforeState: 'idle' });
  assert.deepEqual(withRow, { rowSince: true, rowOwed: false, wakeOwed: true });
  assert.equal(reportOwed({ rows: ROWSETS.newFinish, paneId: PANE, follow: { followed: true, at: 200 }, state: 'idle', beforeState: 'idle' }).wakeOwed, false, 'a row older than the follow owes nothing');
});

test('helpers read only the rows given and tolerate a missing list', () => {
  assert.equal(reportRowSince(undefined, PANE, 0), false);
  assert.equal(finishRowSince(null, PANE, 0), false);
});
