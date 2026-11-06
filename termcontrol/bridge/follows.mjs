/**
 * A bot following another agent is woken when that agent finishes. Noam
 * (2026-10-21): "למה אתה ממשיך לעדכן על פעולות של בוטים אחרים בלי שנתבקשת?"
 * So a follow is for one job: it ends by itself after the first finished turn,
 * and a bot can end it early with `termfleet-team unfollow <who>` (or --all).
 * Ended entries stay in the list (the chat still shows who it worked with) but
 * never wake the bot or post that agent's prompts again.
 */
// S2.39: a `reserved` row is written BEFORE input is sent (delivery marker + time). It is inactive: it cannot wake anyone or
// make an idle agent "owed" a report until the receiver's own record proves the message arrived (settleReserved).
export const followActive = (h) => !h?.ended && !h?.reserved;

/** Pure. A stale reservation becomes a normal follow when `delivered(row)` is true, or ends as not delivered when it is false.
 * Anything else (younger than ttlMs, or evidence unreadable = null) is left alone. Never sends or replays anything. */
export function settleReserved(list, { now = Date.now(), ttlMs = 3 * 60_000, delivered = () => null } = {}) {
  let count = 0;
  const next = (Array.isArray(list) ? list : []).map((h) => {
    if (!h?.reserved || h.ended) return h;
    const at = Number(h.reserved.at) || Number(h.at) || 0;
    if (now - at < ttlMs) return h; // a live sender settles its own reservation first
    let proof = null;
    try { proof = delivered(h); } catch { proof = null; }
    if (proof === true) { count++; const { reserved, ...rest } = h; return { ...rest, promoted: now }; }
    if (proof === false) { count++; return { ...h, ended: now, endedReason: 'not-delivered' }; }
    return h;
  });
  return { list: next, count };
}

/** Mark matching entries ended. `paneId: null` with `all` ends every one; started helpers end only when named. */
export function endFollows(list, { paneId = null, all = false, followedOnly = false, at = Date.now() } = {}) {
  let count = 0;
  const next = (Array.isArray(list) ? list : []).map((h) => {
    if (!h?.paneId || h.ended) return h;
    if (followedOnly && !h.followed) return h;
    if (all ? !h.followed : h.paneId !== paneId) return h;
    count++;
    return { ...h, ended: at };
  });
  return { list: next, count };
}
