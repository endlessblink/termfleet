import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
/**
 * Staged rollout (Noam 2026-11-02, never everything at once): a feature listed with promoted:false runs only for its canary bots.
 * A feature that is not listed behaves as before (on), so nothing existing changes. Table: ~/.config/termcontrol/rollout.json
 */
export function readRollout(file = path.join(os.homedir(), '.config', 'termcontrol', 'rollout.json')) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
}
export function featureOn(feature, bot, table = readRollout()) {
  const row = table?.[feature];
  if (!row || row.promoted) return true;
  return Array.isArray(row.canary) && row.canary.includes(bot?.id);
}
