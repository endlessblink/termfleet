// S2.25: who is owed a report is decided here, as pure functions over the durable chat rows (chat record, not memory, decides; R-21941).
// The sweep in bot-events.mjs only supplies the rows, the follow and the pane state; nothing here reads a clock or calls a bot.

/** A system row (finished, blocked or any event row) exists for the pane after `since`. */
export function reportRowSince(rows, paneId, since) {
  return (rows || []).some((m) => m.pane === paneId && m.system && Number(m.at) > Number(since));
}

/** A finished, blocked or denied row exists for the pane after `since` (S2.25: a refused action is an event the owner is owed, like a finish). */
export function finishRowSince(rows, paneId, since) {
  return (rows || []).some((m) => m.pane === paneId && ['finished', 'blocked', 'denied'].includes(m.system) && Number(m.at) > Number(since));
}

/**
 * For one followed pane: which part of its report is still owed.
 *  - rowOwed: it is idle, followed since `follow.at`, has no row since then, and did not just finish working here.
 *  - wakeOwed: a finished/blocked row exists since the follow began, it is idle, followed, and did not just finish working here.
 * `beforeState` is the state seen on the previous sweep; "working" means this sweep itself sees the finish and handles it.
 */
export function reportOwed({ rows, paneId, follow, state, beforeState }) {
  const followed = Boolean(follow?.followed);
  const since = Number(follow?.at);
  const rowSince = reportRowSince(rows, paneId, since);
  const rowOwed = state === 'idle' && followed && since > 0 && !rowSince && beforeState !== 'working';
  const wakeOwed = state === 'idle' && followed && beforeState !== 'working' && finishRowSince(rows, paneId, since);
  return { rowSince, rowOwed, wakeOwed };
}
