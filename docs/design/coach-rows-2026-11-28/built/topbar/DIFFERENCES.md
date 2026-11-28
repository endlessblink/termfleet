# Top bar and menu: built vs mockup (28 Nov, not shipped)

**What this is:**
- Compared with: rows.html, section "סרגל ותפריט", his button yes "כן, לבנות כך".
- The built screens are drawn from a private, throwaway copy of the coach's folder.
  - Headless, through a private bridge with fake providers and none of his cookies.
  - The copy was deleted after each run.

**Files:**
- `before-*`: the live release unify-7dfcb76d2d.
- `after-*`: the coach branch.
  - Each comes at 375 px (phone) and 1440 px (desktop).
  - Each covers: header, more menu, bot menu, bot settings, bots list, bots list ⋯, general settings in Hebrew, then general settings, header and bot menu in English.
- `mockup-desktop.png` is the drawing.
- Side-by-side pictures:
  - `side-by-side-desktop.png`: drawing | built.
  - `side-by-side-phone.png`: before | bot menu | general settings | bots list ⋯.

**What matches the drawing:**
- **The chat header has one "⋯",** this bot's menu. The list-level "⋯" (Manage) is gone from the desktop header and from the phone's "more".
- **The bot menu is headed "הבוט הזה", with 7 rows in the drawn order and icons:**
  - פעילות ואבחון
  - טרמינלים שהפעיל 20
  - תזמונים
  - זיכרון "5 לבדיקה"
  - (divider)
  - הגדרות הבוט "מודל, גיבוי, שם"
  - התראות
  - הצמדה והסתרה
- **General settings:**
  - "שפת הממשק" with a עברית | English switch.
  - "בהיר או כהה".
- **The whole interface is in one language:**
  - Hebrew unless he picks English.
  - The switch decides every label, inside a chat too.
- **Browser and general settings are in the bots list's ⋯.**

**Every difference:**
1. **"+ New" is "+ חדש", not "+ שיחה חדשה".**
   - The button opens the create menu (new bot, group, agent, folder, room). It does not start a new chat, and no "new chat" function exists today.
   - Decided by the manager (28 Nov): keep the button's function and its label "+ חדש". The drawing's "+ שיחה חדשה" assumed a function the button does not have, and there is no new function under the freeze. The manager tells Noam.
2. **The model line shows "Claude" for the coach.** The coach has no backup set. With a backup, the line reads "Codex · גיבוי Claude" as drawn (it was "Codex (גיבוי: Claude)").
3. **Rows that open a short list instead of acting at once.** Nothing that was in the old 13 rows is lost.
   - "פעילות ואבחון" opens the activity directly. When the bot has something to diagnose, it opens a short list instead: פעילות, אבחון.
   - "הגדרות הבוט" opens a short list: מודל וגיבוי, עריכת הבוט, מחיקת הבוט.
     - Delete keeps its existing tap-again confirmation ("הקישו שוב למחיקה").
   - "הצמדה והסתרה" opens a short list: הצמדה, הסתרה.
4. **"התראות" shows its state on the far side** ("פעילות" or "כבויות"). The drawing shows no value.
5. **"טרמינלים שהפעיל" shows only when the bot started terminals,** as today.
6. **Where general settings lives.** The drawing does not say where it opens. It is a row "הגדרות כלליות" in the bots list's ⋯ (bots and terminals tabs), shown as the same sheet or panel as the bot menu.
7. **Picking a language reloads the page,** so every label is drawn once in that language.
8. **The sun button at the top of the bots list stays.** It is the same light/dark switch the new row presses.
9. **The list-level items the drawing lists as "moving to the bots list" already had a door there.**
   - On the bots tab:
     - visible: new bot, plan usage, health tab;
     - in ⋯: new group, select bots, removed bots, phone notifications, and, when there are any, waiting for you and skills waiting.
   - On the terminals tab:
     - visible: sort and filter, new agent, new folder, new room;
     - in ⋯: clean up idle terminals, phone notifications.
   - Checked by a private render at 375 px.
   - "New folder" on the bots tab is reached through "+ חדש", which stays.
10. **The bot's own words keep their language.** Report row words like "בוצע / Next" come from the bot's reply, and the routine's instruction is stored English. Both are out of scope (manager, 28 Nov).
11. **On the phone, "more" still holds search, "תמונת מצב" and "הגדרות הבוט".** The drawing shows only the desktop header.

**The bridge's own English texts (a later piece, not changed).** They are stored in English by the bridge. Counts are from the coach's record.

Not checked: which of these the app translates on screen. A later piece starts with a private render of each.
- **Step lines inside "עבד · N צעדים":**
  - "Checking something" (504)
  - "Reading a terminal agent" (207)
  - "Handing work to a terminal agent" (177)
  - "Using the browser" (125)
  - "Starting a terminal agent" (116)
  - "Setting a reminder to check back" (66)
  - "Checking who is working" (54)
  - "Reading files" (46)
  - "Working" (28)
  - "Waiting for a terminal agent's answer" (18)
  - "Setting a schedule" (13)
- **Task and helper lines:**
  - "Agent · turn ended; result unverified." (36)
  - "<task> · still working · running 5 min"
  - "Closed the "<task>" …" (30)
- **Delivery notes:**
  - "NOT delivered: …"
  - "NOT sent: …"
  - "NOT started: …"
  - "Fresh start: … working memory was 80% full …"
- **Internal events** that are not drawn for him (follow-ups, snapshots, "Reply held: …"). Listed here only so they are not mistaken for screen text.
