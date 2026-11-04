// Closing a terminal does not integrate its committed work. Keep these receipts separate.
import { spawnSync } from 'node:child_process';
import { readFileSync, openSync, writeFileSync, fsyncSync, closeSync } from 'node:fs';
import { join, resolve } from 'node:path';

const journalName = 'termfleet-branch-dispositions.jsonl';
const git = (cwd, args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: 8000 });
const value = (cwd, args) => { const result = git(cwd, args); return result.status === 0 ? result.stdout.trim() : null; };
const ancestry = (cwd, source, target) => git(cwd, ['merge-base', '--is-ancestor', source, target]).status === 0;
const nonempty = text => typeof text === 'string' && text.trim().length > 0;
function journal(cwd) { const dir = value(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']); return dir ? join(dir, journalName) : null; }
function readJournal(cwd) {
  const file = journal(cwd); if (!file) return [];
  try { const text = readFileSync(file, 'utf8'); if (text.length > 8 * 1024 * 1024 || !text.endsWith('\n')) throw Error('invalid journal'); return text.trimEnd().split('\n').map(line => JSON.parse(line)); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}
function append(cwd, receipt) {
  const file = journal(cwd); if (!file) return false;
  try { const fd = openSync(file, 'a', 0o600); try { writeFileSync(fd, JSON.stringify({ version: 1, at: Date.now(), ...receipt }) + '\n'); fsyncSync(fd); } finally { closeSync(fd); } return true; } catch { return false; }
}

export function recordWorktreeOwner(cwd, helper) {
  if (!helper?.paneId || !helper.branch || !helper.worktree || resolve(helper.worktree) !== value(helper.worktree, ['rev-parse', '--show-toplevel']) || value(helper.worktree, ['branch', '--show-current']) !== helper.branch) return false;
  return append(cwd, { kind: 'owner', paneId: helper.paneId, branch: helper.branch, worktree: resolve(helper.worktree) });
}

export function recordIntegrationReceipt(cwd, receipt) {
  if (!receipt?.ok || receipt.state !== 'integrated' || !receipt.branch || receipt.targetRef !== `refs/heads/${receipt.targetBranch}` || !receipt.checks?.passed || !nonempty(receipt.checks.command)) return false;
  if (value(cwd, ['rev-parse', '--verify', `refs/heads/${receipt.branch}`]) !== receipt.sourceHead || value(cwd, ['rev-parse', '--verify', receipt.targetRef]) !== receipt.head || !ancestry(cwd, receipt.sourceHead, receipt.head)) return false;
  return append(cwd, { kind: 'integration', branch: receipt.branch, sourceHead: receipt.sourceHead, targetRef: receipt.targetRef, targetHead: receipt.head, checks: receipt.checks });
}

export function branchDisposition({ cwd, branch: expectedBranch, owner = 'the work owner', disposition }) {
  if (!cwd) return { ok: true, state: 'ordinary' };
  const branch = value(cwd, ['branch', '--show-current']);
  if (branch === null) return { ok: true, state: 'ordinary' };
  if (expectedBranch && branch !== expectedBranch) return { ok: false, state: 'unverified', reason: 'The owned worktree branch changed.', owner, nextAction: 'Inspect the owned worktree and record the correct branch before closing.' };
  if (!branch || ['main', 'master'].includes(branch)) return { ok: true, state: 'ordinary' };
  const sourceHead = value(cwd, ['rev-parse', 'HEAD']);
  const hasOrigin = git(cwd, ['remote', 'get-url', 'origin']).status === 0;
  const refreshed = !hasOrigin || git(cwd, ['fetch', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main']).status === 0;
  const upstreamHead = value(cwd, ['rev-parse', '--verify', hasOrigin ? 'refs/remotes/origin/main' : 'refs/heads/main']);
  const block = reason => ({ ok: false, state: 'unverified', branch, sourceHead, upstreamHead, reason, owner, nextAction: 'Integrate this exact branch with its behavior checks, or record why it is held, who owns it and the next action.' });
  if (refreshed && upstreamHead && ancestry(cwd, sourceHead, upstreamHead)) return { ok: true, state: 'integrated-upstream', branch, sourceHead, upstreamHead };
  let receipts; try { receipts = readJournal(cwd); } catch { return block('The saved branch disposition is unreadable; committed work remains preserved.'); }
  for (const receipt of receipts.toReversed()) {
    if (receipt.version !== 1 || receipt.branch !== branch || receipt.sourceHead !== sourceHead) continue;
    if (receipt.kind === 'integration' && refreshed && upstreamHead && receipt.checks?.passed && nonempty(receipt.checks.command) && /^refs\/heads\//.test(receipt.targetRef || '') && value(cwd, ['rev-parse', '--verify', receipt.targetRef]) === receipt.targetHead && ancestry(cwd, sourceHead, receipt.targetHead) && ancestry(cwd, upstreamHead, receipt.targetHead)) return { ok: true, state: 'integrated', ...receipt };
    if (receipt.kind === 'held' && receipt.upstreamHead === upstreamHead && receipt.upstreamRefreshed === refreshed && ['reason', 'owner', 'nextAction'].every(key => nonempty(receipt[key]))) return { ok: true, state: 'held', ...receipt };
  }
  if (disposition && ['reason', 'owner', 'nextAction'].every(key => nonempty(disposition[key]))) {
    const receipt = { kind: 'held', branch, sourceHead, upstreamHead, upstreamRefreshed: refreshed,
      reason: disposition.reason.trim(), owner: disposition.owner.trim(), nextAction: disposition.nextAction.trim() };
    if (append(cwd, receipt)) return { ok: true, state: 'held', ...receipt };
    return block('The concrete held disposition could not be saved.');
  }
  return block(refreshed && upstreamHead ? 'This completed branch still has commits outside main without verified integration or a current held disposition.' : 'Current main could not be refreshed; integration remains unverified.');
}

/** Scope enforcement to exact owned helper worktrees, never guessed ownership in a shared cwd. */
export function ownedBranchDisposition(pane, { helper, disposition } = {}) {
  if (!pane?.cwd || pane.provider === 'shell') return { ok: true, state: 'ordinary' };
  let owned = helper?.worktree && helper?.branch ? helper : null;
  if (!owned) {
    let receipts; try { receipts = readJournal(pane.cwd); } catch { return { ok: false, reason: 'Owned branch receipts are unreadable.', owner: pane.id, nextAction: 'Inspect the saved ownership journal before closing.' }; }
    owned = receipts.findLast(receipt => receipt.version === 1 && receipt.kind === 'owner' && receipt.paneId === pane.id && receipt.worktree === value(pane.cwd, ['rev-parse', '--show-toplevel']));
  }
  if (!owned) return { ok: true, state: 'unverified', coverage: 'Feature branch ownership is unverified; ordinary replies are unaffected.' };
  if (resolve(owned.worktree) !== value(pane.cwd, ['rev-parse', '--show-toplevel'])) return { ok: false, reason: 'The helper no longer occupies its owned worktree.', owner: pane.id, nextAction: 'Inspect the original helper worktree and record its disposition.' };
  const dirty = git(owned.worktree, ['status', '--porcelain', '--untracked-files=all']);
  if (dirty.status !== 0 || dirty.stdout.trim()) return { ok: false, reason: 'The owned helper worktree has unsaved or unreadable work.', owner: pane.id, nextAction: 'Preserve and commit or explicitly hand over that work before closing.' };
  return branchDisposition({ cwd: owned.worktree, branch: owned.branch, owner: pane.id, disposition });
}

export const dispositionRefusal = result => `Not closed: ${result.reason} Owner: ${result.owner}. Next: ${result.nextAction}`;
