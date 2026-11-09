// "Is what I built in the live version?" computed from git and the running system, never from anyone's wording (Noam 7 Nov: "always tell me ... make it something that you cant skip over").
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SHIPPED = /^(scripts|termcontrol|shared|src|src-tauri)\//;
const TESTS = /(^|\/)(test|tests)\//; // tests prove code, they are not code that runs live
const APP_SIDE = /^(src|src-tauri)\//;
const CODE = /\.(mjs|js|ts|tsx|rs|css|json|py|sh|html)$/;

/** Pure. facts = {live (installed release commit), bridgeLoaded (bridge restarted after the release was built)}; git = {dirty(file), lastCommit(file), isAncestor(a, b)}. */
export function decideLive({ files, facts, git }) {
  const rows = [...new Set(files)].filter((f) => SHIPPED.test(f) && CODE.test(f) && !TESTS.test(f)).sort().map((file) => {
    if (git.dirty(file)) return { file, state: 'UNCOMMITTED' };
    const commit = git.lastCommit(file);
    if (!commit) return { file, state: 'UNCOMMITTED' };
    if (!facts.live || !git.isAncestor(commit, facts.live)) return { file, state: 'COMMITTED-NOT-RELEASED', commit };
    // 8 Nov: the running app window names its own build (the first 12 hex of its release folder are the commit it was built from).
    if (APP_SIDE.test(file)) return facts.appCommit && git.isAncestor(commit, facts.appCommit) ? { file, state: 'LIVE', commit } : { file, state: 'APP-SIDE-NEEDS-RELAUNCH', commit };
    return facts.bridgeLoaded ? { file, state: 'LIVE', commit } : { file, state: 'LIVE-BUT-BRIDGE-NOT-RESTARTED', commit };
  });
  const bad = rows.filter((r) => r.state !== 'LIVE');
  const count = (state) => rows.filter((r) => r.state === state).length;
  const parts = ['UNCOMMITTED', 'COMMITTED-NOT-RELEASED', 'LIVE-BUT-BRIDGE-NOT-RESTARTED', 'APP-SIDE-NEEDS-RELAUNCH'].filter(count).map((s) => `${count(s)} ${s.toLowerCase().replace(/-/g, ' ')}`);
  const verdict = !rows.length ? 'NO-CODE' : bad.length ? 'NOT LIVE' : 'LIVE';
  const line = !rows.length ? '' : bad.length
    ? `Live version: NOT LIVE — ${parts.join(', ')} of ${rows.length} changed file(s); ${rows.length - bad.length} already live.`
    : `Live version: LIVE — all ${rows.length} changed file(s) are in the installed release and the bridge was restarted on it.`;
  return { verdict, line, rows };
}

/** Facts from the machine. Every read is cheap and failure-tolerant (unknown = not live). */
export function liveFacts({ home = os.homedir(), run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', timeout: 2000 }) } = {}) {
  try {
    const team = fs.realpathSync(path.join(home, '.local/bin/termfleet-team'));
    const info = JSON.parse(fs.readFileSync(path.join(path.dirname(team), '..', 'release-info.json'), 'utf8'));
    let bridgeStarted = 0;
    try {
      const stamp = run('systemctl', ['--user', 'show', 'termcontrol.service', '-p', 'ActiveEnterTimestamp', '--value']).trim();
      bridgeStarted = (Number(run('date', ['-d', stamp, '+%s']).trim()) || 0) * 1000; // systemd prints a local time with a zone name Date.parse cannot read
    } catch { /* unknown */ }
    const builtAt = Date.parse(info.builtAt) || 0;
    // 10 Nov: the service's start time comes in whole seconds; a release built at 22:04:58.021 and a restart at 22:04:58 read as 'not restarted'. Compare whole seconds.
    let appCommit = null;
    try {
      const pid = run('pgrep', ['-f', `^${path.join(home, '.local/bin/termfleet')}$`]).trim().split('\n')[0];
      const release = path.basename(path.dirname(fs.readlinkSync(`/proc/${pid}/exe`)));
      appCommit = /^[0-9a-f]{12}-/.test(release) ? release.slice(0, 12) : null;
    } catch { /* the app window is not running, so nothing app-side is live */ }
    return { live: info.commit, builtAt, bridgeStarted, bridgeLoaded: bridgeStarted > 0 && bridgeStarted >= Math.floor(builtAt / 1000) * 1000, appCommit };
  } catch { return { live: null, builtAt: 0, bridgeStarted: 0, bridgeLoaded: false }; }
}

export function gitFor(repo, run = (args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', timeout: 3000 })) {
  const dirtySet = new Set(run(['status', '--porcelain', '--', ...['scripts', 'termcontrol', 'shared', 'src', 'src-tauri']]).split('\n').filter(Boolean).map((l) => l.slice(3).trim().replace(/^"|"$/g, '')));
  return {
    dirty: (f) => dirtySet.has(f),
    lastCommit: (f) => { try { return run(['log', '-1', '--format=%H', '--', f]).trim() || null; } catch { return null; } },
    isAncestor: (a, b) => { try { run(['merge-base', '--is-ancestor', a, b]); return true; } catch { return false; } },
  };
}

/** Files this turn touched: paths named in its tool inputs that exist and are dirty or were committed since the turn started. */
export function filesTouched({ inputs, repo, since, run = (args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', timeout: 3000 }) }) {
  const named = new Set();
  for (const text of inputs) for (const m of String(text).matchAll(/(?:^|[\s'"=:(])(?:\/media\/endlessblink\/data\/my-projects\/ai-development\/devops\/termfleet\/)?((?:scripts|termcontrol|shared|src|src-tauri)\/[\w./@-]+\.(?:mjs|js|ts|tsx|rs|css|json|py|sh|html))/g)) named.add(m[1]);
  let changed = new Set();
  try {
    const dirty = run(['status', '--porcelain']).split('\n').filter(Boolean).map((l) => l.slice(3).trim());
    const committed = run(['log', `--since=${new Date(since || Date.now() - 6 * 3600_000).toISOString()}`, '--name-only', '--format=']).split('\n').filter(Boolean);
    changed = new Set([...dirty, ...committed]);
  } catch { /* none */ }
  return [...named].filter((f) => changed.has(f));
}
