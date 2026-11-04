// Safe parallel worktrees + file-scope locks + mechanical integrate/rollback gate.
// Allows multiple terminal agents to work on the same project simultaneously without
// stepping on each other's files or shipping an unmerged worktree.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { recordIntegrationReceipt } from './branch-disposition.mjs';

function git(cwd, args, timeout = 15_000) {
  return spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout });
}

export function gitTopLevel(cwd) {
  if (!cwd || !existsSync(cwd)) return null;
  const r = git(cwd, ['rev-parse', '--show-toplevel']);
  return r.status === 0 && r.stdout ? r.stdout.trim() : null;
}

export function parseFileClaims(filesFlag) {
  if (!filesFlag || typeof filesFlag !== 'string') return [];
  return filesFlag.split(',').map((s) => s.trim().replace(/^\.\//, '')).filter(Boolean);
}

export function claimsOverlap(a = [], b = []) {
  if (!a.length || !b.length) return [];
  const conflicts = [];
  for (const fa of a) {
    for (const fb of b) {
      if (fa === fb || fa.startsWith(fb.replace(/\/\*$/, '') + '/') || fb.startsWith(fa.replace(/\/\*$/, '') + '/')) {
        conflicts.push(fa);
      }
    }
  }
  return [...new Set(conflicts)];
}

/**
 * Check if any active helper in the same repo claims overlapping files.
 */
export function checkFileScopeConflicts({ cwd, files = [], helpers = [], livePaneIds = new Set() }) {
  const repo = gitTopLevel(cwd) || resolve(cwd);
  const claimed = parseFileClaims(typeof files === 'string' ? files : files.join(','));
  if (!claimed.length) return { ok: true, claimed: [] };
  for (const h of helpers) {
    if (!h?.paneId || h.followed || !livePaneIds.has(h.paneId)) continue;
    const hRepo = h.baseRepo || gitTopLevel(h.cwd) || h.cwd;
    if (hRepo !== repo) continue;
    const overlap = claimsOverlap(claimed, h.files || []);
    if (overlap.length) {
      return {
        ok: false,
        paneId: h.paneId,
        overlap,
        error: `Active helper ${h.paneId} is already working on ${overlap.join(', ')} in ${basename(repo)}. Use --worktree or wait for it to finish.`,
      };
    }
  }
  return { ok: true, claimed };
}

/**
 * Create an isolated git worktree under <repo>/.worktrees/<slug> so a parallel helper
 * can edit, build, and test without colliding with another agent in the main checkout.
 */
export function createHelperWorktree(cwd, { name = 'helper' } = {}) {
  const repo = gitTopLevel(cwd);
  if (!repo) return { error: `${cwd} is not a git repository; cannot create a worktree.` };
  const slug = String(name || 'helper').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'helper';
  const shortId = randomBytes(3).toString('hex');
  const branch = `helper/${slug}-${shortId}`;
  const worktreesDir = join(repo, '.worktrees');
  mkdirSync(worktreesDir, { recursive: true });
  const worktreePath = join(worktreesDir, `${slug}-${shortId}`);
  const add = git(repo, ['worktree', 'add', '-b', branch, worktreePath, 'HEAD'], 30_000);
  if (add.status !== 0) {
    return { error: `Could not create git worktree: ${(add.stderr || add.stdout || '').trim()}` };
  }
  return { ok: true, baseRepo: repo, worktreePath, branch };
}

/**
 * Prepare and verify off-checkout; atomically promote only an explicit, unmounted
 * local target. Git cannot atomically promote a ref AND a checked-out index/tree,
 * so mounted targets are deliberately refused. Never clean up another agent's work.
 */
export async function integrateHelperWorktree({ baseRepo, worktreePath, branch, targetBranch, authorized = false, testCmd = null, liveUrl = null }) {
  const blocked = (reason, error, nextAction, extra = {}) => ({ ok: false, state: 'blocked', reason, error, owner: 'integrating agent', nextAction, targetBranch, branch, ...extra });
  if (!baseRepo || !existsSync(baseRepo)) return blocked('repository_missing', 'Base repository not found.', 'Locate the intended repository.');
  if (!authorized || !branch || !targetBranch) return blocked('target_authority_missing', 'An authorized explicit source and target branch are required.', 'Choose the intended local target and authorize integration.');
  const sourceRef = `refs/heads/${branch}`, targetRef = `refs/heads/${targetBranch}`;
  if ([sourceRef, targetRef].some(ref => git(baseRepo, ['check-ref-format', ref]).status !== 0) || sourceRef === targetRef) return blocked('invalid_target', 'Source and target must be distinct local branch names.', 'Select distinct existing local branches.');
  if (typeof testCmd !== 'string' || !testCmd.trim() || /^(?:true|:|exit\s+0|echo\b|curl\b|wget\b)/.test(testCmd.trim())) return blocked('behavioral_check_missing', 'A substantive verification command is required; health responses alone are insufficient.', 'Provide the relevant test, lint, typecheck or behavior verification command.');
  const resolveRef = ref => { const r = git(baseRepo, ['rev-parse', '--verify', `${ref}^{commit}`]); return r.status === 0 ? r.stdout.trim() : null; };
  const sourceHead = resolveRef(sourceRef), targetHead = resolveRef(targetRef);
  if (!sourceHead || !targetHead) return blocked('branch_missing', 'Source or target local branch is missing.', 'Create or locate the intended branch without changing unrelated work.');
  const mounted = () => { const r = git(baseRepo, ['worktree', 'list', '--porcelain']); return r.status !== 0 || r.stdout.split('\n').includes(`branch ${targetRef}`); };
  if (mounted()) return blocked('target_checked_out', 'Target branch is checked out; atomic ref promotion would leave its files inconsistent.', 'Use an explicit integration branch that is not checked out; preserve existing work.');
  if (worktreePath) {
    const dirty = git(worktreePath, ['status', '--porcelain', '--untracked-files=all']);
    if (dirty.status !== 0 || dirty.stdout.trim() || resolveRef(sourceRef) !== git(worktreePath, ['rev-parse', 'HEAD']).stdout?.trim()) return blocked('source_not_ready', 'Helper worktree must be clean and match the source branch.', 'Commit intended helper work and inspect its source identity.');
  }
  // Refresh the known upstream before stale-branch safety checks; no push occurs.
  const remote = git(baseRepo, ['remote', 'get-url', 'origin']);
  let upstreamHead = null, staleDiffStat = null;
  if (remote.status === 0) {
    const fetch = git(baseRepo, ['fetch', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'], 60_000);
    if (fetch.status !== 0) return blocked('upstream_unverified', 'Could not refresh origin/main.', 'Restore read-only upstream access and retry.');
    upstreamHead = resolveRef('refs/remotes/origin/main');
    if (!upstreamHead || git(baseRepo, ['merge-base', '--is-ancestor', upstreamHead, targetHead]).status !== 0) return blocked('target_stale', 'Target does not include refreshed origin/main.', 'Create a fresh integration branch from origin/main and select exact unique commits.');
  }
  const age = upstreamHead ? git(baseRepo, ['log', '--reverse', '--format=%ct', `${upstreamHead}..${sourceHead}`]).stdout.trim().split('\n')[0] : null;
  if (upstreamHead && age && Number(age) * 1000 < Date.now() - 2 * 86400_000) {
    staleDiffStat = git(baseRepo, ['diff', '--stat', `${upstreamHead}..${sourceHead}`]).stdout;
    const diff = git(baseRepo, ['diff', '--numstat', `${upstreamHead}..${sourceHead}`]);
    if (diff.status !== 0 || diff.stdout.split('\n').filter(Boolean).some(line => { const fields = line.split('\t'); return fields[1] === '-' || Number(fields[1]) > 0; })) return blocked('stale_branch_deletions', 'Old source branch deletes upstream content.', 'Branch from origin/main and cherry-pick only reviewed unique commits.', { staleDiffStat });
  }
  const temporary = mkdtempSync(join(tmpdir(), 'termfleet-validate-'));
  const candidate = join(temporary, 'candidate');
  const add = git(baseRepo, ['worktree', 'add', '--detach', candidate, targetHead], 30_000);
  if (add.status !== 0) { rmdirSync(temporary); return blocked('preparation_failed', 'Could not create isolated validation worktree.', 'Inspect repository worktree state.'); }
  let promoted = false;
  try {
    const merge = git(candidate, ['-c', 'core.hooksPath=/dev/null', 'merge', '--no-edit', '--no-gpg-sign', sourceHead], 30_000);
    if (merge.status !== 0) return blocked('merge_conflict', 'Isolated merge conflicted; target and helper were preserved.', 'Resolve exact source conflicts in the helper before retrying.', { validationWorktree: candidate });
    const preparedHead = git(candidate, ['rev-parse', 'HEAD']).stdout.trim();
    const check = spawnSync('bash', ['-c', testCmd], { cwd: candidate, encoding: 'utf8', timeout: 120_000 });
    if (check.status !== 0) return blocked('verification_failed', 'Isolated verification failed; target and helper were preserved.', 'Inspect and fix the failed behavior check in the helper.', { validationWorktree: candidate });
    const status = git(candidate, ['status', '--porcelain', '--untracked-files=all']);
    if (status.status !== 0 || status.stdout.trim() || git(candidate, ['rev-parse', 'HEAD']).stdout.trim() !== preparedHead) return blocked('verification_mutated_candidate', 'Verification changed the candidate worktree or commit.', 'Make checks non-mutating and review generated files.', { validationWorktree: candidate });
    if (liveUrl) {
      try { const response = await fetch(liveUrl, { signal: AbortSignal.timeout(10_000) }); if (!response.ok) throw new Error('HTTP check failed'); }
      catch { return blocked('supporting_health_failed', 'Supporting HTTP health check failed; behavior checks do not prove deployed runtime.', 'Inspect the service separately before retrying.', { validationWorktree: candidate }); }
    }
    if (mounted()) return blocked('target_changed', 'Target became checked out while verification ran.', 'Preserve its work and choose an unmounted target.', { validationWorktree: candidate });
    const commands = `start\nverify ${sourceRef} ${sourceHead}\nupdate ${targetRef} ${preparedHead} ${targetHead}\n${upstreamHead ? `verify refs/remotes/origin/main ${upstreamHead}\n` : ''}prepare\ncommit\n`;
    const promotion = spawnSync('git', ['-C', baseRepo, 'update-ref', '--stdin'], { input: commands, encoding: 'utf8', timeout: 15_000 });
    if (promotion.status !== 0) return blocked('refs_changed', 'Source, target or upstream changed during verification; nothing was promoted.', 'Review the changed refs and rerun validation.', { validationWorktree: candidate });
    promoted = true;
    const receipt = { ok: true, state: 'integrated', targetBranch, targetRef, head: preparedHead, previousHead: targetHead, sourceHead, branch, upstreamHead, staleDiffStat, checks: { command: testCmd, passed: true }, runtimeVerified: false, worktreeRemoved: false };
    if (!recordIntegrationReceipt(baseRepo, receipt)) return blocked('integration_receipt_unsaved', 'The target was integrated, but its durable receipt could not be saved.', 'Inspect the exact source and target refs and save their integration disposition before closing.', { head: preparedHead, sourceHead, targetBranch });
    return receipt;
  } finally {
    // Remove only our disposable clean worktree, never source work or dirty evidence.
    if (promoted) {
      const removed = git(baseRepo, ['worktree', 'remove', candidate]);
      if (removed.status === 0) rmdirSync(temporary);
    }
  }
}
