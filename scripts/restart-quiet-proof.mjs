#!/usr/bin/env node
// E-27 proof (R-36380, R-36387: "הנוטיפיקציות האלו לגבי סשנים ישנים לא צריכים לקרות"): start the bridge on a private COPY of the live
// TermControl config, then restart it twice, with the outside health watcher running between starts (and once while the bridge is
// down, as during a ship). Counts the notification-queue rows the starts add. Nothing live is touched: the copy has no phone
// subscriptions (nothing can leave the machine), providers are stand-ins that never answer, there is no terminal service, and the
// copy is deleted at the end.
//   node scripts/restart-quiet-proof.mjs [--app <release or checkout>] [--run-seconds 240]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { privateBridgeEnvironment } from './lib/private-bridge-environment.mjs';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const app = path.resolve(arg('--app', here));
const runMs = Number(arg('--run-seconds', 240)) * 1000;
const live = process.env.TC_PROOF_SOURCE || path.join(os.homedir(), '.config', 'termcontrol');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const root = fs.mkdtempSync(path.join(process.env.TC_PROOF_TMP || os.tmpdir(), 'restart-quiet-'));
const home = path.join(root, 'home'), cfg = path.join(home, '.config', 'termcontrol');
let child = null;
try {
  fs.mkdirSync(path.dirname(cfg), { recursive: true });
  // The copy: everything but the large maintenance backups.
  fs.mkdirSync(cfg);
  for (const name of fs.readdirSync(live)) if (name !== 'maintenance-backups') execFileSync('cp', ['-a', path.join(live, name), path.join(cfg, name)]);
  // Nothing may reach his phone from the copy.
  const pushFile = path.join(cfg, 'push.json');
  const pushData = fs.existsSync(pushFile) ? JSON.parse(fs.readFileSync(pushFile, 'utf8')) : { queue: [] };
  pushData.subscriptions = []; fs.writeFileSync(pushFile, JSON.stringify(pushData, null, 1));
  const before = new Set((pushData.queue || []).map((q) => q.id));
  // Chat rows and open orders per bot, before: condition 1 is "no new row in his chat either".
  const botsDir = path.join(cfg, 'bots');
  // Read through the bridge's own reader, so a bot on the single conversation record is counted too (only while no bridge runs).
  const { Bots } = await import(path.join(app, 'termcontrol/bridge/bots.mjs'));
  const chatRows = (id) => { try { return new Bots({ dir: botsDir, run: async () => ({ text: '' }), fill: () => null, bins: { claude: '/bin/false', codex: '/bin/false' } }).messages(id).length; } catch { return -1; } };
  const orderOf = (id) => { try { return JSON.parse(fs.readFileSync(path.join(botsDir, id, 'work-order.json'), 'utf8')).data?.workOrder || null; } catch { return JSON.parse(fs.readFileSync(path.join(botsDir, id, 'bot.json'), 'utf8')).workOrder || null; } };
  const botIds = fs.readdirSync(botsDir).filter((d) => /^[0-9a-f]{12}$/.test(d));
  const rowsBefore = Object.fromEntries(botIds.map((id) => [id, chatRows(id)]));
  const openBefore = botIds.filter((id) => orderOf(id)?.state === 'confirmed');

  const l = net.createServer(); await new Promise((r) => l.listen(0, '127.0.0.1', r)); const port = l.address().port; await new Promise((r) => l.close(r));
  const env = privateBridgeEnvironment(root, { port, home, config: cfg });
  // As live: automatic actions run and the stall watchdog is on. Terminal-touching sweeps stay off (no terminal service here).
  delete env.TC_PAUSE_AUTOMATIC_ACTIONS; delete env.TC_NO_WATCHDOG;
  env.TC_APP_DIR = path.join(app, 'termcontrol/app');
  // Stand-in providers that never answer within the run (so no "could not answer" artefact), and a systemctl the watcher asks.
  const bin = env.PATH.split(':')[0];
  for (const b of ['claude', 'codex', 'opencode']) fs.writeFileSync(path.join(bin, b), '#!/bin/sh\nsleep 3600\n', { mode: 0o755 });
  env.TC_CLAUDE_BIN = path.join(bin, 'claude'); env.TC_CODEX_BIN = path.join(bin, 'codex');
  const state = path.join(root, 'bridge-state');
  fs.writeFileSync(path.join(bin, 'systemctl'), `#!/bin/sh\nif [ "$3" = is-active ] || [ "$2" = is-active ]; then cat ${state}; exit 0; fi\nexit 0\n`, { mode: 0o755 });

  const watcher = () => {
    const r = spawnSync(process.execPath, [path.join(app, 'scripts/health-watcher.mjs')], { cwd: app, env, encoding: 'utf8', timeout: 60_000 });
    if (r.status !== 0) console.log('watcher exit', r.status, String(r.stderr).slice(0, 300));
  };
  const start = async () => {
    fs.writeFileSync(state, 'active\n');
    const log = fs.openSync(path.join(root, 'bridge.log'), 'a');
    child = spawn(process.execPath, [path.join(app, 'termcontrol/bridge/server.mjs')], { cwd: root, env, stdio: ['ignore', log, log], detached: true });
    for (let i = 0; i < 150; i++) { try { await fetch(`http://127.0.0.1:${port}/login`); break; } catch { await wait(200); } }
  };
  const stop = async () => {
    fs.writeFileSync(state, 'inactive\n');
    try { process.kill(-child.pid, 'SIGTERM'); } catch {}
    for (let i = 0; i < 50 && child.exitCode === null && child.signalCode === null; i++) await wait(200);
    try { process.kill(-child.pid, 'SIGKILL'); } catch {}
    child = null;
  };
  const added = () => {
    const q = JSON.parse(fs.readFileSync(pushFile, 'utf8')).queue || [];
    return q.filter((r) => !before.has(r.id));
  };
  console.log(`App: ${app}\nCopy of ${live}: ${before.size} rows in the queue before.`);
  for (let run = 1; run <= 3; run++) {
    await start();
    for (let t = 0; t < runMs; t += 60_000) { await wait(Math.min(60_000, runMs - t)); watcher(); }
    await stop();
    watcher();   // the restart gap, as during a ship
    console.log(`After start ${run}: ${added().length} new row(s).`);
  }
  const rows = added();
  const kinds = {};
  for (const r of rows) { const k = r.title.replace(/^[^:]+: /, '<bot>: ').replace(/\d+/g, 'N'); kinds[k] = (kinds[k] || 0) + 1; }
  console.log(`Queue rows added by 3 starts: ${rows.length}`);
  for (const [k, n] of Object.entries(kinds)) console.log(`  ${n} × ${k}`);
  console.log(JSON.stringify({ before: before.size, added: rows.length, rows: rows.map((r) => ({ title: r.title, body: r.body.slice(0, 120), at: new Date(r.at).toISOString() })) }));
  const grew = botIds.map((id) => [id, chatRows(id) - rowsBefore[id]]).filter(([, n]) => n > 0);
  console.log(`Chat rows added: ${grew.length ? grew.map(([id, n]) => `${id} +${n}`).join(', ') : 'none'}`);
  for (const id of openBefore) { const o = orderOf(id); console.log(`Order of ${id} (open before): now ${o?.state}${o?.quiet ? ' (ended silently)' : ''}`); }
  process.exitCode = rows.length ? 1 : 0;
} finally {
  if (child) { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }
  fs.rmSync(root, { recursive: true, force: true });
  console.log('Copy removed:', !fs.existsSync(root));
}
