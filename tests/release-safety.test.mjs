import test from 'node:test';
import assert from 'node:assert/strict';
import { privateCheckDecision, PRIVATE_CHECK_TESTS, RELEASE_SAFETY_ROWS, releaseSafetyRecipe } from '../scripts/lib/private-check-gate.mjs';

test('release admission refuses evidence without the executable safety and sunset rows', () => {
  const head='a'.repeat(40);
  const out=`ok   a sent message gets the (fake) answer on the new screen\nok   at desktop width the moved bot also opens the new screen\nok   switch off returns the old chat\nok   no page errors\nPrivate move check passed on ${head.slice(0,10)}.\n`;
  const receipt={version:1,kind:'termfleet-private-check',head,at:new Date().toISOString(),scope:'isolated-fake-provider',tests:PRIVATE_CHECK_TESTS,
    unit:{exitCode:0,stdout:'# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n'},
    moves:['92e6640f5c55','6986898abbcb'].map(botId=>({botId,exitCode:0,stdout:out}))};
  assert.equal(privateCheckDecision({changedFiles:['termcontrol/bridge/bots.mjs'],headSha:head,read:()=>JSON.stringify(receipt)}).ok,false);
});

test('every release safety row has all seven safety decisions and executable checks in the canonical recipe', () => {
  assert.ok(releaseSafetyRecipe());
  for (const field of ['scope','fault','authority','rollback','detector','sunset','tests']) {
    const rows=structuredClone(RELEASE_SAFETY_ROWS);delete rows[0][field];
    assert.equal(releaseSafetyRecipe(rows),null,field);
  }
  assert.equal(releaseSafetyRecipe([...RELEASE_SAFETY_ROWS,RELEASE_SAFETY_ROWS[0]]),null);
  assert.equal(releaseSafetyRecipe(RELEASE_SAFETY_ROWS,[]),null);
  const changed=structuredClone(RELEASE_SAFETY_ROWS);changed[0].fault+=' Changed behavior.';
  assert.notEqual(releaseSafetyRecipe(changed).recipeSha256,releaseSafetyRecipe().recipeSha256);
});

test('direct release admission protects the changed delivery, watcher, literal UI and archival surfaces', () => {
  for (const file of ['termcontrol/app/index.html','termcontrol/bridge/automatic-bot-delivery.mjs',
    'scripts/health-watcher.mjs','scripts/link-check.mjs','scripts/proof-sweep.mjs','scripts/lib/proven-items.mjs']) {
    assert.equal(privateCheckDecision({changedFiles:[file],headSha:'b'.repeat(40),read:()=>'{"passed":true}'}).ok,false,file);
  }
});
