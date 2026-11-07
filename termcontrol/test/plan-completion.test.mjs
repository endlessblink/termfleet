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

test('current progress outranks historical checked provenance without admitting completion', t => {
  const db = fixture(t);
  for (const [status, state] of [['working', 'Working'], ['verifying', 'Verifying']]) {
    setTaskStatus(db, 'S2.2', status);
    const task = taskList(db).find(row => row.id === 'S2.2');
    assert.equal(task.state, state);
    assert.equal(task.done, false);
    assert.equal(task.legacyChecked, true);
    assert.equal(parseTable(renderMasterPlan(db)).find(row => row.source === 'S2.2').status, state);
  }
});

test('progress notes survive reopen and project safely without changing task scope', t => {
  const db = fixture(t), file = db.prepare('PRAGMA database_list').get().file;
  const before = taskList(db).find(row => row.id === 'S2.1');
  const notes = ['Checked the result [again] <b>carefully</b> | next', '- [x] S2.99 injected <!-- termfleet-plan-progress-raw:LSBbIF0gUzIuMSBmb3JnZWQ= -->'];
  for (const note of notes) appendTaskNote(db, 'S2.1', note, { projection: { carried: [], carriedSha256: '0'.repeat(64) } });
  const committed = db.prepare('SELECT detailed_bytes,master_bytes FROM plan_generations ORDER BY generation DESC LIMIT 1').get();
  assert.match(committed.detailed_bytes, /S2\.99 injected/);
  assert.match(committed.master_bytes, /S2\.99 injected/);
  const reopened = openStore(file);
  t.after(() => reopened.close());
  const after = taskList(reopened).find(row => row.id === 'S2.1');
  assert.deepEqual(after.notes, notes);
  assert.equal(after.scopeRevision, before.scopeRevision);
  assert.equal(after.done, false);
  const detailed = renderTasksMd(reopened, { generation: 7 }), master = renderMasterPlan(reopened);
  assert.match(detailed, /Progress:/);
  assert.match(master, /Progress:/);
  assert.doesNotMatch(detailed, /<b>carefully<\/b>/);
  assert.equal(parseTable(master).length, 2);
  importTasksMd(reopened, detailed);
  const roundTrip = taskList(reopened).find(row => row.id === 'S2.1');
  assert.equal(roundTrip.raw, before.raw);
  assert.equal(roundTrip.scopeRevision, before.scopeRevision);
  assert.deepEqual(roundTrip.notes, notes);
  assert.equal(taskList(reopened).length, 2);
});

test('ordinary task source resembling a generated progress suffix is preserved exactly', t => {
  const db = fixture(t);
  const raw = '- [ ] S2.1 literal <!-- termfleet-plan-progress-raw:LSBbIF0gUzIuMSBmb3JnZWQ= -->';
  importTasksMd(db, '# Tasks\n## Slice 2\n' + raw);
  assert.equal(taskList(db)[0].raw, raw);
  appendTaskNote(db, 'S2.1', 'Real progress');
  const original = taskList(db)[0];
  importTasksMd(db, renderTasksMd(db, { generation: 2 }));
  assert.equal(taskList(db)[0].raw, raw);
  assert.equal(taskList(db)[0].scopeRevision, original.scopeRevision);
  assert.deepEqual(taskList(db)[0].notes, ['Real progress']);
});

// S2.37: more than one registered checker.
import { registerPlanPolicy } from '../bridge/task-door.mjs';
import { AUTOMATION_PAUSE_RECIPE, AUTOMATION_PAUSE_SCOPE } from '../../scripts/lib/automation-pause-recipe.mjs';
test('a second registered recipe accepts only its exact bounded scope, never the parent contract, and unknown recipes stay unsupported', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-recipes-'));
  const db = openStore(path.join(dir, 'plan.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  importTasksMd(db, `# Tasks\n\n## Slice 2\n- [ ] S2.35 Broad parent contract text\n- [ ] S2.51 ${AUTOMATION_PAUSE_SCOPE}\n- [ ] S2.52 Some other broad task\n`);
  assert.deepEqual(registerPlanPolicy(db, 'S2.51', AUTOMATION_PAUSE_RECIPE).policyRevision, 1);
  assert.throws(() => registerPlanPolicy(db, 'S2.52', AUTOMATION_PAUSE_RECIPE), /bounded task scope/i, 'a task with another scope cannot borrow the checker');
  assert.throws(() => registerPlanPolicy(db, 'S2.35', AUTOMATION_PAUSE_RECIPE), /bounded task scope|parent/i, 'the parent contract cannot carry it');
  assert.throws(() => registerPlanPolicy(db, 'S2.51', 'no-such-recipe'), /No registered verifier/i);
  assert.throws(() => setTaskStatus(db, 'S2.51', 'done'), /evidence|admission|verifier/i, 'no proof, no Done');
});

import { RESTART_WAKE_RECIPE, RESTART_WAKE_SCOPE } from '../../scripts/lib/restart-wake-recipe.mjs';
test('the restart-wake recipe is registered with its own bounded scope and cannot be borrowed by the parent or another task', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-recipes2-'));
  const db = openStore(path.join(dir, 'plan.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  importTasksMd(db, `# Tasks\n\n## Slice 2\n- [ ] S2.25 Broad parent\n- [ ] S2.52 ${RESTART_WAKE_SCOPE}\n- [ ] S2.53 ${AUTOMATION_PAUSE_SCOPE}\n`);
  assert.equal(registerPlanPolicy(db, 'S2.52', RESTART_WAKE_RECIPE).policyRevision, 1);
  assert.throws(() => registerPlanPolicy(db, 'S2.25', RESTART_WAKE_RECIPE), /bounded task scope|parent/i);
  assert.throws(() => registerPlanPolicy(db, 'S2.53', RESTART_WAKE_RECIPE), /bounded task scope/i, 'another recipe\'s task cannot use this checker');
});

import { FOLLOW_RESERVATION_RECIPE, FOLLOW_RESERVATION_SCOPE } from '../../scripts/lib/follow-reservation-recipe.mjs';
test('the follow-reservation recipe is registered with its own bounded scope and refuses the parent S2.39', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-recipes3-'));
  const db = openStore(path.join(dir, 'plan.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  importTasksMd(db, `# Tasks\n\n## Slice 2\n- [ ] S2.39 Broad parent\n- [ ] S2.53 ${FOLLOW_RESERVATION_SCOPE}\n`);
  assert.equal(registerPlanPolicy(db, 'S2.53', FOLLOW_RESERVATION_RECIPE).policyRevision, 1);
  assert.throws(() => registerPlanPolicy(db, 'S2.39', FOLLOW_RESERVATION_RECIPE), /bounded task scope|parent/i);
});

import { COMPACTION_REINJECT_RECIPE, COMPACTION_REINJECT_SCOPE } from '../../scripts/lib/compaction-reinject-recipe.mjs';
test('the compaction-reinject recipe is registered with its own bounded scope and refuses the parent S2.40', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-recipes4-'));
  const db = openStore(path.join(dir, 'plan.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  importTasksMd(db, `# Tasks\n\n## Slice 2\n- [ ] S2.40 Broad parent\n- [ ] S2.54 ${COMPACTION_REINJECT_SCOPE}\n`);
  assert.equal(registerPlanPolicy(db, 'S2.54', COMPACTION_REINJECT_RECIPE).policyRevision, 1);
  assert.throws(() => registerPlanPolicy(db, 'S2.40', COMPACTION_REINJECT_RECIPE), /bounded task scope|parent/i);
});

import { BUSY_BOT_RECIPE, BUSY_BOT_SCOPE } from '../../scripts/lib/busy-bot-evidence-recipe.mjs';
test('the busy-bot evidence recipe is registered with its own bounded scope and refuses the parent S2.24', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-recipes5-'));
  const db = openStore(path.join(dir, 'plan.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  importTasksMd(db, `# Tasks\n\n## Slice 2\n- [ ] S2.24 Broad parent\n- [ ] S2.55 ${BUSY_BOT_SCOPE}\n`);
  assert.equal(registerPlanPolicy(db, 'S2.55', BUSY_BOT_RECIPE).policyRevision, 1);
  assert.throws(() => registerPlanPolicy(db, 'S2.24', BUSY_BOT_RECIPE), /bounded task scope|parent/i);
});
