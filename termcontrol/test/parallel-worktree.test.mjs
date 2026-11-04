import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createHelperWorktree, integrateHelperWorktree } from '../../scripts/lib/parallel-worktree.mjs';
const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'tf-integration-'));
  t.after(() => {
    const paths = git(root, 'worktree', 'list', '--porcelain').split('\n')
      .filter(line => line.startsWith(`worktree ${join(tmpdir(), 'termfleet-validate-')}`))
      .map(line => line.slice('worktree '.length));
    for (const path of paths) rmSync(dirname(path), { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  });
  git(root, 'init', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'config', 'user.name', 'Test');
  writeFileSync(join(root, 'app.txt'), 'original\n');
  git(root, 'add', '.'); git(root, 'commit', '-m', 'baseline');
  git(root, 'branch', 'integration');
  const helper = createHelperWorktree(root);
  writeFileSync(join(helper.worktreePath, 'app.txt'), 'improved\n');
  git(helper.worktreePath, 'add', '.'); git(helper.worktreePath, 'commit', '-m', 'improve');
  return { root, helper, options: { ...helper, targetBranch: 'integration', authorized: true,
    testCmd: `node -e "require('node:assert/strict').equal(require('node:fs').readFileSync('app.txt','utf8'),'improved\\n')"` } };
}
test('requires explicit branch, authority and behavioral verification', async t => {
  const { root, options } = fixture(t);
  for (const change of [{ authorized: false }, { targetBranch: undefined }, { testCmd: null, liveUrl: 'http://127.0.0.1:1' }, { testCmd: 'exit 0' }]) {
    const result = await integrateHelperWorktree({ ...options, ...change });
    assert.equal(result.ok, false);
    assert.ok(result.reason); assert.ok(result.owner); assert.ok(result.nextAction);
    assert.equal(git(root, 'rev-parse', 'integration'), git(root, 'rev-parse', 'main'));
  }
});
test('failed checks preserve target and helper work', async t => {
  const { root, helper, options } = fixture(t);
  const result = await integrateHelperWorktree({ ...options, testCmd: 'node -e "process.exit(1)"' });
  assert.equal(result.ok, false);
  assert.equal(git(root, 'rev-parse', 'integration'), git(root, 'rev-parse', 'main'));
  assert.ok(existsSync(helper.worktreePath));
  assert.equal(git(root, 'rev-parse', helper.branch), git(helper.worktreePath, 'rev-parse', 'HEAD'));
});
test('authorized integration returns exact target and commit without deleting helper', async t => {
  const { root, helper, options } = fixture(t);
  const result = await integrateHelperWorktree(options);
  assert.equal(result.ok, true, result.error);
  assert.equal(result.targetBranch, 'integration');
  assert.equal(result.head, git(root, 'rev-parse', 'integration'));
  assert.equal(result.head.length, 40);
  assert.equal(result.sourceHead, git(root, 'rev-parse', helper.branch));
  assert.ok(existsSync(helper.worktreePath));
  assert.equal(readFileSync(join(root, 'app.txt'), 'utf8'), 'original\n');
});
test('checked-out dirty target is rejected and untracked work is preserved', async t => {
  const { root, options } = fixture(t);
  writeFileSync(join(root, 'app.txt'), 'unsaved\n');
  writeFileSync(join(root, 'personal.txt'), 'keep');
  const result = await integrateHelperWorktree({ ...options, targetBranch: 'main' });
  assert.equal(result.ok, false);
  assert.equal(readFileSync(join(root, 'app.txt'), 'utf8'), 'unsaved\n');
  assert.equal(readFileSync(join(root, 'personal.txt'), 'utf8'), 'keep');
});
test('target ref changed during checks is never overwritten', async t => {
  const { root, helper, options } = fixture(t);
  const result = await integrateHelperWorktree({ ...options,
    testCmd: `git update-ref refs/heads/integration refs/heads/${helper.branch}` });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'refs_changed');
  assert.equal(git(root, 'rev-parse', 'integration'), git(root, 'rev-parse', helper.branch));
});
test('source ref changing during checks blocks promotion', async t => {
  const { root, helper, options } = fixture(t);
  const before = git(root, 'rev-parse', 'integration');
  const result = await integrateHelperWorktree({ ...options,
    testCmd: `git update-ref refs/heads/${helper.branch} ${before}` });
  assert.equal(result.reason, 'refs_changed');
  assert.equal(git(root, 'rev-parse', 'integration'), before);
});
test('conflicting candidates preserve target and conflict evidence', async t => {
  const { root, options } = fixture(t);
  writeFileSync(join(root, 'app.txt'), 'different work\n');
  git(root, 'add', 'app.txt'); git(root, 'commit', '-m', 'independent change');
  git(root, 'branch', '-f', 'integration', 'main');
  const before = git(root, 'rev-parse', 'integration');
  const result = await integrateHelperWorktree(options);
  assert.equal(result.reason, 'merge_conflict');
  assert.equal(git(root, 'rev-parse', 'integration'), before);
  assert.ok(existsSync(result.validationWorktree));
  assert.equal(readFileSync(join(root, 'app.txt'), 'utf8'), 'different work\n');
});
test('uncommitted helper files cannot be silently omitted', async t => {
  const { helper, options } = fixture(t);
  writeFileSync(join(helper.worktreePath, 'untracked.txt'), 'unfinished');
  const result = await integrateHelperWorktree(options);
  assert.equal(result.reason, 'source_not_ready');
  assert.equal(readFileSync(join(helper.worktreePath, 'untracked.txt'), 'utf8'), 'unfinished');
});
test('old source deleting newer upstream content is blocked after refreshing origin', async t => {
  const { root, helper, options } = fixture(t);
  const remote = mkdtempSync(join(tmpdir(), 'tf-origin-'));
  t.after(() => rmSync(remote, { recursive: true, force: true }));
  git(remote, 'init', '--bare');
  git(root, 'remote', 'add', 'origin', remote);
  git(root, 'push', 'origin', 'main'); // local disposable bare fixture only
  const oldDate = new Date(Date.now() - 4 * 86400_000).toISOString();
  const amend = spawnSync('git', ['-C', helper.worktreePath, 'commit', '--amend', '--no-edit', '--date', oldDate],
    { encoding: 'utf8', env: { ...process.env, GIT_COMMITTER_DATE: oldDate } });
  assert.equal(amend.status, 0, amend.stderr);
  writeFileSync(join(root, 'newer-main.txt'), 'must survive');
  git(root, 'add', 'newer-main.txt'); git(root, 'commit', '-m', 'new upstream work');
  git(root, 'push', 'origin', 'main');
  git(root, 'branch', '-f', 'integration', 'main');
  const result = await integrateHelperWorktree(options);
  assert.equal(result.reason, 'stale_branch_deletions');
  assert.match(result.staleDiffStat, /newer-main/);
  assert.equal(git(root, 'rev-parse', 'integration'), git(root, 'rev-parse', 'main'));
});
