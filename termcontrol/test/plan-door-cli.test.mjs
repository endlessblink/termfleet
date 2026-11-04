// S2.32: the command line is the only way tasks change; the file is rewritten from the database after every change; a hand edit is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const cli = new URL('../../scripts/plan-door.mjs', import.meta.url).pathname;
const setup = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-pd-'));
  const file = path.join(dir, 'tasks.md'); fs.writeFileSync(file, '# Tasks\n\n## Slice 2\n- [ ] S2.1 one\n- [ ] S2.2 two\n');
  const env = { ...process.env, PLAN_DOOR_DB: path.join(dir, 'tasks.db'), PLAN_DOOR_FILE: file, PLAN_DOOR_MASTER: path.join(dir, 'MASTER_PLAN.md'), PLAN_DOOR_CARRIED: path.join(dir, 'none.json') };
  fs.writeFileSync(env.PLAN_DOOR_CARRIED, '[]');
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { env, encoding: 'utf8' });
  return { file, run };
};
test('import, status, add and edit all go through the door and rewrite the file', () => {
  const { file, run } = setup();
  assert.equal(run('import').status, 0);
  assert.equal(run('status', 'S2.1', 'done').status, 1, 'unsupported completion has no verifier');
  assert.equal(run('status', 'S2.1', 'working').status, 0);
  assert.match(fs.readFileSync(file, 'utf8'), /- \[ \] S2\.1 one/);
  const add = run('add', '--section', 'Slice 2', '--prefix', 'S2', 'three');
  assert.match(add.stdout, /S2\.3/);
  assert.equal(run('edit', 'S2.2', 'two, with progress notes').status, 0);
  assert.match(fs.readFileSync(file, 'utf8'), /- \[ \] S2\.2 two, with progress notes\n- \[ \] S2\.3 three\n$/);
  assert.equal(run('check').status, 0);
  assert.match(fs.readFileSync(path.join(path.dirname(file), 'MASTER_PLAN.md'), 'utf8'), /\| S2-1 \| Slice 2 \| one \| Working \|/);
});
test('a hand edit of the generated file makes check fail and names the line, and nothing is overwritten without --force', () => {
  const { file, run } = setup(); run('import');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('S2.2 two', 'S2.2 two, edited by hand'));
  const c = run('check');
  assert.equal(c.status, 1); assert.match(c.stderr, /S2\.2/);
  assert.equal(run('status', 'S2.1', 'done').status, 1, 'refuses to overwrite a hand-edited file');
  assert.equal(run('import', '--force').status, 0, 'import --force adopts the edited file as the new truth');
  assert.equal(run('check').status, 0);
});
