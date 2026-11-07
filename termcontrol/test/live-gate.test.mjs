import test from 'node:test';
import assert from 'node:assert/strict';
import { decideLive } from '../../scripts/lib/live-status.mjs';
import { decideLiveGate, currentTurn } from '../../scripts/termfleet-live-gate.mjs';

// Noam 7 Nov: "always tell me if what you built is in the live version. make it something that you cant skip over."
const git = (o = {}) => ({ dirty: f => (o.dirty || []).includes(f), lastCommit: f => o.commits?.[f] ?? 'c1', isAncestor: (a) => !(o.unreleased || []).includes(a) });
const facts = { live: 'rel', bridgeLoaded: true };
test('every state is computed from git and the running system', () => {
  const r = decideLive({ files: ['termcontrol/bridge/a.mjs', 'termcontrol/bridge/b.mjs', 'scripts/c.mjs', 'src/d.tsx', 'termcontrol/bridge/e.mjs'], facts,
    git: git({ dirty: ['scripts/c.mjs'], commits: { 'termcontrol/bridge/b.mjs': 'c2' }, unreleased: ['c2'] }) });
  const state = Object.fromEntries(r.rows.map(x => [x.file, x.state]));
  assert.deepEqual(state, { 'termcontrol/bridge/a.mjs': 'LIVE', 'termcontrol/bridge/b.mjs': 'COMMITTED-NOT-RELEASED', 'scripts/c.mjs': 'UNCOMMITTED', 'src/d.tsx': 'APP-SIDE-NEEDS-RELAUNCH', 'termcontrol/bridge/e.mjs': 'LIVE' });
  assert.equal(r.verdict, 'NOT LIVE'); assert.match(r.line, /^Live version: NOT LIVE — /);
});
test('LIVE only when every changed file is released and the bridge restarted on that release; tests and non-code do not count', () => {
  assert.equal(decideLive({ files: ['termcontrol/bridge/a.mjs', 'termcontrol/test/a.test.mjs', 'docs/x.md'], facts, git: git() }).verdict, 'LIVE');
  assert.equal(decideLive({ files: ['termcontrol/bridge/a.mjs'], facts: { live: 'rel', bridgeLoaded: false }, git: git() }).rows[0].state, 'LIVE-BUT-BRIDGE-NOT-RESTARTED');
  assert.equal(decideLive({ files: ['termcontrol/bridge/a.mjs'], facts: { live: null, bridgeLoaded: false }, git: git() }).verdict, 'NOT LIVE');
  assert.equal(decideLive({ files: ['docs/x.md', 'termcontrol/test/a.test.mjs'], facts, git: git() }).verdict, 'NO-CODE');
});
test('the final message cannot skip the line, and cannot say LIVE when the computed verdict is NOT LIVE', () => {
  const notLive = decideLive({ files: ['scripts/c.mjs'], facts, git: git({ dirty: ['scripts/c.mjs'] }) });
  assert.equal(decideLiveGate({ text: 'All done and it works.', result: notLive }).ok, false);
  assert.equal(decideLiveGate({ text: 'Live version: LIVE — everything.', result: notLive }).ok, false, 'a false LIVE is refused');
  assert.equal(decideLiveGate({ text: 'Live version: NOT LIVE — 1 uncommitted.', result: notLive }).ok, true);
  const live = decideLive({ files: ['scripts/c.mjs'], facts, git: git() });
  assert.equal(decideLiveGate({ text: 'Live version: LIVE — all 1 changed file(s).', result: live }).ok, true);
  assert.equal(decideLiveGate({ text: 'Live version: NOT LIVE', result: live }).ok, false, 'a false NOT LIVE is refused too');
  assert.match(decideLiveGate({ text: 'x', result: notLive }).message, /Live version: NOT LIVE/);
});
test('a turn with no code change is never held, and the turn parser reads tool inputs after the last real user message', () => {
  assert.equal(decideLiveGate({ text: 'hello', result: decideLive({ files: [], facts, git: git() }) }).ok, true);
  const user = (t) => JSON.stringify({ type: 'user', timestamp: '2026-11-07T10:00:00Z', message: { role: 'user', content: t } });
  const tool = (cmd) => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: cmd } }] } });
  const turn = currentTurn([user('first'), tool('echo old scripts/old.mjs'), user('second'), tool('git add scripts/new.mjs')].join('\n'));
  assert.deepEqual(turn.inputs, ['git add scripts/new.mjs']);
  assert.equal(turn.since, Date.parse('2026-11-07T10:00:00Z'));
});
