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

test('a plain terminal runs its task file as the command itself, never as a "Read <file>" pointer', () => {
  const root = fs.mkdtempSync(path.join(path.dirname(new URL(import.meta.url).pathname), '.tmp-shell-task-'));
  try {
    const file = path.join(root, 'task.md');
    fs.writeFileSync(file, "if [ -r '/x/termfleet.bash' ]; then exec bash --rcfile '/x/termfleet.bash' -i; else clear; fi\n");
    const fail = (message) => { throw new Error(message); };
    const shell = resolveTask({ 'task-file': file, provider: 'shell', 'as-command': true, title: 'paper · new shell' }, { root, fail, usage: '' });
    assert.equal(shell.task, "if [ -r '/x/termfleet.bash' ]; then exec bash --rcfile '/x/termfleet.bash' -i; else clear; fi");
    assert.equal(shell.title, 'paper · new shell');
    const agent = resolveTask({ 'task-file': file, provider: 'codex', title: 'paper · new codex' }, { root, fail, usage: '' });
    assert.match(agent.task, /^Goal: paper · new codex\nFull instructions: Read /, 'agents keep the private-file pointer');
    const unmarked = resolveTask({ 'task-file': file, provider: 'shell', title: 'paper · new shell' }, { root, fail, usage: '' });
    assert.match(unmarked.task, /Read /, 'only the phone launch marks its file as the command');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('the phone marks a Terminal launch file as the command itself, and only for a plain terminal', async () => {
  const { projectLaunchArgs } = await import('../bridge/projects.mjs');
  const { spawnArgs } = await import('../bridge/spawn.mjs');
  const project = { id: 'p', name: 'paper', cwd: '/synthetic/paper' };
  assert.ok(projectLaunchArgs(project, 'shell', '/x/t.md').includes('--as-command'));
  assert.ok(!projectLaunchArgs(project, 'codex', '/x/t.md').includes('--as-command'));
  assert.ok(spawnArgs({ project: 'paper', cwd: '/synthetic/paper' }, 'shell', '/x/t.md').includes('--as-command'));
  assert.ok(!spawnArgs({ project: 'paper', cwd: '/synthetic/paper' }, 'claude', '/x/t.md').includes('--as-command'));
});
