import test from 'node:test';
import assert from 'node:assert/strict';
import { MANAGER_RULES, replyProblem } from '../bridge/reply-contract.mjs';
import { waitEstimate } from '../bridge/eta.mjs';
import { buildWhereWeStand } from '../bridge/where-we-stand.mjs';
import { findStaleBotProcesses, cleanStaleBotProcesses } from '../bridge/stale-process-cleanup.mjs';

test('S2.58: MANAGER_RULES cover acknowledge/plan, state changes without promised clock times, waits, escalation, and system status', () => {
  assert.ok(MANAGER_RULES.length >= 5);
  const joined = MANAGER_RULES.join('\n');
  assert.match(joined, /Acknowledge/i);
  assert.match(joined, /never promise an arbitrary clock check time/i);
  assert.match(joined, /slips/i);
  assert.match(joined, /Escalate/i);
});

test('S2.59: waitEstimate names machine vs Noam, gives a fallback range on thin history, detects slipped estimates, and never contradicts reply-contract', () => {
  const noamWait = waitEstimate({ waitingFor: 'noam', runningMs: 120_000 });
  assert.equal(noamWait.waitingFor, 'noam');
  assert.match(noamWait.summary, /Noam/);

  const thin = waitEstimate({ waitingFor: 'machine', runningMs: 120_000, durations: [300_000] });
  assert.equal(thin.waitingFor, 'machine');
  assert.equal(thin.minMinutes, 2);
  assert.equal(thin.maxMinutes, 8);
  assert.equal(thin.slipped, false);
  assert.equal(replyProblem('status?', thin.summary), null, 'timing line never trips reply-contract check-time promise');

  const slipped = waitEstimate({
    waitingFor: 'machine',
    runningMs: 20 * 60_000,
    durations: [3 * 60_000, 5 * 60_000, 7 * 60_000, 9 * 60_000],
  });
  assert.equal(slipped.slipped, true);
  assert.match(slipped.summary, /slipped/i);
  assert.equal(replyProblem('status?', slipped.summary), null);
});

test('S2.60: buildWhereWeStand answers done, running, waiting, blocked, and nextStep synchronously from system state', () => {
  const snap = buildWhereWeStand({
    panes: [
      { id: 'p1', title: 'Finished helper', alive: false, turn: 'finished' },
      { id: 'p2', title: 'Active builder', alive: true, turn: 'working', workingSince: Date.now() - 60_000 },
      { id: 'p3', title: 'Blocked helper', alive: true, turn: 'idle', inputReach: { ok: false, reason: 'nested-sub-agent' } },
      { id: 'p4', title: 'Approval prompt', alive: true, turn: 'waiting', attention: true },
    ],
  });
  assert.equal(snap.done.length, 1);
  assert.equal(snap.running.length, 1);
  assert.equal(snap.waiting.length, 1);
  assert.equal(snap.blocked.length, 1);
  assert.match(snap.nextStep, /Unblock: Blocked helper/);
});

test('S2.28 & S2.30: stale bot-browser and stuck-scan cleanup ignores protected terminals/agents and respects dryRun', () => {
  const rows = [
    { pid: 1001, etimeSec: 4000, command: '/usr/bin/chromium --isolated --user-data-dir=/tmp/playwright-bot-browser' },
    { pid: 1002, etimeSec: 4000, command: 'find / -name foo' },
    { pid: 1003, etimeSec: 4000, command: 'codex --model gpt-5.4' },
    { pid: 1004, etimeSec: 4000, command: 'terminal-workspace-daemon' },
    { pid: 1005, etimeSec: 100, command: '/usr/bin/chromium --isolated --user-data-dir=/tmp/playwright-bot-browser' },
  ];
  const found = findStaleBotProcesses(rows, { minAgeSec: 1800 });
  assert.deepEqual(found.map((c) => c.pid), [1001, 1002]);
  const dry = cleanStaleBotProcesses(rows, { dryRun: true, killFn: () => { throw new Error('must not kill in dryRun'); } });
  assert.deepEqual(dry.stopped, []);
  const killed = [];
  const live = cleanStaleBotProcesses(rows, { dryRun: false, killFn: (pid) => killed.push(pid) });
  assert.deepEqual(live.stopped, [1001, 1002]);
});
