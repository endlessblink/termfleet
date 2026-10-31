#!/usr/bin/env node
// node scripts/verify-fix.mjs [<test file>]
// Proves the change fixes what it claims: the regression test named in the recorded cause (or given here) must FAIL on the
// live release's commit and PASS on HEAD. On success it records the marker that `tf-release ship` requires for code changes.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCause } from './lib/no-patch.mjs';
import { markerDir, markerFile, isTestFile } from './lib/fix-proof.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' }).trim();
const fail = (m) => { console.error(`Fix proof FAILED: ${m}`); process.exit(1); };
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

const env = { ...process.env, PATH: `${process.env.TF_FAKE_AI_BIN ? process.env.TF_FAKE_AI_BIN + ':' : ''}${process.env.PATH}` };
const run = (cwd) => spawnSync(process.execPath, ['--test', test], { cwd, env, encoding: 'utf8', timeout: 300000 });
const tmpRoot = process.env.TF_PRIVATE_TMP || '/media/endlessblink/data/.dev-tmp';
fs.mkdirSync(tmpRoot, { recursive: true });
const tree = fs.mkdtempSync(path.join(tmpRoot, 'fix-before-'));
let before;
try {
  git('worktree', 'add', '--detach', tree, liveSha);
  fs.copyFileSync(path.join(repo, test), path.join(tree, test)); // the NEW test, run against the OLD code
  if (fs.existsSync(path.join(repo, 'node_modules')) && !fs.existsSync(path.join(tree, 'node_modules'))) fs.symlinkSync(path.join(repo, 'node_modules'), path.join(tree, 'node_modules'));
  before = run(tree);
} finally { try { git('worktree', 'remove', '--force', tree); } catch { fs.rmSync(tree, { recursive: true, force: true }); } }
if (before.status === 0) fail('the test PASSES on the live version, so it does not reproduce the failure. Write a test that fails first.');
const after = run(repo);
if (after.status !== 0) fail('the test still FAILS on the new version.\n' + (after.stdout || '').split('\n').filter((l) => /not ok|# fail/.test(l)).slice(0, 8).join('\n'));
fs.mkdirSync(markerDir(), { recursive: true });
fs.writeFileSync(markerFile(head), JSON.stringify({ head, liveSha, test, at: new Date().toISOString(), beforeExit: before.status, afterExit: after.status }));
console.log(`Fix proof recorded on ${head.slice(0, 10)}: ${test} fails on ${liveSha.slice(0, 10)} and passes now.`);
