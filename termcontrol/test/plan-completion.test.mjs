import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../bridge/task-store.mjs';
import { importTasksMd, renderTasksMd, renderImportedSource, setTaskStatus, editTask, appendTaskNote, addTask, taskList, ensureSchema, initializePlanAuthority, authorityInitialized } from '../bridge/task-door.mjs';
import { renderMasterPlan, parseTable } from '../../scripts/lib/plan-generate.mjs';
const text = '# Tasks\n\n## Slice 2\n- [ ] S2.1 first\n- [x] S2.2 legacy claim\n';
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-completion-'));
  const db = openStore(path.join(dir, 'plan.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  importTasksMd(db, text); return db;
}
test('direct Done rejects absent or agent-authored evidence without changing a task', t => {
  const db = fixture(t), before = renderTasksMd(db);
  for (const admission of [undefined, { passed: true }, JSON.parse('{"verified":true}')]) assert.throws(() => setTaskStatus(db, 'S2.1', 'done', { admission }), /evidence|admission|verifier/i);
  assert.equal(renderTasksMd(db), before);
});
test('checked imports are preserved historical claims, never current verified Done', t => {
  const db = fixture(t);
  assert.equal(taskList(db).find(row => row.id === 'S2.2').done, false);
  assert.notEqual(parseTable(renderMasterPlan(db)).find(row => row.id === 'S2-2').status, 'Done');
});
test('invalid status and multiline task injection reject without altering the source', t => {
  const db = fixture(t), before = renderTasksMd(db);
  assert.throws(() => setTaskStatus(db, 'S2.1', 'nonsense'), /status/i);
  assert.throws(() => editTask(db, 'S2.1', 'changed\n- [x] S2.9 injected'), /line/i);
  assert.throws(() => addTask(db, { section: 'Slice 2', prefix: 'S2', text: 'new\n- [x] S2.9 injected' }), /line/i);
  assert.equal(renderTasksMd(db), before);
});
test('duplicate canonical import identities reject atomically', t => {
  const db = fixture(t), before = renderTasksMd(db);
  assert.throws(() => importTasksMd(db, text + '- [x] S2.1 duplicate\n'), /duplicate/i);
  assert.equal(renderTasksMd(db), before);
});
test('scope edits advance applicability revision and reject stale mutation', t => {
  const db = fixture(t), before = taskList(db).find(row => row.id === 'S2.1');
  assert.ok(Number.isInteger(before.revision));
  editTask(db, 'S2.1', 'new scope', { expectedRevision: before.revision });
  const after = taskList(db).find(row => row.id === 'S2.1');
  assert.equal(after.scopeRevision, before.scopeRevision + 1);
  assert.throws(() => editTask(db, 'S2.1', 'stale', { expectedRevision: before.revision }), /revision|conflict/i);
});
test('identical mutation retries are idempotent and conflicting retries reject', t => {
  const db = fixture(t);
  const first = addTask(db, { section: 'Slice 2', prefix: 'S2', text: 'one addition' }, { operationId: 'addition-1' });
  assert.equal(addTask(db, { section: 'Slice 2', prefix: 'S2', text: 'one addition' }, { operationId: 'addition-1' }), first);
  assert.throws(() => addTask(db, { section: 'Slice 2', prefix: 'S2', text: 'different' }, { operationId: 'addition-1' }), /operation|retry|conflict/i);
});
test('carried assertion fields cannot grant current Done and aliases remain stable', t => {
  const db = fixture(t), carried = [{ id: 'odd item', title: 'legacy', class: 'DONE', state: 'Done' }];
  const first = parseTable(renderMasterPlan(db, { carried })); assert.notEqual(first.at(-1).status, 'Done');
  const id = first.at(-1).id; addTask(db, { section: 'Slice 2', prefix: 'S2', text: 'unrelated' });
  assert.equal(parseTable(renderMasterPlan(db, { carried })).at(-1).id, id);
});
test('legacy readers are conservative without silently migrating the store', t => {
  const db = fixture(t), legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-legacy-plan-'));
  const legacy = openStore(path.join(legacyDir, 'legacy.db'));
  t.after(() => { legacy.close(); fs.rmSync(legacyDir, { recursive: true, force: true }); });
  ensureSchema(legacy);
  legacy.prepare('INSERT INTO plan_lines VALUES(1,?,?,?,?,?)').run('task', 'S2.1', 1, 'Slice 2', '- [x] S2.1 historical');
  const before = legacy.prepare('SELECT sql FROM sqlite_master ORDER BY name').all();
  assert.equal(taskList(legacy)[0].done, false);
  assert.match(renderTasksMd(legacy), /- \[ \] S2.1 historical/);
  assert.equal(authorityInitialized(legacy), false);
  assert.deepEqual(legacy.prepare('SELECT sql FROM sqlite_master ORDER BY name').all(), before);
  initializePlanAuthority(legacy);
  assert.equal(taskList(legacy)[0].legacyChecked, true);
  assert.equal(renderImportedSource(legacy), '- [x] S2.1 historical');
  assert.ok(db);
});
test('two connections reject stale revisions while notes retain scope and removed history survives import', t => {
  const db = fixture(t), file = db.prepare('PRAGMA database_list').get().file, other = openStore(file);
  t.after(() => other.close());
  const original = taskList(db).find(row => row.id === 'S2.1');
  appendTaskNote(other, original.id, 'progress only', { expectedRevision: original.revision });
  const noted = taskList(db).find(row => row.id === original.id);
  assert.equal(noted.scopeRevision, original.scopeRevision);
  assert.equal(noted.revision, original.revision + 1);
  assert.throws(() => editTask(db, original.id, 'stale scope', { expectedRevision: original.revision }), /revision/);
  importTasksMd(db, '# Tasks\n## Slice 2\n- [ ] S2.2 remaining\n');
  assert.equal(db.prepare('SELECT active FROM plan_authority WHERE task_id=?').get(original.id).active, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM plan_operations WHERE task_id='S2.1'").get().n, 1);
});
test('forced reimports preserve legacy evidence without duplicating generated annotations', t => {
  const db = fixture(t), generated = renderTasksMd(db, { generation: 10 });
  importTasksMd(db, generated);
  const again = renderTasksMd(db, { generation: 11 });
  assert.equal((again.match(/historical checked claim/g) || []).length, 1);
  assert.equal((again.match(/termfleet-plan-generation/g) || []).length, 1);
  assert.equal(taskList(db).find(row => row.id === 'S2.2').legacyChecked, true);
  assert.equal(taskList(db).find(row => row.id === 'S2.2').done, false);
});
