#!/usr/bin/env node
// Runs OUTSIDE the bridge (user systemd timer, every minute), so a bridge failure or pause cannot silence it (Noam 2026-11-02).
// Writes its own heartbeat, which the bridge checks in return; notifies through the same push queue, once per problem.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { judge, settle } from './lib/health-watch.mjs';
import { Push } from '../termcontrol/bridge/push.mjs';
const cfg = path.join(os.homedir(), '.config', 'termcontrol');
const dir = path.join(cfg, 'health'); fs.mkdirSync(dir, { recursive: true });
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return d; } };
const now = Date.now();
let bridgeActive = false;
try { bridgeActive = execFileSync('systemctl', ['--user', 'is-active', 'termcontrol.service'], { encoding: 'utf8' }).trim() === 'active'; } catch { bridgeActive = false; }
const ops = path.join(cfg, 'automatic-operations');
let pendingOps = [];
try { pendingOps = fs.readdirSync(ops).filter((n) => n.endsWith('.pending.json')).map((n) => { const f = path.join(ops, n); let at = fs.statSync(f).mtimeMs; try { at = JSON.parse(fs.readFileSync(f, 'utf8')).at || at; } catch { /* use mtime */ } return { id: n.replace('.pending.json', ''), at }; }); } catch { /* none */ }
const problems = judge({ now, bridgeActive, bridgeHeartbeatAt: read('bridge-heartbeat.json', {}).at, pendingOps });
const prev = read('watcher-state.json', {});
const { notify, state } = settle({ pending: prev.pending || [], announced: prev.announced || [] }, problems);
const push = new Push();
for (const p of notify) push.notify({ title: p.title, body: p.body, url: '/', force: true }).catch(() => {});
fs.writeFileSync(path.join(dir, 'watcher-state.json'), JSON.stringify({ ...state, at: now }));
fs.writeFileSync(path.join(dir, 'watcher-heartbeat.json'), JSON.stringify({ at: now }));
