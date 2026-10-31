#!/usr/bin/env node
// node scripts/review-fix.mjs [<sha>]   — advisory second-model review of the change since the live version (see lib/fix-review.mjs).
// Always exits 0. A missing or failing reviewer is recorded as "not-reviewed"; it never blocks anything.
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCause } from './lib/no-patch.mjs';
import { codeTouched } from './lib/fix-proof.mjs';
import { reviewEnabled, reviewPrompt, parseVerdict, recordReview } from './lib/fix-review.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }).trim();
const sha = process.argv[2] || git('rev-parse', 'HEAD');
try {
  if (!reviewEnabled()) process.exit(0);
  const base = process.env.TF_LIVE_BEFORE || git('rev-parse', `${sha}~1`);
  const files = codeTouched(git('diff', '--name-only', base, sha).split('\n').filter(Boolean));
  if (!files.length) process.exit(0);
  const prompt = reviewPrompt({ cause: readCause(), diff: git('diff', base, sha, '--', ...files) });
  const bin = process.env.TF_CODEX_BIN || 'codex';
  const r = spawnSync(bin, ['exec', '--skip-git-repo-check', '--ignore-user-config', '-s', 'read-only', '-c', 'approval_policy="never"', '-C', repo, '-'],
    { input: prompt, encoding: 'utf8', timeout: Number(process.env.TF_FIX_REVIEW_MS) || 180_000, maxBuffer: 8 * 1024 * 1024 });
  if (r.error || r.status !== 0) recordReview(sha, { verdict: 'not-reviewed', reason: String(r.error?.message || `reviewer exited ${r.status}`).slice(0, 200), files });
  else recordReview(sha, { ...parseVerdict(r.stdout), files });
} catch (error) {
  try { recordReview(sha, { verdict: 'not-reviewed', reason: String(error?.message || error).slice(0, 200) }); } catch { /* advisory only */ }
}
process.exit(0);
