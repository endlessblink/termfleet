import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auditWorkingPanes, recordStatusTruth } from '../bridge/status-truth.mjs';

const NOW = 100_000_000;
const live = (extra = {}) => ({ id: 'p', turn: 'working', alive: true, providerPresence: { state: 'present' }, updatedAt: NOW - 1000, ...extra });

test('S2.65: a working pane with a live process and recent activity is clean', () => {
  assert.deepEqual(auditWorkingPanes([live()], { now: NOW }).violations, []);
});
test('S2.65: working but silent too long without a running tool is named; a long running tool is not; an unconfirmed pane is not counted as working', () => {
  const a = auditWorkingPanes([live({ id: 'a', alive: null }), live({ id: 'b', updatedAt: NOW - 45 * 60_000 }), live({ id: 'c', updatedAt: NOW - 45 * 60_000, pendingTools: true })], { now: NOW });
  assert.equal(a.working, 2, 'the unconfirmed pane is not working');
  assert.deepEqual(a.violations, [{ id: 'b', reason: 'working-but-silent' }]);
});
test('S2.65: the audit is written to a file on every call', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tf-truth-')), 'status-truth.json');
  recordStatusTruth([live()], { now: NOW, file });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).working, 1);
});
