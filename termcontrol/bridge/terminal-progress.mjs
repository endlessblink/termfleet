// S2.64 (Noam R-25061): one honest record of how far a working terminal agent is. Built only from the agent's own status
// record (sidecar) and from how long past runs really took; never guessed from screen text, never a made-up percent.
import { usualMinutes } from './eta.mjs';

const STUCK_AFTER_MS = 5 * 60_000;

/**
 * @param sidecar the agent's own status record (todos, now, turn, updatedAt, turnEventAt)
 * @param opts { now, startedAt (ms, when the work began), durations (ms of past finished runs), waitingOnNoam (string|null), alive }
 * @returns record, or null when the terminal is not live (a dead terminal never shows a bar)
 */
export function buildTerminalProgress(sidecar, { now = Date.now(), startedAt = null, durations = [], waitingOnNoam = null, alive = true, paneState = null, stalledMs = 0 } = {}) {
  if (!alive || !sidecar) return null;
  waitingOnNoam ||= paneState === 'waiting' || (!paneState && sidecar.turn === 'waiting') ? 'The agent is waiting for Noam' : null;
  const todos = Array.isArray(sidecar.todos) ? sidecar.todos.filter(t => t && typeof t === 'object') : [];
  const total = todos.length || null;
  const done = todos.filter(t => t.status === 'completed').length;
  const doingStep = todos.find(t => t.status === 'in_progress');
  const lastActivity = Math.max(Number(sidecar.turnEventAt) || 0, Number(sidecar.updatedAt) || 0) || null;
  const silentMs = paneState === 'stuck' && stalledMs > 0 ? stalledMs : lastActivity ? Math.max(0, now - lastActivity) : null;
  const working = sidecar.turn === 'working' || sidecar.turn === 'running';
  const state = waitingOnNoam ? 'waiting-on-noam' : paneState === 'unknown' ? 'unknown' : paneState === 'stuck' ? 'quiet' : working ? (silentMs !== null && silentMs > STUCK_AFTER_MS ? 'quiet' : 'working') : 'idle';
  const runningMs = startedAt ? Math.max(0, now - startedAt) : null;
  const usual = usualMinutes(durations);
  const nowLine = String(doingStep?.activeForm || doingStep?.content || sidecar.now || '').replace(/\s+/g, ' ').trim().slice(0, 160) || null;
  return {
    version: 1, state, nowLine,
    steps: total ? { done, total } : null,   // null = steps unknown: the bar must say "working, no estimate", never a fake percent
    runningMs, silentMs,
    usualMinutes: usual ? usual.minutes : null,
    overdue: Boolean(usual && runningMs !== null && runningMs > usual.minutes * 60_000 * 2),
    waitingOnNoam: waitingOnNoam || null,
    at: now,
  };
}
