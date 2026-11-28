// Noam 2026-11-02 (R-21907..10): "I just waited for nothing while thinking that it is already running. Such failures must be noisy."
// A question the bot is blocked on is pushed again after 3 minutes, then every 10, at most 3 times. Pure.
export const NAG_AFTER_MS = 3 * 60_000, NAG_EVERY_MS = 10 * 60_000, NAG_MAX = 3;
/** pending: [{ id, text, at }], seen: Map<string, {count,last}>; returns the questions to push now and updates seen. */
export function dueQuestionNags(pending, seen, now = Date.now(), { startedAt = 0 } = {}) {
  const live = new Set(pending.map((q) => q.id));
  for (const key of [...seen.keys()]) if (!live.has(key)) seen.delete(key);
  const fire = [];
  for (const q of pending) {
    const age = now - (Number.isFinite(Number(q.at)) ? Number(q.at) : now);
    // E-27 (R-36387): a question already waiting before this start is not news now. Its reminders count as already sent on the
    // usual schedule up to now, so a restart never sends one at start; one still due later keeps its place in that schedule.
    if (!seen.has(q.id) && startedAt && Number(q.at) < startedAt) {
      const sent = age < NAG_AFTER_MS ? 0 : Math.min(NAG_MAX, 1 + Math.floor((age - NAG_AFTER_MS) / NAG_EVERY_MS));
      seen.set(q.id, { count: sent, last: sent ? now : 0 });
      continue;
    }
    const s = seen.get(q.id) || { count: 0, last: 0 };
    const due = s.count === 0 ? age >= NAG_AFTER_MS : now - s.last >= NAG_EVERY_MS;
    if (due && s.count < NAG_MAX) { fire.push({ ...q, minutes: Math.max(1, Math.round(age / 60_000)), count: s.count + 1 }); seen.set(q.id, { count: s.count + 1, last: now }); }
    else if (!seen.has(q.id)) seen.set(q.id, s);
  }
  return fire;
}
