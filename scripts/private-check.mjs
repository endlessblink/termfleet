#!/usr/bin/env node
// D97: the private end-to-end check for anything that touches Claude/provider switching or bot moves.
// Fake providers only (real AI blocked), private bridge and headless phone, never a live bot.
// On success it writes the marker that tf-release ship needs for this exact commit.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { markerDir, markerFile, PRIVATE_CHECK_TESTS as TESTS, PRIVATE_MOVE_BOTS, validPrivateCheckReceipt, releaseSafetyRecipe, rehearsalRatchetHolds, REHEARSAL_ZERO } from './lib/private-check-gate.mjs';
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
// A ratchet: the same traffic is played against the live release and against this commit; see rehearsalRatchetHolds.
const rehearsalDir = fs.mkdtempSync('/tmp/tf-rehearsal-gate-'), traceFile = path.join(rehearsalDir, 'trace.json');
const play = (source, out, extra = []) => spawnSync(process.execPath, ['scripts/real-use-rehearsal.mjs', '--source', source, '--json', out, ...extra], { cwd: repo, env: { ...env, PATH: process.env.PATH }, encoding: 'utf8', timeout: 1_200_000 });
const counts = (file) => { const kinds = {}; for (const r of JSON.parse(fs.readFileSync(file, 'utf8')).results) for (const f of r.fails) kinds[f.kind] = (kinds[f.kind] || 0) + 1; return kinds; };
let rehearsal;
try {
  const { currentRelease } = await import('./tf-release.mjs');
  const liveRelease = process.env.TF_REHEARSAL_LIVE || currentRelease();
  if (!liveRelease || !fs.existsSync(path.join(liveRelease, 'termcontrol/bridge/bots.mjs'))) await reportFailure({ status: 1, stdout: '', stderr: `The live release could not be found (${liveRelease || 'none'}).` }, 'Real-use rehearsal');
  const mine = play(repo, path.join(rehearsalDir, 'head.json'), ['--save-trace', traceFile]);
  if (!fs.existsSync(path.join(rehearsalDir, 'head.json'))) await reportFailure(mine, 'Real-use rehearsal of this commit');
  const theirs = play(liveRelease, path.join(rehearsalDir, 'live.json'), ['--trace', traceFile]);
  if (!fs.existsSync(path.join(rehearsalDir, 'live.json'))) await reportFailure(theirs, 'Real-use rehearsal of the live release');
  rehearsal = { policy: 'ratchet-v1', liveRelease, head: counts(path.join(rehearsalDir, 'head.json')), live: counts(path.join(rehearsalDir, 'live.json')), stdout: mine.stdout };
} finally { fs.rmSync(rehearsalDir, { recursive: true, force: true }); }
const kinds = [...new Set([...Object.keys(rehearsal.head), ...Object.keys(rehearsal.live)])].sort();
console.log(`Real-use rehearsal (this commit / live): ${kinds.map((k) => `${k} ${rehearsal.head[k] || 0}/${rehearsal.live[k] || 0}`).join(', ') || 'no failures'}`);
if (!rehearsalRatchetHolds(rehearsal)) await reportFailure({ status: 1, stdout: '', stderr: `The rehearsal ratchet does not hold: ${REHEARSAL_ZERO.filter((k) => rehearsal.head[k]).map((k) => `${k} must be 0`).concat(kinds.filter((k) => (rehearsal.head[k] || 0) > (rehearsal.live[k] || 0)).map((k) => `${k} grew past the live release`)).join('; ')}.` }, 'Real-use rehearsal');
const receipt = { version: 1, kind: 'termfleet-private-check', head, at: new Date().toISOString(), scope: 'isolated-fake-provider', safety,
  tests: TESTS, unit: { exitCode: r.status, stdout: r.stdout }, moves, rehearsal };
if (execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== head || !inspectShipTree(repo).ok
  || !validPrivateCheckReceipt(receipt, head)) { console.error('Private check evidence incomplete or repository changed; nothing recorded.'); process.exit(1); }
fs.mkdirSync(markerDir(), { recursive: true });
fs.writeFileSync(markerFile(head), JSON.stringify(receipt));
console.log(`Private check passed on ${head.slice(0, 10)}; ship may proceed.`);
