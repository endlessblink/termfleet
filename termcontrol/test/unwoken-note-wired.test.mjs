import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileHelperEvents } from '../bridge/helper-result-report.mjs';
import { HELD_BY_DESIGN, unwokenNoteDue } from '../bridge/unwoken-note.mjs';

// S2.67 — exercise the extracted publication path, not its original source location.
const event = (failed, extra = {}) => ({ state: 'observed', identity: { kind: 'completion', turnId: '01-a' },
  wakeVerdict: { failed, since: 0 }, ...extra });

test('the note is gated by the unwoken-note rule, not by any failing verdict', () => {
  const notes = [], eligible = event('no-observation');
  const events = {
    eligible,
    recent: event('no-observation', { wakeVerdict: { failed: 'no-observation', since: 119999 } }),
    closeability: event('no-observation', { identity: { kind: 'closeability' } }),
    shown: event('no-observation', { wakeVerdict: { failed: 'no-observation', since: 0, shownAt: 1 } }),
    old: event('no-observation', { enrollmentKey: 'same-helper' }),
    newer: event('no-observation', { state: 'delivered', enrollmentKey: 'same-helper', identity: { kind: 'completion', turnId: '01-b' } }),
    ...Object.fromEntries([...HELD_BY_DESIGN].map(failed => [failed, event(failed)])),
  };
  const context = {
    read: () => ({ helperEvents: events }), strictTaskChat: () => [], now: () => 120000,
    handOffs: { all: () => [] }, writeHelperState: () => true,
    completionWakeVerdict: (_id, row) => row.wakeVerdict.failed,
    append: (_id, row) => notes.push(row),
  };
  reconcileHelperEvents(context, 'private-parent');
  assert.equal(notes.length, 1, 'only the due, unresolved completion is announced');
  assert.equal(eligible.wakeVerdict.shownAt, 120000);
  for (const [name, row] of Object.entries(events)) {
    if (name !== 'eligible' && name !== 'shown') assert.equal(row.wakeVerdict.shownAt, undefined, name);
  }
});

test('the rule only answers for completion results', () => {
  assert.equal(unwokenNoteDue(event('no-observation'), 120000), true);
  for (const kind of ['closeability', 'status', undefined]) {
    assert.equal(unwokenNoteDue(event('no-observation', { identity: { kind } }), 120000), false, String(kind));
  }
});
