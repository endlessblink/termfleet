#!/usr/bin/env node
// Stop hook (Claude Code): D91. Noam 31 Oct: "i dont want to stop until the plan is finished". A session that named a
// plan task (termfleet-plan.mjs <id>, within the last 2 hours) may not finish while any plan task is open.
// Ways to stop: no open task, a pause note (a real question waits on Noam), or the loop cap. Off: TERMFLEET_PLAN_DRIVER=off.
import { existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openTasks, readActive, ACTIVE_MAX_AGE_MS, REPO } from './lib/plan-gate.mjs';

const STATE = process.env.TERMFLEET_PLAN_DRIVER_STATE || path.join(homedir(), '.local/share/termfleet/plan-driver.json');
const PAUSE = process.env.TERMFLEET_PLAN_PAUSE || path.join(homedir(), '.local/share/termfleet/plan-pause.json');
export const CAP = 40;
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

// The active-task file is one global file, so a session in another project (Freelance Desk, 9 Nov) inherited the driver for two hours and was
// blocked from ending its turn. The driver now binds to the TermFleet repo (cwd inside it) or to the session that named the task.
const inRepo = (cwd) => { const rel = path.relative(REPO, path.resolve(cwd)); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };
export const sessionApplies = (payload, active) => {
  if (!payload || (!payload.cwd && !payload.session_id)) return true;  // no payload: the old behaviour
  if (active?.session && payload.session_id) return active.session === payload.session_id;
  return payload.cwd ? inRepo(payload.cwd) : true;
};

export function decide({ now = Date.now(), tasks = openTasks(), active = readActive(), pause = readJson(PAUSE), state = readJson(STATE), payload = null } = {}) {
  if (process.env.TERMFLEET_PLAN_DRIVER === 'off') return { stop: true, why: 'off' };
  if (!sessionApplies(payload, active)) return { stop: true, why: 'this session is not in the TermFleet project' };
  if (!active || now - active.at > ACTIVE_MAX_AGE_MS) return { stop: true, why: 'this session is not working a plan task' };
  if (!tasks.length) return { stop: true, why: 'plan finished' };
  if (pause && now - pause.at < 6 * 3600_000) return { stop: true, why: `paused: ${pause.reason || 'a question waits on Noam'}` };
  const recent = state && now - state.since < 2 * 3600_000 ? state.count : 0;
  if (recent >= CAP) return { stop: true, why: 'loop cap reached' };
  const at = tasks.findIndex((t) => t.id === active.id);
  const next = tasks[at + 1] || tasks.find((t) => t.id !== active.id) || tasks[0];
  return { stop: false, count: recent + 1, message: `Plan driver (D91): the plan is not finished (${tasks.length} open: ${tasks.map((t) => t.id).join(', ')}). Noam: "i dont want to stop until the plan is finished". Continue now with ${next.id}: ${next.text}. If you truly need his decision, ask it with AskUserQuestion and run: node scripts/termfleet-plan.mjs pause "<why>".` };
}

const startedAsCommand = (() => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (startedAsCommand) {
  let payload = null;
  try { payload = JSON.parse(readFileSync(0, 'utf8')); } catch { /* no payload: old behaviour */ }
  const r = decide({ payload, active: readActive({ where: payload?.worktree || payload?.cwd || process.cwd() }) });
  if (r.stop) process.exit(0);
  const prev = readJson(STATE);
  const now = Date.now();
  mkdirSync(path.dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify({ since: prev && now - prev.since < 2 * 3600_000 ? prev.since : now, count: r.count }));
  process.stderr.write(r.message + '\n');
  process.exit(2);
}
