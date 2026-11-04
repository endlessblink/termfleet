import { spawnSync } from 'node:child_process';

/** Inspect only: cleanliness can never authorize discarding issue proof or edits. */
export function inspectShipTree(repo) {
  const result = spawnSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: repo, encoding: 'utf8' });
  if (result.status !== 0) return { ok: false, reason: 'Could not inspect the repository; shipping is blocked.' };
  if (result.stdout.trim()) return { ok: false, reason: 'Commit intended changes first; all existing edits and issue evidence were preserved.' };
  return { ok: true };
}

/** Runs named steps in order and stops at the first one that does not return 0. Steps are functions returning an exit code. */
export function runSteps(steps) {
  for (const [name, run] of steps) {
    const code = run();
    if (code !== 0) return { ok: false, failedAt: name, code };
  }
  return { ok: true };
}
