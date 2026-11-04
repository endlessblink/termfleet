import test from 'node:test';
import assert from 'node:assert/strict';
import { privateCheckDecision, touched, PRIVATE_CHECK_TESTS, releaseSafetyRecipe } from '../scripts/lib/private-check-gate.mjs';

test('protected files need a marker for this commit; others do not', () => {
  assert.equal(privateCheckDecision({ changedFiles: ['docs/README.md'], headSha: 'abc', exists: () => false }).ok, true);
  const refused = privateCheckDecision({ changedFiles: ['termcontrol/bridge/bots.mjs', 'README.md'], headSha: 'abc', exists: () => false });
  assert.equal(refused.ok, false); assert.deepEqual(refused.files, ['termcontrol/bridge/bots.mjs']);
  assert.equal(privateCheckDecision({ changedFiles: ['termcontrol/bridge/bots.mjs'], headSha: 'abc', exists: () => true }).ok, false);
  assert.deepEqual(touched(['scripts/lib/provider-launch-policy.mjs', 'termcontrol/trial-control/switch.mjs', 'docs/x.md']).length, 2);
});
const head = 'a'.repeat(40);
const unit = { exitCode: 0, stdout: '# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n' };
const stdout = `ok   a sent message gets the (fake) answer on the new screen\nok   at desktop width the moved bot also opens the new screen\nok   switch off returns the old chat\nok   no page errors\nPrivate move check passed on ${head.slice(0, 10)}.\n`;
const receipt = () => ({ version: 1, kind: 'termfleet-private-check', head, at: new Date().toISOString(),
  scope: 'isolated-fake-provider', tests: PRIVATE_CHECK_TESTS, unit, safety:releaseSafetyRecipe(),
  moves: [{ botId: '92e6640f5c55', exitCode: 0, stdout }, { botId: '6986898abbcb', exitCode: 0, stdout }] });
test('protected release requires parsed same-revision complete private evidence', () => {
  const decide = value => privateCheckDecision({ changedFiles: ['termcontrol/bridge/bots.mjs'], headSha: head, read: () => JSON.stringify(value) });
  assert.equal(decide(receipt()).ok, true);
  for (const value of [{}, { ...receipt(), head: 'b'.repeat(40) }, { ...receipt(), scope: 'production' },
    { ...receipt(), unit: { passed: true, passCount: 0, failCount: 0 } },
    { ...receipt(), unit: { passed: true, passCount: 1, failCount: 1 } },
    { ...receipt(), unit: { ...unit, stdout: unit.stdout.replace('# fail 0', '# fail 1') } },
    { ...receipt(), safety: {...releaseSafetyRecipe(),recipeSha256:'b'.repeat(64)} },
    { ...receipt(), safety: {...releaseSafetyRecipe(),checkedRows:[]} },
    { ...receipt(), unit: { ...unit, stdout: unit.stdout.replace('# tests 1','# tests 2').replace('# skipped 0','# skipped 1') } },
    { ...receipt(), tests: [] },
    { ...receipt(), moves: [{ botId: '92e6640f5c55', passed: true }] },
    { ...receipt(), moves: [{ botId: '92e6640f5c55', passed: false }, { botId: '6986898abbcb', passed: true }] }]) assert.equal(decide(value).ok, false);
  assert.equal(privateCheckDecision({ changedFiles: ['termcontrol/bridge/bots.mjs'], headSha: head, read: () => '{bad json' }).ok, false);
});
