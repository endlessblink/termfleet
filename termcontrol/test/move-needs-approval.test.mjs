import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { moveApproved } from '../bridge/move-approval.mjs';

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'appr-')), 'new-base-approved.json');
const write = (v) => fs.writeFileSync(file, JSON.stringify(v));
test('no approval record, no move', () => { assert.equal(moveApproved(file, 'aaaaaaaaaaaa'), false); });
test('an approval names the bots it covers, or all of them', () => {
  write({ approvedAt: '2026-11-01T09:00:00Z', screen: 'claude-fitted-v1', bots: ['aaaaaaaaaaaa'] });
  assert.equal(moveApproved(file, 'aaaaaaaaaaaa'), true); assert.equal(moveApproved(file, 'bbbbbbbbbbbb'), false);
  write({ approvedAt: '2026-11-01T09:00:00Z', screen: 'claude-fitted-v1', bots: '*' });
  assert.equal(moveApproved(file, 'bbbbbbbbbbbb'), true);
});
test('a record without a date or a named screen is not an approval', () => {
  write({ screen: 'x', bots: '*' }); assert.equal(moveApproved(file, 'aaaaaaaaaaaa'), false);
  write({ approvedAt: '2026-11-01T09:00:00Z', bots: '*' }); assert.equal(moveApproved(file, 'aaaaaaaaaaaa'), false);
  fs.writeFileSync(file, '{broken'); assert.equal(moveApproved(file, 'aaaaaaaaaaaa'), false);
});
