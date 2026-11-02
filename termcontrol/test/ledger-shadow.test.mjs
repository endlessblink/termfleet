// S2.32 step 4 (shadow): every ledger write is ALSO written to the task database, so the database can be proven identical before it becomes the source.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore, summarize } from '../bridge/task-store.mjs';
import { captureMessage, markItem, record, loadLedger } from '../bridge/requirements.mjs';
test('with the shadow switched on for a ledger folder, each write lands in the database as well, and the two agree', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-sh-'));
  const dbFile = path.join(dir, 'shadow.db');
  process.env.TF_SHADOW_FOR_DIR = dir; process.env.TF_SHADOW_DB = dbFile;
  try {
    const [a] = captureMessage({ text: 'shadow check item', project: 'termfleet', source: 'conv-sh', askN: 1 }, { dir });
    const r = markItem({ status: 'answered', id: a.id, note: 'answered for the shadow test' }, { dir }); record(r.events, { dir });
    const lines = fs.readFileSync(path.join(dir, 'ledger.jsonl'), 'utf8').split('\n').filter(Boolean).length;
    const db = openStore(dbFile);
    assert.equal(summarize(db).events, lines, 'every event is in the database exactly once');
    assert.equal(loadLedger({ dir }).items.size, 1);
  } finally { delete process.env.TF_SHADOW_FOR_DIR; delete process.env.TF_SHADOW_DB; }
});
test('a broken database never stops a ledger write', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-sh2-'));
  process.env.TF_SHADOW_FOR_DIR = dir; process.env.TF_SHADOW_DB = '/nonexistent-dir/readonly/x.db';
  try {
    const [a] = captureMessage({ text: 'still written', project: 'termfleet', source: 'conv-sh2', askN: 1 }, { dir });
    assert.ok(a.id); assert.equal(loadLedger({ dir }).items.size, 1);
  } finally { delete process.env.TF_SHADOW_FOR_DIR; delete process.env.TF_SHADOW_DB; }
});
