// S2.82: the tools that find and file problems (plan door, release checks) need their own health check.
// Found 9 Nov: ~25 busy-loop processes held the machine load near 24, so every release check flaked 3-4 times.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/** Pure. A busy-loop family is 4 or more processes with the same command line that burn CPU. */
export function busyFamilies(rows = [], { minCount = 4, minCpu = 20 } = {}) {
  const groups = new Map();
  for (const { command, cpu } of rows) {
    if (!(cpu >= minCpu)) continue;
    const key = String(command).slice(0, 80);
    groups.set(key, (groups.get(key) || 0) + 1);
  }
  return [...groups].filter(([, n]) => n >= minCount).map(([command, count]) => ({ command, count })).sort((a, b) => b.count - a.count);
}

/** Pure. Turns load, core count, busy families, plan-door result, and release link target into plain problems. */
export function assessTooling({ load1 = 0, cpus = 1, families = [], planDoor = { ok: true }, releaseNodeModulesTarget = null, limit = 1.5 } = {}) {
  const problems = [];
  if (load1 > cpus * limit) {
    const who = families[0] ? ` Biggest family: ${families[0].count} copies of "${families[0].command}".` : '';
    problems.push({ kind: 'tooling-load', text: `The machine has been overloaded (load ${load1.toFixed(1)} on ${cpus} cores), so release checks will fail at random.${who}` });
  }
  if (!planDoor.ok) problems.push({ kind: 'tooling-plan-door', text: `The plan tool's own check fails: ${planDoor.detail || 'no detail'}.` });
  if (releaseNodeModulesTarget && /(?:^|\/)(?:\.dev-tmp|tmp|scratchpad|\/tmp)(?:\/|$)/i.test(String(releaseNodeModulesTarget))) {
    problems.push({ kind: 'tooling-release-link', text: `The live release node_modules points into a temporary folder (${releaseNodeModulesTarget}); ship from a permanent checkout instead.` });
  }
  return problems;
}

/** Reads the real machine. Never throws. */
export function checkTooling({ repo, run = spawnSync, releaseCurrentDir = path.join(os.homedir(), '.local', 'share', 'termfleet', 'releases', 'current') } = {}) {
  let families = [];
  try {
    const ps = run('ps', ['-eo', 'pcpu,args', '--no-headers'], { encoding: 'utf8', timeout: 10_000 });
    const rows = String(ps.stdout || '').split('\n').map((l) => /^\s*([\d.]+)\s+(.*)$/.exec(l)).filter(Boolean).map((m) => ({ cpu: Number(m[1]), command: m[2] }));
    families = busyFamilies(rows);
  } catch { /* unreadable process list: no families */ }
  let planDoor = { ok: true };
  try {
    const r = run(process.execPath, ['scripts/plan-door.mjs', 'check'], { cwd: repo, encoding: 'utf8', timeout: 60_000 });
    if (r.status !== 0) planDoor = { ok: false, detail: String(r.stderr || r.stdout || 'exit ' + r.status).trim().slice(0, 160) };
  } catch (error) { planDoor = { ok: false, detail: error.message }; }
  let releaseNodeModulesTarget = null;
  try {
    const nm = path.join(releaseCurrentDir, 'node_modules');
    if (fs.lstatSync(nm).isSymbolicLink()) releaseNodeModulesTarget = fs.readlinkSync(nm);
  } catch { /* no current release symlink */ }
  return assessTooling({ load1: os.loadavg()[0], cpus: os.cpus().length, families, planDoor, releaseNodeModulesTarget });
}
