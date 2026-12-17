// Q.51 E (17 Dec 2026): the one quiet line under a message he sent from the phone.
//   sending          -> "שולח…"
//   written          -> "נשלח"
//   in the record    -> "נשלח · Claude קרא"   (only under his latest message, before the agent answers)
//   ~30 s, not read  -> "Claude עוד לא קרא את ההודעה" + a "לשלוח שוב" action
export const UNREAD_AFTER_MS = 30_000;

export function agentName(provider) {
  const p = String(provider || '').toLowerCase();
  if (p.includes('codex')) return 'Codex';
  if (p.includes('claude')) return 'Claude';
  if (p.includes('gemini')) return 'Gemini';
  return '';
}

/** One pending message of his. Returns {text, resend}. withRead=false where the pane keeps no record (a plain shell). */
export function pendingStatus(entry, { he = true, provider = '', now = Date.now(), withRead = true } = {}) {
  if (!entry?.delivered) return { text: he ? 'שולח…' : 'Sending…', resend: false };
  const sentAt = Number(entry.at) || Number(entry.submissionStartedAt) || 0;
  if (withRead && sentAt && now - sentAt >= UNREAD_AFTER_MS) {
    const name = agentName(provider) || (he ? 'הסוכן' : 'The agent');
    return { text: he ? `${name} עוד לא קרא את ההודעה` : `${name} has not read it yet`, resend: true };
  }
  return { text: he ? 'נשלח' : 'Sent', resend: false };
}

/** The line under his latest message once the agent's own record holds it. */
export function readLine(provider, he = true) {
  const name = agentName(provider) || (he ? 'הסוכן' : 'the agent');
  return he ? `נשלח · ${name} קרא` : `Sent · ${name} read it`;
}

/** Index of his latest message in the shown events, or -1 when the agent spoke after it (no line needed then). */
export function lastReadIndex(events) {
  for (let i = (events?.length || 0) - 1; i >= 0; i--) {
    const e = events[i];
    if (e?.kind === 'user' && !e.localApproval) return i;
    if (e?.kind === 'assistant') return -1;
  }
  return -1;
}

/** The simple line where no read can be known (a pane without a record). */
export function sentLine(entry, he = true) {
  return pendingStatus(entry, { he, withRead: false }).text;
}
