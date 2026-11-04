import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import * as proof from '../scripts/lib/fix-proof.mjs';
const { fixProofDecision, codeTouched, isTestFile } = proof;

test('verification CLI rejects extra tests rather than silently leaving them unproved', () => {
  const result=spawnSync(process.execPath,['scripts/verify-fix.mjs','tests/one.test.mjs','tests/two.test.mjs'],{encoding:'utf8'});
  assert.equal(result.status,1);
  assert.match(result.stderr,/exactly one regression test/);
});

test('docs and tests alone need no proof; code changes do', () => {
  assert.equal(fixProofDecision({ changedFiles: ['openspec/x.md', 'termcontrol/test/a.test.mjs'], headSha: 'h', exists: () => false }).ok, true);
  const r = fixProofDecision({ changedFiles: ['termcontrol/bridge/bots.mjs'], headSha: 'h', exists: () => false });
  assert.equal(r.ok, false); assert.deepEqual(r.files, ['termcontrol/bridge/bots.mjs']);
});
test('a marker filename alone never grants release authority', () => {
  assert.equal(fixProofDecision({ changedFiles: ['termcontrol/bridge/bots.mjs'], headSha: 'h', exists: () => true }).ok, false);
});
test('desktop and nested production sources require proof', () => {
  assert.deepEqual(codeTouched(['src/components/Terminal.tsx', 'src-tauri/src/pty.rs', 'termcontrol/core/nested/a.mjs']), ['src/components/Terminal.tsx', 'src-tauri/src/pty.rs', 'termcontrol/core/nested/a.mjs']);
});
test('an old-code setup crash is not regression proof', () => {
  assert.equal(typeof proof.regressionResult, 'function', 'result validation must exist');
  assert.equal(proof.regressionResult({ status: 1, stdout: 'not ok 1 - test/a.test.mjs\n  code: ERR_MODULE_NOT_FOUND\n# tests 1\n# pass 0\n# fail 1\n' }, 'red').ok, false);
  assert.equal(proof.regressionResult({ status: null, signal: 'SIGTERM', stdout: '' }, 'red').ok, false);
});
test('what counts as code and as a test', () => {
  assert.deepEqual(codeTouched(['termcontrol/bridge/a.mjs', 'termcontrol/test/a.test.mjs', 'scripts/x.mjs', 'README.md']), ['termcontrol/bridge/a.mjs', 'scripts/x.mjs']);
  assert.equal(isTestFile('termcontrol/test/x.test.mjs'), true); assert.equal(isTestFile('termcontrol/bridge/x.mjs'), false);
});

function repository(t, { setupFailure = false, untrackedSupport = false } = {}) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'fix-proof-test-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (name, content) => { fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true }); fs.writeFileSync(path.join(repo, name), content); };
  for (const name of ['scripts/verify-fix.mjs', 'scripts/lib/fix-proof.mjs', 'scripts/lib/no-patch.mjs']) write(name, fs.readFileSync(new URL(`../${name}`, import.meta.url)));
  write('src/value.mjs', 'export const value = 1;\n');
  git('init', '-q');
  git('config', 'user.email', 'fixture@example.invalid'); git('config', 'user.name', 'Proof fixture');
  git('add', '.'); git('commit', '-qm', 'before');
  const base = git('rev-parse', 'HEAD');
  write('src/value.mjs', untrackedSupport ? "export const value = (await import('./helper.mjs')).value;\n" : 'export const value = 2;\n');
  if (setupFailure) write('src/added.mjs', 'export const value = 2;\n');
  write('tests/value.test.mjs', `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { value } from '../src/${setupFailure ? 'added' : 'value'}.mjs';\ntest('the value follows the changed rule', () => assert.equal(value, 2));\n`);
  git('add', '.'); git('commit', '-qm', 'after');
  if (untrackedSupport) write('src/helper.mjs', 'export const value = 2;\n');
  const head = git('rev-parse', 'HEAD');
  const proofDir = path.join(repo, 'receipts');
  const run = () => spawnSync(process.execPath, ['scripts/verify-fix.mjs', 'tests/value.test.mjs'], { cwd: repo, encoding: 'utf8', env: { ...process.env, TF_LIVE_SHA: base, TF_FIX_PROOF_DIR: proofDir, TF_PRIVATE_TMP: path.join(repo, 'temporary') } });
  return { repo, base, head, run, receipt: path.join(proofDir, `${head}.fix.json`) };
}

test('real red and green execution creates a bound regression receipt and rejects replay or tampering', (t) => {
  const f = repository(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const receipt = JSON.parse(fs.readFileSync(f.receipt));
  const args = { repo: f.repo, liveSha: f.base, headSha: f.head, changedFiles: receipt.changedFiles, read: () => JSON.stringify(receipt) };
  assert.equal(fixProofDecision(args).ok, true);
  assert.equal(receipt.stage, 'regression');
  assert.equal(fixProofDecision({ ...args, liveSha: f.head }).ok, false, 'different deployed base invalidates receipt');
  for (const key of ['head', 'base', 'testSha256', 'diffSha256', 'version']) {
    const original = receipt[key]; receipt[key] = 'tampered';
    assert.equal(fixProofDecision(args).ok, false, key);
    receipt[key] = original;
  }
  const stdout = receipt.before.stdout;
  receipt.before.stdout = stdout.replaceAll('ERR_ASSERTION', 'ERR_MODULE_NOT_FOUND');
  assert.equal(fixProofDecision(args).ok, false, 'reparse execution evidence instead of trusting a success flag');
  receipt.before.stdout = stdout;
  receipt.after.stdout = receipt.after.stdout.replace('the value follows the changed rule', 'a different test');
  assert.equal(fixProofDecision(args).ok, false, 'red and green must execute the same test');
});

test('real missing-module failure cannot create a receipt even when new code passes', (t) => {
  const f = repository(t, { setupFailure: true });
  const result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /assertion failure/);
  assert.equal(fs.existsSync(f.receipt), false);
});

test('uncommitted helper files cannot make the committed green revision pass', (t) => {
  const f = repository(t, { untrackedSupport: true });
  const result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /same named tests must complete and pass/);
  assert.equal(fs.existsSync(f.receipt), false);
});

test('test skips and an off environment variable do not grant release authority', () => {
  const previous = process.env.TERMFLEET_FIX_PROOF;
  try {
    process.env.TERMFLEET_FIX_PROOF = 'off';
    assert.equal(fixProofDecision({ changedFiles: ['src/a.ts'], headSha: 'h' }).ok, false);
    assert.equal(proof.regressionResult({ status: 0, stdout: '# Subtest: test\nok 1 - test # SKIP\n# tests 1\n# pass 0\n# fail 0\n# cancelled 0\n# skipped 1\n# todo 0\n' }, 'green').ok, false);
  } finally { if (previous === undefined) delete process.env.TERMFLEET_FIX_PROOF; else process.env.TERMFLEET_FIX_PROOF = previous; }
});
