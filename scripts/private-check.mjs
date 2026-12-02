#!/usr/bin/env node
// D97: the private end-to-end check for anything that touches Claude/provider switching or bot moves.
// Fake providers only (real AI blocked), private bridge and headless phone, never a live bot.
// On success it writes the marker that tf-release ship needs for this exact commit.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { readPressure, pressureRefusal, GATE_PRESSURE, GATE_NICE, markerDir, markerFile, PRIVATE_CHECK_TESTS as TESTS, PRIVATE_MOVE_BOTS, validPrivateCheckReceipt, releaseSafetyRecipe, rehearsalRatchetHolds, REHEARSAL_ZERO } from './lib/private-check-gate.mjs';
import { inspectShipTree } from './lib/ship-safe.mjs';
import {privateProcessSpec,privateProcessEnvironment} from './lib/private-process-boundary.mjs';

// Not on a starved machine, and gentle priority always (every test process inherits it). TF_GATE_PRESSURE_OFF exists only for the
// gate's own fixture tests (they run inside a gate); the pressure at start and end and the limits are stored in the receipt.
const pressureLimits = process.env.TF_GATE_PRESSURE_OFF === '1' ? { cpuSome: Infinity, ioFull: Infinity } : GATE_PRESSURE, pressureAtStart = readPressure();
const busy = pressureRefusal(pressureAtStart, pressureLimits);
if (busy) { console.error(busy); process.exit(3); }
try { os.setPriority(Math.max(os.getPriority(), GATE_NICE)); } catch { /* already gentler */ }
console.log(`Machine pressure at start: CPU ${pressureAtStart.cpuSome}%, disk ${pressureAtStart.ioFull}% (limits ${GATE_PRESSURE.cpuSome}%, ${GATE_PRESSURE.ioFull}%); running at gentle priority.`);
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!inspectShipTree(repo).ok) { console.error('Commit first: the check is recorded for an exact clean commit.'); process.exit(2); }
const safety=releaseSafetyRecipe();
if (!safety) { console.error('Safety or retirement rows are incomplete or lack executable checks; nothing recorded.'); process.exit(2); }
const fakeBin = process.env.TF_FAKE_AI_BIN; // directory with fake claude/codex first in PATH
// verify-fix deliberately tests alternate revisions; release admission must
// always exercise this exact clean checkout, including both move subprocesses.
const env = { ...process.env, TC_TEST_SOURCE_ROOT: repo, PATH: `${fakeBin ? fakeBin + ':' : ''}${process.env.PATH}` };
// TF-205: a failing stage keeps its raw evidence (stdout, stderr, when, how it ended, the machine's load and pressure) in a folder of
// its own, so an intermittent failure can be read later. Evidence only: the verdict below is unchanged.
function keepFailure(result, label) {
  try {
    const base = process.env.TF_PRIVATE_CHECK_FAILURES || path.join(os.homedir(), '.local/share/termfleet/private-check-failures');
    const at = new Date().toISOString(), folder = path.join(base, `${at.replace(/[:.]/g, '-')}-${String(label).replace(/[^\w-]+/g, '-').slice(0, 40)}`);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'stdout.txt'), result.stdout || '');
    fs.writeFileSync(path.join(folder, 'stderr.txt'), result.stderr || '');
    let headNow = null; try { headNow = execFileSync('git', ['-C', path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { /* not a checkout */ }
    fs.writeFileSync(path.join(folder, 'meta.json'), JSON.stringify({ label, head: headNow, at, status: result.status ?? null, signal: result.signal ?? null,
      error: result.error?.message || null, pressure: readPressure() }, null, 1));
    return folder;
  } catch { return null; }
}
async function reportFailure(result, label) {
  const kept = keepFailure(result, label);
  const errors=[result.stderr || '',
    ...(kept ? [`${label} evidence kept in ${kept}`] : []),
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
// The whole bridge suite (S1.7): the list above is only the fast first stage. Known failures are a stored, named list that can only
// shrink; see scripts/lib/suite-gate.mjs.
const { suiteFiles, suiteResults, judgeSuite, baselineSha256, BASELINE_FILE, REPORTER, key: suiteKey } = await import('./lib/suite-gate.mjs');
const suiteRoot = fs.mkdtempSync('/tmp/tf-suite-');
let suite;
try {
  const suiteEnv = { ...privateProcessEnvironment(suiteRoot), TC_TEST_SOURCE_ROOT: repo };
  let suiteRun = 0;
  const runTap = (files) => { const spec = privateProcessSpec(process.execPath, ['--test', '--test-concurrency=4', `--test-reporter=${REPORTER}`, ...files], {
      root: suiteRoot, env: suiteEnv, cwd: repo,
      nativeCodexArtifact: files.some(file => ['tests/bot-model-auth-boundary.test.mjs', 'tests/bot-model-native-lifecycle.test.mjs', 'tests/bot-model-lifecycle.test.mjs', 'tests/private-native-codex-artifact.test.mjs'].includes(file)),
    });
    const result = spawnSync(spec.command, spec.args, { ...spec.options, stdio: 'pipe', encoding: 'utf8', timeout: 1_800_000, maxBuffer: 512 * 1024 * 1024 });
    // Keep the actual assertions before suiteResults reduces them to verdicts.
    // This also preserves timeout/signal evidence; the gate decision is unchanged.
    const pass = ++suiteRun;
    if (result.status !== 0) {
      const kept = keepFailure(result, `Whole-suite-run-${pass}`);
      if (kept) console.log(`Whole suite run ${pass} raw evidence kept in ${kept}`);
    }
    return result; };
  const list = JSON.parse(fs.readFileSync(path.join(repo, BASELINE_FILE), 'utf8'));
  const results = suiteResults(runTap(suiteFiles(repo)).stdout), listed = new Set(list.map(suiteKey));
  const fresh = [...results].filter(([k, s]) => s !== 'pass' && !listed.has(k)).map(([k]) => k);
  const rerun = fresh.length ? suiteResults(runTap([...new Set(fresh.map((k) => k.split('::')[0]))]).stdout) : new Map();
  let liveList = null;
  try { const { currentRelease } = await import('./tf-release.mjs'); const live = process.env.TF_REHEARSAL_LIVE || currentRelease(); if (live) liveList = JSON.parse(fs.readFileSync(path.join(live, BASELINE_FILE), 'utf8')); } catch { liveList = null; }
  const verdict = judgeSuite(results, list, { rerun, liveList });
  suite = { ok: verdict.ok, tests: verdict.tests, failing: verdict.failing, baselineSha256: baselineSha256(list), baselineCount: list.length, rerun: fresh.length, passedOnRerun: verdict.passedOnRerun, reasons: verdict.reasons.slice(0, 60) };
} finally { fs.rmSync(suiteRoot, { recursive: true, force: true }); }
console.log(`Whole suite: ${suite.tests} tests, ${suite.failing} failing, on the list of ${suite.baselineCount} known failures${suite.rerun ? ` (${suite.rerun} rerun once)` : ''}.`);
if (suite.passedOnRerun.length) console.log(`Failed, then passed on the rerun (record each on its issue): ${suite.passedOnRerun.join('; ')}`);
if (!suite.ok) await reportFailure({ status: 1, stdout: '', stderr: `The whole suite does not hold:\n${suite.reasons.join('\n')}` }, 'Whole suite');
// Synthetic fixtures only: list, switch on, open the new screen, send a fake
// answer and switch off for each supported identity. No real bot data is copied.
const runMoveBot = (botId) => new Promise((resolve) => {
  const child = spawn(process.execPath, ['scripts/private-move-check.mjs', botId], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  const timer = setTimeout(() => { child.kill('SIGTERM'); resolve({ botId, status: null, signal: 'SIGTERM', stdout, stderr }); }, 400000);
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (status, signal) => { clearTimeout(timer); resolve({ botId, status, signal, stdout, stderr }); });
});
const moves = [];
const moveResults = await Promise.all(PRIVATE_MOVE_BOTS.map(runMoveBot));
for (const mv of moveResults) {
  if (mv.status !== 0) await reportFailure(mv, `Private move check for ${mv.botId}`);
  console.log((mv.stdout || '').trim().split('\n').slice(-3).join('\n'));
  moves.push({ botId: mv.botId, exitCode: mv.status, stdout: mv.stdout });
}
// The real send into a terminal (manager, 26 Nov): a private terminal service, a managed stand-in helper keeping the real receiver
// record, a private bridge. Every send-door step is judged here, not only by the rehearsal's stand-in, which never types.
const sendRun = spawnSync(process.execPath, ['scripts/private-send-check.mjs'], { cwd: repo, env, encoding: 'utf8', timeout: 400000 });
if (sendRun.status !== 0) await reportFailure(sendRun, 'Private send check');
const sendCheck = { exitCode: sendRun.status, steps: (sendRun.stdout.match(/^ok /gm) || []).length, notes: (sendRun.stdout.match(/^note .*$/gm) || []).map((l) => l.slice(5, 300)),
  knownFailures: (sendRun.stdout.match(/^known .*$/gm) || []).map((l) => l.slice(6, 400)) };
console.log(`Private send check: ${sendCheck.steps} steps passed${sendCheck.knownFailures.length ? `; ${sendCheck.knownFailures.length} known failure of the installed terminal service (listed): ${sendCheck.knownFailures.join(' | ')}` : ''}.`);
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
  tests: TESTS, unit: { exitCode: r.status, stdout: r.stdout }, suite, moves, sendCheck, rehearsal, pressure: { atStart: pressureAtStart, atEnd: readPressure(), limits: GATE_PRESSURE, checked: pressureLimits === GATE_PRESSURE } };
if (execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== head || !inspectShipTree(repo).ok
  || !validPrivateCheckReceipt(receipt, head)) { console.error('Private check evidence incomplete or repository changed; nothing recorded.'); process.exit(1); }
fs.mkdirSync(markerDir(), { recursive: true });
fs.writeFileSync(markerFile(head), JSON.stringify(receipt));
console.log(`Private check passed on ${head.slice(0, 10)}; ship may proceed.`);
