// Desktop journeys of `npm run usable`: the INSTALLED release, on a private virtual screen, with a throwaway home
// and its own terminal service. Called from run.mjs inside the network sandbox.
//
// Isolation, proven before anything starts (if any proof fails, every desktop journey is "could not run"):
//  - the run is inside a network sandbox: nothing on his machine's network (bridge, Watchpost, cloud) is reachable;
//  - the app gets a private XDG_RUNTIME_DIR, and the release builds its terminal-service socket from it
//    (src-tauri/src/platform_paths.rs: runtime_dir() reads XDG_RUNTIME_DIR first), so its socket path is private
//    and is checked to differ from his live socket path;
//  - its own virtual screen (xvfb-run -a, no TCP) and its own message bus (dbus-run-session);
//  - every process it starts carries USABLE_WORLD in its environment and only those are ever stopped.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const DESKTOP_JOURNEYS = [
  { id: 'D01', core: true, title: 'Open the desktop app and see a terminal' },
  { id: 'D02', core: true, title: 'Type a command in a terminal and see it run' },
  { id: 'D03', core: true, title: 'Start an agent and see its true status (working, then needs him)' },
  { id: 'D04', core: true, title: 'Close and reopen the app: terminals and their text come back' },
  { id: 'D05', core: true, title: 'After a restart of the computer (terminal service stopped), terminals come back usable' },
  { id: 'D06', core: false, title: 'Add a note and see it where he is looking' },
];

const cannotAll = (reason, only) => DESKTOP_JOURNEYS.filter((d) => !only.length || only.includes(d.id))
  .map((d) => ({ id: d.id, title: d.title, core: d.core, size: 'desktop-app', verdict: 'could-not-run', cannot: reason, expects: [], universal: [], pressed: [], shot: null, seconds: 0 }));

export async function runDesktop({ shots, only = [], log = () => {} }) {
  const realHome = process.env.USABLE_REAL_HOME || os.homedir();
  const bin = process.env.USABLE_DESKTOP_BIN || path.join(realHome, '.local/share/termfleet/current/termfleet');
  if (process.env.USABLE_SANDBOX !== '1') return cannotAll('Not inside the network sandbox, so the private app could not be guaranteed to stay away from his live bridge.', only);
  if (!fs.existsSync(bin)) return cannotAll(`The installed release was not found (${bin}).`, only);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'usable-desk-'));
  const runDir = path.join(base, 'run');
  fs.mkdirSync(runDir, { mode: 0o700 });
  const privateSocket = path.join(runDir, 'terminal-workspace', 'daemon.sock');
  const liveSocket = path.join(`/run/user/${process.env.USABLE_REAL_UID || 1000}`, 'terminal-workspace', 'daemon.sock');
  if (privateSocket === liveSocket || privateSocket.startsWith('/run/user/')) return cannotAll('The private terminal-service socket would not be private.', only);
  const outFile = path.join(base, 'result.json');
  const env = {
    HOME: path.join(base, 'home'), USER: 'dev', LOGNAME: 'dev', SHELL: '/bin/bash', LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8', TERM: 'xterm-256color',
    PATH: `${path.join(base, 'home', 'bin')}:/usr/local/bin:/usr/bin:/bin`,
    XDG_RUNTIME_DIR: runDir, XDG_DATA_HOME: path.join(base, 'data'), XDG_CONFIG_HOME: path.join(base, 'home', '.config'),
    XDG_CACHE_HOME: path.join(base, 'cache'), XDG_STATE_HOME: path.join(base, 'state'), TMPDIR: path.join(base, 'tmp'),
    GDK_BACKEND: 'x11', USABLE_WORLD: base, USABLE_SANDBOX: '1', USABLE_DESKTOP_BIN: bin, USABLE_SHOTS: shots, USABLE_ONLY: only.join(','),
    USABLE_PRIVATE_SOCKET: privateSocket, USABLE_LIVE_SOCKET: liveSocket, USABLE_OUT: outFile, USABLE_REPO: path.resolve(HERE, '..', '..'),
    TERMFLEET_SCREEN_GATE: 'off', TERMFLEET_GEOMETRY_LOG: path.join(base, 'tmp', 'geometry.jsonl'),
  };
  for (const d of [env.HOME, env.XDG_DATA_HOME, env.XDG_CONFIG_HOME, env.XDG_CACHE_HOME, env.XDG_STATE_HOME, env.TMPDIR]) fs.mkdirSync(d, { recursive: true });
  log(`desktop: private screen, home ${env.HOME}, socket ${privateSocket} (his is ${liveSocket})`);
  const child = spawn('xvfb-run', ['-a', '-s', '-screen 0 1600x1000x24 -nolisten tcp', 'dbus-run-session', '--', process.execPath, path.join(HERE, 'desktop-session.mjs')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  // Only the session's own lines are shown; the message bus and portals are noisy on a private screen.
  child.stdout.on('data', (d) => { for (const line of String(d).split('\n')) if (line.startsWith('@@ ')) log('desktop ' + line.slice(3)); else if (line.trim()) fs.appendFileSync(path.join(base, 'session.out'), line + '\n'); });
  child.stderr.on('data', (d) => fs.appendFileSync(path.join(base, 'session.err'), d));
  const code = await new Promise((r) => { const t = setTimeout(() => { child.kill('SIGKILL'); r('timeout'); }, 15 * 60 * 1000); child.on('exit', (c) => { clearTimeout(t); r(c); }); });
  // Stop anything of ours that is left (found by environment, never by name).
  for (const p of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(p)) continue;
    try { if (fs.readFileSync(`/proc/${p}/environ`, 'utf8').split('\0').includes(`USABLE_WORLD=${base}`)) process.kill(Number(p), 'SIGKILL'); } catch {}
  }
  let results;
  try { results = JSON.parse(fs.readFileSync(outFile, 'utf8')); } catch { results = null; }
  if (!results) {
    const err = (() => { try { return fs.readFileSync(path.join(base, 'session.err'), 'utf8').slice(-400); } catch { return ''; } })();
    return cannotAll(`The private desktop session ended without a result (exit ${code}). ${err.replace(/\s+/g, ' ').slice(0, 300)}`, only);
  }
  fs.rmSync(base, { recursive: true, force: true });
  return results;
}
