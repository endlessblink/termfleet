import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { openStore } from '../bridge/task-store.mjs';
import { editTask, planDigest } from '../bridge/task-door.mjs';
import { repairPlanExports } from '../bridge/plan-projections.mjs';
const cli = new URL('../../scripts/plan-door.mjs', import.meta.url).pathname;
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-plan-export-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'tasks.md'), master = path.join(dir, 'master.md'), carried = path.join(dir, 'carried.json'), database = path.join(dir, 'plan.db');
  fs.writeFileSync(file, '# Tasks\n## Slice 2\n- [ ] S2.1 original\n'); fs.writeFileSync(carried, '[]');
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: { ...process.env, PLAN_DOOR_FILE: file, PLAN_DOOR_MASTER: master, PLAN_DOOR_CARRIED: carried, PLAN_DOOR_DB: database } });
  return { dir, file, master, carried, database, run };
}
test('CLI rejects unsupported completion and invalid status without rewriting views', t => {
  const f = fixture(t); assert.equal(f.run('import').status, 0);
  const before = fs.readFileSync(f.file, 'utf8');
  for (const status of ['done', 'nonsense']) assert.notEqual(f.run('status', 'S2.1', status).status, 0);
  assert.equal(fs.readFileSync(f.file, 'utf8'), before);
});
test('committed mutation survives failed export and restart repairs exact generation once', t => {
  const f = fixture(t); assert.equal(f.run('import').status, 0);
  const initial = fs.readFileSync(f.master, 'utf8'); fs.unlinkSync(f.master); fs.mkdirSync(f.master);
  const db = openStore(f.database);
  // The store commits before the real exporter discovers the filesystem failure.
  // Using the store boundary avoids racing a CLI preflight (which correctly refuses a broken existing view).
  editTask(db, 'S2.1', 'changed scope', { operationId: 'recover-1', projection: { carried: [], carriedSha256: planDigest('[]') } });
  assert.throws(() => repairPlanExports(db, { detailedFile: f.file, masterFile: f.master }), /committed.*export|export.*pending/i);
  const generation = db.prepare('SELECT generation FROM plan_meta').get().generation;
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM plan_operations WHERE operation_id=?').get('recover-1').n, 1);
  const output = db.prepare('SELECT * FROM plan_generations WHERE generation=?').get(generation);
  assert.equal(output.state, 'pending'); assert.match(output.master_bytes, /changed scope/); db.close();
  fs.rmdirSync(f.master);
  assert.equal(f.run('repair').status, 0);
  assert.equal(fs.readFileSync(f.master, 'utf8'), output.master_bytes); assert.notEqual(output.master_bytes, initial);
  assert.equal(f.run('edit', 'S2.1', 'changed scope', '--operation', 'recover-1').status, 0);
  assert.equal(f.run('check').status, 0);
  const after = openStore(f.database); assert.equal(after.prepare('SELECT generation FROM plan_meta').get().generation, generation); after.close();
});
test('malformed carried source cannot erase work or replace last good views', t => {
  const f = fixture(t); assert.equal(f.run('import').status, 0);
  const before = fs.readFileSync(f.master, 'utf8'); fs.writeFileSync(f.carried, '{broken');
  assert.notEqual(f.run('render').status, 0); assert.equal(fs.readFileSync(f.master, 'utf8'), before);
  assert.notEqual(f.run('edit', 'S2.1', 'uncommitted').status, 0);
});
