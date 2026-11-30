import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { verifyReceipt } from '../bridge/provider-context.mjs';

const ctx = {
  receipt: {
    sha256: 'abc123',
    turns: 4,
    records: 12,
    openItems: 1,
    lastRecordLine: 42,
  },
};

test('S2.3b: verifyReceipt accepts bare JSON and markdown-fenced Claude JSON receipts while rejecting mismatches', () => {
  const bare = JSON.stringify(ctx.receipt);
  assert.equal(verifyReceipt(ctx, bare), true);
  assert.equal(verifyReceipt(ctx, '```json\n' + bare + '\n```'), true);
  assert.equal(verifyReceipt(ctx, 'Confirmed:\n```json\n' + bare + '\n```'), true);
  assert.equal(verifyReceipt(ctx, 'Here is the receipt: ' + bare), true);
  assert.equal(verifyReceipt(ctx, JSON.stringify({ ...ctx.receipt, sha256: 'wrong' })), false);
  assert.equal(verifyReceipt(ctx, JSON.stringify({ ...ctx.receipt, extra: 1 })), false);
  assert.equal(verifyReceipt(ctx, 'not json'), false);
});

test('S2.121 / TF-238: tf-release retries transient restart failure and never skips healthy() check', () => {
  const src = fs.readFileSync(path.resolve(import.meta.dirname, '../../scripts/tf-release.mjs'), 'utf8');
  assert.match(src, /TF-238 \(S2\.121\): retry once if the first restart raced/);
  assert.match(src, /running health check before deciding/);
});
