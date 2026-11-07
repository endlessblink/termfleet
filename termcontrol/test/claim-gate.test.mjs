// S2.36 (Noam R-23081: "do we need a gate that will force you to actually validate what you say?"): a result may be claimed only when THIS turn produced its proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decideClaims } from '../../scripts/termfleet-claim-gate.mjs';
const turn = (...results) => ({ toolText: results.join('\n') });

test('"shipped / live" without a ship result and a service check in this turn is blocked (today: "ship worked" after a failed check)', () => {
  const r = decideClaims({ text: 'The fix is now live.', ...turn('# pass 229 # fail 1\nPrivate check FAILED; nothing recorded.\nSTOPPED at "private-check".') });
  assert.equal(r.ok, false); assert.match(r.message, /live/i);
  assert.equal(decideClaims({ text: 'The fix is now live.', ...turn('Live: /home/x/.cache/termfleet/releases/unify-abc\nShipped.\nactive') }).ok, true);
});
test('"tests pass / N of M" needs the test output in this turn', () => {
  assert.equal(decideClaims({ text: 'All 12 tests pass.', ...turn('ok 3 files changed') }).ok, false);
  assert.equal(decideClaims({ text: 'All 12 tests pass.', ...turn('# tests 12\n# pass 12\n# fail 0') }).ok, true);
});
test('"fixed / done / works" needs a proof read from his real chat; "tested, not yet seen" is allowed', () => {
  assert.equal(decideClaims({ text: 'The stuck message is fixed.', ...turn('# pass 12') }).ok, false);
  assert.equal(decideClaims({ text: 'The stuck message is fixed.', ...turn('SEEN on the real chat. Proof: /x/seen-1.json') }).ok, true);
  assert.equal(decideClaims({ text: 'The fix is tested but not yet seen on your chat.', ...turn('# pass 12') }).ok, true);
});
test('"matches / identical" needs the comparison output', () => {
  assert.equal(decideClaims({ text: 'The database matches the ledger exactly.', ...turn('imported 100 events') }).ok, false);
  assert.equal(decideClaims({ text: 'The database matches the ledger exactly.', ...turn('SAME true') }).ok, true);
});
test('sentences that say something is NOT done, still open or unverified are never blocked', () => {
  assert.equal(decideClaims({ text: 'Not done: nothing is live yet and the fix is not verified. It still has to ship.', ...turn('') }).ok, true);
});
test('the gate can be switched off only by name, and an empty message passes', () => {
  assert.equal(decideClaims({ text: '', ...turn('') }).ok, true);
});
test('a dated or earlier statement is sourced, not a fresh claim, so it is not blocked', () => {
  assert.equal(decideClaims({ text: 'The bridge went live at 19:35 earlier tonight.', toolText: '' }).ok, true);
});
test('"are working on it" is activity, not a claimed result, and must not be blocked (false positive seen 3 Nov)', () => {
  assert.equal(decideClaims({ text: 'Two helpers are working on the lasting fix.', toolText: '' }).ok, true);
  assert.equal(decideClaims({ text: 'The board is working now.', toolText: '' }).ok, false);
});
test('a fix described as covered by a test needs the test output of this turn, not a proof from his real chat', () => {
  assert.equal(decideClaims({ text: 'I fixed it with a test.', toolText: '# pass 8\n# fail 0' }).ok, true);
  assert.equal(decideClaims({ text: 'I fixed it with a test.', toolText: 'nothing ran' }).ok, false);
  assert.equal(decideClaims({ text: 'The stuck message is fixed.', toolText: '# pass 8' }).ok, false, 'a plain fixed claim still needs the real chat');
});

test('"nothing was deleted" is checked even though it contains "nothing", and needs an archive read-back from this turn', () => {
  const said = 'Nothing was deleted from the plan.';
  assert.equal(decideClaims({ text: said, ...turn('# pass 12') }).ok, false);
  assert.equal(decideClaims({ text: said, ...turn('archive file read back: 412 lines, sha256 9f2c') }).ok, true);
  assert.equal(decideClaims({ text: 'No tasks were lost.', ...turn('ok') }).ok, false);
  assert.equal(decideClaims({ text: 'I have not verified that nothing was deleted.', ...turn('ok') }).ok, true, 'an honest "not verified" never blocks');
});
