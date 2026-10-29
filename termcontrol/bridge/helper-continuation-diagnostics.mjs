const decisions = new Set(['unknown', 'blocked', 'owed', 'resolved', 'continuing', 'superseded', 'reassigned']);
const dispositions = new Set(['waiting', 'partial']);
const MAX_AGE_MS = 30_000;
const summary = 'Automatic continuation is unavailable because current permission and blocking conditions have not been verified.';

/** Explicitly opened diagnostics only. This projection never supplies authority,
 * copies arbitrary notes, persists state, sends input or requests attention.
 * The caller supplies its observation clock; omitted time fails closed.
 */
export function continuationAuthorityDiagnostic(input) {
  const { decision, disposition, now } = input && typeof input === 'object' ? input : {};
  let observation = 'missing', recordedDecision = 'unknown';
  if (decision && !Array.isArray(decision) && decisions.has(decision.state)
    && Number.isSafeInteger(now) && now > 0
    && Number.isSafeInteger(decision.observedAt) && decision.observedAt > 0 && decision.observedAt <= now) {
    observation = now - decision.observedAt > MAX_AGE_MS ? 'stale' : 'recorded';
    if (observation === 'recorded') recordedDecision = decision.state;
  }
  return { code: 'authority-unverified', summary, observation, recordedDecision,
    recordedDisposition: dispositions.has(disposition) ? disposition : 'unknown' };
}
