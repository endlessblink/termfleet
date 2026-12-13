/**
 * Plain terminals report their own commands (Noam 12 Dec 2026, plan Q.27).
 *
 * A Terminal opened from the phone runs bash with termcontrol/shell/termfleet.bash, which writes
 * the same per-terminal status file the agent hooks use (source "termfleet-shell"): working with
 * the command while one runs, then idle with done and its exit code. The list reads that record
 * for plain terminals instead of guessing from the screen.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PATHS } from './paths.mjs';
import { paneSidecarPath } from '../../scripts/lib/agent-status-paths.mjs';

const SOURCE = path.resolve(import.meta.dirname, '../shell/termfleet.bash');

/** Where the startup file is kept for terminals to load; written when it is missing or old. */
export function installShellIntegration({ dir = path.join(path.dirname(PATHS.agentStatus), 'shell'), source = SOURCE } = {}) {
  const target = path.join(dir, 'termfleet.bash');
  const body = fs.readFileSync(source, 'utf8');
  let current = null;
  try { current = fs.readFileSync(target, 'utf8'); } catch { /* first install */ }
  if (current !== body) {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, body, { mode: 0o644 });
    fs.renameSync(tmp, target);
  }
  return target;
}

const quote = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;

/**
 * What the new terminal runs: bash with the startup file, and the first command (if one was typed)
 * run once inside it so it is reported like any other. Without a readable startup file it is just
 * the first command, as before.
 */
export function shellStartCommand(task, rcfile) {
  const first = String(task || '').trim();
  const start = `exec bash --rcfile ${quote(rcfile)} -i`;
  const run = first ? `TERMFLEET_SHELL_FIRST=${quote(first)} ${start}` : start;
  return `if [ -r ${quote(rcfile)} ]; then ${run}; else ${first || 'clear'}; fi`;
}

/** The plain terminal's own last report, or null when it has none (an ordinary shell). */
export function shellStatusOf(id, { file = paneSidecarPath(id) } = {}) {
  let record;
  try { record = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  if (record?.source !== 'termfleet-shell') return null;
  const turn = record.turn === 'working' ? 'working' : 'idle';
  const command = typeof record.command === 'string' ? record.command.slice(0, 400) : '';
  const exit = Number.isInteger(record.lastExit) ? record.lastExit : null;
  return {
    turn,
    turnReason: typeof record.turnReason === 'string' ? record.turnReason : null,
    command: command || null,
    lastExit: exit,
    startedAt: Number.isSafeInteger(record.startedAt) ? record.startedAt : null,
    updatedAt: Number.isSafeInteger(record.updatedAt) ? record.updatedAt : 0,
    cwd: typeof record.cwd === 'string' ? record.cwd : null,
  };
}
