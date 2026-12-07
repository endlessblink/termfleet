// Proof that `npm run usable` left his live product alone: his bridge, his terminal service and his desktop app
// are found by reading /proc (never by touching them) before and after the run, and must be the same processes.
// Anything the run itself starts carries USABLE_WORLD in its environment and is never counted as his.
import fs from 'node:fs';
import path from 'node:path';

const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };

export function liveSnapshot(uid = process.getuid()) {
  const out = { bridge: [], daemon: [], app: [], socket: null, at: Date.now() };
  for (const p of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(p)) continue;
    const cmd = read(`/proc/${p}/cmdline`).split('\0').filter(Boolean);
    if (!cmd.length) continue;
    const env = read(`/proc/${p}/environ`);
    if (env.includes('USABLE_WORLD=') || env.includes('USABLE_SANDBOX=1')) continue; // ours
    const line = cmd.join(' ');
    // His bridge uses his own config folder; test suites' private bridges point TC_CONFIG_DIR elsewhere.
    const cfg = (env.split('\0').find((v) => v.startsWith('TC_CONFIG_DIR=')) || '').slice('TC_CONFIG_DIR='.length);
    if (line.includes('termcontrol/bridge/server.mjs') && cfg && !cfg.endsWith('/.config/termcontrol')) continue;
    if (line.includes('termcontrol/bridge/server.mjs')) out.bridge.push(Number(p));
    else if (line.includes('--terminal-workspace-daemon')) out.daemon.push(Number(p));
    else if (/(?:^|\/)(termfleet|terminal-workspace)$/.test(cmd[0])) out.app.push(Number(p));
  }
  const sock = path.join(`/run/user/${uid}`, 'terminal-workspace', 'daemon.sock');
  try { const s = fs.statSync(sock); out.socket = { path: sock, ino: s.ino, ctimeMs: Math.round(s.ctimeMs) }; } catch {}
  return out;
}

export function compareLive(before, after) {
  const notes = [];
  let untouched = true;
  for (const [key, name] of [['bridge', 'bridge'], ['daemon', 'terminal service'], ['app', 'desktop app']]) {
    const gone = before[key].filter((p) => !after[key].includes(p));
    const added = after[key].filter((p) => !before[key].includes(p));
    if (gone.length) { untouched = false; notes.push(`his ${name} process ${gone.join(',')} is gone (it restarted or stopped during the run; check whether another agent shipped).`); }
    else notes.push(`his ${name} ${before[key].join(',') || '(none running)'} is the same process.`);
    if (added.length) notes.push(`a new ${name} process ${added.join(',')} appeared that is not the run's own.`);
  }
  if (before.socket && after.socket && before.socket.ino !== after.socket.ino) { untouched = false; notes.push('his terminal service socket was replaced.'); }
  else if (before.socket) notes.push('his terminal service socket is the same file.');
  return { untouched, notes };
}
