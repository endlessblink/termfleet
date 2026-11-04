import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { branchDisposition, recordIntegrationReceipt, recordWorktreeOwner, ownedBranchDisposition } from '../../scripts/lib/branch-disposition.mjs';
import { closeOwnTerminal, closeSelf, closeWhenIdle } from '../../scripts/lib/team-close.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'branch-disposition-')), repo = path.join(root, 'repo'), origin = path.join(root, 'origin.git');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '--bare', '-q', origin]); execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  const git = args => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  git(['config', 'user.name', 'Fixture']); git(['config', 'user.email', 'fixture@example.test']);
  fs.writeFileSync(path.join(repo, 'base.txt'), 'base'); git(['add', '.']); git(['commit', '-qm', 'base']); git(['remote', 'add', 'origin', origin]); git(['push', '-q', 'origin', 'main']);
  git(['checkout', '-qb', 'codex/completed-work']); fs.writeFileSync(path.join(repo, 'work.txt'), 'work'); git(['add', '.']); git(['commit', '-qm', 'work']);
  return { repo, git };
}

test('completed feature work needs verified integration or an exact current held disposition', t => {
  const { repo, git } = fixture(t);
  const blocked = branchDisposition({ cwd: repo, owner: 'helper-a' });
  assert.equal(blocked.ok, false); assert.equal(blocked.owner, 'helper-a'); assert.ok(blocked.nextAction);
  const held = branchDisposition({ cwd: repo, disposition: { reason: 'The target is mounted with unrelated work.', owner: 'helper-a', nextAction: 'Prepare a clean unmounted target, then run the behavior check and integrate.' } });
  assert.equal(held.ok, true); assert.equal(held.state, 'held');
  assert.equal(branchDisposition({ cwd: repo }).state, 'held', 'durable exact disposition survives the close waiter');
  fs.writeFileSync(path.join(repo, 'more.txt'), 'more'); git(['add', '.']); git(['commit', '-qm', 'more']);
  assert.equal(branchDisposition({ cwd: repo }).ok, false, 'a later source commit invalidates held disposition');
});

test('integration receipts are rechecked against exact source and target refs', t => {
  const { repo, git } = fixture(t), sourceHead = git(['rev-parse', 'HEAD']);
  git(['branch', 'release-reviewed', sourceHead]);
  const receipt = { ok: true, state: 'integrated', branch: 'codex/completed-work', sourceHead, targetBranch: 'release-reviewed', targetRef: 'refs/heads/release-reviewed', head: sourceHead,
    checks: { command: 'node --test behavior.test.mjs', passed: true } };
  assert.equal(recordIntegrationReceipt(repo, receipt), true);
  assert.equal(branchDisposition({ cwd: repo }).state, 'integrated');
  git(['update-ref', 'refs/heads/release-reviewed', git(['rev-parse', 'main'])]);
  assert.equal(branchDisposition({ cwd: repo }).ok, false, 'target rollback invalidates integration evidence');
  git(['update-ref', 'refs/heads/release-reviewed', sourceHead]);
  git(['checkout', '-q', 'main']); fs.writeFileSync(path.join(repo, 'upstream.txt'), 'new main'); git(['add', '.']); git(['commit', '-qm', 'new main']); git(['push', '-q', 'origin', 'main']); git(['checkout', '-q', 'codex/completed-work']);
  assert.equal(branchDisposition({ cwd: repo }).ok, false, 'a target missing freshly advanced main is no longer safe integration proof');
});

test('main and a feature branch already present on refreshed main need no extra disposition', t => {
  const { repo, git } = fixture(t);
  git(['push', '-q', 'origin', 'HEAD:main']);
  assert.equal(branchDisposition({ cwd: repo }).state, 'integrated-upstream');
  git(['checkout', '-q', 'main']);
  assert.equal(branchDisposition({ cwd: repo }).ok, true);
});

test('only the exact owned helper worktree is gated; ordinary answers in shared branches are untouched', async t => {
  const { repo, git } = fixture(t), branch = git(['branch', '--show-current']);
  const pane = { id: 'terminal-helper', provider: 'codex', cwd: repo, alive: true, turn: 'idle' };
  assert.equal(ownedBranchDisposition(pane).ok, true);
  assert.equal(ownedBranchDisposition(pane).state, 'unverified', 'no invented shared-branch ownership');
  assert.equal(recordWorktreeOwner(repo, { paneId: pane.id, worktree: repo, branch }), true);
  assert.equal(ownedBranchDisposition(pane).ok, false);
  const noClose = async () => { throw Error('must not close or schedule'); };
  const common = { pane, unsaved: () => [], changes: () => null, schedule: noClose };
  assert.equal((await closeSelf(common)).ok, false);
  assert.equal((await closeOwnTerminal({ query: pane.id, panes: [pane], owned: [{ paneId: pane.id, branch, worktree: repo }], resolvePane: () => ({ pane }), stateOf: () => 'idle', request: noClose, record: () => {}, unsaved: () => [], changes: () => null })).ok, false);
  assert.equal((await closeWhenIdle(pane.id, { look: async () => [pane], stateOf: () => 'idle', pause: async () => {}, request: noClose })).ok, false);
  const held = { reason: 'The integration target is checked out.', owner: pane.id, nextAction: 'Choose the clean target and rerun integration checks.' };
  assert.equal(ownedBranchDisposition(pane, { disposition: held }).ok, true);
  fs.writeFileSync(path.join(repo, 'unsaved.txt'), 'preserve this');
  assert.equal(ownedBranchDisposition(pane).ok, false, 'the final waiter refuses newly dirty owned work');
  assert.equal(fs.readFileSync(path.join(repo, 'unsaved.txt'), 'utf8'), 'preserve this');
});
