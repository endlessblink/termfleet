#!/usr/bin/env node
// The one way to ship (Noam 2026-11-02): verify-fix for each given test, the private check, then the ship; stops at the first failure.
// Usage: node scripts/ship-safe.mjs <regression test file> [more test files]
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSteps } from './lib/ship-safe.mjs';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tests = process.argv.slice(2);
if (!tests.length) { console.error('Give the regression test file(s) that prove this change.'); process.exit(2); }
const run = (cmd, args, extra = {}) => () => spawnSync(cmd, args, { cwd: repo, stdio: 'inherit', env: { ...process.env, ...extra } }).status ?? 1;
const result = runSteps([
  ['clean tree', () => { spawnSync('git', ['checkout', '--', 'docs/issue-registry.json'], { cwd: repo }); return spawnSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: repo, encoding: 'utf8' }).stdout.trim() ? (console.error('Commit first.'), 1) : 0; }],
  ['verify-fix', run(process.execPath, ['scripts/verify-fix.mjs', ...tests])],
  ['private-check', run(process.execPath, ['scripts/private-check.mjs'], process.env.TF_FAKE_AI_BIN ? {} : {})],
  ['ship', run(process.execPath, ['scripts/tf-release.mjs', 'ship', '--yes'])],
]);
if (!result.ok) { console.error(`\nSTOPPED at "${result.failedAt}". Nothing after it ran.`); process.exit(1); }
console.log('\nShipped. It is not "done" until the real event is on his chat (scripts/seen-proof.mjs).');
