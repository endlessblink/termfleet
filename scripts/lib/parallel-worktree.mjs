// Safe parallel worktrees + file-scope locks + mechanical integrate/rollback gate.
// Allows multiple terminal agents to work on the same project simultaneously without
// stepping on each other's files or shipping an unmerged worktree.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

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
 * Mechanically integrate a helper's worktree branch into the base repository,
 * optionally running a test command and checking a live HTTP URL, rolling back
 * automatically if merge, tests, or live check fail.
 */
export async function integrateHelperWorktree({ baseRepo, worktreePath, branch, testCmd = null, liveUrl = null }) {
  if (!baseRepo || !existsSync(baseRepo)) return { ok: false, error: 'Base repository not found.' };
  const headRes = git(baseRepo, ['rev-parse', 'HEAD']);
  if (headRes.status !== 0) return { ok: false, error: 'Cannot read HEAD of base repository.' };
  const preMergeHead = headRes.stdout.trim();

  if (worktreePath && existsSync(worktreePath)) {
    const dirty = git(worktreePath, ['status', '--porcelain', '--untracked-files=no']);
    if (dirty.status === 0 && dirty.stdout.trim()) {
      return { ok: false, error: `Worktree ${worktreePath} still has uncommitted tracked changes. Have the helper commit its work first.` };
    }
  }

  if (branch) {
    const merge = git(baseRepo, ['merge', '--no-edit', branch], 30_000);
    if (merge.status !== 0) {
      git(baseRepo, ['merge', '--abort']);
      git(baseRepo, ['reset', '--hard', preMergeHead]);
      return { ok: false, rolledBack: true, error: `Merge of ${branch} conflicted and was rolled back: ${(merge.stderr || merge.stdout || '').trim()}` };
    }
  }

  if (testCmd) {
    const testRun = spawnSync('bash', ['-c', testCmd], { cwd: baseRepo, encoding: 'utf8', timeout: 120_000 });
    if (testRun.status !== 0) {
      git(baseRepo, ['reset', '--hard', preMergeHead]);
      return { ok: false, rolledBack: true, error: `Verification command failed (rolled back to ${preMergeHead.slice(0, 8)}): ${(testRun.stderr || testRun.stdout || '').trim().slice(0, 400)}` };
    }
  }

  if (liveUrl) {
    try {
      const res = await fetch(liveUrl, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) {
        git(baseRepo, ['reset', '--hard', preMergeHead]);
        return { ok: false, rolledBack: true, error: `Live URL ${liveUrl} returned HTTP ${res.status} (rolled back to ${preMergeHead.slice(0, 8)}).` };
      }
    } catch (err) {
      git(baseRepo, ['reset', '--hard', preMergeHead]);
      return { ok: false, rolledBack: true, error: `Live URL ${liveUrl} check failed (rolled back to ${preMergeHead.slice(0, 8)}): ${err.message}` };
    }
  }

  if (worktreePath && existsSync(worktreePath)) {
    git(baseRepo, ['worktree', 'remove', '--force', worktreePath], 15_000);
  }
  if (branch) {
    git(baseRepo, ['branch', '-d', branch]);
  }
  const newHead = git(baseRepo, ['rev-parse', '--short', 'HEAD']).stdout?.trim() || preMergeHead.slice(0, 8);
  return { ok: true, head: newHead, branch, worktreeRemoved: Boolean(worktreePath) };
}
