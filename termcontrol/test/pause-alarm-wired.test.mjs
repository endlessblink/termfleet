import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('S2.70: the bridge watches the automation pause outside the paused gate and sends a push', () => {
  const src = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.match(src, /import \{ pauseAlarmStep, pauseAlarmStart \} from '\.\/pause-alarm\.mjs'/);
  // E-27: a pause already on at the bridge's start is its baseline, not news.
  assert.match(src, /let pauseAlarmState = pauseAlarmStart\(automatic\.status\(\), bridgeStartedAt\)/);
  assert.match(src, /pauseAlarmStep\(automatic\.status\(\)/);
  assert.match(src, /push\.notify\(alarm\.notify\)/);
});
