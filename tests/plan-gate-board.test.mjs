// S2.123 phase 4. 28 Nov 18:05: a stash in the main checkout took exceptions.md's uncommitted lines (E-21..E-27), and every agent's
// plan gate refused work Noam had approved, because the gate read that working file. And plan-active.json is one file for all agents:
// whoever named a task last named it for everyone. The gates now read the project board (where no stash reaches) and the plan
// database, and the active task belongs to the worktree it was named in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
// Fenced: whatever version of the gate is loaded, its defaults point at throwaway paths, never at the real plan or the real active task.
const fence = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-board-fence-'));
process.env.TERMFLEET_PLAN_ACTIVE = path.join(fence, 'active.json');
process.env.TERMFLEET_PLAN_REPO = path.join(fence, 'repo');
process.env.TERMFLEET_PLAN_DIR = path.join(fence, 'plan');
process.env.PLAN_DOOR_DB = path.join(fence, 'plan.db');
process.env.TERMFLEET_REQUESTS_DIR = path.join(fence, 'requests');
process.env.MASTER_PLAN_HOME = path.join(fence, 'master-plan');
delete process.env.MASTER_PLAN_BOARD;
process.env.HOME = fence;
const installedBoard = path.join(fence, '.local/share/master-plan/board');
fs.mkdirSync(installedBoard, { recursive: true });
const boardSource = new URL('../tools/master-plan-board/board.mjs', import.meta.url);
if (fs.existsSync(boardSource)) fs.copyFileSync(boardSource, path.join(installedBoard, 'board.mjs')); // old release uses file fixtures
const gate = await import('../scripts/lib/plan-gate.mjs');
test.after(() => fs.rmSync(fence, { recursive: true, force: true }));

const require = createRequire(import.meta.url);
const git = (cwd, ...args) => { const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
const PLAN = 'openspec/changes/rebuild-termcontrol-message-core';
function repo(t) {
  // The private runner mounts a disposable home; /tmp is exempt from the hook.
  const base = os.tmpdir().startsWith('/tmp/') || os.tmpdir() === '/tmp' ? os.userInfo().homedir : os.tmpdir();
  const root = fs.mkdtempSync(path.join(base, 'plan-board-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const main = path.join(root, 'proj'), requestsDir = path.join(root, 'requests');
  fs.mkdirSync(path.join(main, PLAN), { recursive: true }); fs.mkdirSync(requestsDir);
  fs.writeFileSync(path.join(requestsDir, 'R-100 - his words.md'), 'x');
  git(main, 'init', '-q', '-b', 'main'); git(main, 'config', 'user.email', 'f@example.invalid'); git(main, 'config', 'user.name', 'F');
  fs.writeFileSync(path.join(main, PLAN, 'exceptions.md'), '# Approved exceptions\n\n- E-1: an old approved piece (Noam R-100)\n');
  git(main, 'add', '.'); git(main, 'commit', '-qm', 'one');
  const wtA = path.join(main, '.worktrees', 'a'), wtB = path.join(main, '.worktrees', 'b');
  git(main, 'worktree', 'add', '-q', '-b', 'a', wtA); git(main, 'worktree', 'add', '-q', '-b', 'b', wtB);
  // The plan database: open tasks are its rows, not a checkout's tasks.md.
  const dbFile = path.join(root, 'plan.db');
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE TABLE plan_lines (pos INTEGER, kind TEXT, task_id TEXT, done INTEGER, section TEXT, raw TEXT)');
  const add = db.prepare('INSERT INTO plan_lines VALUES (?,?,?,?,?,?)');
  add.run(1, 'task', 'S1.7', 0, 'Slice 1 — one real chat', '- [ ] S1.7 prove the coach in his chats');
  add.run(2, 'task', 'S2.123', 0, 'Slice 2 — all bots', '- [ ] S2.123 agents in parallel');
  add.run(3, 'task', 'S2.1', 1, 'Slice 2 — all bots', '- [x] S2.1 done long ago');
  add.run(4, 'task', 'S9.1', 0, 'Later — engine', '- [ ] S9.1 later');
  db.close();
  return { main, wtA, wtB, requestsDir, dbFile, ledger: path.join(root, 'none.jsonl') };
}
const opts = (r, extra = {}) => ({ repo: r.main, planDb: r.dbFile, requestsDir: r.requestsDir, ledger: r.ledger, ...extra });

test('approved exceptions live on the board: a stash or a lost working file in the main checkout cannot take them', (t) => {
  const r = repo(t);
  assert.deepEqual(gate.exceptions(undefined, opts(r)).map((e) => e.id), ['E-1'], 'the committed ones are known');
  const added = gate.addException('agents in parallel', 'R-100', opts(r));
  assert.equal(added.ok, true);
  assert.equal(git(r.main, 'status', '--porcelain', '--', PLAN), '', 'recording an exception leaves no uncommitted file behind');
  fs.rmSync(path.join(r.main, PLAN, 'exceptions.md'));   // what the 18:05 stash did to the working file
  assert.deepEqual(gate.exceptions(undefined, opts(r)).map((e) => e.id), ['E-1', added.id]);
  assert.ok(gate.known(added.id, undefined, opts(r)), 'the gate still knows it');
});

test('open tasks come from the plan database, not from a checkout\'s working tasks.md', (t) => {
  const r = repo(t);
  fs.writeFileSync(path.join(r.main, PLAN, 'tasks.md'), '## Slice 1\n\n- [ ] S1.99 something typed by hand\n');
  assert.deepEqual(gate.openTasks(undefined, opts(r)).map((x) => x.id), ['S1.7', 'S2.123']);
});

test('the active task belongs to the worktree it was named in, not to every agent', (t) => {
  const r = repo(t);
  assert.equal(gate.setActive('S1.7', opts(r, { where: r.wtA })).ok, true);
  assert.equal(gate.setActive('S2.123', opts(r, { where: r.wtB })).ok, true);
  assert.equal(gate.readActive(opts(r, { where: path.join(r.wtA, 'x') }))?.id, 'S1.7');
  assert.equal(gate.readActive(opts(r, { where: r.wtB }))?.id, 'S2.123');
  assert.equal(gate.readActive(opts(r, { where: r.main })), null, 'the main checkout named nothing');
});

test('the plan gate hook decides by the task named in the agent\'s own worktree (Claude reports the main checkout as cwd)', (t) => {
  const r = repo(t);
  const script = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../scripts/termfleet-plan-gate.mjs');
  const env = { ...process.env, TERMFLEET_PLAN_REPO: r.main, PLAN_DOOR_DB: r.dbFile, TERMFLEET_PLAN_ACTIVE: path.join(r.main, '..', 'unused-active.json') };
  delete env.NODE_TEST_CONTEXT; delete env.TERMFLEET_PLAN_GATE;
  env.TMPDIR = path.join(r.main, '..', 'hook-tmp');   // the gate lets anything under its temp folder through; the fixture must not be there
  assert.ok(!r.main.startsWith('/tmp/'), 'fixture outside /tmp');
  const hook = (worktree) => spawnSync(process.execPath, [script], { env, encoding: 'utf8', input: JSON.stringify({
    hook_event_name: 'PreToolUse', session_id: 's', cwd: r.main, worktree, tool_name: 'Write', tool_input: { file_path: path.join(worktree, 'src/x.mjs'), content: '' } }) });
  gate.setActive('S2.123', opts(r, { where: r.wtA }));
  assert.equal(hook(r.wtA).status, 0, 'named in worktree a: allowed there');
  assert.equal(hook(r.wtB).status, 2, 'worktree b named nothing: refused there');
});

test('the plan gate decides from the board and the database for the worktree the change is in', (t) => {
  const r = repo(t);
  const file = path.join(r.wtA, 'src/app.mjs');
  assert.equal(gate.planDecision(file, opts(r, { where: r.wtA })).allow, false, 'nothing named in this worktree yet');
  gate.setActive('E-1', opts(r, { where: r.wtA }));
  fs.rmSync(path.join(r.main, PLAN, 'exceptions.md'));
  assert.equal(gate.planDecision(file, opts(r, { where: r.wtA })).allow, true, 'an approved exception still counts after its working file is gone');
});
