// The main TermFleet checkout, wherever this copy of the scripts runs from: the repo itself or one of its worktrees
// (git's common dir belongs to the main checkout). Outside git (a release copy) it is the folder two levels above lib/.
// Replaces a default that named one person's machine (verify:no-machine-paths, 14.12.2026).
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export function mainRepo(from = here) {
  try {
    const common = execFileSync('git', ['-C', from, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (common) return path.dirname(common);
  } catch { /* not in git */ }
  return path.resolve(here, '../..');
}
