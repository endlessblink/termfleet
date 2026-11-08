// S2.70: a paused automation is never silent. Pure decision: given the barrier's status, when the pause began and what was already said,
// say whether Noam should be told now. A pause that lasts 10 minutes is announced once, then again every 6 hours while it lasts.
export const PAUSE_ALARM_AFTER_MS = 10 * 60_000;
export const PAUSE_ALARM_AGAIN_MS = 6 * 3_600_000;

export function pauseAlarmStep(status, now, state = {}) {
  if (!status?.paused) return { state: {}, notify: null };
  const since = state.since ?? now;
  const longEnough = now - since >= PAUSE_ALARM_AFTER_MS;
  const due = longEnough && (!state.notifiedAt || now - state.notifiedAt >= PAUSE_ALARM_AGAIN_MS);
  const minutes = Math.round((now - since) / 60_000);
  const reasonText = status.reason === 'unsettled automatic operations' ? 'an interrupted background job was left unfinished' : String(status.reason || 'a maintenance pause');
  return {
    state: { since, notifiedAt: due ? now : state.notifiedAt },
    notify: due ? { title: 'TermFleet background work is paused', body: `It has been paused for ${minutes} minutes: ${reasonText}. Finished agents will not be reported until it resumes.`.slice(0, 200), url: '/' } : null,
  };
}
