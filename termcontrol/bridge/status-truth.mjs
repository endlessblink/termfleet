// S2.65: "working" must mean a live agent process with recent activity. This audit looks at every live pane the bridge sees and names
// each one shown as working that has no live process or has been silent too long; the result is written on every sweep for the scorecard.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stateOf } from './orchestrate.mjs';

const QUIET_LIMIT_MS = 30 * 60_000;

export function auditWorkingPanes(panes = [], { now = Date.now() } = {}) {
  const violations = [];
  let working = 0;
  for (const pane of panes) {
    if (!pane || stateOf(pane) !== 'working') continue;
    working++;
    const presence = pane.providerPresence?.state;
    if (pane.alive !== true || (presence && presence !== 'present')) { violations.push({ id: pane.id, reason: 'no-live-process' }); continue; }
    const touched = Number(pane.updatedAt) || Date.parse(pane.updatedAt) || 0;
    if (touched && now - touched > QUIET_LIMIT_MS && pane.pendingTools !== true) violations.push({ id: pane.id, reason: 'working-but-silent' });
  }
  return { at: now, panes: panes.length, working, violations };
}

export function statusTruthFile() { return path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'status-truth.json'); }

export function recordStatusTruth(panes, { now = Date.now(), file = statusTruthFile() } = {}) {
  const audit = auditWorkingPanes(panes, { now });
  if (process.env.NODE_TEST_CONTEXT && file === statusTruthFile()) return audit; // a test run never overwrites the real evidence file
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(audit)); } catch { /* evidence only; never blocks a sweep */ }
  return audit;
}
