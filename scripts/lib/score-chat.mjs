import { replyProblem } from '../../termcontrol/bridge/reply-contract.mjs';

/** The per-chat counting, shared with the replay tests (S2.26): the same rules run on real recorded chats. */
export function scoreChat(chat, { since, until = Date.now(), now = Date.now(), name = 'chat' } = {}) {
  const stats = { bot: name, replies: 0, long: 0, language: 0, labels: 0, ids: 0, errand: 0, plumbing: 0, empty: 0, silentAfterFinish: 0, noEta: 0, inventedLimit: 0, pileup: 0 };
  let owner = '';
  chat.forEach((m, i) => {
    if (m.role === 'operator') owner = m.text || '';
    if (Number(m.at) < since || Number(m.at) > until) return;
    // Cases 13, 17 (docs/design/complaint-cases.md): he asked for an ETA and the next reply has no minutes; a hand-off carries a limit he never set.
    if (m.role === 'operator' && /\b(?:eta|how long|how much longer|when will)\b|כמה זמן|מתי יסתיים|מתי זה/i.test(m.text || '')) {
      const next = chat.slice(i + 1).find((x) => x.role === 'bot' && x.text);
      if (next && !/\d+\s*(?:min|minute|דק)/i.test(next.text) && !/דקות|minutes?/i.test(next.text)) stats.noEta++;
    }
    if (m.role === 'handoff' && /\b(?:read[- ]only|no install|do not install|without installing|first pass|smaller folder only)\b/i.test(m.text || '') && !/\b(?:read[- ]only|no install|first pass|smaller)\b/i.test(owner)) stats.inventedLimit++;
    if (m.role === 'bot' && m.text && !m.duplicate) {
      stats.replies++;
      const p = replyProblem(owner, m.text);
      if (p) stats[p.kind] = (stats[p.kind] || 0) + 1;
    }
    if (m.role === 'event' && /^[a-f0-9]{64}$/.test(m.helperEventId || '')) {
      const answered = chat.slice(i + 1).find((x) => x.role === 'bot' && x.text && Number(x.at) - Number(m.at) <= 10 * 60_000);
      if (!answered && now - Number(m.at) > 10 * 60_000) stats.silentAfterFinish++;
    }
  });
  return stats;
}

