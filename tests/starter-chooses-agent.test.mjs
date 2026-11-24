// Noam 12 Nov 2026 (R-27345, R-27346): "also outside agents shouldnt automatically open only codex - they should ask
// which to open and decide on the correct complexity of the task to decide which model", "intelligently"; then his
// button answer "The starting agent": the agent that starts a helper names the agent and says why (S2.109).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHILD = path.join(REPO, 'scripts/termfleet-child.mjs');
const child = fs.readFileSync(CHILD, 'utf8');

/** Runs the start command in a private home; --no-start-app and an empty data folder mean nothing real can open. */
function start(args, env = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'starter-choice-'));
  const run = spawnSync(process.execPath, [CHILD, 'spawn', '--no-start-app', '--timeout', '1', '--cwd', home, ...args], {
    encoding: 'utf8', timeout: 30_000,
    env: { PATH: process.env.PATH, HOME: home, XDG_DATA_HOME: path.join(home, 'data'), ...env },
  });
  return { ...run, home };
}
const PANE = { TERMFLEET_PANE_ID: 'terminal-11111111-1111-4111-8111-111111111111-22222222-2222-4222-8222-222222222222' };

test('an agent that starts a helper without choosing is told to choose, and nothing starts', () => {
  const run = start(['--task', 'Fix the failing export test'], PANE);
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /you choose its agent; nothing is chosen for you/);
  assert.match(run.stderr, /--provider codex\|claude --why/);
  assert.equal(fs.existsSync(path.join(run.home, 'data/terminal-workspace/child-requests')), false, 'no request was published');
});

test('naming the agent without saying why is not a choice either', () => {
  const run = start(['--provider', 'codex', '--task', 'Fix the failing export test'], PANE);
  assert.equal(run.status, 2, run.stderr);
  assert.match(run.stderr, /Judge how hard the task is/);
  const short = start(['--provider', 'codex', '--why', 'because', '--task', 'Fix the failing export test'], PANE);
  assert.equal(short.status, 2, short.stderr);
});

test('a stated choice goes ahead and is kept with its reason', () => {
  const run = start(['--provider', 'codex', '--why', 'A clear mechanical fix with a failing test, so Codex', '--task', 'Fix the failing export test'], PANE);
  assert.notEqual(run.status, 2, run.stderr);
  assert.doesNotMatch(run.stderr, /nothing is chosen for you/);
  assert.match(run.stderr, /codex chosen by the starter: A clear mechanical fix/);
  const kept = fs.readFileSync(path.join(run.home, 'data/terminal-workspace/agent-choices.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(kept.length, 1);
  assert.equal(kept[0].provider, 'codex');
  assert.match(kept[0].why, /mechanical fix/);
});

test('a service with no agent behind it is not asked to judge; it keeps the Codex rule', () => {
  const run = start(['--task', 'Fix the failing export test']);
  assert.notEqual(run.status, 2, run.stderr);
  assert.match(run.stderr, /codex for this task \(owner rule: automatic work starts in Codex\)/);
});

test('the choice reaches the start command from termfleet-team, and bots are told the same', () => {
  const team = fs.readFileSync(path.join(REPO, 'scripts/termfleet-team.mjs'), 'utf8');
  assert.match(team, /for \(const key of \['provider', 'model', 'cwd', 'title', 'goal', 'near', 'why'\]\)/);
  const bots = fs.readFileSync(path.join(REPO, 'termcontrol/bridge/bot-run.mjs'), 'utf8');
  assert.match(bots, /You choose the agent by how hard the job is, and say why/);
  assert.ok(child.indexOf('const startedByAgent') < child.indexOf('const picked = explainProviderRoute(baseTask);'), 'the choice is checked before any default');
});
