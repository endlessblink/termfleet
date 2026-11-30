// When the code in a folder last changed: its newest commit. Null when the folder is no git checkout or git cannot say.
// (Kept out of bots.mjs: launching programs there belongs to the run piece alone.)
import { execFileSync } from 'node:child_process';

export function lastCommitAt(folder) {
  try { return Number(execFileSync('git', ['-C', String(folder), 'log', '-1', '--format=%ct'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()) * 1000 || null; }
  catch { return null; }
}

export function gitSnapshot(cwd) {
  if (!cwd) return null;
  try {
    const statusOut = execFileSync('git', ['status', '--porcelain=v1', '-b'], { cwd, timeout: 200, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const lines = statusOut.trimEnd().split('\n');
    const branchLine = lines[0]?.startsWith('## ') ? lines[0].slice(3).split('...')[0].trim() : '';
    const modifiedCount = lines.slice(1).filter(Boolean).length;
    let commits = [];
    try {
      const logOut = execFileSync('git', ['log', '-n', '2', '--format=%h %s'], { cwd, timeout: 200, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      commits = logOut.trim().split('\n').filter(Boolean).map((l) => l.slice(0, 100));
    } catch { /* empty repo or no commits */ }
    if (!branchLine && !commits.length) return null;
    return { branch: branchLine || 'HEAD', modifiedCount, commits };
  } catch {
    return null;
  }
}
