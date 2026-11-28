// When the code in a folder last changed: its newest commit. Null when the folder is no git checkout or git cannot say.
// (Kept out of bots.mjs: launching programs there belongs to the run piece alone.)
import { execFileSync } from 'node:child_process';

export function lastCommitAt(folder) {
  try { return Number(execFileSync('git', ['-C', String(folder), 'log', '-1', '--format=%ct'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()) * 1000 || null; }
  catch { return null; }
}
