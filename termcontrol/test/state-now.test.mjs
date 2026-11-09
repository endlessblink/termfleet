import test from 'node:test';
import assert from 'node:assert/strict';

// R-25715: the state is read from the live chat record, so an unanswered message of Noam's shows at once.
test('an owner message with no answer after it is reported as waiting; an answered one is not', async () => {
  const mod = await import('../../scripts/state-now.mjs').catch(() => null);
  assert.ok(mod, 'state-now exists');
  const now = 1_000_000;
  const waiting = mod.botNow({ name: 'B', now, rows: [{ role: 'user', at: now - 120_000, text: 'hi' }, { role: 'activity', at: now - 1000, text: 'Checking' }] });
  assert.equal(waiting.unanswered, true);
  assert.equal(waiting.waitingOnBotMs, 120_000);
  const done = mod.botNow({ name: 'B', now, rows: [{ role: 'user', at: now - 120_000 }, { role: 'assistant', at: now - 60_000 }] });
  assert.equal(done.unanswered, false);
});
