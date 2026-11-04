// D101 part 2 (Noam 1 Nov: "make it as reliable as possible"; research: phase-gated debugging, reproduce-first, fail-before/pass-after).
// A code change ships only when a named regression test FAILS on the live version and PASSES on the new one. verify-fix.mjs records the marker.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const CODE = [
  /^(termcontrol|src|scripts)\/.*\.(mjs|cjs|js|jsx|ts|tsx|html|css|sh|py)$/,
  /^src-tauri\/.*\.(rs|toml|json)$/,
  /^(package(-lock)?\.json|vite\.config\.[cm]?[jt]s|tsconfig.*\.json)$/,
];
const TESTISH = /(^|\/)(test|tests)\/|\.test\.(mjs|ts)$|\.spec\.ts$/;
export const markerDir = () => process.env.TF_FIX_PROOF_DIR || path.join(os.homedir(), '.local/share/termfleet/fix-proofs');
export const markerFile = (sha) => path.join(markerDir(), `${sha}.fix.json`);
export const codeTouched = (files) => (files || []).filter((f) => CODE.some((re) => re.test(f)) && !TESTISH.test(f));
export const isTestFile = (f) => TESTISH.test(f) && /\.(mjs|ts)$/.test(f);

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
export const PROOF_VERSION = 1;

// Bind proof to immutable git objects, never a mutable working-tree file or filename.
export function proofBinding({ repo = process.cwd(), headSha, liveSha, test }) {
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { maxBuffer: 32 * 1024 * 1024 });
  const head = git('rev-parse', '--verify', `${headSha}^{commit}`).toString().trim();
  const base = git('rev-parse', '--verify', `${liveSha}^{commit}`).toString().trim();
  const changedFiles = git('diff', '--name-only', base, head).toString().trim().split('\n').filter(Boolean).sort();
  if (!isTestFile(test) || !changedFiles.includes(test) || test.split('/').includes('..') || path.isAbsolute(test)) throw new Error('the regression must be a changed repository test');
  return { head, base, test, testSha256: sha256(git('show', `${head}:${test}`)), diffSha256: sha256(git('diff', '--binary', base, head)), changedFiles };
}

// Node TAP failures caused by missing imports, syntax, timeout, or process exit are setup failures.
// Only completed assertion failures count as reproduction; this is regression proof, not delivered E2E proof.
export function regressionResult(result, stage) {
  const output = String(result?.stdout || '');
  const count = (name) => Number(output.match(new RegExp(`^# ${name} (\\d+)$`, 'm'))?.[1] ?? NaN);
  const names = [...output.matchAll(/^\s*# Subtest: (.+)$/gm)].map((m) => m[1]);
  const summary = { status: result?.status, tests: count('tests'), passed: count('pass'), failed: count('fail'), names, outputSha256: sha256(output) };
  const invalid = result?.error || result?.signal || !names.length || !Number.isInteger(summary.tests) || summary.tests < 1 || count('cancelled') !== 0 || count('skipped') !== 0 || count('todo') !== 0;
  if (invalid) return { ok: false, why: 'test setup did not complete without skips or cancellation' };
  if (stage === 'green') return { ...summary, ok: result.status === 0 && summary.failed === 0 && summary.passed === summary.tests };
  const failures = output.split(/(?=^\s*not ok \d+ - )/m).slice(1).map((block) => block.split(/^\s*\.\.\.$/m)[0]);
  const assertionOnly = failures.length > 0 && failures.every((block) => /code: ['"]?ERR_ASSERTION['"]?/.test(block) || /failureType: ['"]?subtestsFailed['"]?/.test(block));
  return { ...summary, ok: stage === 'red' && result.status === 1 && summary.failed > 0 && summary.passed + summary.failed === summary.tests && assertionOnly };
}

export function fixProofDecision({ changedFiles, headSha, liveSha, repo, read = (f) => fs.readFileSync(f, 'utf8'), binding = proofBinding }) {
  const files = codeTouched(changedFiles);
  if (!files.length) return { ok: true, why: 'no code changed' };
  const reject = (why) => ({ ok: false, files, why });
  if (!liveSha) return reject('live revision is required');
  try {
    const receipt = JSON.parse(read(markerFile(headSha)));
    if (receipt.version !== PROOF_VERSION || receipt.stage !== 'regression') return reject('missing versioned regression receipt');
    const expected = binding({ repo, headSha, liveSha, test: receipt.test });
    for (const key of ['head', 'base', 'test', 'testSha256', 'diffSha256', 'changedFiles']) {
      if (JSON.stringify(receipt[key]) !== JSON.stringify(expected[key])) return reject(`receipt ${key} does not match this change`);
    }
    if (JSON.stringify([...changedFiles].sort()) !== JSON.stringify(expected.changedFiles)) return reject('changed file list does not match this change');
    const before = regressionResult(receipt.before, 'red');
    const after = regressionResult(receipt.after, 'green');
    if (!before?.ok || !after?.ok || before.status !== 1 || after.status !== 0 || before.failed < 1 || after.failed !== 0 || before.tests < 1 || before.tests !== after.tests || after.passed !== after.tests || JSON.stringify(before.names) !== JSON.stringify(after.names) || !before.names?.length) return reject('missing matching red and green regression results');
    return { ok: true, why: 'revision-bound assertion regression proof; delivered behavior remains a separate gate' };
  } catch { return reject('missing or invalid regression receipt'); }
}
