import test from 'node:test';
import assert from 'node:assert/strict';
import { pauseAlarmStep } from '../bridge/pause-alarm.mjs';

const MIN = 60_000;
test('S2.70: a pause is announced only after 10 minutes, once, then again after 6 hours', () => {
  const paused = { paused: true, reason: 'unsettled automatic operations' };
  let r = pauseAlarmStep(paused, 0, {});
  assert.equal(r.notify, null);
  r = pauseAlarmStep(paused, 9 * MIN, r.state); assert.equal(r.notify, null);
  r = pauseAlarmStep(paused, 11 * MIN, r.state); assert.match(r.notify.body, /interrupted background job/);
  r = pauseAlarmStep(paused, 30 * MIN, r.state); assert.equal(r.notify, null, 'not repeated');
  r = pauseAlarmStep(paused, (11 + 360) * MIN, r.state); assert.ok(r.notify, 'again after 6 hours');
});
test('S2.70: resuming clears the state so the next pause starts fresh', () => {
  const r = pauseAlarmStep({ paused: false }, 5 * MIN, { since: 0, notifiedAt: 1 });
  assert.deepEqual(r, { state: {}, notify: null });
});
