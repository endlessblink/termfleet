# S2.161 design C "one thing at a time" (+ decision A): report (7 Dec 2026)

Branch `claude/calm-waiting`, from main `f3a53e8ef`. Not shipped, not pushed.

**Approved:** design C, Noam's button 7 Dec 10:35 (`docs/design/system-notices-2026-12-06/after-c.html`, pictures `shots/after-c-*.png`).
**Manager's decision A (7 Dec):** a matter the two buttons cannot express opens as its existing approved card inside the same sheet, unchanged.

## What he gets

- **One home.** Everything that waits for him in a bot chat is one quiet line above the message box, "2 מחכים לך".
  - Opened, it shows ONE matter: one sentence, two buttons whose labels say the outcome, and the row "1 מתוך N · הבא › · פרטים · ✕".
  - Nothing that waits sits in the conversation any more: no pinned terminal card, no held-message card, no reminder line, no questions list.
- **Grouped, then counted.**
  - Helpers waiting on the same start question are one matter ("2 עוזרים מחכים לאישור שלך כדי להתחיל" → "לאשר לשניהם" / "לא עכשיו").
  - His held messages are one matter ("5 הודעות ישנות שלך לא נשלחו לבוט" → "לשלוח את כולן" / "לבטל את כולן").
  - Each ordinary question is a matter of its own.
- **Decision A.** A bot question (own answer, "כבר עניתי", links, pictures), a terminal's pick-several or free-text question, and the TF-220 terminal card ("show as written", info icon) open as their own cards inside the sheet.
  - The card's content and behaviour are unchanged: the same code draws and wires them, and the conversation's card styles are mirrored onto the sheet.
  - The sheet scrolls inside itself; the message box stays in view below it.
- **One count everywhere.** One function (`app/waiting-matters.mjs`) is read by:
  - the chat line;
  - the sheet's "1 מתוך N";
  - the bots list (each row shows the number);
  - the "מחכה לך" list (one item per matter).
- **Hebrew by kind, when drawn** (`app/system-words.mjs`). Covered:
  - held-message cards, reminders, activity steps ("Reading project files" → "קורא קבצי פרויקט", "Running /bin/bash" → "מריץ פקודה");
  - bridge notes to a bot about its helpers;
  - "press Retry" boxes and failures.
  Old saved English rows come out Hebrew. The record keeps what was saved; nothing is rewritten.
- **An answer leaves a trace.**
  - "לשלוח את כולן" / "לבטל את כולן" leave one line ("5 ההודעות הישנות בוטלו ולא יישלחו").
  - A single held message leaves "שלחת לבוט: …" / "ביטלת: …".
  - A helper approved from here leaves "אישרת לעוזר "…" להתחיל"; one that moved on leaves "העוזר "…" כבר לא מחכה".
- **Stale failures do not stay.**
  - A red failure the bot already answered past is gone, and a repeated one shows once.
  - A "press Retry" box whose pause is over is gone.
- **Stop-the-bloat.**
  - New logic lives in its own modules: `waiting-matters.mjs`, `system-words.mjs`, `sheet-card-styles.mjs`, `bridge/held-all.mjs`.
  - `index.html` / `bots.mjs` / `server.mjs` only call them: one route, one summary field, the drawing hooks.
  - The bot's history is proven unchanged (below).

## Beside the mockup (phone 412x915, computer 1440x900; built on a private copy of his real chats)

The built pictures come from journeys C23 and C24 (`npm run usable`): a private copy of his Income-Zen chat with the real held messages of 6 Dec still in it, the stand-in engine, and two stand-in helpers stuck on the real "Trust this folder?" screen. Word and button counts are of the line or sheet only, the same way `shots/counts.json` measured the mockup.

| Screen | Mockup | Built | Words (mockup / built) | Buttons (mockup / built) |
|---|---|---|---|---|
| At rest, phone | [after-c-phone](../design/system-notices-2026-12-06/shots/after-c-phone.png) | [built](2026-12-07-calm-waiting/built-C23-calm-rest-phone.png) | 3 / 3 | 1 / 1 |
| Opened, helpers | [after-c-open-phone](../design/system-notices-2026-12-06/shots/after-c-open-phone.png) | [built](2026-12-07-calm-waiting/built-C23-calm-open-phone.png) | 16 / 16 | 5 / 5 |
| Opened, held messages | [after-c-open2-phone](../design/system-notices-2026-12-06/shots/after-c-open2-phone.png) | [built](2026-12-07-calm-waiting/built-C23-calm-open2-phone.png) | 18 / 18 | 5 / 5 |
| "פרטים" open | [after-c-details-phone](../design/system-notices-2026-12-06/shots/after-c-details-phone.png) | [built](2026-12-07-calm-waiting/built-C23-calm-details-phone.png) | 28 / see note | 15 / see note |
| At rest, computer | [after-c-desktop](../design/system-notices-2026-12-06/shots/after-c-desktop.png) | [built](2026-12-07-calm-waiting/built-C23-calm-rest-computer-computer.png) | 3 / 3 | 1 / 1 |
| Opened, computer | [after-c-open-desktop](../design/system-notices-2026-12-06/shots/after-c-open-desktop.png) | [built](2026-12-07-calm-waiting/built-C23-calm-open-computer-computer.png) | 16 / 16 | 5 / 5 |

Built counts:
- At rest and the two openings: the exact sentences, which `calm-waiting.test.mjs` asserts word for word ("◆ 2 מחכים לך ‹"; "2 עוזרים מחכים לאישור שלך כדי להתחיל · לאשר לשניהם · לא עכשיו · 1 מתוך 2 · הבא › · פרטים · ✕"; "5 הודעות ישנות שלך לא נשלחו לבוט · לשלוח את כולן · לבטל את כולן · 2 מתוך 2 · ‹ הקודם · פרטים · ✕").
- "פרטים": lists one row (his words, "לשלוח", "לבטל") per held message. His copy holds 8 at the time of the run, against 5 in the mockup, so it is longer by that many rows.

**Cards inside the sheet (decision A), phone, measured in C24:**

| Sheet | Picture | Words | Buttons and links | Sheet height (screen 915 px) | Message box in view |
|---|---|---|---|---|---|
| Two-button matter | [built](2026-12-07-calm-waiting/built-C24-sheet-two-buttons-phone.png) | 16 | 5 | 182 px | yes |
| Bot question with own answer | [built](2026-12-07-calm-waiting/built-C24-sheet-question-own-answer-phone.png) | 19 | 9 | 294 px | yes |
| Terminal pick-several question | [built](2026-12-07-calm-waiting/built-C24-sheet-pick-several-phone.png) | 26 | 7 | 560 px | yes |
| TF-220 terminal card | [built](2026-12-07-calm-waiting/built-C24-sheet-tf220-phone.png) | 15 | 5 | 346 px | yes |

The sheet stops at the lower of 62% of the screen and 560 px, and scrolls inside itself. Its bottom row ("מתוך", "הבא", ✕) stays pinned at the sheet's bottom.

## Journeys (private copy of his chats, stand-in engine, his live processes untouched)

- **C01** (open the app on the phone): passes, screen checks too.
  - Before: a bot with something waiting dropped out of "שיחות אחרונות". Now it stays listed with its count.
- **C02** (come back after hours): passes, screen checks too.
- **C23** (new: the one line, one matter at a time): every one of its own rules passes.
  - The helpers count as one matter, his held messages as one.
  - The computer shows the same line.
  - "לבטל את כולן" leaves one line and the count goes down.
  - "לאשר לשניהם" reaches both helpers.
  - Screen checks: one line, an English skill instruction already in his chat. It is shown in its approved instruction block (R-35695) with its original text.
- **C24** (new: cards inside the sheet): passes.
- **C08** (a helper stuck on "Trust this folder?"): its own rules pass; the helper is listed under "מחכה לך" (new) and one tap reaches it. Its screen checks still flag 13 lines, all on the **Terminals tab**:
  - the stand-in helper's own Codex start screen ("Trust this folder? Codex can read…", "enter continue · esc back");
  - its card's English answers ("Trust and continue", "Back to Agent Command Center", "Stop this helper");
  - the folder path.

  That screen is not a chat and is not in design C. Wording it is a separate piece.
- **C12** (two bots working): passes.
  - Before: a working bot that also had something waiting showed only "needs you".
  - Now the row says it works, with its count beside it (this showed up once the count was on the row).

## What changed beyond where the older tests look

Every moved test now opens the sheet first: it taps the line, and steps "הבא" to the matter that holds the card (`termcontrol/test/fixtures/waiting-home.mjs`). What a test asserts about the card itself is unchanged. These checks changed meaning; each has its reason:

| Test | Was | Now | Why |
|---|---|---|---|
| bot-questions: "the card cannot be answered twice" | the same card's "No" is disabled | no enabled "No" for that question anywhere on the page | Once answered, the card leaves the sheet; the conversation shows it folded with its answer. The card can't be checked in place because it is gone. |
| automation-drain-server: older-question jump | the questions list's jump button exists once and moves the focus to the card | the card is shown inside the sheet | The jump list and its button no longer exist; the sheet shows the card itself. |
| bot-question-dismiss | "Clear listed questions" in the list; the jump rows list the questions | "Remove" and "Clear listed questions" in the sheet's bottom row; "Clear" only beside two or more questions | One matter at a time: a lone question has only its own "Remove". Both send the same request as before. |
| bot-question-refresh-latency | "Clear" with one question listed | that question's "Remove" | Same reason; it is the same dismissal request. |
| bot-terminal-ask, term-ask-pinned, closed-terminal-answer | the reminder line is shown ("history is kept") | no reminder line | Design C: a reminder is never a chat line. The one line above the box already says what waits; the record keeps the reminder. |
| term-ask-pinned, closed-terminal-answer: "in view, not under the box" | card bottom above the message box's top edge | card bottom above the typing box | The sheet is part of the message box panel, directly above where he types. |
| quiet-chat-questions (+ proof) | S2.99: the card under the latest answer, "1 of 2" over it, a thin line "2 questions waiting for you" | the card in the sheet below the conversation, "1 of 2" in the sheet's row, the line "2 waiting for you" | Decision A places every open question in the one home. The one-at-a-time rule and "no box repeating the question" are kept. |
| mobile-inbox-question-jump: recent list | a bot with a waiting question leaves "שיחות אחרונות" | it stays listed (both bots) | Journey C01: "every bot he used this fortnight is listed by name"; it had failed for exactly this. |

Product parts added so nothing approved is lost:
- "Remove" and "Clear listed questions" (were in the old questions list).
- Opening a chat from a notification or a "waiting for you" row opens the sheet at that question and focuses its card, as the conversation did before.
- The question's links ("Open to compare", one per answer) stay inside the card itself.

## Proof

- `termcontrol/test/calm-waiting.test.mjs`, 7 tests. All 7 failed by assertion on f3a53e8ef ([proof-test-on-f3a53e8ef.txt](2026-12-07-calm-waiting/proof-test-on-f3a53e8ef.txt)) and pass here. They cover:
  - the one line and one matter at a time, with the exact sentences, 2 buttons and the "1 מתוך 2 · הבא › · פרטים · ✕" row;
  - Hebrew by kind;
  - traces and stale failures;
  - one count shared by the chat, the bots list and "מחכה לך";
  - send all / drop all (each held message given to the bot once, in his order; one line);
  - the bot's history: messages, the core view and the hand-over note are identical before and after the screen is drawn, and the core read never carries the count.
- `termcontrol/test/sheet-card-styles.test.mjs`: the card styles are mirrored onto the sheet.
- Older tests moved to the sheet (list above): in the private box, every moved file passes except two that are already on the known-failures list (internal-message-ui, which also fails on f3a53e8ef).
- Full private check: reported separately on the final commit.

## Not done here

- Not shipped, not pushed.
- The Terminals tab's helper card in Hebrew (C08's 13 screen lines) is a separate piece and needs its own design.
- The skill-instruction block in his chat keeps its original English text by its approved design (R-35695).
