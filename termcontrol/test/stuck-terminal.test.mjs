import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stateOf, stuckNote, waitForReply } from '../bridge/orchestrate.mjs';
import { Bots } from '../bridge/bots.mjs';
import { fnv } from '../../scripts/lib/agent-status-paths.mjs';

// 2026-10-26: a Codex helper lost its server at 12:45 and its status kept saying "working". Its bot
// was told "working" for two hours, kept messaging it, and `termfleet-team close` refused it.

test('a working terminal whose record stopped long ago is stuck, not working', () => {
  assert.equal(stateOf({ alive: true, turn: 'working', stalledForMs: 30 * 60_000 }), 'stuck');
  assert.equal(stateOf({ alive: true, turn: 'working', stalledForMs: 0 }), 'working');
});

test('a stalled terminal with a question open is waiting on Noam, never stuck', () => {
  assert.equal(stateOf({ alive: true, turn: 'working', stalledForMs: 30 * 60_000, attention: { kind: 'permission' } }), 'waiting');
});

test('a closed terminal stays closed whatever its last word was', () => {
  assert.equal(stateOf({ alive: false, turn: 'working', stalledForMs: 99 * 60_000 }), 'closed');
});

test('waiting for a reply from a silent terminal ends at once and says to inspect it, never to replace it on silence alone', async () => {
  const pane = { id: 'terminal-x', alive: true, turn: 'working', stalledForMs: 40 * 60_000 };
  const r = await waitForReply('terminal-x', { pollMs: 1, timeoutMs: 1000, panesFn: async () => [pane] });
  assert.equal(r.state, 'stuck');
  assert.match(r.note, /no recorded activity for 40 minutes/i);
  assert.match(r.note, /does not authorize closing, replacing or typing into it/);
  assert.equal(stuckNote(pane), r.note);
});

test("a bot is told a silent helper is QUIET (unconfirmed, read it first), and a closed one is left out", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-stuck-'));
  const status = path.join(home, 'terminal-workspace', 'agent-status');
  fs.mkdirSync(status, { recursive: true });
  const prev = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = home;
  try {
    const now = 10 * 3600_000;
    const bots = new Bots({ dir: path.join(home, 'bots'), now: () => now, bins: {} });
    const id = 'aaaaaaaaaaaa';
    fs.mkdirSync(bots.folder(id), { recursive: true });
    const dead = 'terminal-dead0000-0000-0000-0000-000000000000-p', closed = 'terminal-gone0000-0000-0000-0000-000000000000-p', ok = 'terminal-good0000-0000-0000-0000-000000000000-p';
    fs.writeFileSync(path.join(bots.folder(id), 'helpers.json'), JSON.stringify([dead, closed, ok].map((paneId) => ({ paneId, provider: 'codex', task: 'Fix the title menu', at: 1 }))));
    for (const paneId of [dead, closed, ok]) fs.writeFileSync(path.join(status, `pane-${fnv(paneId)}.json`), JSON.stringify({ paneId, turn: 'working', sessionId: paneId, updatedAt: now - 3 * 3600_000 }));
    bots.recordAt = (p) => (p.sessionId === ok ? now - 60_000 : now - 150 * 60_000);
    const digest = bots.terminalDigest(id, new Set([dead, ok]));
    assert.match(digest, /QUIET: no recorded activity for 150 minutes; its state is unconfirmed/);
    assert.match(digest, new RegExp(`termfleet-team read ${dead}`));
    assert.doesNotMatch(digest, /crashed|termfleet-team close/, 'silence alone never orders a close');
    assert.doesNotMatch(digest, /gone0000/);
    assert.match(digest, /good0000.*codex, working/);
  } finally {
    if (prev === undefined) delete process.env.XDG_DATA_HOME; else process.env.XDG_DATA_HOME = prev;
  }
});

test('with the bridge\'s pane facts, a helper mid-tool reads working and a truly silent one reads QUIET', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-facts-'));
  const bots = new Bots({ dir: path.join(home, 'bots'), now: () => 10 * 3600_000, bins: {} });
  const id = 'bbbbbbbbbbbb', busy = 'terminal-busy0000-0000-0000-0000-000000000000-p', silent = 'terminal-quiet000-0000-0000-0000-000000000000-p';
  fs.mkdirSync(bots.folder(id), { recursive: true });
  fs.writeFileSync(path.join(bots.folder(id), 'helpers.json'), JSON.stringify([busy, silent].map((paneId) => ({ paneId, provider: 'codex', task: 'Run the suite', at: 1 }))));
  bots.live.panes = new Map([
    [busy, { id: busy, alive: true, turn: 'working', stalledForMs: 30 * 60_000, pendingTools: true }],
    [silent, { id: silent, alive: true, turn: 'working', stalledForMs: 30 * 60_000 }],
  ]);
  const digest = bots.terminalDigest(id, new Set([busy, silent]));
  assert.match(digest, /busy0000.*codex, working/);
  assert.match(digest, /quiet000.*QUIET: no recorded activity for 30 minutes/);
  fs.rmSync(home, { recursive: true, force: true });
});

test('a helper whose turn ended with planned steps left reads idle with the open steps, not done', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-open-steps-'));
  const status = path.join(home, 'terminal-workspace', 'agent-status');
  fs.mkdirSync(status, { recursive: true });
  const prev = process.env.XDG_DATA_HOME; process.env.XDG_DATA_HOME = home;
  try {
    const now = 10 * 3600_000;
    const bots = new Bots({ dir: path.join(home, 'bots'), now: () => now, bins: {} });
    const id = 'cccccccccccc', pane = 'terminal-left0000-0000-0000-0000-000000000000-p';
    fs.mkdirSync(bots.folder(id), { recursive: true });
    fs.writeFileSync(path.join(bots.folder(id), 'helpers.json'), JSON.stringify([{ paneId: pane, provider: 'claude', task: 'Ship the fix', at: 1 }]));
    fs.writeFileSync(path.join(status, `pane-${fnv(pane)}.json`), JSON.stringify({ paneId: pane, turn: 'idle', openTodos: 2, sessionId: pane, updatedAt: now - 60_000 }));
    assert.match(bots.terminalDigest(id, new Set([pane])), /left0000.*idle - its turn ended with 2 planned steps not done/);
  } finally { process.env.XDG_DATA_HOME = prev; fs.rmSync(home, { recursive: true, force: true }); }
});
