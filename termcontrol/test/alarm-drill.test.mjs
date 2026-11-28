// Noam 2026-11-02 + research (arXiv 2606.14589: an unvalidated detector is indistinguishable from a vacuous one): every alarm is proven by breaking a copy on purpose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drill } from '../../scripts/lib/alarm-drill.mjs';
test('the drill breaks things on purpose and every alarm fires; a deaf detector fails the drill', async () => {
  const ok = await drill();
  assert.equal(ok.failed.length, 0, JSON.stringify(ok.failed));
  assert.ok(ok.results.length >= 6, 'covers paused, unreported finish, an order ended not done, promised time, leaked tag, bridge down/silent/stuck');
  // a detector that never fires must be caught by the drill itself
  const deaf = await drill({ sabotage: 'deaf-paused' });
  assert.deepEqual(deaf.failed.map((f) => f.name), ['automation paused']);
});
