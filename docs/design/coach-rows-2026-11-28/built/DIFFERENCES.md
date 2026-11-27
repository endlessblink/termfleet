# Direction A: built vs mockup (28 Nov)

**What this is:**
- The built chat drawn from a private, throwaway copy of the coach's record.
  - Headless, through a private bridge with fake providers and none of his cookies.
  - The copy was deleted after each run, and its removal was confirmed.
- Compared with the approved mockup: rows.html, section "שורות · כיוון א", his "מאשר כיוון א." (R-35695).
- Nothing is shipped.

**Files:**
- Before: `before-{phone,desktop}-{routine,report}.png` and `before-phone-task.png`. These come from the live release unify-fd30ee99db.
- After: `after-*`. These come from the coach branch.
- Mockup: `mockup-a-{phone,desktop}.png`.
- Side by side: `side-by-side-{phone,desktop}.png`.

**What matches the drawing:**
- The bot report is a title line plus rows. Each row has a fixed status column of glyph, word and colour (✓ בוצע, ▲ לא בוצע, ↗ לנסות, ◆ הבא).
  - On the phone the status sits above its text, as in the mockup's phone rule.
  - English replies use the same component, left to right.
- A link in a row shows the full address in the data font, on its own line, with one copy button.
- The helper task is one bordered row: icon, bold name, "Codex · 2 דק׳", and the state "◆ עוד לא נבדק" on the far side.
- The 27 Nov 10:00 row is a framed block headed "תזכורת אוטומטית · לא נכתבה על ידך" with its time.
  - Its full text is kept.
  - The command and the file path are wrapped data-font chips.
  - It is never his bubble.
  - The same rule covers rows stored as "system" before the ship and new "routine" rows.
- "עבד · N צעדים" is unchanged.

**Every difference:**
1. **English reply, middle line.**
   - The mockup marks "I couldn't count them…" as "▲ Not done".
   - The bot wrote that line with no label, so it is drawn as a plain row with an empty status column.
   - The reader never invents a status.
2. **The reminder's time.**
   - The mockup shows "10:00". The built block shows "27/11 10:00", because the row is from another day.
   - Today's rows show only the time.
3. **Quotes around the path chip.** The path chip keeps the quotes the routine wrote ('…/review.html'). The mockup drops them.
4. **Two lone full stops.**
   - These are the stops right after the path chip and after the link.
   - They are not drawn, as in the mockup. They are the only characters of the original text that are not shown.
5. **Links keep the small ↗ "opens outside" mark** of the existing link style. The mockup has none.
6. **The copy button on the phone** sits under a long link. It wraps the same way the mockup's row does at that width.
7. **The task row unfolds the agent's own words when tapped.**
   - This is the existing fold, kept so nothing is lost. The mockup draws no fold.
   - When the task has a stored name, the row shows that name instead of "משימת סוכן".
8. **Titles keep the bot's own words exactly.** For example "animations waiting for review." stays lowercase with its full stop; the mockup has "Animations waiting for review".
9. **The reminder header on the phone** wraps "…לא נכתבה על ידך" to two lines, and the time stays on one line. The mockup only draws this block at desktop width.
10. **Each bot reply keeps the existing "⋯" message menu beside it** (reply, copy). The mockup leaves it out.
11. **The mockup's own page is clipped at 375 px**, because the page is wider than a phone. The phone comparison uses what it shows.
12. **A task with found, missing or next items keeps the approved v3 card (R-34998).** Direction A draws only the task with nothing found.

**Not built (out of scope):**
- The top bar and menu proposal.
- Directions B and C.
