import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('S2.70: the bridge watches the automation pause outside the paused gate and sends a push', () => {
  const src = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  // The timer lives whole in pause-alarm.mjs (his work track, 28 Nov: no new logic in oversized files); the server only starts it.
  assert.match(src, /import \{ startPauseAlarm \} from '\.\/pause-alarm\.mjs'/);
  assert.match(src, /startPauseAlarm\(\{ automatic, push \}\)/);
  const mod = fs.readFileSync(new URL('../bridge/pause-alarm.mjs', import.meta.url), 'utf8');
  // E-27: a pause already on at the bridge's start is its baseline, not news.
  assert.match(mod, /let state = pauseAlarmStart\(automatic\.status\(\), Date\.now\(\)\)/);
  assert.match(mod, /pauseAlarmStep\(automatic\.status\(\)/);
  assert.match(mod, /push\.notify\(alarm\.notify\)/);
});

test('S2.18: the invariant sweep is a plain timer started by the server, with its own start as the baseline', () => {
  const src = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.match(src, /startInvariantSweep\(\{ bots, currentPanes, automatic \}\)/);
  const mod = fs.readFileSync(new URL('../bridge/invariants.mjs', import.meta.url), 'utf8');
  assert.match(mod, /const state = \{\}, startedAt = Date\.now\(\);/);
  assert.match(mod, /invariantSweep\(\{ bots, panes: \(await currentPanes\(\)\)\.panes, automatic, now: Date\.now\(\), startedAt, state/);
});
