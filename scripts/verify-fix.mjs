#!/usr/bin/env node
// node scripts/verify-fix.mjs [<test file>]
// Proves the change fixes what it claims: the regression test named in the recorded cause (or given here) must FAIL on the
// live release's commit and PASS on HEAD. On success it records the marker that `tf-release ship` requires for code changes.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCause } from './lib/no-patch.mjs';
import { markerDir, markerFile, isTestFile, proofBinding, PROOF_VERSION, regressionResult } from './lib/fix-proof.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim();
const fail = (m) => { console.error(`Fix proof FAILED: ${m}`); process.exit(1); };
if (process.argv.length > 3) fail('name exactly one regression test; additional test arguments would not be covered by this receipt.');
const head = git('rev-parse', 'HEAD');
if (git('status', '--porcelain', '--untracked-files=no')) fail('commit first: the proof is recorded for an exact commit.');
const dropIn = process.env.TF_DROPIN || path.join(process.env.HOME, '.config/systemd/user/termcontrol.service.d/zzz-request-workflow-20261030.conf');
const liveFromDropIn = () => { try { const m = fs.readFileSync(dropIn, 'utf8').match(/(\S+?)\/termcontrol\/bridge\/server\.mjs/); return m ? path.basename(m[1]).replace(/^unify-/, '') : ''; } catch { return ''; } };
const liveSha = process.env.TF_LIVE_SHA || liveFromDropIn();
if (!liveSha) fail('cannot tell which commit is live; set TF_LIVE_SHA.');
const test = process.argv[2] || readCause()?.test;
if (!test) fail('no regression test named. Record it: node scripts/termfleet-plan.mjs cause "<rule>" "<change>" --test <test file>');
if (!isTestFile(test) || !fs.existsSync(path.join(repo, test))) fail(`${test} is not a test file in the repo.`);
const changed = git('diff', '--name-only', liveSha, 'HEAD').split('\n');
if (!changed.includes(test)) fail(`${test} was not added or changed since the live version, so it cannot prove this change.`);
const binding = proofBinding({ repo, headSha: head, liveSha, test });

const env = { ...process.env, PATH: `${process.env.TF_FAKE_AI_BIN ? process.env.TF_FAKE_AI_BIN + ':' : ''}${process.env.PATH}` };
delete env.NODE_TEST_CONTEXT; // Independent runner, including when verify-fix itself is exercised by node:test.
const run = (cwd) => {
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', test], { cwd, env, encoding: 'utf8', timeout: 300000, maxBuffer: 16 * 1024 * 1024 });
  return { status: r.status, signal: r.signal, error: r.error?.message, stdout: r.stdout || '', stderr: r.stderr || '' };
};
const tmpRoot = process.env.TF_PRIVATE_TMP || '/media/endlessblink/data/.dev-tmp';
fs.mkdirSync(tmpRoot, { recursive: true });
const runRevision = (revision, oldCode = false) => {
  const tree = fs.mkdtempSync(path.join(tmpRoot, 'fix-proof-'));
  try {
    git('worktree', 'add', '--detach', tree, revision);
    if (oldCode) {
      fs.mkdirSync(path.dirname(path.join(tree, test)), { recursive: true });
      fs.writeFileSync(path.join(tree, test), execFileSync('git', ['-C', repo, 'show', `${head}:${test}`])); // exact committed NEW test against OLD code
    }
    if (fs.existsSync(path.join(repo, 'node_modules')) && !fs.existsSync(path.join(tree, 'node_modules'))) fs.symlinkSync(path.join(repo, 'node_modules'), path.join(tree, 'node_modules'));
    return run(tree);
  } finally { try { git('worktree', 'remove', '--force', tree); } catch { fs.rmSync(tree, { recursive: true, force: true }); } }
};
const before = runRevision(binding.base, true);
const red = regressionResult(before, 'red');
if (!red.ok) fail('the old version must complete the named test with an assertion failure; setup crashes, missing imports, skips, cancellation and timeouts do not reproduce the failure.');
const after = runRevision(head);
const green = regressionResult(after, 'green');
if (!green.ok || red.tests !== green.tests || JSON.stringify(red.names) !== JSON.stringify(green.names)) fail('the same named tests must complete and pass on the new version.\n' + (after.stdout || '').split('\n').filter((l) => /not ok|# fail/.test(l)).slice(0, 8).join('\n'));
if (git('rev-parse', 'HEAD') !== head || git('status', '--porcelain', '--untracked-files=no')) fail('repository changed while proving the regression; commit and rerun.');
fs.mkdirSync(markerDir(), { recursive: true });
fs.writeFileSync(markerFile(head), JSON.stringify({ version: PROOF_VERSION, stage: 'regression', ...binding, at: new Date().toISOString(), before, after }));
console.log(`Regression proof recorded on ${head.slice(0, 10)}: ${test} asserts failure on ${liveSha.slice(0, 10)} and passes now. Delivered behavior remains unverified by this receipt.`);
