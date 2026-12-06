/**
 * Agent terminals that stalled before their first turn (TF-231, S2.106; D22 + D88). The startup watch marks a terminal
 * here when its stall window ends without an automatic answer, or when an automatic answer was refused; the card that
 * Needs you and the bot chat show for that terminal (asks.mjs startupCard) is read from it. Holding it in one place
 * makes "no card and no answer" impossible: every stall the watch sees becomes this card until the terminal begins.
 */
const stalled = new Map(); // pane id -> { since, refused }

export function markStartupStall(paneId, { since, refused = null } = {}) {
  if (!paneId) return;
  const before = stalled.get(paneId);
  stalled.set(paneId, { since: before?.since ?? since, refused: refused ?? before?.refused ?? null });
}

export function startupStall(paneId) {
  return paneId ? stalled.get(paneId) || null : null;
}

export function clearStartupStall(paneId) {
  stalled.delete(paneId);
}
