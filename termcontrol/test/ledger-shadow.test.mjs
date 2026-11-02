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

// The shadow must never add noise to the commands bots run: importing the ledger code and writing to it prints nothing on stderr.
import { spawnSync } from 'node:child_process';
test('writing the ledger from a fresh process prints nothing on stderr, even with the shadow on', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-sh3-'));
  const code = `import { captureMessage } from ${JSON.stringify(new URL('../bridge/requirements.mjs', import.meta.url).href)}; captureMessage({ text: 'quiet check', project: 'p', source: 's', askN: 1 }, { dir: ${JSON.stringify(dir)} });`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TF_SHADOW_FOR_DIR: dir, TF_SHADOW_DB: path.join(dir, 's.db') }, encoding: 'utf8' });
  assert.equal(r.status, 0); assert.equal(r.stderr, '');
  assert.ok(fs.existsSync(path.join(dir, 's.db')), 'and the database copy was still written');
});
