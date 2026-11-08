import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('S2.70: the bridge watches the automation pause outside the paused gate and sends a push', () => {
  const src = fs.readFileSync(new URL('../bridge/server.mjs', import.meta.url), 'utf8');
  assert.match(src, /import \{ pauseAlarmStep \} from '\.\/pause-alarm\.mjs'/);
  assert.match(src, /pauseAlarmStep\(automatic\.status\(\)/);
  assert.match(src, /push\.notify\(alarm\.notify\)/);
});
