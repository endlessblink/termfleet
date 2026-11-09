import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, CAP } from '../scripts/termfleet-plan-continue.mjs';

const now = Date.now();
const tasks = [{ id: 'S2.3', text: 'a' }, { id: 'S2.4', text: 'b' }];
const active = { id: 'S2.3', at: now - 60_000, text: 'a' };

test('it refuses a stop while plan tasks are open and names the next one', () => {
  const r = decide({ now, tasks, active, pause: null, state: null });
  assert.equal(r.stop, false);
  assert.match(r.message, /S2\.4/);
});
test('it lets a session stop when the plan is finished, paused for Noam, not on the plan, or at the cap', () => {
  assert.equal(decide({ now, tasks: [], active, pause: null, state: null }).stop, true);
  assert.equal(decide({ now, tasks, active, pause: { at: now - 1000, reason: 'q' }, state: null }).stop, true);
  assert.equal(decide({ now, tasks, active: null, pause: null, state: null }).stop, true);
  assert.equal(decide({ now, tasks, active: { ...active, at: now - 3 * 3600_000 }, pause: null, state: null }).stop, true);
  assert.equal(decide({ now, tasks, active, pause: null, state: { since: now - 1000, count: CAP } }).stop, true);
});

test('a session in another project is never driven by the TermFleet plan', () => {
  const other = { cwd: '/media/endlessblink/data/my-projects/ai-development/bots+automation/freelance-desk', session_id: 's-other' };
  assert.equal(decide({ now, tasks, active, pause: null, state: null, payload: other }).stop, true);
  assert.equal(decide({ now, tasks, active, pause: null, state: null, payload: { cwd: '/media/endlessblink/data/my-projects/ai-development/devops/termfleet/scripts', session_id: 's1' } }).stop, false);
  assert.equal(decide({ now, tasks, active: { ...active, session: 's1' }, pause: null, state: null, payload: { cwd: other.cwd, session_id: 's1' } }).stop, false);
  assert.equal(decide({ now, tasks, active: { ...active, session: 's1' }, pause: null, state: null, payload: { cwd: '/media/endlessblink/data/my-projects/ai-development/devops/termfleet', session_id: 's2' } }).stop, true);
});
