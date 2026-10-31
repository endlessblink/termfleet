import test from 'node:test';
import assert from 'node:assert/strict';
import { privateCheckDecision, touched } from '../scripts/lib/private-check-gate.mjs';

test('protected files need a marker for this commit; others do not', () => {
  assert.equal(privateCheckDecision({ changedFiles: ['termcontrol/app/index.html'], headSha: 'abc', exists: () => false }).ok, true);
  const refused = privateCheckDecision({ changedFiles: ['termcontrol/bridge/bots.mjs', 'README.md'], headSha: 'abc', exists: () => false });
  assert.equal(refused.ok, false); assert.deepEqual(refused.files, ['termcontrol/bridge/bots.mjs']);
  assert.equal(privateCheckDecision({ changedFiles: ['termcontrol/bridge/bots.mjs'], headSha: 'abc', exists: () => true }).ok, true);
  assert.deepEqual(touched(['scripts/lib/provider-launch-policy.mjs', 'termcontrol/trial-control/switch.mjs', 'docs/x.md']).length, 2);
});
