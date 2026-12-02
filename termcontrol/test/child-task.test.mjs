import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolveTask, stageChildTask } from '../../scripts/lib/child-task.mjs';

function fixture(t) {
  const root = fs.mkdtempSync('/tmp/tf-ct-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, fail: message => { throw Error(message); }, usage: 'private fixture' };
}

test('inline transport normalization preserves the exact supplied instructions separately', t => {
  const f = fixture(t), fullTask = ' \nDo the exact task.\n\t';
  const result = resolveTask({ task: fullTask }, f);
  assert.equal(result.task, fullTask.trim());
  assert.equal(result.fullTask, fullTask);
});

for (const staged of [false, true]) test(`${staged ? 'existing staged' : 'external'} task file retains every input byte`, t => {
  const f = fixture(t), fullTask = '  # Private task\n' + 'preserve all lines\n'.repeat(300) + '\t\n';
  const file = staged ? stageChildTask(fullTask, f.root) : path.join(f.root, 'task.md');
  if (!staged) fs.writeFileSync(file, fullTask);
  const result = resolveTask({ 'task-file': file, goal: 'Private task' }, f);
  assert.equal(result.fullTask, fullTask);
  assert.match(result.task, /^Goal: Private task\nFull instructions: Read /);
  if (staged) assert.ok(result.task.includes(file), 'The existing receipt path remains unchanged.');
});

test('thin and invalid task inputs keep their existing refusal', t => {
  const f = fixture(t), file = path.join(f.root, 'handoff.md');
  fs.writeFileSync(file, 'Too thin.');
  assert.throws(() => resolveTask({ dropoff: file }, f), /only 9 characters/);
  assert.throws(() => resolveTask({ task: ' ', 'task-file': file }, f), /exactly one/);
  assert.throws(() => resolveTask({ task: ' ' }, f), /empty/);
});
