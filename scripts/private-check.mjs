#!/usr/bin/env node
// D97: the private end-to-end check for anything that touches Claude/provider switching or bot moves.
// Fake providers only (real AI blocked), private bridge and headless phone, never a live bot.
// On success it writes the marker that tf-release ship needs for this exact commit.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { markerDir, markerFile, PRIVATE_CHECK_TESTS as TESTS, PRIVATE_MOVE_BOTS, validPrivateCheckReceipt, releaseSafetyRecipe } from './lib/private-check-gate.mjs';
import { inspectShipTree } from './lib/ship-safe.mjs';
import {privateProcessSpec,privateProcessEnvironment} from './lib/private-process-boundary.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!inspectShipTree(repo).ok) { console.error('Commit first: the check is recorded for an exact clean commit.'); process.exit(2); }
const safety=releaseSafetyRecipe();
if (!safety) { console.error('Safety or retirement rows are incomplete or lack executable checks; nothing recorded.'); process.exit(2); }
const fakeBin = process.env.TF_FAKE_AI_BIN; // directory with fake claude/codex first in PATH
// verify-fix deliberately tests alternate revisions; release admission must
// always exercise this exact clean checkout, including both move subprocesses.
const env = { ...process.env, TC_TEST_SOURCE_ROOT: repo, PATH: `${fakeBin ? fakeBin + ':' : ''}${process.env.PATH}` };
async function reportFailure(result, label) {
  const errors=[result.stderr || '',
    ...(result.error ? [`${label} runner error: ${result.error.message}`] : []),
    ...(result.signal ? [`${label} stopped by ${result.signal}.`] : []),
    `${label} FAILED (exit ${result.status ?? 'unavailable'}); nothing recorded.\n`].filter(Boolean).join('\n');
  const flush=(stream,text)=>new Promise((resolve,reject)=>stream.write(text,error=>error?reject(error):resolve()));
  await Promise.all([flush(process.stdout,result.stdout || ''),flush(process.stderr,errors)]);
  process.exit(1);
}
const unitRoot = fs.mkdtempSync('/tmp/tf-unit-');
let r;
try {
  const unitEnv = {...privateProcessEnvironment(unitRoot), TC_TEST_SOURCE_ROOT:repo};
  const spec = privateProcessSpec(process.execPath, ['--test', ...TESTS], {root:unitRoot,env:unitEnv,cwd:repo});
  r = spawnSync(spec.command, spec.args, {...spec.options, stdio:'pipe', encoding:'utf8', timeout:540000});
} finally { fs.rmSync(unitRoot,{recursive:true,force:true}); }
if (r.status !== 0) await reportFailure(r, 'Private check');
const summary = (r.stdout || '').split('\n').filter((l) => /^# (pass|fail)/.test(l)).join(' ');
console.log(summary);
// Synthetic fixtures only: list, switch on, open the new screen, send a fake
// answer and switch off for each supported identity. No real bot data is copied.
const moves = [];
for (const botId of PRIVATE_MOVE_BOTS) {
  const botArg = [botId];
  const mv = spawnSync(process.execPath, ['scripts/private-move-check.mjs', ...botArg], { cwd: repo, env, encoding: 'utf8', timeout: 400000 });
  if (mv.status !== 0) await reportFailure(mv, `Private move check for ${botId}`);
  console.log((mv.stdout || '').trim().split('\n').slice(-3).join('\n'));
  moves.push({ botId, exitCode: mv.status, stdout: mv.stdout });
}
// S1.7 (TF-215/216): the last 4 weeks of his real traffic, by its shape, played against this commit on copies of every bot.
// Stand-in agents and a virtual clock; his records are only read. One failed verdict and nothing is recorded.
const rehearsal = spawnSync(process.execPath, ['scripts/real-use-rehearsal.mjs'], { cwd: repo, env: { ...env, PATH: process.env.PATH }, encoding: 'utf8', timeout: 1_200_000 });
if (rehearsal.status !== 0) await reportFailure(rehearsal, 'Real-use rehearsal');
console.log((rehearsal.stdout || '').trim().split('\n').at(-1));
const receipt = { version: 1, kind: 'termfleet-private-check', head, at: new Date().toISOString(), scope: 'isolated-fake-provider', safety,
  tests: TESTS, unit: { exitCode: r.status, stdout: r.stdout }, moves, rehearsal: { exitCode: rehearsal.status, stdout: rehearsal.stdout } };
if (execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== head || !inspectShipTree(repo).ok
  || !validPrivateCheckReceipt(receipt, head)) { console.error('Private check evidence incomplete or repository changed; nothing recorded.'); process.exit(1); }
fs.mkdirSync(markerDir(), { recursive: true });
fs.writeFileSync(markerFile(head), JSON.stringify(receipt));
console.log(`Private check passed on ${head.slice(0, 10)}; ship may proceed.`);
