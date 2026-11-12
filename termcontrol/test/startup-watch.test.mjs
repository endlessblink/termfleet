// Noam 12 Nov 2026 (R-27298): "we need to make sure it never gets stuck for any reason relaiably."
// 13 of 15 agent terminals sat on a startup screen; their cards read "unknown" and nobody was asked,
// because a terminal whose agent never began has no status and nothing looked at its screen (S2.106).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStartupWatch } from '../bridge/startup-watch.mjs';

const HOOKS = [
  '  Hooks need review', '  2 hooks are new or changed.', '  Hooks can run outside the sandbox after you trust them.', '',
  '› 1. Review hooks', '  2. Trust all and continue', "  3. Continue without trusting (hooks won't run)", '', '  enter confirm · esc skip',
].join('\n');
const UNKNOWN = ['Welcome', 'Something new is being set up, please wait…'].join('\n');
const fresh = (id = 'terminal-a') => ({ id, provider: 'codex', project: 'desk', cwd: '/x/desk', alive: true, turn: 'unknown' });

test('the watch answers a startup question the rules allow, and only on a terminal that has not begun', async () => {
  const answered = [], records = [];
  const watch = createStartupWatch({
    currentPanes: async () => ({ panes: [fresh('terminal-a'), { ...fresh('terminal-b'), sessionId: 's', turn: 'idle' }, { ...fresh('terminal-c'), provider: 'shell' }] }),
    readScreen: async () => HOOKS,
    decide: () => ({ press: '2', note: 'vetted' }),
    answer: async (pane, menu, key) => { answered.push([pane.id, menu.title, key]); return { ok: true }; },
    record: (entry) => records.push(entry),
  });
  await watch();
  assert.deepEqual(answered, [['terminal-a', 'Hooks need review', '2']]);
  assert.equal(records[0].action, 'answered');
  assert.equal(records[0].ok, true);
});

test('a question only Noam may answer is never pressed, and is written down once after two minutes', async () => {
  let clock = 1_000_000;
  const answered = [], records = [];
  const watch = createStartupWatch({
    currentPanes: async () => ({ panes: [fresh()] }), readScreen: async () => HOOKS, now: () => clock,
    decide: () => ({ error: 'waiting for Noam to review 1 unknown hook' }),
    answer: async () => { answered.push(1); return { ok: true }; }, record: (entry) => records.push(entry),
  });
  await watch();
  assert.equal(records.length, 0, 'nothing is written down before two minutes');
  clock += 121_000; await watch(); clock += 60_000; await watch();
  assert.equal(answered.length, 0);
  assert.equal(records.length, 1, 'written down once, not on every look');
  assert.equal(records[0].action, 'not-started');
  assert.equal(records[0].waitingFor, 'noam');
  assert.match(records[0].screen, /Trust all and continue/);
});

test('a screen nobody knows is kept after two minutes, so the cause can be read later', async () => {
  let clock = 5_000;
  const records = [];
  const watch = createStartupWatch({
    currentPanes: async () => ({ panes: [{ ...fresh(), provider: 'claude' }] }), readScreen: async () => UNKNOWN, now: () => clock,
    decide: () => null, answer: async () => { throw new Error('must not answer'); }, record: (entry) => records.push(entry),
  });
  await watch(); clock += 125_000; await watch();
  assert.equal(records.length, 1);
  assert.equal(records[0].waitingFor, 'unknown');
  assert.match(records[0].screen, /Something new is being set up/);
});

test('an answer is tried at most twice on one terminal, and nothing is done while the terminals cannot be read', async () => {
  let tries = 0, reachable = true;
  const watch = createStartupWatch({
    currentPanes: async () => (reachable ? { panes: [fresh()] } : { panes: [fresh()], daemon: false }), readScreen: async () => HOOKS,
    decide: () => ({ press: '2' }), answer: async () => { tries += 1; return { error: 'still open' }; },
  });
  await watch(); await watch(); await watch();
  assert.equal(tries, 2);
  reachable = false;
  assert.deepEqual(await watch(), []);
});
