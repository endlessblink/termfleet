import test from 'node:test';
import assert from 'node:assert/strict';
import { fixProofDecision, codeTouched, isTestFile } from '../scripts/lib/fix-proof.mjs';

test('docs and tests alone need no proof; code changes do', () => {
  assert.equal(fixProofDecision({ changedFiles: ['openspec/x.md', 'termcontrol/test/a.test.mjs'], headSha: 'h', exists: () => false }).ok, true);
  const r = fixProofDecision({ changedFiles: ['termcontrol/bridge/bots.mjs'], headSha: 'h', exists: () => false });
  assert.equal(r.ok, false); assert.deepEqual(r.files, ['termcontrol/bridge/bots.mjs']);
});
test('a recorded marker for this exact commit passes', () => {
  assert.equal(fixProofDecision({ changedFiles: ['termcontrol/bridge/bots.mjs'], headSha: 'h', exists: (f) => f.endsWith('h.fix.json') }).ok, true);
});
test('what counts as code and as a test', () => {
  assert.deepEqual(codeTouched(['termcontrol/bridge/a.mjs', 'termcontrol/test/a.test.mjs', 'scripts/x.mjs', 'README.md']), ['termcontrol/bridge/a.mjs', 'scripts/x.mjs']);
  assert.equal(isTestFile('termcontrol/test/x.test.mjs'), true); assert.equal(isTestFile('termcontrol/bridge/x.mjs'), false);
});
