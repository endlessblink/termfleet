/** A status sidecar saying "waiting" is not evidence that its old prompt still exists. */
export function promptObservation({ card, pane, available = true, ask, screen = '', screenAsks = false }) {
  if (!available) return 'unknown';
  if (!pane || pane.alive === false || pane.exited === true) return 'closed';
  if (card && ((card.provider && card.provider !== pane.provider)
    || (card.sessionId && pane.sessionId && card.sessionId !== pane.sessionId))) return 'replaced';
  if (ask?.id) return 'active';
  // An unreadable/empty screen is never proof of cancellation, whatever the status record says: an approval
  // must not be dropped on a screen that could not be read. Keep history and approvals, but do not claim it
  // is currently answerable or send reminders.
  if (!String(screen ?? '').trim() || screenAsks) return 'unknown';
  return 'absent';
}
