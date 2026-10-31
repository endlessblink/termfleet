# Design cleanup — mapped to Noam's screenshot (fine-tuned chat, 31 Oct 13:35)

Noam: "The design needs to be cleaned, is that part of the plan?" The rules were in the plan; the concrete cleanup of this screen was not a written step. It is now Slice 1 task S1.0: three mockups of this screen inside the real interface (D73), Noam picks one, his pick is locked (D18/D55), then S1.5 builds it. Keep the Grok Bot feel (D3).

| What the screenshot shows | Cleaned version | Decision |
|---|---|---|
| Activity lines in the reading flow ("↳ Handing work to a terminal agent", "↳ Setting a reminder to check back", "↳ Waiting for a terminal agent's answer", "↳ קיבלתי, עובד על זה") | One quiet "working…" row with live step; full list under Details | D4, D72, R7 |
| Dashed hand-off boxes with English agent instructions ("Handed to … Noam cannot open Blender now. Continue safe independent…") | One line "Handed to <terminal>" with Details | D4, D72 |
| Guard notice meant for the bot shown to Noam ("⏰ You just told Noam something is ready, but it does not meet what he asked for…") | Never shown in Noam's view; the bot acts on it | D72, D33, D77 |
| Bot list previews "[Message from an…", "Waiting on 1 agent" | The bot's last real answer to Noam, or its current step in plain words | D4, D72, R41 |
| Right panel: two identical "נדרש בירור של הבקשה" cards with "עדיין חסרים מסירה, הוכחה…" | One card per real open item; panel hideable | D1 (ids, no duplicates), D44, D72 |
| Header "on Codex (backup) until Claude resets 14:03" and meter "Claude 100% · 100% · GPT 0%" while Claude is actually available | Provider shown from fresh readings; stale shows "not known since <time>"; no false backup | D11, D66, R22 |
| Messages in a narrow middle column with empty space on both sides | Full usable width, no squeezed text | record-views "Keep the Grok Bot look" |
| Desktop status bar jargon ("pty starting", "2 reconnected", "system pressure high", "58 groups") | Plain words or under a health menu; only what Noam can act on | D72, D32/D34 |
| Mixed Hebrew/English lines out of order in cards | Correct order everywhere | D54 |
