import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../bridge/task-store.mjs';
import { importTasksMd, renderTasksMd, addTask, taskList } from '../bridge/task-door.mjs';

// A section followed by another section: every add used to go halfway between the last task and the next
// section's first line, so after ~50 adds there was no room left and the plan refused ("UNIQUE constraint
// failed: plan_lines.pos", 9 Nov). The door must keep room however many tasks are added.
test('adding 120 tasks to the section before another section never runs out of room and keeps order', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-addmany-'));
  const db = openStore(path.join(dir, 'plan.db'));
  t.after(() => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  importTasksMd(db, '# Tasks\n\n## Slice 2\n- [ ] S2.1 first\n\n## Slice 3\n- [ ] S3.1 later\n');
  const ids = [];
  let failure = null;
  try { for (let n = 0; n < 120; n++) ids.push(addTask(db, { section: 'Slice 2', prefix: 'S2', text: `task number ${n}` })); } catch (error) { failure = error.message; }
  assert.equal(failure, null, 'every add is accepted');
  const order = taskList(db).map((row) => row.id);
  assert.deepEqual(order.filter((id) => id.startsWith('S2.')), ['S2.1', ...ids]);
  assert.equal(order.at(-1), 'S3.1');
  assert.match(renderTasksMd(db), /S2\.121 task number 119[\s\S]*## Slice 3/);
});
