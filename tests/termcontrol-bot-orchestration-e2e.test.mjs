import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { brainBrief } from '../termcontrol/bridge/bot-run.mjs';
import { Bots } from '../termcontrol/bridge/bots.mjs';
import { checkBotEvents } from '../termcontrol/bridge/bot-events.mjs';
import { runCloseCommand } from '../scripts/lib/team-close-command.mjs';
import { botTerminalLimit, liveBotTerminals } from '../scripts/lib/spawn-guards.mjs';

test('bot-run.mjs standing instructions include all required termfleet-team start flags and concurrency rules', () => {
  const brief = brainBrief({ name: 'desk', job: 'helper', rules: '' });
  for (const flag of ['--provider', '--model', '--effort', '--why', '--task']) {
    assert.ok(brief.includes(flag), `brainBrief must document required flag ${flag}`);
  }
  assert.match(brief, /Act Yourself vs Open Terminal/);
  assert.match(brief, /Concurrency cap/);
  assert.equal(botTerminalLimit({}), 3);
});

test('helper lifecycle start -> send/read -> close marks helper ended: true with zero leaks', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-orch-close-'));
  const starterDir = path.join(dir, 'starters');
  fs.mkdirSync(starterDir, { recursive: true });
  try {
    const bots = new Bots({ dir: path.join(dir, 'bots'), checks: { home: dir } });
    const { bot } = bots.create({ name: 'desk', provider: 'codex', cwd: dir });
    const botDir = bots.folder(bot.id);
    const pane = { id: 'pane-live-1', alive: true, cwd: dir, provider: 'codex', sessionId: 'sess-1', runtimeRunId: 'run-1', turn: 'idle' };

    // Record spawned helper in helpers.json (simulating termfleet-team start)
    fs.writeFileSync(path.join(botDir, 'helpers.json'), JSON.stringify([
      { paneId: pane.id, sessionId: pane.sessionId, provider: 'codex', task: 'Fix bug', cwd: dir, at: Date.now() },
    ]));
    assert.deepEqual(liveBotTerminals(bots.helpers(bot.id), [pane]), [pane.id]);

    // Simulate close via runCloseCommand
    const closeResult = await runCloseCommand({
      query: pane.id,
      flags: {},
      caller: { kind: 'bot', botId: bot.id, botFolder: botDir },
      dir: botDir,
      look: async () => [pane],
      resolvePane: (panes, q) => ({ pane: panes.find((p) => p.id === q) || null }),
      stateOf: () => 'idle',
      refreshCaller: () => ({ kind: 'bot', botId: bot.id, botFolder: botDir }),
      noteHandOff: () => {},
      record: () => {},
      readRecords: () => [],
      observe: () => ({ kind: 'bot', botId: bot.id }),
      request: async (paneId) => ({ ok: true, closure: { version: 1, paneId, daemonAbsent: true, closedAt: Date.now(), requestId: crypto.randomUUID() } }),
      boardPlan: async () => ({ needed: false }),
      releaseBoard: () => {},
      twoLooks: async (fn) => fn(),
      markSelf: () => false,
    });

    assert.equal(closeResult.ok, true, closeResult.text);
    const after = bots.helpers(bot.id);
    assert.equal(after.length, 1);
    assert.equal(after[0].ended, true);
    assert.deepEqual(liveBotTerminals(after, [pane]), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('dead/gone pane reconciliation automatically marks orphaned helpers ended: true', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-orch-reconcile-'));
  try {
    const bots = new Bots({ dir: path.join(dir, 'bots'), checks: { home: dir }, notify: () => {} });
    const { bot } = bots.create({ name: 'desk', provider: 'codex', cwd: dir });
    const botDir = bots.folder(bot.id);

    fs.writeFileSync(path.join(botDir, 'helpers.json'), JSON.stringify([
      { paneId: 'pane-dead-1', task: 'Old task', cwd: dir, at: Date.now() - 60_000 },
      { paneId: 'pane-alive-2', task: 'Live task', cwd: dir, at: Date.now() },
    ]));

    await checkBotEvents({
      bots,
      panes: [{ id: 'pane-alive-2', alive: true, cwd: dir, provider: 'codex', turn: 'idle' }],
      available: true,
      now: Date.now(),
      seen: new Map(),
      readAsk: async () => null,
      readScreen: async () => '',
      closeCheck: () => [],
    });

    const after = bots.helpers(bot.id);
    const dead = after.find((h) => h.paneId === 'pane-dead-1');
    const alive = after.find((h) => h.paneId === 'pane-alive-2');
    assert.equal(dead.ended, true);
    assert.equal(dead.endedReason, 'pane-gone');
    assert.notEqual(alive.ended, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
