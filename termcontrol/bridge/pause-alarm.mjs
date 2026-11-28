// S2.70: a paused automation is never silent. Pure decision: given the barrier's status, when the pause began and what was already said,
// say whether Noam should be told now. A pause that lasts 10 minutes is announced once, then again every 6 hours while it lasts.
export const PAUSE_ALARM_AFTER_MS = 10 * 60_000;
export const PAUSE_ALARM_AGAIN_MS = 6 * 3_600_000;

/** E-27 (R-36387): the state at the bridge's start. A pause already on then is not news: it counts as told now (again in 6 hours). */
export function pauseAlarmStart(status, now) {
  return status?.paused ? { since: now, notifiedAt: now } : {};
}

export function pauseAlarmStep(status, now, state = {}) {
  if (!status?.paused) return { state: {}, notify: null };
  const since = state.since ?? now;
  const longEnough = now - since >= PAUSE_ALARM_AFTER_MS;
  const due = longEnough && (!state.notifiedAt || now - state.notifiedAt >= PAUSE_ALARM_AGAIN_MS);
  const minutes = Math.round((now - since) / 60_000);
  // 17 Nov: an unfinished job no longer pauses anything, so it is never the cause named here. Only these real causes pause background work.
  const reasonText = { 'bridge draining': 'the bridge is shutting down', 'automatic operation storage unavailable': 'its record of background jobs could not be read or written',
    'startup maintenance pause': 'a maintenance pause is switched on', 'maintenance marker': 'a maintenance pause is switched on',
    'maintenance marker unreadable': 'the maintenance switch could not be read' }[status.reason] || String(status.reason || 'a maintenance pause');
  return {
    state: { since, notifiedAt: due ? now : state.notifiedAt },
    notify: due ? { title: 'TermFleet background work is paused', body: `It has been paused for ${minutes} minutes: ${reasonText}. Finished agents will not be reported until it resumes.`.slice(0, 200), url: '/' } : null,
  };
}

/** The bridge's pause alarm (moved whole out of server.mjs): a plain timer, outside the paused gate, with this start as its baseline. */
export function startPauseAlarm({ automatic, push, every = 60_000 }) {
  let state = pauseAlarmStart(automatic.status(), Date.now());
  const timer = setInterval(() => {
    try {
      const alarm = pauseAlarmStep(automatic.status(), Date.now(), state);
      state = alarm.state;
      if (alarm.notify) push.notify(alarm.notify).catch((error) => console.error('[pause alarm]', error.message));
    } catch (error) { console.error('[pause alarm]', error.message); }
  }, every);
  timer.unref?.();
  return timer;
}
