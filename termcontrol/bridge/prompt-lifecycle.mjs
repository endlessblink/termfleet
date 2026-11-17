/** A status sidecar saying "waiting" is not evidence that its old prompt still exists. */
export function promptObservation({ card, pane, available = true, ask, screen = '', screenAsks = false }) {
  if (!available) return 'unknown';
  if (!pane || pane.alive === false || pane.exited === true) return 'closed';
  if (card && ((card.provider && card.provider !== pane.provider)
    || (card.sessionId && pane.sessionId && card.sessionId !== pane.sessionId))) return 'replaced';
  if (ask?.id) return 'active';
  // An unreadable/empty screen is not proof of cancellation: an approval must not be dropped on a screen that
  // could not be read, also when the status record says idle. Keep history and approvals, but do not claim it is
  // currently answerable or send reminders. Only a terminal that is working again has, by its own word, moved
  // past the prompt (bot-events: "once the prompt was answered, the same question asked again is a new card").
  if ((!String(screen ?? '').trim() && pane.turn !== 'working') || screenAsks) return 'unknown';
  return 'absent';
}
