/**
 * TF-231: "Stop this helper" on a start-screen card closed the terminal and the card simply vanished; the chat never said what
 * happened. One line, once per helper, in the chat of the bot that owns the card, in his language.
 */
const clip = (text, n) => { const s = String(text || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

export function noteHelperStopped(bots, paneId) {
  if (!paneId) return null;
  for (const bot of bots.list()) {
    const rows = bots.messages(bot.id), card = rows.findLast((m) => m.role === 'terminal-ask' && m.pane === paneId);
    if (!card) continue;
    if (rows.some((m) => m.helperStoppedPane === paneId)) return null;
    const label = clip(card.label, 60), named = label ? ` "${label}"` : '';
    return bots.append(bot.id, { role: 'note', helperStoppedPane: paneId, text: bots.isHebrewChat(bot.id)
      ? `עצרת את העוזר${named}. המסוף שלו נסגר ושום דבר לא הוקלד בו. אם העבודה עדיין נחוצה, בקש אותה שוב מהבוט.`
      : `You stopped the helper${named}. Its terminal was closed and nothing was typed into it. If the work is still needed, ask the bot for it again.` });
  }
  return null;
}
