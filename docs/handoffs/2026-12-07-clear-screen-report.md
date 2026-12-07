# "לנקות את המסך": built from the approved design D (S2.161), 7 Dec 2026

Branch `claude/clear-screen`, cut from the S2.164 tip `a8d12bf22`. Not shipped, not pushed. Design: `docs/design/system-notices-2026-12-06/after-d.html` (Noam's button, 7 Dec ~08:40); its notes are added to `NOTES.md` there.

## What it does

- The bot's ⋯ menu has a new first row, alone above a hairline: a bin icon and "לנקות את המסך".
- A tap: everything before now leaves this chat's screen. One quiet line stays at the top: "המסך נוקה · הבוט זוכר הכול · להציג שוב". "להציג שוב" brings everything back.
- Only a per-chat "cleared at" mark is kept. It lives on the bridge, in the bot's state folder next to `read.json` (the chat's other view state), so it holds after a reload and on both the phone and the computer. The conversation record, the queue and the bot's memory are never touched. New messages after the mark show as usual.
- Open matters are never hidden: open question cards, open terminal cards and the waiting line ("6 שאלות מחכות לך") stay exactly as before.

## Design and built, side by side

| Design D (mockup) | Built, on a private copy of his real chats |
|---|---|
| ![menu, design](../design/system-notices-2026-12-06/shots/after-d-before-tap.png) | ![menu, built](2026-12-07-clear-screen/built-menu-phone.png) |
| ![after the tap, design](../design/system-notices-2026-12-06/shots/after-d-after-tap.png) | ![after the tap, phone](2026-12-07-clear-screen/built-cleared-phone.png) |

Computer (1440x900), same chat, same mark: ![after the tap, computer](2026-12-07-clear-screen/built-cleared-computer.png)

After "להציג שוב": ![shown again](2026-12-07-clear-screen/built-shown-again-phone.png)

## Differences from the picture (for your comparison)

1. **The section label "הבוט הזה" stays.** In the real menu it sits under the new hairline; the mockup has no label. I kept it rather than remove something that is there today.
2. **On the phone the menu is one step further.** The ⋯ in the phone's top bar opens a short list (search, where things stand, bot settings) since TF-229. Its "הגדרות הבוט" opens the bot menu that now starts with "לנקות את המסך". The mockup shows the menu opening straight from ⋯. I did not change the phone's top bar.
3. **His real chat keeps more than the mockup's waiting line.** It has an open held-message card ("1 מתוך 5") and an open terminal card ("יותר ריווח"). Both stay after the tap, because open matters are never hidden.
4. The row and the line are Hebrew in an English interface too ("Hebrew only").

## Proof

- `termcontrol/test/clear-screen.test.mjs` fails by assertion on `a8d12bf22`, 3 of 3 (`2026-12-07-clear-screen/proof-test-on-a8d12bf22.txt`), and passes now. It checks:
  - the mark is kept next to the chat's view state and the view carries it;
  - the record files and the queue are unchanged;
  - "להציג שוב" removes the mark;
  - the screen draws only rows after the mark, plus open questions;
  - the row is first in the menu;
  - the route exists.
- Updated to the approved menu: `bot-slim-header.test.mjs` and `topbar-one-menu.test.mjs` (their row lists gain the new first row).
- Usable-run journey **C22** (`scripts/usable/journeys.mjs`, listed in `docs/usable/daily-journeys.md`), run alone on a private copy of his chats (fake engine, private bridge, headless phone 412x915 and computer 1440x900). All of its own rules pass:
  - the first row is "לנקות את המסך";
  - the quiet line appears;
  - the old messages leave the screen;
  - the record is unchanged;
  - the screen is still clear after a reload and on the computer;
  - "להציג שוב" brings everything back.
- The run's general screen checks still flag lines that were already in his chat: the English "Still waiting…" reminders and the English held-message card. One check misread an old bot message that came back after "להציג שוב" as an error from the button. His live bridge, terminal service and desktop app were untouched (the run checks this).

## Not done

- Not shipped. The live phone has not seen it.
- The plan note under S2.161 was refused by the plan tool: the plan file has drifted from its database (not caused by this change).
