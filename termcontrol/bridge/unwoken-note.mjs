// S2.67 (2): when a finished helper's result has not woken the bot after a minute, its own report is shown to Noam.
// That note is only true for a COMPLETION result held by something the bot can still fix. It is false noise for
// a closeability record (nothing ever wakes the bot for it) and for records held on purpose.
export const HELD_BY_DESIGN = new Set([
  'stop-changed', 'provider-changed', 'bot-generation-changed', 'bridge-closing', 'event-record-changed',
  'execution-cancelled', 'owner-request-cancelled', 'owner-request-gone', 'question-waiting',
]);

// A result whose helper later delivered a newer turn has nothing left to wake: the newer result reached the owner (S2.24).
function superseded(event, events = {}) {
  return Object.values(events).some((other) => other !== event && other.enrollmentKey && other.enrollmentKey === event.enrollmentKey
    && other.state === 'delivered' && String(other.identity?.turnId) > String(event.identity?.turnId));
}

export function unwokenNoteDue(event, now, afterMs = 60000, events) {
  const verdict = event?.wakeVerdict;
  if (!verdict || verdict.shownAt) return false;
  if (!['observed', 'pending'].includes(event.state)) return false;
  if (event.identity?.kind !== 'completion') return false;
  if (HELD_BY_DESIGN.has(verdict.failed)) return false;
  if (events && superseded(event, events)) return false;
  return now - verdict.since >= afterMs;
}
