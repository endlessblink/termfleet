#!/usr/bin/env node
// D97: the private end-to-end check for anything that touches Claude/provider switching or bot moves.
// Fake providers only (real AI blocked), private bridge and headless phone, never a live bot.
// On success it writes the marker that tf-release ship needs for this exact commit.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { markerDir, markerFile } from './lib/private-check-gate.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (execFileSync('git', ['-C', repo, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim()) { console.error('Commit first: the check is recorded for an exact commit.'); process.exit(2); }
const fakeBin = process.env.TF_FAKE_AI_BIN; // directory with fake claude/codex first in PATH
const TESTS = [
  'termcontrol/test/provider-context.test.mjs', 'termcontrol/test/provider-context-runtime.test.mjs', 'termcontrol/test/provider-switch-never-stuck.test.mjs',
  'termcontrol/test/bot-provider.test.mjs', 'termcontrol/test/bots.test.mjs', 'termcontrol/test/stale-pause-clears.test.mjs',
  'termcontrol/test/usage-limits.test.mjs', 'termcontrol/test/claude-run-usage.test.mjs', 'termcontrol/test/usage-alerts.test.mjs',
  'termcontrol/test/wake-rules.test.mjs', 'termcontrol/test/launch-guard-honest.test.mjs', 'termcontrol/test/provider-state.test.mjs', 'termcontrol/test/limit-card.test.mjs', 'termcontrol/test/model-picker.test.mjs', 'termcontrol/test/new-base-bot-in-list.test.mjs',
  'tests/provider-launch-policy.test.mjs', 'termcontrol/test/bot-caller.test.mjs', 'termcontrol/test/bot-caller-generation.test.mjs', 'termcontrol/test/bot-caller-session-binding.test.mjs', 'termcontrol/test/assignment-scope.test.mjs', 'termcontrol/test/owner-helper-return.test.mjs', 'termcontrol/test/busy-owner-follow.test.mjs',
];
const env = { ...process.env, PATH: `${fakeBin ? fakeBin + ':' : ''}${process.env.PATH}` };
const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: repo, env, encoding: 'utf8', timeout: 540000 });
const summary = (r.stdout || '').split('\n').filter((l) => /^# (pass|fail)/.test(l)).join(' ');
console.log(summary);
if (r.status !== 0) { console.error('Private check FAILED; nothing recorded.'); process.exit(1); }
// The whole coach move on a copy of his real data (S2.6a): list, switch on, open the new screen, send, answer, switch off.
// S2.6b: the same whole move for each bot that is configured to move (Rough-Cut_dev first), on a copy of ITS data.
for (const botArg of [[], ['6986898abbcb']]) {
  const mv = spawnSync(process.execPath, ['scripts/private-move-check.mjs', ...botArg], { cwd: repo, env, encoding: 'utf8', timeout: 400000 });
  console.log((mv.stdout || '').trim().split('\n').slice(-3).join('\n'));
  if (mv.status !== 0) { console.error(mv.stderr || ''); console.error(`Private move check FAILED${botArg[0] ? ` for ${botArg[0]}` : ''}; nothing recorded.`); process.exit(1); }
}
fs.mkdirSync(markerDir(), { recursive: true });
fs.writeFileSync(markerFile(head), JSON.stringify({ head, at: new Date().toISOString(), summary, tests: TESTS }));
console.log(`Private check passed on ${head.slice(0, 10)}; ship may proceed.`);
