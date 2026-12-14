// The throwaway world for `npm run usable`: a private copy of the bridge from THIS checkout, seeded with
// copies of the owner's real bot chats, a stand-in engine (no model is called) and a stand-in terminal service.
// Nothing here reads or writes the live bridge, the live terminal service or the live config; the real chats
// are only copied FROM.
//
// Use as a module (startWorld) or run directly to keep a world up for exploring:
//   node scripts/usable/world.mjs [--stuck]     (prints the address; Ctrl+C or SIGTERM stops everything)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..');
// Inside the run's sandbox the user id is mapped, so the real home comes from the outer run.
export const REAL_HOME = process.env.USABLE_REAL_HOME || os.userInfo().homedir;
const REAL_CONFIG = path.join(REAL_HOME, '.config', 'termcontrol');
export const PASSWORD = 'usable-run-password';

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const readJson = (f, fallback) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; } };
const stamp = (row) => { const t = row?.at ?? row?.ts; return typeof t === 'number' ? t : Date.parse(t || 0) || 0; };

/** The bots he really used in the last `days` days (never archived ones), most used first. */
export function recentBots(days = 14, realConfig = REAL_CONFIG) {
  const dir = path.join(realConfig, 'bots');
  const since = Date.now() - days * 864e5;
  const found = [];
  for (const id of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const chat = path.join(dir, id, 'chat.jsonl');
    const bot = readJson(path.join(dir, id, 'bot.json'), null);
    if (!bot || !fs.existsSync(chat) || bot.archived || bot.archivedAt) continue;
    const rows = fs.readFileSync(chat, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    const mine = rows.filter((r) => r.role === 'operator' && stamp(r) >= since);
    if (mine.length) found.push({ id, name: bot.name, ownerMessages: mine.length, last: Math.max(...mine.map(stamp)) });
  }
  return found.sort((a, b) => b.ownerMessages - a.ownerMessages);
}

/**
 * Start the private world. Options:
 *   stuckHelpers: number of stand-in helper terminals stuck on the engine's "Trust this folder?" screen (0-2)
 *   daemonDown:   the stand-in terminal service refuses every connection
 */
export async function startWorld({ stuckHelpers = 0, daemonDown = false, keep = false, log = () => {} } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'usable-'));
  const dirs = { base, cfg: path.join(base, 'cfg'), home: path.join(base, 'home'), botsHome: path.join(base, 'bots-home'), up: path.join(base, 'up'), bin: path.join(base, 'bin') };
  for (const d of [dirs.cfg, dirs.home, dirs.botsHome, dirs.up, dirs.bin, path.join(dirs.home, '.codex'), path.join(dirs.home, '.claude'), path.join(dirs.cfg, 'bots')]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(dirs.home, '.codex', 'auth.json'), '{}');
  fs.writeFileSync(path.join(dirs.home, '.claude', '.credentials.json'), '{}');
  for (const name of ['claude', 'codex']) { fs.copyFileSync(path.join(HERE, 'fake-engine.cjs'), path.join(dirs.bin, name)); fs.chmodSync(path.join(dirs.bin, name), 0o755); }

  // Seed: copies of the chats he really used in the last two weeks.
  const bots = recentBots();
  // His bots' real folders are never read: every path into an outside drive (/mnt/...) in the copied files is
  // pointed at a small stand-in folder inside this world instead (7 Dec: the D drive hung and froze every bridge
  // that looked at it). Only his chat files under ~/.config are read, and only to copy them.
  const standin = path.join(base, 'standin-mnt');
  const remap = (text) => text.replace(/\/mnt\/(?=[^\s"'\\/]+)/g, `${standin}/`);
  try { fs.cpSync(path.join(REAL_CONFIG, 'bots', 'provider-state.json'), path.join(dirs.cfg, 'bots', 'provider-state.json')); } catch {}
  for (const b of bots) {
    const to = path.join(dirs.cfg, 'bots', b.id);
    fs.cpSync(path.join(REAL_CONFIG, 'bots', b.id), to, { recursive: true, verbatimSymlinks: true });
    for (const name of fs.readdirSync(to, { recursive: true })) {
      const file = path.join(to, String(name));
      const st = fs.lstatSync(file);
      if (st.isSymbolicLink()) { if (fs.readlinkSync(file).startsWith('/mnt/')) fs.unlinkSync(file); continue; }
      if (!st.isFile() || st.size > 64 * 1024 * 1024) continue;
      const text = fs.readFileSync(file, 'utf8');
      if (text.includes('/mnt/')) fs.writeFileSync(file, remap(text));
    }
    const f = path.join(to, 'bot.json'), bot = readJson(f, {});
    b.cwd = path.join(dirs.botsHome, bot.name);
    fs.mkdirSync(b.cwd, { recursive: true });
    bot.cwd = b.cwd;
    // The bot keeps an extra folder when it had one, but it is the stand-in (so journey C21 can make it hang).
    b.extraRoots = (bot.extraRoots || []).filter((r) => typeof r === 'string' && r.startsWith(standin));
    for (const r of b.extraRoots) { fs.mkdirSync(r, { recursive: true }); fs.writeFileSync(path.join(r, 'README.txt'), 'stand-in folder for the usable run\n'); }
    bot.extraRoots = b.extraRoots;
    fs.writeFileSync(f, JSON.stringify(bot, null, 1));
  }

  // Stand-in terminal service on a private socket. It can show helper terminals stuck on the engine's own
  // folder-trust screen (text taken from his real startup log when there is one).
  const socket = path.join(base, 'd.sock');
  const paneIds = ['terminal-00dd1813-bf2d-4261-9718-d0ef6b3fa3f9-99a906e0-fa20-4537-a451-a6930b2372a4', 'terminal-2cc88142-247e-4cbf-8fbe-43e212c8ceaf-25ca2919-1205-41ea-94a3-0276a0823cfa'].slice(0, stuckHelpers);
  let trustScreen = '> You are in /home/user/project\n\n  Do you trust the contents of this directory?\n\n  Trust this folder?\n\n› 1. Trust and continue\n  2. Back to Agent Command Center\n\n  Press enter to continue';
  try {
    const rows = fs.readFileSync(path.join(REAL_CONFIG, 'startup-watch.jsonl'), 'utf8').trim().split('\n').map((l) => { try { return JSON.parse(l); } catch { return {}; } });
    const seen = rows.filter((r) => r.provider === 'codex' && /Trust this folder/.test(r.screen || '')).at(-1);
    if (seen) trustScreen = seen.screen;
  } catch {}
  const helperCwd = bots[0]?.cwd || dirs.botsHome;
  // The real terminal service saves each terminal's size next to its text; the bridge needs it to draw the screen.
  const sessionsDir = path.join(base, 'xd', 'terminal-workspace', 'sessions');
  fs.mkdirSync(sessionsDir, { recursive: true });
  // Its width is the width the captured screen was drawn at, so the bridge redraws it line for line.
  const screenLines = trustScreen.split('\n');
  const cols = Math.min(1000, Math.max(80, ...screenLines.map((l) => [...l].length + 1)));
  const rows = Math.min(500, Math.max(24, screenLines.length + 2));
  for (const id of paneIds) fs.writeFileSync(path.join(sessionsDir, `${Buffer.from(id).toString('hex')}.meta.json`), JSON.stringify({ cols, rows }));
  const stubs = paneIds.map((id) => spawn(process.execPath, [path.join(dirs.bin, 'codex'), 'stuck-helper'], { env: { PATH: process.env.PATH, TERMFLEET_PANE_ID: id, USABLE_WORLD: base }, cwd: helperCwd, stdio: 'ignore' }));
  const daemonLog = path.join(base, 'daemon.log');
  const killed = new Set(), after = new Map();
  const state = { down: daemonDown };
  const daemon = net.createServer((c) => {
    let raw = '';
    c.on('error', () => {});
    c.on('data', (k) => { raw += k; });
    c.on('end', () => {
      let r = {}; try { r = JSON.parse(raw); } catch {}
      if (r.type !== 'listSessions' && r.type !== 'snapshotSession') fs.appendFileSync(daemonLog, JSON.stringify({ at: Date.now(), request: r }).slice(0, 800) + '\n');
      if (state.down) { c.destroy(); return; }
      if (r.type === 'killSession') killed.add(r.id);
      if (r.type === 'writeStartupMenuInput') after.set(r.id, r.data === '2' ? 'Agent Command Center\r\n\r\n  Choose a folder to work in' : 'Working (0s • esc to interrupt)');
      const live = paneIds.filter((id) => !killed.has(id));
      if (r.type === 'listSessions') return c.end(JSON.stringify({ type: 'sessions', reachable: true, sessions: live.map((id, i) => ({ id, pid: stubs[paneIds.indexOf(id)].pid, runtimeRunId: 'run-' + i, lastExit: null, scrollbackBytes: 2048, managedAgentProvider: 'codex', initialCwd: helperCwd, command: 'codex' })) }));
      if (r.type === 'snapshotSession') {
        const data = after.get(r.id) || trustScreen.replace(/\n/g, '\r\n');
        return c.end(JSON.stringify(live.includes(r.id) ? { ok: true, type: 'snapshot', value: { data }, data } : { ok: false, type: 'error', message: 'no such session' }));
      }
      c.end(JSON.stringify({ ok: true, type: r.type }));
    });
  });
  await new Promise((resolve) => daemon.listen(socket, resolve));

  const port = await freePort();
  const ctlFile = path.join(base, 'ctl.json'), engineLog = path.join(base, 'engine.log'), bridgeLog = path.join(base, 'bridge.log');
  fs.writeFileSync(ctlFile, JSON.stringify({ default: { delayMs: 3000 } }));
  fs.writeFileSync(engineLog, '');
  const env = {
    ...process.env,
    HOME: dirs.home, XDG_CONFIG_HOME: path.join(base, 'xc'), XDG_DATA_HOME: path.join(base, 'xd'), XDG_CACHE_HOME: path.join(base, 'xk'), XDG_STATE_HOME: path.join(base, 'xs'),
    PATH: `${dirs.bin}:${process.env.PATH}`,
    TC_PORT: String(port), TC_HOST: '127.0.0.1', TC_CONFIG_DIR: dirs.cfg, TC_BOTS_HOME: dirs.botsHome, TC_UPLOAD_DIR: dirs.up,
    TC_BOT_CHECK_HOME: dirs.home, TC_CODEX_HOME: dirs.home, TC_ASKS_DIR: path.join(base, 'asks'),
    TERMFLEET_DAEMON_SOCKET: socket, TC_CLAUDE_BIN: path.join(dirs.bin, 'claude'), TC_CODEX_BIN: path.join(dirs.bin, 'codex'),
    TERMFLEET_GENTLE_BRAINS: '0', TC_NO_AGENT_HEALTH: '1', TC_NO_CANARY: '1', TC_NO_TERMINAL_HEALTH: '1', TC_NO_WATCHDOG: '1', TC_NO_AUTO_CLEANUP: '1', TC_NO_AUTO_SLEEP: '1', TC_NO_DOCK_ICON: '1', TC_NO_WAITING_NOTIFY: '1',
    USABLE_CTL: ctlFile, USABLE_ENGINE_LOG: engineLog, USABLE_WORLD: base,
  };
  for (const k of ['DISPLAY', 'WAYLAND_DISPLAY', 'DBUS_SESSION_BUS_ADDRESS', 'TERMFLEET_PANE_ID', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY']) delete env[k];
  // A private runtime folder, so nothing can fall back to the live terminal service's folder.
  env.XDG_RUNTIME_DIR = path.join(base, 'run');
  fs.mkdirSync(env.XDG_RUNTIME_DIR, { recursive: true, mode: 0o700 });

  let bridge = null;
  const startBridge = async () => {
    const fd = fs.openSync(bridgeLog, 'a');
    bridge = spawn(process.execPath, [path.join(REPO, 'termcontrol', 'bridge', 'server.mjs')], { env, cwd: REPO, stdio: ['ignore', fd, fd] });
    fs.closeSync(fd);
    const url = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 120; i++) {
      if (bridge.exitCode !== null) throw new Error('private bridge exited at start: ' + fs.readFileSync(bridgeLog, 'utf8').slice(-600));
      try { const r = await fetch(url + '/', { redirect: 'manual' }); if (r.status < 500) return; } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('private bridge did not answer within 30s');
  };
  const stopBridge = async (signal = 'SIGTERM') => {
    if (!bridge || bridge.exitCode !== null) return;
    const gone = new Promise((r) => bridge.once('exit', r));
    bridge.kill(signal);
    await Promise.race([gone, new Promise((r) => setTimeout(r, 6000))]);
    if (bridge.exitCode === null) { bridge.kill('SIGKILL'); await gone; }
  };
  await startBridge();
  log(`private bridge up on port ${port}, world ${base}, bots: ${bots.map((b) => b.name).join(', ')}`);

  /** Every process that belongs to this world (found by its environment, never by name). */
  const ownPids = () => {
    const mine = [];
    for (const p of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(p) || Number(p) === process.pid) continue;
      try { if (fs.readFileSync(`/proc/${p}/environ`, 'utf8').split('\0').includes(`USABLE_WORLD=${base}`)) mine.push(Number(p)); } catch {}
    }
    return mine;
  };

  return {
    base, dirs, port, url: `http://127.0.0.1:${port}`, bots, paneIds, standin, files: { ctlFile, engineLog, bridgeLog, daemonLog },
    setEngine(entries) { fs.writeFileSync(ctlFile, JSON.stringify(entries)); },
    engineStarts() { return fs.readFileSync(engineLog, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); },
    /** True when the stand-in engine was handed these words (argv or stdin) in any start since `sinceMs`. */
    engineGot(words, sinceMs = 0) { return this.engineStarts().some((s) => s.at >= sinceMs && (JSON.stringify(s.argv || []).includes(words) || String(s.stdinTail || '').includes(words))); },
    /** Stand-in engine processes running right now, per bot folder name. */
    enginesRunning() {
      const out = [];
      for (const pid of ownPids()) { try { const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0'); if (cmd[1] && cmd[1].startsWith(dirs.bin) && cmd[2] !== 'stuck-helper') out.push({ pid, bot: path.basename(fs.readlinkSync(`/proc/${pid}/cwd`)) }); } catch {} }
      return out;
    },
    daemonRequests() { try { return fs.readFileSync(daemonLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).request); } catch { return []; } },
    setDaemonDown(v) { state.down = !!v; },
    /** Makes a folder inside this world stop answering (a private mount, see hang-folder.py). Returns release(). */
    async hangFolder(dir) {
      if (!dir.startsWith(base + '/')) throw new Error('only folders inside the private world can be made to hang');
      const h = spawn('python3', [path.join(HERE, 'hang-folder.py'), dir], { env: { ...process.env, USABLE_WORLD: base }, stdio: ['ignore', 'pipe', 'pipe'] });
      let err = '';
      h.stderr.on('data', (d) => { err += d; });
      const ok = await new Promise((r) => { h.stdout.once('data', () => r(true)); h.once('exit', () => r(false)); setTimeout(() => r(false), 10000); });
      if (!ok) { try { h.kill('SIGKILL'); } catch {} throw new Error('could not make the stand-in folder hang: ' + err.trim().slice(0, 200)); }
      return async () => { if (h.exitCode === null) { h.kill('SIGTERM'); await new Promise((r) => { h.once('exit', r); setTimeout(r, 5000); }); } };
    },
    chatRows(botId) { try { return fs.readFileSync(path.join(dirs.cfg, 'bots', botId, 'chat.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } },
    bridgeLogTail(n = 1500) { try { return fs.readFileSync(bridgeLog, 'utf8').slice(-n); } catch { return ''; } },
    stopBridge, startBridge, ownPids,
    async stop() {
      await stopBridge();
      for (const s of stubs) { try { s.kill('SIGKILL'); } catch {} }
      await new Promise((r) => daemon.close(r));
      for (const pid of ownPids()) { try { process.kill(pid, 'SIGKILL'); } catch {} }
      const left = ownPids();
      if (!keep) fs.rmSync(base, { recursive: true, force: true });
      return { left };
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const world = await startWorld({ stuckHelpers: process.argv.includes('--stuck') ? 2 : 0, keep: true, log: console.log });
  console.log(JSON.stringify({ url: world.url, base: world.base, bots: world.bots }, null, 1));
  const bye = async () => { const r = await world.stop(); console.log('stopped, left over:', r.left.length); process.exit(0); };
  process.on('SIGTERM', bye); process.on('SIGINT', bye);
}
