import test from 'node:test';
import assert from 'node:assert/strict';

// S2.82 (Noam R-25646, 9 Nov: "this hook is annoying and I want it to stop running after one flow"): the live-version gate
// asks for its closing line once per flow. When it already blocked the turn (Claude Code's stop_hook_active), it lets the
// turn end instead of demanding the line again and again.
const load = async () => { const mod = await import('../../scripts/termfleet-live-gate.mjs').catch(() => null); assert.ok(mod?.alreadyBlocked, 'the once-per-flow check exists'); return mod; };

test('a turn the gate already blocked once is not blocked again', async () => {
  const { alreadyBlocked } = await load();
  assert.equal(alreadyBlocked({ stop_hook_active: true }), true);
  assert.equal(alreadyBlocked({ stopHookActive: true }), true);
  assert.equal(alreadyBlocked({}), false);
  assert.equal(alreadyBlocked(null), false);
});
