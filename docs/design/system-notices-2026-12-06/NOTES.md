# System notices in the chat: design notes (S2.161, 6 Dec 2026)

Design only. No product code changed in this folder.

**Status.** Option B (`after-b.html`) was picked by Noam by button at about 23:25 and then rejected by him after a second look: "זה סתם עמוס ומלחיץ ובלאגן שלם". Option A was never picked. The current proposal is **C (`after-c.html`): one thing at a time.** It waits for his answer.

Open `index.html` (one self-contained file, pictures inside). Live pages: `before.html`, `after-c.html` (a working sketch: tap the line, "הבא", "פרטים"; `#open`, `#open2`, `#details` open it in that state), and the rejected `after-b.html`. Sources are `*.src.html` plus `chat.css`; rebuild with `node scripts/build-mockup.mjs <name>.src.html <name>.html`. Pictures in `shots/` (phone 412x915, computer 1440x900); `shots/counts.json` holds the measured counts.

## Design C in one paragraph

At rest the chat shows the conversation and one quiet line above the message box: "2 מחכים לך". Tapping it opens, in the same place, ONE matter: one sentence, two buttons whose labels say the outcome, and a small row with the position, "הבא", "פרטים" and a close mark. Nothing sits in the conversation, nothing floats over it. Matters are grouped before they are counted: two helpers asking the same start question are one matter, five old unsent messages are one matter, so his 19:52 screen is 2, not 7.

## Counts on the phone screen (measured on the pictures, system text only, his own messages not counted)

| | words | buttons and links |
|---|---|---|
| Before (his 19:52 screen) | 153 | 3 (the held card's own buttons are cut off below the fold) |
| B, rejected | 135 | 12 |
| C at rest | 3 | 1 (the line itself) |
| C opened, matter 1 | 16 | 2 buttons + "הבא", "פרטים", close |
| C opened, matter 2 | 18 | 2 buttons + "הקודם", "פרטים", close |
| C with "פרטים" open | 28 | 2 + 10 small (send / drop per message) |

Budget asked for: at rest 0 extra lines in the conversation and 1 line above the box (met); opened, about 20 words and 2 buttons (16 and 18 words, 2 buttons; the small row adds three quiet controls); one accent colour, on the primary button only (met; the small diamond on the resting line is the chat's existing "waiting" mark and disappears when the sheet opens).

## What was removed from B, and where it went

| In B | In C |
|---|---|
| The list panel inside the conversation | Gone. One line above the message box. |
| Panel header "מחכה לך · 7" and "הדחוף ביותר למעלה" | Gone. Order is still urgent first; it is simply the order of "הבא". |
| Count in two places | One place (the line), plus the bots list on a computer. |
| "עוזר · <name>" and "מחכה שעתיים" meta lines | Behind "פרטים" (names only). The wait time is gone from the screen. |
| Explanation paragraph ("זו הפעם הראשונה שהוא עובד בתיקייה הזו…") | Gone. |
| Legend under the buttons | Gone. The button labels carry the outcome: "לאשר לשניהם", "לשלוח את כולן", "לבטל את כולן". |
| "לעצור את העוזר" link | Behind "פרטים", one per helper. |
| Second helper as its own row, "אותה שאלה" | Folded into the one matter "2 עוזרים…". |
| "מ־13:52" on the old messages | Gone. |
| The five messages with send / drop each | Behind "פרטים". |
| "הבוט העביר את זה לעוזר…" lines in the conversation | Gone when the waiting matter already says it. Rule: one quiet line per event at most. |

## Grouping rule the build needs

Group, then count. Same kind + same question = one matter: helpers waiting on the same start question in the same chat; his held messages. Ordinary bot questions stay one matter each. The count on every surface is the number of matters.

One button acts on the whole group ("לאשר לשניהם" answers both helpers). If one of them is refused, the matter stays with the ones still waiting and says why in one plain sentence in place of the sentence.

## What carries over unchanged from the stopped build (worktree `.worktrees/system-notices`, branch `claude/system-notices-s2-161`)

Only the test file exists there (uncommitted); the module was written but not saved before the stop. These parts of the plan carry over as they are:
- wording every notice from its kind when drawn, in his language (saved English rows come out Hebrew, no rewrite of history);
- one count from one shared function, read by the chat, the bots list and the bridge summary (it now counts matters, so `waitingList` gains the grouping step);
- send all / drop all for held messages, each run exactly once in the order he wrote them, one line left in the chat;
- reminders never written as chat lines; a failure shown as one plain sentence, raw text kept in logs;
- the refused-tap reason in plain Hebrew;
- the tests for all of the above (the count assertions change from 7 to 2 for his screen).

New for C: "approve all" for helpers that ask the same start question; the one-at-a-time sheet above the message box instead of the list in the conversation.

## Product parts the build would touch

1. One function that returns the waiting matters for a bot (grouped, urgent first) and their count; every surface reads it.
2. Notice text chosen when drawn, not frozen when written.
3. Held messages and same-question helpers answered as a group.
4. A short name for a helper, from where it is started (shown only behind "פרטים").
5. Reminders stop writing chat lines.
6. App screen (`termcontrol/app/index.html`, oversized): the pinned question area, the pager, the old strip and the terminal cards are replaced by the one line and its sheet, extracted as its own module.

## Deliberately left out, and things that are not exact facts

- No new colours, type or shapes. Header, bots list, message box, his messages and the bot's answers are untouched.
- An ordinary bot question with more than two answers is not drawn here. In the same sheet it would show its sentence and its own answers; if there are more than two, that matter shows more than two buttons. Say so if he wants a hard cap.
- "Back to Agent Command Center" is not offered; "לא עכשיו" leaves the helpers waiting and types nothing.
- No second alternative (D) was drawn: the brief is specific enough that a second layout would only add a decision for him.
- The conversation in the after page (his two messages at 17:43) is rebuilt from the reminder texts; helper names are my wording; of the "/impeccable" message only its start and end are known.
- "send all", "drop all" and "approve both" are new behaviour and need building.

## D: C plus "לנקות את המסך" (7 Dec 2026)

`after-d.html` is C unchanged plus one control. Opened on its own it shows two 412px phones, "לפני הלחיצה" and "אחרי הלחיצה"; `?f=1#menu` and `?f=1#cleared` open one state (pictures `shots/after-d-before-tap.png`, `shots/after-d-after-tap.png`).

**Where the control lives: first row of the existing "⋯" bot menu, alone above a hairline.** Calmer than a line at the top of the chat because it adds zero words to the everyday screen; it sits one row away from "זיכרון", so screen and memory read as two different things.

After the tap: the old messages and the red error lines leave the view; one quiet line stays at the top, "המסך נוקה · הבוט זוכר הכול · להציג שוב", and "להציג שוב" brings them back. "2 מחכים לך" stays where it was, because open matters are never hidden. New messages appear under the line as usual. Nothing is deleted and the bot's memory is not touched.

| Phone screen | words | buttons and links |
|---|---|---|
| Before the tap (menu open) | menu 11 (6 rows); the cluttered chat behind it: bot 32 incl. the two red lines and the 3-word waiting line, his 19 | 6 menu rows (1 new) |
| After the tap | 10 (the 7-word line + "2 מחכים לך") | 2 ("להציג שוב", the waiting line) |

Not exact facts: the chat behind the menu (the bot's answer and the two red lines) is made-up sample clutter; the menu in the picture shows its top rows only, the real menu's other rows ("התראות", "הצמדה והסתרה") stay as they are. Building it needs: a per-chat "cleared at" mark kept on the device or the record, the view drawing only lines after it, and "להציג שוב" removing the mark. It never touches the conversation record or what the bot remembers.
