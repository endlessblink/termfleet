// One plain terminal's row in the terminals list (Q.29, design approved by Noam 16.12):
// its name, a Hebrew state and the last command it ran.
// A finished or failed command keeps its state for half an hour, then the row goes quiet.

export const SHELL_RESULT_KEEP_MS = 30 * 60 * 1000;

export const FAILED_MARK = '<svg viewBox="0 0 12 12"><path d="M3.3 3.3 8.7 8.7M8.7 3.3 3.3 8.7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

/**
 * kind is one of: working, needs-you, done, failed, idle.
 * Returns null for anything that is not a plain terminal.
 */
export function shellRowState(pane, { he = true, now = Date.now(), state = '' } = {}) {
  if (pane?.provider !== 'shell') return null;
  const run = pane.shellCommand || {};
  const command = String(run.command || '').trim();
  const pick = (kind, heWords, enWords) => ({ kind, words: he ? heWords : enWords, command });
  if (state === 'needs-you' || pane.turn === 'needs-you') return pick('needs-you', 'מחכה לך', 'Waiting for you');
  if (pane.turn === 'working' || (command && !run.endedAt)) return pick('working', 'עובד', 'Working');
  const fresh = command && run.endedAt && now - run.endedAt < SHELL_RESULT_KEEP_MS;
  if (fresh && Number.isInteger(run.lastExit) && run.lastExit !== 0) {
    return pick('failed', `נכשל · קוד ${run.lastExit}`, `Failed · code ${run.lastExit}`);
  }
  if (fresh) return pick('done', 'הסתיים', 'Finished');
  return pick('idle', 'פנוי', 'Free');
}
