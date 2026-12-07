// S2.161 design D (Noam's button, 7 Dec 2026 ~08:40; docs/design/system-notices-2026-12-06/after-d.html):
// "לנקות את המסך" is the first row of the bot's ⋯ menu, alone above a hairline. A tap hides everything before now
// from this chat's view; one quiet line stays at the top, "המסך נוקה · הבוט זוכר הכול · להציג שוב", and "להציג שוב"
// brings it all back. The mark lives on the bridge (one per chat, POST /api/bot/screen), so a reload, the phone and
// the computer all draw the same chat. Nothing is deleted and the bot's memory is not touched. Open matters (an open
// question card, the waiting line) are never hidden. Hebrew only, as drawn.

const BIN = 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13';

/** The menu row and the hairline under it (first in the ⋯ menu). */
export function clearScreenRowHtml() {
  return `<button type="button" class="menu-item" data-act="clear-screen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${BIN}"/></svg><span class="menu-label" lang="he">לנקות את המסך</span></button><div class="menu-sep"></div>`;
}

/** The rows the chat draws: after the mark only, plus every row in `keep` (open questions). No mark: all rows. */
export function visibleAfterClear(messages, clearedAt, keep = new Set()) {
  const mark = Number(clearedAt) || 0;
  if (!mark) return messages;
  return messages.filter((m) => keep.has(m?.id) || Number(m?.at) > mark);
}

/** The one quiet line at the top of a cleared chat. */
export function clearedLineHtml() {
  return `<p class="screen-cleared" dir="rtl" lang="he"><span>המסך נוקה · הבוט זוכר הכול ·</span><button type="button" class="screen-show-again">להציג שוב</button></p>`;
}

// As drawn in the mockup's .cleared line: centred, 13px, muted, the link underlined in the same muted colour.
export const clearScreenCss = `#main .bot-feed>.screen-cleared,.screen-cleared{display:flex;justify-content:center;gap:6px;font-size:13px;color:var(--muted);margin:8px 0 14px;padding:0;text-align:center}
.screen-cleared .screen-show-again{background:none;border:0;padding:0;min-height:0;min-width:0;font:inherit;color:var(--muted);text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.screen-cleared .screen-show-again:focus-visible{outline:2px solid var(--muted);outline-offset:2px;border-radius:2px}`;

/** Sets (true) or removes (false) this chat's mark on the bridge. */
export async function setScreenCleared(id, cleared) {
  const r = await fetch('/api/bot/screen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, cleared: Boolean(cleared) }), signal: AbortSignal.timeout(8000) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || 'That did not work.');
  return body.screenClearedAt;
}

/** "להציג שוב" in the chat: one listener per chat area; redraws after the bridge answers. */
export function wireShowAgain(main, idNow, redraw) {
  if (main.dataset.showAgainWired) return;
  main.dataset.showAgainWired = '1';
  main.addEventListener('click', async (e) => {
    if (!e.target.closest('.screen-show-again')) return;
    try { await setScreenCleared(idNow(), false); } catch { /* the line stays; the next draw shows the truth */ }
    redraw();
  });
}
