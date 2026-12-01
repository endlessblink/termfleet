import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectSyntheticReceipts, invalidateReviewedSyntheticReceipts, CLEANUP_WINDOW } from '../scripts/lib/owner-word-test-cleanup.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'receipt-cleanup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'receipts.jsonl');
  const other = { id: 'owner', botId: 'real', bot: 'Other bot', text: 'Unrelated private fixture', at: CLEANUP_WINDOW.from + 1, sig: 'a'.repeat(64) };
  const rows = [other, ...[1, 2, 3].map(n => ({ id: `test-${n}`, botId: `probe-${n}`, bot: 'Recovery probe', text: 'Calculate six times seven.', at: CLEANUP_WINDOW.from + n, sig: 'b'.repeat(64) })),
    ...['cancelled', 'blocked'].map(state => ({ id: `dead-${state}`, botId: `probe-${state}`, bot: `Dead${state}`, text: 'hello', at: CLEANUP_WINDOW.from + 4, sig: 'c'.repeat(64) }))];
  fs.writeFileSync(file, rows.map(JSON.stringify).join('\n') + '\n', { mode: 0o600 });
  return { file, other };
}
test('invalidates only reviewed test signatures and preserves unrelated rows and later appends', t => {
  const { file, other } = fixture(t), review = inspectSyntheticReceipts(file);
  assert.ok(!JSON.stringify(review).includes(other.text));
  assert.ok(!JSON.stringify(review).includes('b'.repeat(64)));
  const appended = JSON.stringify({ ...other, id: 'new-owner', text: 'A concurrent append' }) + '\n';
  fs.appendFileSync(file, appended);
  const receipt = invalidateReviewedSyntheticReceipts(review);
  assert.equal(receipt.unrelatedOriginalBytesPreserved, true);
  const after = fs.readFileSync(file, 'utf8');
  assert.ok(after.startsWith(JSON.stringify(other) + '\n')); assert.ok(after.endsWith(appended));
  const rows = after.trim().split('\n').map(JSON.parse);
  assert.ok(rows.slice(1, 6).every(row => !Object.hasOwn(row, 'sig') && Object.hasOwn(row, 'rev')));
  const again = invalidateReviewedSyntheticReceipts(inspectSyntheticReceipts(file));
  assert.deepEqual(again.invalidatedIds, ['test-1', 'test-2', 'test-3', 'dead-cancelled', 'dead-blocked']);
});
test('changed receipts, ambiguous count, symlink and replaced inode refuse mutation', t => {
  const { file } = fixture(t), review = inspectSyntheticReceipts(file);
  const original = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, original.replace('test-1', 'test-X'));
  assert.throws(() => invalidateReviewedSyntheticReceipts(review), /changed since inspection/);
  fs.writeFileSync(file, original.replace('Recovery probe', 'Different name'));
  assert.throws(() => inspectSyntheticReceipts(file), /exactly five/);
  fs.writeFileSync(file, original);
  fs.renameSync(file, `${file}.old`); fs.writeFileSync(file, original, { mode: 0o600 });
  assert.throws(() => invalidateReviewedSyntheticReceipts(review));
  fs.symlinkSync(file, `${file}.link`);
  assert.throws(() => inspectSyntheticReceipts(`${file}.link`));
});
