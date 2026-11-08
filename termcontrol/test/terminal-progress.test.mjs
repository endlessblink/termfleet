import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTerminalProgress } from '../bridge/terminal-progress.mjs';

const T = 10_000_000;
const side = (extra = {}) => ({ turn: 'working', now: 'Reading the project', updatedAt: T - 5_000, turnEventAt: T - 5_000, todos: [], ...extra });

test('S2.64: a dead terminal never gets a progress record', () => {
  assert.equal(buildTerminalProgress(side(), { now: T, alive: false }), null);
});
test('S2.64: unknown steps say so instead of inventing a percent', () => {
  const p = buildTerminalProgress(side(), { now: T, startedAt: T - 120_000 });
  assert.equal(p.steps, null);
  assert.equal(p.state, 'working');
  assert.equal(p.nowLine, 'Reading the project');
});
test('S2.64: steps done of known come from the agent\'s own task list, and the current step is the now-line', () => {
  const p = buildTerminalProgress(side({ todos: [{ status: 'completed', content: 'a' }, { status: 'in_progress', content: 'b', activeForm: 'Doing b' }, { status: 'pending', content: 'c' }] }), { now: T });
  assert.deepEqual(p.steps, { done: 1, total: 3 });
  assert.equal(p.nowLine, 'Doing b');
});
test('S2.64: silence turns working into quiet, a question for Noam outranks it, idle is idle', () => {
  assert.equal(buildTerminalProgress(side({ turnEventAt: T - 400_000, updatedAt: T - 400_000 }), { now: T }).state, 'quiet');
  assert.equal(buildTerminalProgress(side(), { now: T, waitingOnNoam: 'New RiseUp key' }).state, 'waiting-on-noam');
  assert.equal(buildTerminalProgress(side({ turn: 'idle' }), { now: T }).state, 'idle');
});
test('S2.64: overdue only with enough past runs and twice the usual time', () => {
  const durations = [300_000, 360_000, 420_000];
  assert.equal(buildTerminalProgress(side(), { now: T, startedAt: T - 800_000, durations }).overdue, true);
  assert.equal(buildTerminalProgress(side(), { now: T, startedAt: T - 400_000, durations }).overdue, false);
  assert.equal(buildTerminalProgress(side(), { now: T, startedAt: T - 9_000_000, durations: [] }).overdue, false);
});
test('R-25215/6: a stuck terminal reads as quiet with its stall time, an unconfirmed one as unknown', () => {
  const quiet = buildTerminalProgress(side(), { now: T, paneState: 'stuck', stalledMs: 900_000 });
  assert.equal(quiet.state, 'quiet');
  assert.equal(quiet.silentMs, 900_000);
  assert.equal(buildTerminalProgress(side(), { now: T, paneState: 'unknown' }).state, 'unknown');
});
