import { readlinkSync } from 'node:fs';

const appBinary = file => /\/(?:target\/(?:release|debug)\/terminal-workspace|termfleet\/releases\/[^/]+\/termfleet|\.local\/bin\/termfleet)$/.test(file);
const candidateArgs = args => /target\/(?:release|debug)\/terminal-workspace|\/\.local\/bin\/termfleet|\/termfleet\/releases\//.test(args);

/** Arguments identify diagnostics candidates, never establish desktop identity. In particular,
 * Node bridge scripts and shell launchers can live beside the actual immutable app binary.
 */
export function classifyAppProcesses(ps, { now = Date.now(), executableOf = pid => readlinkSync(`/proc/${pid}/exe`) } = {}) {
  const apps = [], unverified = [];
  for (const line of String(ps).split('\n')) {
    const row = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);
    if (!row) continue;
    const [, pid, etimes, args] = row;
    if (/(?:^|\s)--terminal-workspace-daemon(?:\s|$)/.test(args)) continue;
    let executable;
    try { executable = executableOf(pid); } catch (error) {
      // A process may exit between ps and procfs. Permission/identity failures remain visible.
      if (!['ENOENT', 'ESRCH'].includes(error.code) && candidateArgs(args)) unverified.push(pid);
      continue;
    }
    // procfs retains this suffix for a running binary replaced/unlinked after launch.
    if (typeof executable === 'string' && appBinary(executable.replace(/ \(deleted\)$/, ''))) {
      apps.push({ pid, startedAt: now - Number(etimes) * 1000 });
    }
  }
  return { apps, unverified };
}
