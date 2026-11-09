import test from 'node:test';
import assert from 'node:assert/strict';
import { reportOwed, finishRowSince } from '../bridge/owed-reports.mjs';

// S2.25: a denied event (a helper's action was refused) is durable and wakes its owner exactly like a finish.
test('a denied row owes the owner a wake, and a quiet pane with no row still owes a row', () => {
  const rows = [{ pane: 'p1', system: 'denied', at: 200 }];
  assert.equal(finishRowSince(rows, 'p1', 100), true);
  const owed = reportOwed({ rows, paneId: 'p1', follow: { followed: true, at: 100 }, state: 'idle', beforeState: 'idle' });
  assert.equal(owed.wakeOwed, true);
  assert.equal(owed.rowOwed, false);
  assert.equal(reportOwed({ rows: [], paneId: 'p1', follow: { followed: true, at: 100 }, state: 'idle', beforeState: 'idle' }).rowOwed, true);
});
