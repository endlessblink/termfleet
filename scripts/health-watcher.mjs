#!/usr/bin/env node
// Runs OUTSIDE the bridge (user systemd timer, every minute), so a bridge failure or pause cannot silence it (Noam 2026-11-02).
// Writes its own heartbeat, which the bridge checks in return; notifies through the same push queue, once per problem.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { judge, settle } from './lib/health-watch.mjs';
import { scanHelperLinks } from './link-check.mjs';
import { Push } from '../termcontrol/bridge/push.mjs';
const cfg = process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol');
const dir = path.join(cfg, 'health'); fs.mkdirSync(dir, { recursive: true });
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return d; } };
const now = Date.now();
let bridgeActive = false;
try { bridgeActive = execFileSync('systemctl', ['--user', 'is-active', 'termcontrol.service'], { encoding: 'utf8' }).trim() === 'active'; } catch { bridgeActive = false; }
const ops = path.join(cfg, 'automatic-operations');
let pendingOps = [];
try { pendingOps = fs.readdirSync(ops).filter((n) => n.endsWith('.pending.json')).map((n) => { const f = path.join(ops, n); let at = fs.statSync(f).mtimeMs, kind = null; try { const row = JSON.parse(fs.readFileSync(f, 'utf8')); at = row.at || at; kind = row.kind || null; } catch { /* use mtime */ } return { id: n.replace('.pending.json', ''), at, kind }; }); } catch { /* none */ }
let browserUnits = 0, browserProcs = 0;
try {
  const units = execFileSync('systemctl', ['--user', 'list-units', '--no-legend', '--plain', 'termfleet-bot-browser-*'], { encoding: 'utf8' }).split('\n').filter((l) => /\.scope/.test(l)).map((l) => l.trim().split(/\s+/)[0]);
  browserUnits = units.length;
  for (const u of units) { const cg = execFileSync('systemctl', ['--user', 'show', u, '-p', 'ControlGroup', '--value'], { encoding: 'utf8' }).trim(); try { browserProcs += fs.readFileSync(`/sys/fs/cgroup${cg}/cgroup.procs`, 'utf8').split('\n').filter(Boolean).length; } catch { /* unit just ended */ } }
} catch { /* no browser services: nothing to count */ }
// S2.30: a day of measured counts decides the cap on open browsers per bot; recorded only while a browser exists, so the file stays small.
if (browserUnits > 0) { try { fs.appendFileSync(path.join(cfg, 'health', 'browser-counts.jsonl'), JSON.stringify({ at: now, units: browserUnits, procs: browserProcs }) + '\n'); } catch { /* counting never fails the watcher */ } }
let planDrift = null, ledgerShadow = null;
try {
  const { openStore } = await import('../termcontrol/bridge/task-store.mjs'); const { viewDrift } = await import('../termcontrol/bridge/task-door.mjs');
  const dbFile = path.join(os.homedir(), '.local/share/termfleet/plan-tasks.db');
  if (fs.existsSync(dbFile)) planDrift = viewDrift(openStore(dbFile), fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'openspec/changes/rebuild-termcontrol-message-core/tasks.md'), 'utf8'));
  if (fs.existsSync(dbFile)) {
    const ledgerFile = path.join(os.homedir(), '.local/share/termfleet/requirements/ledger.jsonl');
    const buf = fs.readFileSync(ledgerFile); let n = 0; for (let i = 0; i < buf.length; i++) if (buf[i] === 10) n++;
    ledgerShadow = { ledger: n, db: Number(openStore(dbFile).prepare('SELECT COUNT(*) AS c FROM events').get().c) };
  }
} catch { /* no plan database yet: nothing to compare */ }
const bridgeHeartbeat = read('bridge-heartbeat.json', {});
const helperLinks = scanHelperLinks(path.join(cfg, 'bots'), { now, host: bridgeActive ? bridgeHeartbeat.helperLinks : null });
const problems = judge({ now, bridgeActive, bridgeHeartbeatAt: bridgeHeartbeat.at, pendingOps, browserUnits, browserProcs, planDrift, ledgerShadow, helperLinks });
const prev = read('watcher-state.json', {});
// E-27: when the helper links cannot be fully read (the bridge is restarting), their absence this run proves nothing.
const { notify, state } = settle({ pending: prev.pending || [], announced: prev.announced || [] }, problems, { unsure: helperLinks.coverage === 'complete' ? [] : ['helper-result:'] });
const push = new Push();
for (const p of notify) push.notify({ title: p.title, body: p.body, url: '/', force: true }).catch(() => {});
fs.writeFileSync(path.join(dir, 'watcher-state.json'), JSON.stringify({ ...state, at: now }));
fs.writeFileSync(path.join(dir, 'watcher-heartbeat.json'), JSON.stringify({ at: now, helperLinks: { coverage: helperLinks.coverage, lostTotal: helperLinks.lostTotal, unknown: helperLinks.unknown } }));
