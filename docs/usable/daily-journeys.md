# What a normal day with TermFleet is for Noam

This is the list `npm run usable` checks. Each journey is something he really does, written the way he would say it, with a pass rule he would agree with. **Core** means: without it his day with the product does not work. **Comfort** means: he can get through the day without it, but it costs him.

The run is strict. If it is unclear whether he would call a journey working, it fails.

## Where this list comes from

Nothing here is invented. It comes from four sources, all read without changing anything:

- **His chats from the last two weeks** (copies of `~/.config/termcontrol/bots/*/chat.jsonl`, 22 Nov to 6 Dec). Two bots were in use: Income-Zen (38 messages from him: money research, then design rounds with pictures) and no-childerns-story (11 messages: a picture book, page by page, approving drafts). In those two weeks he sent 49 messages, about 20 of them taps on question cards. His chats also hold 11 error lines, 6 "still waiting" reminders, held-message cards, and 3 helper terminals that asked "Trust this folder?" and stayed stuck.
- **His recorded requests** (the `termfleet-asks` store, `~/.cache/termfleet/asks/`): about 1,000 short Hebrew requests in two weeks across all projects. The themes that are about using the product: how things look and how crowded they are (73), things broken or stuck (34), the bots (31), the computer app (27), helpers and agents (19), the phone (18), messages and answers (30), buttons (11), language (6). In his words, for example: "אני לא רואה ששום תהליך רץ אבל", "חלק מהתפריטים באנגלית חלק בעברית", "ממשיך לקבל על זה נוטיפיקציות ללא הפסקה", "התמונה לא עולה והלינק לא עובד".
- **The issue registry** (`npm run issues -- list`): the open reports he raised about the chat and the desktop app, for example TF-263 (send it anyway does nothing), TF-264 (raw crash text in the chat), TF-231 (helper stuck on folder trust), TF-215 (a message sent while busy never answered), TF-216 (chat says working for 10 hours), TF-220 and TF-229 (phone screen crowded and cut off), TF-044 (desktop badge says the wrong state), TF-230 (dead terminal cards after restart).
- **The two manual dogfood runs of 6 Dec** (`docs/audits/2026-12-06-dogfood-chat.md` and `docs/audits/2026-12-06-dogfood-desktop.md`), including their lists of what a pre-ship run must contain.

## Chat journeys (phone and computer)

| id | journey, in his words | kind | passes when |
|---|---|---|---|
| C01 | I open the app on my phone and see what needs me | core | The app opens within 5 seconds; his most used bot is one tap away; every bot he used this fortnight is listed by name. |
| C02 | I come back after a few hours and want to know where things stand | core | The chat shows what needs him now, not a pile of old reminders; nothing claims to be working when nothing runs; the counts agree. |
| C03 | I ask a bot for something and get a real answer | core | Within 2 seconds he sees his message arrived; within 10 seconds he sees the bot working; the bot gets his exact words; the answer appears within a minute. |
| C04 | I send more while the bot is still busy | core | He is told plainly that the second message waits its turn; the bot gets it; both are answered. |
| C05 | The bot asks me something and I answer with one tap | core | The question arrives as a card with buttons; his tap reaches the bot; the bot continues. |
| C06 | I answer a bot's question in my own words | comfort | "לכתוב תשובה משלי" opens a box; his words reach the bot. |
| C07 | A message of mine was held, and I say "send it anyway" | core | The bot gets the held words and he sees it start working. |
| C08 | A helper is stuck on "Trust this folder?" and I unstick it with one tap | core | The stuck helper is listed under "מחכה לך"; one tap on the trust answer reaches the helper. |
| C09 | I stop an answer that is running | core | A stop button is there while the bot works; the work really stops within a few seconds; the chat says it stopped; he can ask again at once. |
| C10 | The AI service fails | core | He is told in plain Hebrew, without codes; a retry button is right there; retry brings the answer. |
| C11 | The AI sign-in expired | core | He is told in plain Hebrew, with no command to type, and a button gives the next step. |
| C12 | Two bots work at the same time | core | The bot list shows both as working; both get their messages and finish. |
| C13 | I ask a bot on the computer and get an answer | core | He can type as soon as the chat opens; the answer appears within a minute. |
| C14 | I answer a bot's question on the computer | core | The card arrives; his click reaches the bot; the bot continues. |
| C15 | The phone's back button | comfort | Back closes an open panel and leaves him in the chat. |
| C16 | My phone loses its network for a moment | core | He is told the message is not sent yet because there is no network; it goes out by itself when the network is back. |
| C17 | The bridge restarts in the middle of an answer (every ship does this) | core | While it is down he is told the connection dropped (not "thinking"); afterwards the answer, or a plain line about what happened, arrives without reloading. |
| C18 | The terminal service is down | comfort | The terminals tab says the terminals cannot be reached, instead of looking normal or empty. |
| C19 | A helper finishes and its result reaches me in the chat | core | The helper's result shows in the chat it was started from. Not automated yet (see below). |
| C20 | I open a picture or link the bot made (design drafts, book pages) | core | The picture opens on the phone. Not automated yet (see below). |
| C21 | A project folder's drive stops answering | core | The other bots keep working (their chats open and answer within the usual times), and he is told plainly, in Hebrew, which bot is affected and that its folder is not answering. Added 7 Dec after it happened for real: the D: drive hung and froze every bot and every screen. The run makes only the book bot's stand-in folder hang (a private mount inside the run; no real drive is ever touched). |
| C22 | Clear a long chat from the screen, and bring it back | extra | "לנקות את המסך" is the first row of the ⋯ menu. After the tap, the old messages leave the screen and one quiet line says "המסך נוקה · הבוט זוכר הכול · להציג שוב". Nothing is deleted from the conversation record. The screen stays clear after a reload and on the computer, and "להציג שוב" brings every message back. Added 7 Dec with the approved design D. |
| C23 | Everything that waits for me is one quiet line above the message box | extra | With his 6 Dec state (five held messages, two helpers stuck on "Trust this folder?"), one line above the message box says "2 מחכים לך" and nothing waiting sits in the conversation. Opened, it shows one matter with two buttons ("2 עוזרים מחכים לאישור שלך כדי להתחיל"); "הבא" shows "5 הודעות ישנות שלך לא נשלחו לבוט". The computer shows the same. "לבטל את כולן" leaves one line in the chat and the count drops to 1; "לאשר לשניהם" reaches both helpers. Added 7 Dec with the approved design C. |
| C24 | A question the two buttons cannot express opens as its own card in the same sheet | extra | A bot question (with "write my own answer"), a terminal's pick-several question and the terminal card with "show as written" and its info icon each open, unchanged, inside the one sheet, one at a time; the message box stays in view below the sheet. Pictures and word and button counts for each. Added 7 Dec with the manager's decision A. |

## Desktop app journeys

| id | journey, in his words | kind | passes when |
|---|---|---|---|
| D01 | I open the desktop app and see a terminal | core | The window opens and a terminal is ready to type in. |
| D02 | I type a command in a terminal and see it run | core | What he types runs and its output shows; the card keeps a sensible name (not his typed keys). |
| D03 | I start an agent and see its true status | core | While the agent works the card says working; when it asks for his approval the card says it needs him. |
| D04 | I close and reopen the app | core | All his terminals are back with their text and running programs. |
| D05 | After a restart of the computer (terminal service stopped) | core | All terminals come back with their text, and none is shown as dead. |
| D06 | I add a note and see it where I am looking | comfort | The new card appears in view. Not automated yet. |

## Rules checked on every screen

Each is a failure on its own, on any screen the run meets, whatever journey is running:

1. **Language.** System text in English in his Hebrew chat (names like Claude, Codex, GPT and bot names are allowed).
2. **Codes.** Internal code names, crash texts, raw errors, file paths, commands to run, internal ids.
3. **Dead buttons.** A button that does nothing or answers with an error; a line that tells him to press a button that is not there.
4. **Status.** The chat says the bot is working while nothing runs for it, or nothing shows while it runs.
5. **Counts.** Two places give different numbers for what waits for him (the bots tab, the "מחכה לך" list, the chat's "N שאלות מחכות לך", the card counter "1 מתוך N").
6. **Crowded.** More than one thing asking for his attention at once on one phone chat screen.
7. **No reply.** A message of his with no reply, no question and no failure line by the end of the run.

## What is not automated yet, and why

- **C19, a helper's result reaching him.** A real helper needs the real terminal service and an agent that reports back to the bridge. The run has no private way to start one that the bridge accepts as its own. Product hook needed: a stand-in helper the bridge can own in a private run.
- **C20, opening a picture the bot made.** His chats point at pictures in his real folders, which the private copy may not read; the run does not yet make the stand-in bot attach a picture of its own.
- **D06, adding a note.** The note control on the map is reached through a hover-only control; the run has no reliable way to reach it yet.
- Not covered at all yet: reminders at 5, 21 and 36 minutes (they need a moved clock), new bot, bot settings, search, archive, swipe and long-press, very long chats.
