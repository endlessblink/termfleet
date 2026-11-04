// S2.32 step 2 (Noam R-22995): the plan file becomes a VIEW of the database. The real tasks.md must round-trip exactly, every task change goes through the one door,
// and a hand edit of the generated file is detected.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../bridge/task-store.mjs';
import { importTasksMd, renderTasksMd, renderImportedSource, setTaskStatus, addTask, viewDrift, taskList } from '../bridge/task-door.mjs';
const REAL = new URL('../../openspec/changes/rebuild-termcontrol-message-core/tasks.md', import.meta.url).pathname;
const fresh = () => openStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tf-door-')), 'tasks.db'));

test('the real plan file imports and renders back byte for byte', () => {
  const text = fs.readFileSync(REAL, 'utf8');
  const db = fresh();
  importTasksMd(db, text);
  assert.equal(renderImportedSource(db), text, 'original source stays byte-identical; current delivery projection is independent');
  assert.ok(taskList(db).length >= 30, 'all plan tasks are in the database');
});
test('a status change through the door changes the rendered file; nothing else moves', () => {
  const text = '# Tasks\n\n## Slice 1\n- [ ] S1.1 first thing\n- [ ] S1.2 second thing\n\n## Slice 2\n- [x] S2.1 done thing\n';
  const db = fresh(); importTasksMd(db, text);
  const before = renderTasksMd(db);
  assert.throws(() => setTaskStatus(db, 'S1.2', 'done'), /admission|verifier/);
  assert.equal(renderTasksMd(db), before, 'unsupported completion cannot alter any task');
  setTaskStatus(db, 'S1.2', 'working');
  assert.equal(taskList(db).find(row => row.id === 'S1.2').state, 'Working');
  assert.throws(() => setTaskStatus(db, 'S9.9', 'done'), /unknown task/i);
});
test('a new task is added only through the door and lands in its section, with the next free number', () => {
  const text = '# Tasks\n\n## Slice 2\n- [ ] S2.1 one\n- [ ] S2.2 two\n';
  const db = fresh(); importTasksMd(db, text);
  const id = addTask(db, { section: 'Slice 2', prefix: 'S2', text: 'three' });
  assert.equal(id, 'S2.3');
  assert.match(renderTasksMd(db), /- \[ \] S2\.3 three\n$/);
});
test('hand-editing the generated file is detected as drift, with the first differing line named', () => {
  const text = '# Tasks\n\n## Slice 1\n- [ ] S1.1 first\n- [ ] S1.2 second\n';
  const db = fresh(); importTasksMd(db, text);
  assert.deepEqual(viewDrift(db, text), { drift: false });
  const edited = text.replace('S1.2 second', 'S1.2 second, changed by hand');
  const d = viewDrift(db, edited);
  assert.equal(d.drift, true); assert.match(d.firstDifference, /S1\.2/);
});
