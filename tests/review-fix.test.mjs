import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { parseVerdict, reviewPrompt, reviewEnabled, recordReview } from '../scripts/lib/fix-review.mjs';

test('the verdict is read from the last line; anything else is "unclear", never a pass', () => {
  assert.deepEqual(parseVerdict('blah\nVERDICT: beside\nIt adds a relay next to the gate.'), { verdict: 'beside', reason: 'It adds a relay next to the gate.' });
  assert.equal(parseVerdict('VERDICT: root\nChanges the rule.').verdict, 'root');
  assert.equal(parseVerdict('looks fine to me').verdict, 'unclear');
  assert.equal(parseVerdict('').verdict, 'unclear');
});
test('the prompt carries the cause, the test and a truncated diff', () => {
  const p = reviewPrompt({ cause: { rule: 'R', change: 'C', test: 'T' }, diff: 'x'.repeat(100000) });
  assert.match(p, /Cause: R/); assert.match(p, /Regression test named: T/); assert.ok(p.length < 45000);
});
test('it is reversible: one environment value or one file switches it off', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rv-')), 'off');
  process.env.TF_FIX_REVIEW_OFF_FILE = file; delete process.env.TERMFLEET_FIX_REVIEW;
  assert.equal(reviewEnabled(), true);
  fs.writeFileSync(file, ''); assert.equal(reviewEnabled(), false); fs.unlinkSync(file);
  process.env.TERMFLEET_FIX_REVIEW = 'off'; assert.equal(reviewEnabled(), false); delete process.env.TERMFLEET_FIX_REVIEW;
});
test('the command never fails or blocks: a missing, failing or slow reviewer is recorded as not-reviewed and exits 0', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-'));
  const slow = path.join(dir, 'codex'); fs.writeFileSync(slow, '#!/bin/sh\nsleep 5\n', { mode: 0o755 });
  const env = { ...process.env, TF_FIX_REVIEW_DIR: dir, TF_CODEX_BIN: slow, TF_FIX_REVIEW_MS: '300', TF_FIX_REVIEW_OFF_FILE: path.join(dir, 'none') };
  delete env.TERMFLEET_FIX_REVIEW;
  const head = execFileSync('git', ['log', '-1', '--format=%H', '--', 'scripts/lib/fix-proof.mjs'], { encoding: 'utf8' }).trim(); // a commit that changed code
  const r = spawnSync(process.execPath, ['scripts/review-fix.mjs', head], { env, encoding: 'utf8', timeout: 30000, cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..') });
  assert.equal(r.status, 0);
  const rec = JSON.parse(fs.readFileSync(path.join(dir, `${head}.json`), 'utf8'));
  assert.equal(rec.verdict, 'not-reviewed');
});
test('a working reviewer is recorded with its verdict', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf2-'));
  const ok = path.join(dir, 'codex'); fs.writeFileSync(ok, '#!/bin/sh\ncat >/dev/null\necho "VERDICT: root"\necho "Changes the rule."\n', { mode: 0o755 });
  const env = { ...process.env, TF_FIX_REVIEW_DIR: dir, TF_CODEX_BIN: ok, TF_FIX_REVIEW_OFF_FILE: path.join(dir, 'none') }; delete env.TERMFLEET_FIX_REVIEW;
  const head = execFileSync('git', ['log', '-1', '--format=%H', '--', 'scripts/lib/fix-proof.mjs'], { encoding: 'utf8' }).trim(); // a commit that changed code
  const r = spawnSync(process.execPath, ['scripts/review-fix.mjs', head], { env, encoding: 'utf8', timeout: 30000, cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..') });
  assert.equal(r.status, 0);
  const file = path.join(dir, `${head}.json`);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).verdict, 'root');
});
