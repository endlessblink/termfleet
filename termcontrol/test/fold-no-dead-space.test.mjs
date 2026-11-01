// Noam 2026-11-01 (R-21597): "uneeded dead space" under "Worked · 2 steps".
import test from 'node:test';
import assert from 'node:assert/strict';
import { housekeepingCss } from '../app/housekeeping.mjs';
test('fold summaries override the global 44px touch height and size to their text', () => {
  assert.match(housekeepingCss, /main \.housekeeping>summary\{[^}]*min-height:0/);
  assert.match(housekeepingCss, /main \.housekeeping>summary\{[^}]*padding:6px 0/);
});
