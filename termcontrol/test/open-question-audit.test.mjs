import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// S2.72 (Noam R-25437, 9 Nov): a pane with an open question for Noam whose state is not "waiting" is a status lie.
// The status audit names it, so it is found by the system (and reported by the timed sweep), not by Noam.
const load = async () => { const mod = await import('../bridge/status-truth.mjs').catch(() => null); assert.ok(mod?.openQuestionViolations, 'the open-question rule exists'); return mod; };

test('an idle or unknown pane with an open question is a violation; a waiting one is not', async () => {
  const { openQuestionViolations } = await load();
  const asks = new Map([['idle-1', { id: 'a' }], ['unk-1', { id: 'b' }], ['wait-1', { id: 'c' }]]);
  const panes = [
    { id: 'idle-1', provider: 'codex', turn: 'idle', alive: true },
    { id: 'unk-1', provider: 'codex', turn: 'idle', connection: 'unavailable' },
    { id: 'wait-1', provider: 'codex', turn: 'waiting', alive: true },
    { id: 'none-1', provider: 'codex', turn: 'idle', alive: true },
  ];
  const out = openQuestionViolations(panes, asks);
  assert.deepEqual(out.map((v) => v.id).sort(), ['idle-1', 'unk-1']);
  assert.ok(out.every((v) => v.reason === 'open-question-not-waiting'));
});

test('the audit file carries those violations and the sweep passes them in', async () => {
  const { auditWorkingPanes } = await import('../bridge/status-truth.mjs');
  const audit = auditWorkingPanes([], { now: 1, extra: [{ id: 'p', reason: 'open-question-not-waiting' }] });
  assert.equal(audit.violations.length, 1);
  const events = fs.readFileSync(new URL('../bridge/bot-events.mjs', import.meta.url), 'utf8');
  assert.ok(events.includes('open-question-not-waiting'), 'the sweep records the mismatch');
});
