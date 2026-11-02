// Noam 2026-11-02 (R-22995, S2.32): one database is the source of truth for tasks; the old ledger imports into it exactly, and a replay gives the same answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore, importLedgerText, summarize } from '../bridge/task-store.mjs';
import { loadLedger, captureMessage, markItem, record } from '../bridge/requirements.mjs';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-store-'));
test('importing a ledger into the database gives the same item count and the same status counts as the ledger itself, and importing twice adds nothing', () => {
  const dir = tmp();
  const [a, b] = captureMessage({ text: 'make the finish row appear\n(1) one thing\n(2) another thing', project: 'termfleet', source: 'conv-s', askN: 1 }, { dir });
  const r = markItem({ status: 'answered', id: a.id, note: 'answered in chat for the test' }, { dir }); record(r.events, { dir });
  const text = fs.readFileSync(path.join(dir, 'ledger.jsonl'), 'utf8');
  const db = openStore(path.join(tmp(), 'tasks.db'));
  const first = importLedgerText(db, text);
  const expected = (() => { const { items } = loadLedger({ dir }); const st = {}; for (const it of items.values()) st[it.status] = (st[it.status] || 0) + 1; return { total: items.size, st }; })();
  const got = summarize(db);
  assert.equal(got.total, expected.total); assert.deepEqual(got.byStatus, expected.st);
  assert.equal(first.events, text.split('\n').filter(Boolean).length);
  const again = importLedgerText(db, text);
  assert.equal(again.events, 0, 'a second import adds no events');
  assert.equal(summarize(db).total, expected.total);
});
