#!/usr/bin/env node
// D97: the private end-to-end check for anything that touches Claude/provider switching or bot moves.
// Fake providers only (real AI blocked), private bridge and headless phone, never a live bot.
// On success it writes the marker that tf-release ship needs for this exact commit.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { markerDir, markerFile, PRIVATE_CHECK_TESTS as TESTS, PRIVATE_MOVE_BOTS, validPrivateCheckReceipt } from './lib/private-check-gate.mjs';
import { inspectShipTree } from './lib/ship-safe.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!inspectShipTree(repo).ok) { console.error('Commit first: the check is recorded for an exact clean commit.'); process.exit(2); }
const fakeBin = process.env.TF_FAKE_AI_BIN; // directory with fake claude/codex first in PATH
const env = { ...process.env, PATH: `${fakeBin ? fakeBin + ':' : ''}${process.env.PATH}` };
const r = spawnSync(process.execPath, ['--test', ...TESTS], { cwd: repo, env, encoding: 'utf8', timeout: 540000 });
const summary = (r.stdout || '').split('\n').filter((l) => /^# (pass|fail)/.test(l)).join(' ');
console.log(summary);
if (r.status !== 0) { console.error('Private check FAILED; nothing recorded.'); process.exit(1); }
// The whole coach move on a copy of his real data (S2.6a): list, switch on, open the new screen, send, answer, switch off.
// S2.6b: the same whole move for each bot that is configured to move (Rough-Cut_dev first), on a copy of ITS data.
const moves = [];
for (const botId of PRIVATE_MOVE_BOTS) {
  const botArg = [botId];
  const mv = spawnSync(process.execPath, ['scripts/private-move-check.mjs', ...botArg], { cwd: repo, env, encoding: 'utf8', timeout: 400000 });
  console.log((mv.stdout || '').trim().split('\n').slice(-3).join('\n'));
  if (mv.status !== 0) { console.error(mv.stderr || ''); console.error(`Private move check FAILED${botArg[0] ? ` for ${botArg[0]}` : ''}; nothing recorded.`); process.exit(1); }
  moves.push({ botId, exitCode: mv.status, stdout: mv.stdout });
}
const receipt = { version: 1, kind: 'termfleet-private-check', head, at: new Date().toISOString(), scope: 'isolated-fake-provider',
  tests: TESTS, unit: { exitCode: r.status, stdout: r.stdout }, moves };
if (execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== head || !inspectShipTree(repo).ok
  || !validPrivateCheckReceipt(receipt, head)) { console.error('Private check evidence incomplete or repository changed; nothing recorded.'); process.exit(1); }
fs.mkdirSync(markerDir(), { recursive: true });
fs.writeFileSync(markerFile(head), JSON.stringify(receipt));
console.log(`Private check passed on ${head.slice(0, 10)}; ship may proceed.`);
