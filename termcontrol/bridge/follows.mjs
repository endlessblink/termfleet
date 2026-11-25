/**
 * A bot following another agent is woken when that agent finishes. Noam
 * (2026-10-21): "למה אתה ממשיך לעדכן על פעולות של בוטים אחרים בלי שנתבקשת?"
 * So a follow is for one job: it ends by itself after the first finished turn,
 * and a bot can end it early with `termfleet-team unfollow <who>` (or --all).
 * Ended entries stay in the list (the chat still shows who it worked with) but
 * never wake the bot or post that agent's prompts again.
 */
// A follow written with a message (`sentAs`) is active only once that message's delivery entry says it arrived (deliveries.mjs), and
// not while the command that sent it still waits for the answer itself (`activeAt`). `reserved` is how such a row was named before.
export const followActive = (h, { bots = null, id = null, now = Infinity } = {}) => {
  if (h?.ended || Number(h?.activeAt || 0) > now) return false;
  const delivery = h?.sentAs || h?.reserved?.delivery;
  return delivery ? Boolean(bots?.deliveries?.proven(id, delivery)) : !h?.reserved;
};

/** The follow written with this message is over (it was answered, or it never went in). */
export function endSentFollow(list, delivery, reason, at = Date.now()) {
  let count = 0;
  const next = (Array.isArray(list) ? list : []).map((h) => (h?.sentAs === delivery && !h.ended ? (count++, { ...h, ended: at, endedReason: reason }) : h));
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
