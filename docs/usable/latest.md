# USABLE TODAY: NO (18 of 23 core journeys fail, 2 could not run)

Run 2026-12-06 23:18 UTC on code `31f36794c`, against copies of his chats with Income-Zen and no-childerns-story. Strict: when unsure whether he would call it working, it fails.

Disk watch: nvme0n1, no stuck work during the run; worst disk pressure 16.92% (10-second average).

## Core journeys that fail, worst first

1. **D05 After a restart of the computer (terminal service stopped), terminals come back usable** (desktop app): 0 of 1 terminals came back.
   Also: The text of his terminals did not come back. A terminal came back dead: "terminal session not attached: Claude launch denied: owner-approval-required. Ex". He presses "Start terminal" and nothing happens.
   On the same screens: 1 screen-check failure (A button that does nothing or answers with an error).

   ![D05](latest/D05-after-terminal-service-restart.png)

2. **C21 A project folder's drive stops answering: the other bots keep working and he is told which bot is affected** (phone): While one bot's folder does not answer, the other bots freeze too: the money bot did not answer within a minute.
   Also: The journey could not finish (the journey did not answer within 360 s); counted as failed. Nothing tells him which bot is affected or that its folder stopped answering.
   On the same screens: 5 screen-check failures (The whole app stopped answering; English in his Hebrew chat; Internal codes, raw errors, paths or commands on his screen; A message of his with no reply, no question and no failure line).

   ![C21](latest/C21-other-bot-while-folder-hangs-phone.png)

3. **C10 The AI service fails: he is told in Hebrew and can retry with one tap** (phone): The failure is shown raw: "הבוט לא הצליח לענות: API Error: 529 {"type":"error","error":{"type":"overloaded_error","me".
   Also: There is no retry button next to the failure.
   On the same screens: 8 screen-check failures (English in his Hebrew chat; Internal codes, raw errors, paths or commands on his screen; Counts that disagree; More than one thing asking for him at once on the phone).

   ![C10](latest/C10-engine-failed-phone.png)

4. **C13 Ask a bot and get an answer on the computer** (computer): When a chat opens on the computer the message box is not ready; he has to click it first.
   Also: No answer appeared within a minute on the computer.
   On the same screens: 6 screen-check failures (English in his Hebrew chat; Counts that disagree).

   ![C13](latest/C13-desk-answered-computer.png)

5. **C16 The phone loses its network for a moment** (phone): With no network his message just says "sending" with no word about the network.
   Also: When the network came back he had to press resend himself.
   On the same screens: 3 screen-check failures (English in his Hebrew chat; A status that contradicts what is really running).

   ![C16](latest/C16-offline-phone.png)

6. **D03 Start an agent and see its true status (working, then needs him)** (desktop app): While the agent works, its card says "Now: Finished — waiting for your next message. Show full text".
   Also: The agent is waiting for his approval, but the card says "Now: Finished — waiting for your next message. Show full text".

   ![D03](latest/D03-agent-working.png)

7. **C08 A helper is stuck on "Trust this folder?" and one tap unsticks it** (phone): A helper is stuck waiting for him, but "מחכה לך" does not show it; he has to think of opening the terminals tab.
   On the same screens: 17 screen-check failures (English in his Hebrew chat; Internal codes, raw errors, paths or commands on his screen).

   ![C08](latest/C08-trust-after-phone.png)

8. **C02 Come back after hours and see truthfully where things stand** (phone): Old reminders and old cards fill the screen; what needs him now is not clear.
   On the same screens: 14 screen-check failures (English in his Hebrew chat; A line names a button that is not there; Counts that disagree; More than one thing asking for him at once on the phone).

   ![C02](latest/C02-income-return-phone.png)

9. **C04 Send more while the bot is busy** (phone): The second message gets only an eyes sign; nothing says it will be handled after the current one.
   On the same screens: 11 screen-check failures (English in his Hebrew chat; Counts that disagree).

   ![C04](latest/C04-second-while-busy-phone.png)

10. **C17 The bridge restarts in the middle of an answer (every ship does this)** (phone): While the bridge is down the chat still says "בודק פרטים" and nothing says the connection dropped.
   On the same screens: 11 screen-check failures (English in his Hebrew chat; Counts that disagree; A status that contradicts what is really running).

   ![C17](latest/C17-after-restart-phone.png)

11. **C01 Open the app on the phone and see what needs him** (phone): Only 1 of his 2 bots are listed under "שיחות אחרונות"; a bot with something waiting disappears from the list.
   On the same screens: 5 screen-check failures (English in his Hebrew chat).

   ![C01](latest/C01-home-phone.png)

12. **C11 The AI sign-in expired: he is told what to do in his words** (phone): There is no button for what to do next.
   On the same screens: 3 screen-check failures (English in his Hebrew chat; A line names a button that is not there; A status that contradicts what is really running).

   ![C11](latest/C11-signed-out-phone.png)

13. **C12 Two bots working at the same time** (phone): The bot list shows 0 of the 2 working bots as working.
   On the same screens: 2 screen-check failures (English in his Hebrew chat).

   ![C12](latest/C12-home-two-busy-phone.png)

14. **C03 Ask a bot for something and get a real answer (phone)** (phone): English on his screen: "⏰ Still waiting for your answer after 36 minutes: terminal "נועם: לא, הסגנון עדיין לא מתאים. וגם: אני לא אוהב את הסגנון "
   On the same screens: 14 screen-check failures (English in his Hebrew chat; A line names a button that is not there; Counts that disagree; More than one thing asking for him at once on the phone).

   ![C03](latest/C03-asked-answered-phone.png)

15. **C07 A message of his that was held: "send it anyway" really sends it** (phone): English on his screen: "Reading project files"
   On the same screens: 10 screen-check failures (English in his Hebrew chat; Counts that disagree).

   ![C07](latest/C07-held-sent-phone.png)

16. **C14 Answer a bot's question on the computer** (computer): English on his screen: "Reading project files"
   On the same screens: 5 screen-check failures (English in his Hebrew chat; Counts that disagree; A status that contradicts what is really running).

   ![C14](latest/C14-desk-card-answered-computer.png)

17. **C05 Answer a bot's question with one tap** (phone): English on his screen: "Reading project files"
   On the same screens: 4 screen-check failures (English in his Hebrew chat; A status that contradicts what is really running).

   ![C05](latest/C05-card-answered-phone.png)

18. **C09 Stop an answer that is running** (phone): English on his screen: "Reading project files"
   On the same screens: 2 screen-check failures (English in his Hebrew chat; A status that contradicts what is really running).

   ![C09](latest/C09-stopped-phone.png)

## Comfort journeys that fail

1. **C15 The phone's back button keeps him in the app** (phone): Back threw him out of the chat to the bot list.
   On the same screens: 3 screen-check failures (English in his Hebrew chat; A status that contradicts what is really running).

   ![C15](latest/C15-after-back-phone.png)

2. **C18 The terminals tab tells the truth when the terminal service is down** (phone): The terminals tab looks normal or empty, with no word that the terminal service is down.

   ![C18](latest/C18-terminals-service-down-phone.png)

3. **C06 Write his own answer to a bot's question** (phone): English on his screen: "Reading project files"
   On the same screens: 2 screen-check failures (English in his Hebrew chat; A status that contradicts what is really running).

   ![C06](latest/C06-own-answer-phone.png)

## Could not run

- **C19 A helper's finished result reaches him in the chat** (core): Not drivable yet: a helper terminal that starts, works and reports back needs the real terminal service and a helper that talks to the bridge. The run has no way to start one privately (product hook needed: a stand-in helper the bridge accepts as its own).
- **C20 Open a picture or link the bot made (design drafts, book pages)** (core): Not automated yet: the pictures in his chats live in his real folders, which the private copy may not read, and the stand-in bot does not yet attach a picture of its own.
- **D06 Add a note and see it where he is looking**: Not automated yet: adding a note needs the map view, reached only through a hover-only control; the run has no reliable way to reach it yet.

## Screen checks (every screen the run met)

### English in his Hebrew chat: 26

- English on his screen: "I could not start this message of yours: "איפה הם? אני רוצה לראות את אישור העיצוב". The reason: it changed after it was " (C01, [picture](latest/C01-home-phone.png))
- English on his screen: "I could not start this message of yours: "Noam started the "impeccable" skill in this chat. Follow these instructions fr" (C01, [picture](latest/C01-home-phone.png))
- English on his screen: "I could not start this message of yours: "בוא נמשיך". The reason: it changed after it was saved, so it no longer matches" (C01, [picture](latest/C01-home-phone.png))
- English on his screen: "I could not start this message of yours: "עדיין ירוק מדי ולא נעים, תיצור כמה עיצובים ותן לי לבחור". The reason: it chang" (C01, [picture](latest/C01-home-phone.png))
- English on his screen: "I could not start this message of yours: "תחקור אונליין אם צריך". The reason: it changed after it was saved, so it no lo" (C01, [picture](latest/C01-home-phone.png))
- English on his screen: "⏰ Still waiting for your answer after 36 minutes: terminal "נועם: "יותר ריווח". Own ONLY a NEW spaced preview copy in /h" (C02, [picture](latest/C02-income-return-phone.png))
- English on his screen: "⏰ Still waiting for your answer after 36 minutes: terminal "נועם: לא, הסגנון עדיין לא מתאים. וגם: אני לא אוהב את הסגנון " (C02, [picture](latest/C02-income-return-phone.png))
- English on his screen: "Yes, send it anyway" (C02, [picture](latest/C02-income-return-phone.png))
- …and 18 more (see latest/result.json)

### A line names a button that is not there: 2

- A line tells him to press "לנסות", but no such button is on the screen: "הבוט לא הצליח לענות: פג תוקף ההתחברות ל־Claude במחשב. התחבר מחדש ל־Claude בטרמינל (או העבר לספק השני בהגדרות ה" (C02, [picture](latest/C02-income-return-phone.png))
- A line tells him to press "לנסות", but no such button is on the screen: "הבוט לא הצליח לענות: פג תוקף ההתחברות ל־Codex במחשב. התחבר מחדש ל־Codex בטרמינל (או העבר לספק השני בהגדרות הבו" (C11, [picture](latest/C11-signed-out-phone.png))

### Counts that disagree: 5

- The chat says 6 questions wait for him, but the card counter says "1 מתוך 5". (C02, [picture](latest/C02-income-return-phone.png))
- The chat says 6 questions wait for him, but the bot list holds 5 items for this bot. (C02, [picture](latest/C02-income-return-phone.png))
- The chat says 5 questions wait for him, but the card counter says "1 מתוך 4". (C07, [picture](latest/C07-held-sent-phone.png))
- The chat says 5 questions wait for him, but the bot list holds 4 items for this bot. (C13, [picture](latest/C13-desk-answered-computer.png))
- The chat says 1 questions wait for him, but the bot list holds 0 items for this bot. (C14, [picture](latest/C14-desk-card-computer.png))

### More than one thing asking for him at once on the phone: 3

- 4 things ask for his attention on one phone screen at once ("⏰ Still waiting for your answer after 36", "⏰ Still waiting for your answer after 36", "הבוט לא הצליח לענות: פג תוקף ההתחברות ל־"). (C02, [picture](latest/C02-income-return-phone.png))
- 3 things ask for his attention on one phone screen at once ("⏰ Still waiting for your answer after 36", "הבוט לא הצליח לענות: פג תוקף ההתחברות ל־", "↩I could not start this message of yours"). (C03, [picture](latest/C03-asked-working-phone.png))
- 2 things ask for his attention on one phone screen at once ("הבוט לא הצליח לענות: API Error: 529 {"ty", "↩I could not start this message of yours"). (C10, [picture](latest/C10-engine-failed-phone.png))

### Internal codes, raw errors, paths or commands on his screen: 4

- a file path on his screen ("/home/endlessblink/TermFleet/bots/Income") in: "/home/endlessblink/TermFleet/bots/Income-Zen" (C08, [picture](latest/C08-trust-card-phone.png))
- a file path on his screen (" /home/endlessblink/TermFleet/bots/Incom") in: "Folder: /home/endlessblink/TermFleet/bots/Income-Zen. Codex can read, edit, and run files here, subject to you" (C08, [picture](latest/C08-trust-card-phone.png))
- an internal code name on his screen ("overloaded_error") in: "הבוט לא הצליח לענות: API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}" (C10, [picture](latest/C10-engine-failed-phone.png))
- a raw error on his screen ("Failed to fetch") in: "Failed to fetch" (C21, [picture](latest/C21-book-bot-folder-hangs-computer.png))

### A status that contradicts what is really running: 2

- The chat says the bot is working ("בודק פרטים") while nothing runs for it. (C17, [picture](latest/C17-bridge-down-phone.png))
- The chat says the bot is working ("GPT · מתחיל…") while nothing runs for it. (C05, [picture](latest/C05-card-phone.png))

### The whole app stopped answering: 1

- The whole app stopped answering during "A project folder's drive stops answering: the other bots keep working and he is told which bot is affected": every screen and every bot froze, until the bridge was restarted. (C21, [picture](latest/C21-broke-phone.png))

### A message of his with no reply, no question and no failure line: 1

- His message "כמה נשאר בתקציב? (15333)" got no reply, no question and no failure line. (C21)

### A button that does nothing or answers with an error: 1

- The desktop button "Start terminal" on a dead card did nothing. (D05, [picture](latest/D05-start-terminal-pressed.png))

## All journeys

| id | journey | kind | size | result | seconds |
|---|---|---|---|---|---|
| C01 | Open the app on the phone and see what needs him | core | phone | **fail** | 3 |
| C02 | Come back after hours and see truthfully where things stand | core | phone | **fail** | 6 |
| C03 | Ask a bot for something and get a real answer (phone) | core | phone | **fail** | 8 |
| C04 | Send more while the bot is busy | core | phone | **fail** | 20 |
| C07 | A message of his that was held: "send it anyway" really sends it | core | phone | **fail** | 8 |
| C08 | A helper is stuck on "Trust this folder?" and one tap unsticks it | core | phone | **fail** | 13 |
| C13 | Ask a bot and get an answer on the computer | core | computer | **fail** | 3 |
| C18 | The terminals tab tells the truth when the terminal service is down | comfort | phone | **fail** | 11 |
| C10 | The AI service fails: he is told in Hebrew and can retry with one tap | core | phone | **fail** | 8 |
| C17 | The bridge restarts in the middle of an answer (every ship does this) | core | phone | **fail** | 22 |
| C05 | Answer a bot's question with one tap | core | phone | **fail** | 14 |
| C06 | Write his own answer to a bot's question | comfort | phone | **fail** | 14 |
| C09 | Stop an answer that is running | core | phone | **fail** | 14 |
| C12 | Two bots working at the same time | core | phone | **fail** | 25 |
| C14 | Answer a bot's question on the computer | core | computer | **fail** | 12 |
| C15 | The phone's back button keeps him in the app | comfort | phone | **fail** | 10 |
| C16 | The phone loses its network for a moment | core | phone | **fail** | 39 |
| C11 | The AI sign-in expired: he is told what to do in his words | core | phone | **fail** | 8 |
| C19 | A helper's finished result reaches him in the chat | core | phone | could not run | 0 |
| C20 | Open a picture or link the bot made (design drafts, book pages) | core | phone | could not run | 0 |
| C21 | A project folder's drive stops answering: the other bots keep working and he is told which bot is affected | core | phone | **fail** | 375 |
| D01 | Open the desktop app and see a terminal | core | desktop-app | pass | 7 |
| D02 | Type a command in a terminal and see it run | core | desktop-app | pass | 3 |
| D03 | Start an agent and see its true status (working, then needs him) | core | desktop-app | **fail** | 65 |
| D04 | Close and reopen the app: terminals and their text come back | core | desktop-app | pass | 20 |
| D05 | After a restart of the computer (terminal service stopped), terminals come back usable | core | desktop-app | **fail** | 33 |
| D06 | Add a note and see it where he is looking | comfort | desktop-app | could not run | 0 |

Core journeys that ran: 21 of 23. Journeys defined in [daily-journeys.md](daily-journeys.md). Rerun with `npm run usable`.

## His live processes

Untouched: his bridge 3958894 is the same process. his terminal service 1239954,1279979,1825110,84120 is the same process. his desktop app 1108617 is the same process. his terminal service socket is the same file.
Whole run took 789 seconds.
