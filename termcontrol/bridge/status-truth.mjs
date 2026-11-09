// S2.65: "working" must mean a live agent process with recent activity. This audit looks at every live pane the bridge sees and names
// each one shown as working that has no live process or has been silent too long; the result is written on every sweep for the scorecard.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stateOf } from './orchestrate.mjs';

const QUIET_LIMIT_MS = 30 * 60_000;

export function auditWorkingPanes(panes = [], { now = Date.now(), extra = [] } = {}) {
  const violations = [...extra];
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

/** S2.72: a pane with an open question for Noam that is not shown as waiting is a status lie. `asks`: Map(paneId -> ask). */
export function openQuestionViolations(panes = [], asks = new Map()) {
  return panes.filter((pane) => pane && asks.has(pane.id) && stateOf(pane) !== 'waiting').map((pane) => ({ id: pane.id, reason: 'open-question-not-waiting' }));
}

export function statusTruthFile() { return path.join(process.env.TC_CONFIG_DIR || path.join(os.homedir(), '.config', 'termcontrol'), 'status-truth.json'); }

export function recordStatusTruth(panes, { now = Date.now(), file = statusTruthFile(), extra = [] } = {}) {
  const audit = auditWorkingPanes(panes, { now, extra });
  if (process.env.NODE_TEST_CONTEXT && file === statusTruthFile()) return audit; // a test run never overwrites the real evidence file
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(audit)); } catch { /* evidence only; never blocks a sweep */ }
  return audit;
}
