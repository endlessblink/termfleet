# Reminder block: built vs mockup (28 Nov, not shipped)

**What this is:**
- Compared with: reminder.html, "סגור" and "פתוח · כיוון א", his button pick "כיוון א, ארבע שורות" (R-36035). His words, R-35998.
- Every picture comes from a private, throwaway copy of the coach's folder:
  - headless, fake providers, none of his cookies;
  - the copy is deleted after each run.

**Files:**
- `before-{phone,desktop}.png`: the live release unify-7ca9758559, where the block is always open.
- `after-{phone,desktop}-no-words-{closed,open}.png`: his real routine as it is today. It has no stored words yet.
- `after-{phone,desktop}-explained-{closed,open}.png`: an ILLUSTRATION.
  - The private copy's routine carries the mockup's own words. His real routines file was not touched.
  - Real words appear only once the routine's creator stores them with "termfleet-team routine explain".
- `mockup-closed-desktop.png`, `mockup-open-{desktop,phone}.png`: the drawing.
- Side by side:
  - `side-by-side-desktop.png`: drawing | built, opened.
  - `side-by-side-phone.png`: before | closed | drawing | opened | opened with no words.

**What matches the drawing:**
- **Closed by default.** It is one line: clock, "תזכורת אוטומטית", "· <name>" in bold, the time, and a chevron.
  - The bot's reply stays visible below it.
  - A press opens it; another press closes it.
  - Open or closed is held in memory for this view only, and a reload closes it again.
- **Opened, direction A.** The rows are "מה זה", "מה הבוט מתבקש", "איך הוא בודק", "הקישור שיישלח" and "למה".
  - "איך הוא בודק" shows the sentence, then the command and the file as data-font chips.
  - The link has its own row with the copy button.
  - The original instruction is folded at the bottom: "ההוראה המקורית כפי שנשלחה לבוט".
  - On the phone, the labels sit above their text, as in the mockup's phone rule.
- **The words come from the routine, never from the screen.**
  - A routine stores name, about, does, how and why, written by whoever creates or edits it.
  - Two doors write them: "termfleet-team routine add --name … --why …" and "routine explain <id> …", plus the app's create form.
  - A routine with no stored words shows "תזכורת אוטומטית" and the time only. Opened, it shows "הוראה אוטומטית, לא נכתבה על ידך." and then the original, with commands, files and links drawn as before.

**Every difference:**
1. **"מה זה" is composed.** The stored "about" sentence is followed by the schedule taken from the routine's own days and time ("רצה כל יום ב-10:00") and by "לא נכתבה על ידך." The mockup draws this as one sentence. The schedule part is data, not invented words.
2. **Older rows show "27/11 10:00" and no name.** The time of a row from another day carries its date. A row stored as "system", from before routines had their own origin, has no routine id, so it can never show a name.
3. **The path chip keeps its quotes, as in direction A of the rows.** The mockup drops them.
4. **The link keeps the existing ↗ mark and the copy button** under it.
5. **On the phone the closed line wraps** when the name is long. The chevron and the time stay on the line.
6. **The opened desktop picture is scrolled so the block's first row sits under the top bar.** It is the same block as the phone picture, which shows it from the top.
7. **No routine has stored words yet.** His animation reminder (3e81867375) needs the coach to write its words in a turn. Until then it is drawn like `after-*-no-words-*`.

**Finding, not fixed:** the animation reminder reads eat-train-repeat/out/guided-20261010/review.html, which does not exist. No guided-* folder exists at all. So every run reports "missing".
