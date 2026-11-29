import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { openStore } from '../bridge/task-store.mjs';
import { importTasksMd, setTaskStatus, taskList, editTask, appendTaskNote } from '../bridge/task-door.mjs';
import { consumeOwnerReportAdmission } from '../bridge/plan-completion.mjs';
const verification = 'node --test: 6/6 passed; npm run build: passed';
const proof = { verification, commit: 'de51cd39', actor: 'codex:test-session' };
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-agent-proof-'));
  const file = path.join(dir, 'plan.db'), db = openStore(file);
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  importTasksMd(db, '# Tasks\n## Slice 2\n- [x] S2.129 tooltip\n- [ ] S2.113 map\n- [ ] S2.123 board\n');
  return { dir, file, db };
}
test('unregistered tasks reach Done with scoped agent proof and preserve it on reopen', t => {
  const { db } = fixture(t);
  let done;
  assert.doesNotThrow(() => { done = setTaskStatus(db, 'S2.129', 'done', proof); });
  assert.equal(taskList(db)[0].state, 'Done');
  assert.equal(done.evidence.kind, 'agent-verification');
  assert.equal(done.evidence.actor, proof.actor); assert.equal(done.evidence.commit, proof.commit);
  assert.equal(done.evidence.verification, verification); assert.ok(Number.isFinite(done.evidence.verifiedAt));
  assert.throws(() => consumeOwnerReportAdmission(db, {}, {}, done.evidence), /admission/);
  assert.throws(() => setTaskStatus(db, 'S2.129', 'open', { actor: proof.actor }), /reason/i);
  const reopened = setTaskStatus(db, 'S2.129', 'open', { reason: 'edge case found', actor: proof.actor });
  assert.equal(taskList(db)[0].state, 'Planned');
  assert.equal(taskList(db)[0].legacyChecked, true);
  assert.equal(reopened.reason, 'edge case found'); assert.equal(reopened.actor, proof.actor); assert.ok(reopened.at > 0);
  const history = db.prepare('SELECT before_json,result_json FROM plan_operations WHERE task_id=? ORDER BY generation').all('S2.129');
  assert.deepEqual(JSON.parse(JSON.parse(history.at(-1).before_json).completion_json), done.evidence);
  assert.equal(JSON.parse(history[0].result_json).evidence.commit, proof.commit);
  setTaskStatus(db, 'S2.129', 'open');
  assert.equal(taskList(db)[0].state, 'Planned');
  setTaskStatus(db, 'S2.129', 'done', proof);
  setTaskStatus(db, 'S2.129', 'working', { reason: 'regression repair', actor: proof.actor });
  assert.equal(taskList(db)[0].state, 'Working');
  setTaskStatus(db, 'S2.129', 'open');
  assert.equal(taskList(db)[0].state, 'Planned');
});
test('an unavailable optional recipe does not override explicit reopened states', t => {
  const { db } = fixture(t);
  db.prepare('UPDATE plan_authority SET policy_revision=99 WHERE task_id=?').run('S2.129');
  for (const [status, state] of [['open', 'Planned'], ['working', 'Working']]) {
    setTaskStatus(db, 'S2.129', 'done', proof);
    setTaskStatus(db, 'S2.129', status, { reason: 'regression found', actor: proof.actor });
    assert.equal(taskList(db)[0].state, state);
  }
});
test('missing proof, missing commit and conflicting operation retries refuse atomically', t => {
  const { db } = fixture(t);
  for (const options of [{}, { ...proof, verification: '' }, { ...proof, commit: '' }, { ...proof, verification: 'one\ntwo' }])
    assert.throws(() => setTaskStatus(db, 'S2.129', 'done', options));
  const options = { ...proof, operationId: 'complete-1' };
  const first = setTaskStatus(db, 'S2.129', 'done', options);
  assert.deepEqual(setTaskStatus(db, 'S2.129', 'done', options), first);
  assert.throws(() => setTaskStatus(db, 'S2.129', 'done', { ...options, commit: 'abcdef12' }), /retry/);
});
test('progress notes preserve agent completion while scope edits invalidate it', t => {
  const { db } = fixture(t); setTaskStatus(db, 'S2.129', 'done', proof);
  appendTaskNote(db, 'S2.129', 'Noam has not tried this yet.');
  assert.equal(taskList(db)[0].done, true);
  editTask(db, 'S2.129', 'expanded acceptance scope');
  assert.equal(taskList(db)[0].done, false);
  assert.equal(taskList(db)[0].state, 'Verifying');
});
test('real CLI writes Done and both reopen states immediately to exported projections', t => {
  const { dir } = fixture(t);
  const detail = path.join(dir, 'tasks.md'), master = path.join(dir, 'MASTER_PLAN.md'), carried = path.join(dir, 'carried.json');
  fs.writeFileSync(carried, '[]');
  fs.writeFileSync(detail, '# Tasks\n## Slice 2\n- [x] S2.129 tooltip\n');
  const env = { ...process.env, PLAN_DOOR_DB: path.join(dir, 'cli.db'), PLAN_DOOR_FILE: detail, PLAN_DOOR_MASTER: master, PLAN_DOOR_CARRIED: carried, CODEX_THREAD_ID: 'test-cli-session' };
  const cli = (...args) => spawnSync(process.execPath, [new URL('../../scripts/plan-door.mjs', import.meta.url).pathname, ...args], { env, encoding: 'utf8' });
  const imported = cli('import'); assert.equal(imported.status, 0, imported.stderr);
  const db = openStore(env.PLAN_DOOR_DB); t.after(() => db.close());
  assert.notEqual(cli('status', 'S2.129', 'done').status, 0);
  const done = () => { const r = cli('status', 'S2.129', 'done', '--verification', verification, '--commit', proof.commit); assert.equal(r.status, 0, r.stderr); };
  done();
  assert.match(fs.readFileSync(detail, 'utf8'), /- \[x\] S2\.129/);
  assert.match(fs.readFileSync(master, 'utf8'), /\| Done \|/);
  for (const status of ['open', 'working']) {
    const r = cli('status', 'S2.129', status, '--reason', 'new failure found'); assert.equal(r.status, 0, r.stderr);
    assert.match(fs.readFileSync(detail, 'utf8'), /- \[ \] S2\.129/);
    assert.equal(taskList(db)[0].state, status === 'open' ? 'Planned' : 'Working');
    assert.equal(cli('check').status, 0); done();
  }
});
