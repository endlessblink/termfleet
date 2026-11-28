# DRAFT: decisions since 1 Nov, and today's requests linked to the plan (27 Nov 2026)

**Status: DRAFT, not a decision.**
- Nothing in decisions.md changes until the manager has read this and Noam has seen it.
- Written for D39: "every new TermFleet/TermControl request is linked to a decision in this plan, or flagged as a gap, the same day".

**Sources (read-only):**
- The request ledger (~/.local/share/termfleet/requirements/ledger.jsonl, `capture` rows).
- This plan folder, CLAUDE.md/AGENTS.md, and docs/handoffs/.

**How his words are found:**
- His words are quoted exactly, with their request id.
- Only rows from sessions where he types are used. Text by agents, peer messages and pasted reports in the same sessions is left out.
- An answer given through a question card, whether a press or typed text, has no captured words and no request id. It is listed under "not found", with where it is written down.

## 1. Decisions after 1 Nov (D106 is the last row in decisions.md)

| Date | His words (request id) | What was decided | Where it is recorded now |
|---|---|---|---|
| 2 Nov | "do a strctural review and suggest a structural plan." (R-22047) | A structural review and plan page (read-only). | exceptions.md E-10 |
| 4 Nov | "My request: everything must be structural - No patches ever" (R-23616) | Reliability made structural across agents. | exceptions.md E-12 |
| 6 Nov | "so lets add this e2e in a structural way …" (R-24609) | S3.1, deliberately last, after Slice 2. | tasks.md S3.1 |
| 6 Nov | "structural fix" (R-24759) | Agents that were running when the terminal service stopped come back by themselves (service-side revival). | tasks.md S2.42 |
| 6 Nov | Not found as words: his choice was by button. R-24846 holds only the viewer's context. | "Map only, focus mode": the map is the only home, and a terminal opens full-window and returns to the map. | tasks.md S2.44 ("Noam chose 'Map only, focus mode'; R-24846") |
| 7–8 Nov | "everything feels too squashed together, no spacing or air to breath." (R-25117); "this is still super noisey, create three mockups please" (R-25156); "create mockup for that new design with all fucntionality" (R-25188); "create three mockus with the exact look of the app with something that freels more liek the refrence" (R-25254) | Bot list spacing, three quieter mockups, and the agent chat rebuilt to mockup C. | exceptions.md E-13 to E-16 |
| 9 Nov | "I need a proper lane that ctaches all of these e2e" (R-25606) | A catch-all lane. Every terminal on the map traces to an owner; "closing needs his button". | tasks.md S2.75/S2.76 |
| 9 Nov | "needs to enable folders in the agents view / labels I can fold, use impacable design" (R-25946) | Foldable folders in the agents view. | exceptions.md E-17 |
| 10 Nov | "these question never gotten to the agent + it is designed really badly and needs a mockup - the visual terminal" (R-26071); "there are still so many issues here..." (R-26155) | A terminal question card mockup (S2.98), and the quiet bot chat decided question by question (S2.99). | exceptions.md E-18, E-19; tasks.md S2.98, S2.99 (his decisions inside the S2.99 note) |
| 11 Nov | "add this issues to termfleet's lane - break it down to strcutral tasks based on investigation and research." (R-26960) | Codex hook trust: research first, then one approval per hook change. | tasks.md S2.100–S2.103 |
| 12 Nov | "we need to make sure it never gets stuck for any reason relaiably. /investigate" (R-27298) | One startup watch for every agent-started terminal. | tasks.md S2.106 (built 7e438e03; first recorded action 27 Nov, refused; see TF-231) |
| 17 Nov | "יש המוני בעיות כרגע בtermfleet- תעבור על כולם ותציע תוכנית עבודה" (R-30277) | A bot-to-helper hand-off wakes a sleeping helper and delivers. | exceptions.md E-20 |
| 17 Nov | Not found as words: no request id holds the choice. | "keep today's quiet look and add the missing pieces (task card with steps, done-today list, full width)". This amends D105 ("1c, Work timeline"). | tasks.md S1.0 progress note only |
| 24 Nov | "כרגע התוכנה שבורה בהמון ממדים - גם עיצובית, גם ברמה המעשית דברים נשברים, לא עובדים, לא מתקשרים וכו." (R-32403); "השאלה היא איך אפשר לייצב את הכל כדי להפוך את הכלי לאמין וככלי הראשי שלי (כמו שהוא היה פעם)" (R-32404). The freeze itself he approved by button, and the ledger notes it: "he approved by button". | The freeze: no new features and no patches; only Slice 1 up to S1.7 on one bot (health-coach); bots and the phone chat are the core; one builder at a time; design gets one ordered pass after the foundation is proven. | CLAUDE.md and AGENTS.md ("FREEZE — in force since 24 Nov 2026 (Noam, button answer R-32404)"). Not in the plan folder. |
| 26 Nov | Not found as words: the file says "The rule, as approved". No request id is given there or found in the ledger. | The start rule: after his message, a helper may start for his open requests in that chat; after a routine, only for that routine's own job; otherwise nothing starts ("no blind resume of old requests"). | docs/handoffs/start-rule-refusals-2026-11-26.md; coach-slice1-report-2026-11-24.md. Not in the plan folder. |
| 27 Nov | "מאשר לבנות" (R-34998) | Approval to build version 3 + header A + the phone top bar (by the manager's account, R-34998 answered his question about those). | Request ledger; design-approved record |
| 27 Nov | "מאשר את שורת התזכורת" (R-35066) | Approval of the routine row. | Request ledger; design-approved record |
| 27 Nov | Not found as words (see section 4). | Finished helpers leave the map; a terminal he opened himself "is a different story"; "this needs to be broken down better". | Only the manager's report of his answer |
| 27 Nov | "למה לשנות את איך שהטרמינלים נראים או עובדים כרגע?" (R-35268) | No decision taken. It is a question, recorded against D34 and the freeze in section 2. | Request ledger |
| 27 Nov | "יש לנו מיפוי של כל המערכת ומה הדרך הנכונה שבה היא באמת תעבוד ותהיה אמינה מכל זווית?" (R-35312) | No decision taken. It is a question, answered by the manager's page plan-vs-today-2026-11-27.md. | Request ledger; docs/handoffs/plan-vs-today-2026-11-27.md |
| 28 Nov | "תפסיק לבקש אישורים מילוליים כל הזמן!" (R-35696). On 27 Nov he had also answered, by button, that a press is enough (the manager's session; no request id, as with every card answer before this change). | Changes D106: his press on a question card counts as approval of the mockup that card names; a typed sentence is no longer needed. The press is recorded with its own request id (question, option pressed, session, time), written only from the card's result that his click produces; typed words on a card, a refusing option, or a card about another page approve nothing. | Request ledger (kind card-press); the design gate (cardApproval); plan exception for R-35696. decisions.md unchanged until he approves the draft. |
| 28 Nov | "אפשר אולי לעשות toggle שמשנה את השפה לעברית או אנגלית אבל הערבוב הזה לא עובד" (R-35637), with R-35635 "חלק מהתפריטים באנגלית חלק בעברית"; and his button yes "כן, לבנות כך" on rows.html "סרגל ותפריט", which draws one switch in general settings. | Changes S2.96 (R-26015, "labels inside a chat follow that chat's language"): one switch in general settings decides the language of every label, inside a chat too, Hebrew unless he picks English. The bot's own words and the bridge's own English texts are not covered yet. Only one proposal was shown for the top bar and menu (D73); he accepted it by button, recorded as exception E-23. | Request ledger; manager's relay of his button answer; plan item E-23 |
| 28 Nov | "זו בדיוק בעיה שטרמפליט אמור להיות מסוגל לפתור בלעדיך. זה משהו מבני במערכת ששבור ברמה יסודית." (R-36089), with "ולא ברור למה לא הצפת את זה ועזרת לפתור את זה במקום להציע לפתור סימפטום" and "כל מה שאתה יכול לעשות כאן - סוכנים בtermfleet אמורים להיות מסוגלים לעשות שם ואפילו יותר" (R-36090, R-36091). | Completes D100 for the bot's own promises: a next step a bot states ([next: ..], the reply contract's own line, never prose) is a stored commitment with an owner, closed only by a stored outcome (done with evidence, asked as one real card, withdrawn with a reason); it wakes its bot at most 2 times, then the bridge withdraws it and the scorecard counts it; what the bot learns closing it is read by the next run of the same routine; a routine's record reports the run's real outcome. Exception E-25. | The coach's record 17-28 Nov; manager's relay of his words; plan item E-25 |

## 2. Today's TermFleet requests, each linked to a decision or marked GAP
- Covered means a decision exists for it. It does not mean it works: see the manager's page for what was seen working.
- Only rows from today in his TermFleet sessions are listed. Requests for other projects are left out.

| Request | His words | Covered by | Note |
|---|---|---|---|
| R-34660 | "זה עוד עיצוב גרוע." | D73 (at least three mockups), D106 (mockup first) | |
| R-34661 | "אין שום מבנה לדיווח + טקסט חוזר על עצמון וכו..." | D105 update (each agent task is ONE card: title, steps, verdict line), D17 | |
| R-34666 | "גם לא באמת ברור לי איפה דברים עומדים ומה הלאה" | D105 (right panel: NEEDS YOU / IN PROGRESS / DONE TODAY) | The "where we stand" rule (6) exists only in CLAUDE.md |
| R-34669 | "אז תעצב לי לאישור" | D106 | |
| R-34670 | "ובוא נעדכן את הדסקטופ ונתקדם" | GAP | No decision says how desktop releases fit the 24 Nov freeze |
| R-34671 | "למה אתה לא מראה לי עיצובים של כל דבר שלא נראה טוב שאני מביא לך?" | D106 ("Always a mockup first") | |
| R-34681 | "ועוד בעיה לא ברור מה הולך פה" | GAP | The object is not recorded with the words |
| R-34682 | "צריך להיות סופר קל לראות כמה נשאר בכל אחד מהחשבונות מבחינת תקציב שימור אולי כאן איפשהו?" | D11/D66 (true usage), D86 (80% notice), PLAN-SUMMARY Slice 2 (per-bot budget) | |
| R-34683 | "כל האזור הזה גם דורש עיצוב מחדש" | D73, D106 | The object is not recorded with the words |
| R-34684 | "תשתמש בimpacble design skills" | D104 | |
| R-34686 | "דחפת יותר מדי טקסט לכל מקום" | D17 (bot replies only) | GAP for screens: no decision limits text on screens |
| R-34687 | "איפה שאפשר להעביר משהו עם אייקון זה עדיף" | GAP | No decision on icons |
| R-34688 | "זה לשגת לגמרי ממה שיש עכשיו במקום לעצב את זה מחדש שזה לא מה שאני רוצה" | D103 ("I liked the shapes we had before"), 17 Nov quiet-look choice (tasks.md S1.0) | |
| R-34754 | "לא נראה ששום דבר רץ" | D88 ("working" needs proof), D43/R16 | |
| R-34763 | "אני חושב שאת זה אפשר לדייק עוד יותר." | GAP | The object is not recorded with the words |
| R-34764 | "אולי תראה לי כמה כיוונים עיצוביים מינימליסטיים" | D73 | |
| R-34765 | "זה צריך להיות בשפה שאני מדבר בה עם הבוט" | GAP | No decision on the language of shown text. D99 covers direction only. |
| R-34840 | "אז איפה אנחנו עומדים עכשיו בדיוק?" | GAP in the plan | The rule exists only in CLAUDE.md (rule 6) |
| R-34911 | "מה אמור להיות אחרת?" | n/a (a question) | |
| R-34912 | "זו עדיין תצוגה מזעזעת ולא קריאה ומעורבבת בין שפות ועדיין אין לי מושג איפה הדברים עומדים עם הבוט הזה ומה שהוא עשה" | D99 (mixed Hebrew/English), D17, D105 | |
| R-34929 | "לא הבנתי." | n/a | |
| R-34930 | "הרבה מהבעיה עיצובית לא רק תוכנית." | GAP | No decision orders design against the freeze's "design after the foundation" |
| R-34931 | "אם עיצבת משהו - תמיד תראה את זה בדפדפן בצד" | GAP in the plan | It exists as an agent working rule, not as a decision |
| R-34991 | "המסך למעלה נראה רע" | D73, D106 | Issue TF-229 |
| R-34998 | "מאשר לבנות" | D106 (approval) | |
| R-35066 | "מאשר את שורת התזכורת" | D106 (approval); D4 (kind stamped when written) | |
| R-35067 | "למה צריך כל פעם את השורות אישור האלו?" | D106 | Open conflict 2 |
| R-35079 | "נשמרים המון טרמינלים מתים על המפה שאי אפשר להדליק ולא ברור למה הם נשארים שם" | D23 (closes a bot-started helper once its result is recorded; his own terminals only with his tap), D34 (map cards read the one record), S2.44, S2.76 | Issue TF-230 |
| R-35094 | "שום כפתור במבפה לא עובד על הטרמינלים" | S2.44 ("a terminal that cannot load offers a way to start it like a new map card"), D34 | Issue TF-230 |
| R-35099 | "הם סתם שאריות שאי אפשר לעשות איתם כלום" | D23, S2.76 | Issue TF-230 |
| R-35100 | "הטרמינלים עדיין נתקעים על זה כשזה אמור לא להיות סיבה לתקיעה בשום שלב" | D22, D88, S2.106 | Issue TF-231. The root cause is recorded: the automatic answer is refused in the bridge. |
| R-35101 | "אלה כמה בעיות עקרוניות ויסודיות מאוד..." | D85, D96 | |
| R-35102 | "לא ברור על מה היתה כל עבודת הייצוב עד עכשיו אם לא על דברים כאלו" | GAP | The freeze limits work to Slice 1 (the bot core); no decision places terminal and map reliability inside or outside it |
| R-35195 | "לא הבנתי למה שזה לא יהיה כמו שזה היום?" | D18 (approved = locked), D103 (the old shapes stay) | |
| R-35213 | "הוא מדבר על להוכיח את הבוטים, אבל הם לא מוכחים בשום שלב, הם עדיין שבורים, עדיין לא שמישים, עדיין לא קריאים." | PLAN-SUMMARY ("It counts as done only when your real chats show it"), D90, D97 | |
| R-35214 | "אני לא מבין איזה הוכחה בדיוק יכולה להיות במצב כזה." | same as R-35213 | |
| R-35268 | "למה לשנות את איך שהטרמינלים נראים או עובדים כרגע?" | D34 ("Keep the terminals" now means only the terminal engine), D9, the 24 Nov freeze | |
| R-35272 | "מה זה ייתן לי שיהיה לי את הריבועים הקטנים האלו?" | GAP | The object is not recorded with the words |
| R-35311 | "אבל אני מרגיש ששוב אנחנו מסתכלים על המיקרו במקום על המאקרו." | D85 ("again it feels like we are doing symptoms"), D96 | |
| R-35312 | "יש לנו מיפוי של כל המערכת ומה הדרך הנכונה שבה היא באמת תעבוד ותהיה אמינה מכל זווית?" | D96 (source-of-truth-map.md), PLAN-SUMMARY | The map rows are incomplete: Domain 3 has no writer column; one is drafted in the shared notes |

## 3. Open conflicts for him to settle (not settled here)
1. **The folder-trust question.**
   - D22: "A list Noam approves … says which prompts are answered automatically, e.g. trust a known project folder … Any prompt not on the list becomes a card per D5 #3."
   - Today, by button, he chose "bring it to me as a question" (no request id; see section 4).
   - Which one stands is his decision.
2. **Approving a design by button.**
   - D106 needs "Noam's own VERIFIED words approving it".
   - D52 with R19 covers button approvals of single actions: "An approval tap approves one exact action and target, once".
   - Today he asked "למה צריך כל פעם את השורות אישור האלו?" (R-35067) and answered by button "Yes, a button is enough" (no request id).
   - Whether D106 changes is his decision.

## 4. Not found: words with no request id in the ledger
**The finding:** anything he answers through a question card, pressed or typed into its free-text field, is not captured with his words. The manager confirmed that the first two items below are verbatim from his question-card answers, typed into the free-text field.

- "חשבתי על אפשרות להחזיר אם צריך, אבל בעיקר שיעלמו מהמפה אם הם לא נחוצים יותר לא? והבוטים יוכלו לשחזר אותם אם צריך. אם מדובר בטרמינל שאני פתחתי אז זה סיפור אחר. צריך לפרק את זה טוב יותר": typed into a question card (manager's session). No ledger row.
- "לא הבנתי. אתה רוצה לבטל את הגישה לטרמינלים?": typed into a question card (manager's session). No ledger row. R-34929 "לא הבנתי." at 13:50 is a different message.
- Question-card answers, none captured:
  - "Build exactly this", ~14:10, in a builder session;
  - "Now, before the rest", the map fix;
  - "Yes, a button is enough";
  - "bring it to me as a question", folder trust.
- 17 Nov "keep today's quiet look": recorded only in the tasks.md S1.0 note.
- 24 Nov freeze approval: a button. R-32404 holds his question, and the ledger status note says "he approved by button".
- 26 Nov start rule: "as approved", with no request id.
- 6 Nov "Map only, focus mode": a button. R-24846 holds only the viewer's context.

## 5. Map and terminals: what he already decided, and its state
**Sources:**
- Task texts as the manager read them; quotes are from tasks.md.
- "Today's branch" is the work on codex/coach-single-record, 27 Nov. None of it is installed.

### S2.42 (R-24759, 6 Nov, "structural fix")
- **Decided:** agents that were running when the terminal service stopped come back by themselves. The fix moves revival into the service: "sunset: retires the window-triggered first resume as the only path".
- **State: open.**
  - Found on 6 Nov: liveSessions stayed 0 for four minutes after a restart.
  - Today, after the 13:40 start, 1 terminal was live of about 500 saved, and one shell helper was lost at 09:48.
- **What today's branch duplicates:** press-to-resume (restore, then attach, from the card's Connect). It is one more revival that the window starts. It does not duplicate S2.42's service-side revival, but it keeps revival in the window, which S2.42 retires as the only path.

### S2.44 (6 Nov, his "Map only, focus mode")
- **Decided:** "a terminal that cannot load offers a way to start it like a new map card".
- **State:**
  - The note still says "Can't-load card now offers Try again (reattach in place) … Not shipped yet" (since 7 Nov). That part of the note is out of date.
  - The code is in the installed version: ec0eb047 is an ancestor of 93a6edcb, the installed desktop commit. At 93a6edcb, TerminalCanvas.tsx (lines ~2394–2421) has the card "This terminal is not running" / "Try again here, or start it from its card on the map." with a "Try again" button.
  - From the code at 93a6edcb, the card is limited in two ways:
    - It is drawn only when the terminal's attach returns an error (`attachError`), in the full-window focus view, not on the map card.
    - "Try again" leaves and re-enters focus, which remounts and reattaches the terminal. It does not bring a saved conversation back.
  - Not established: whether this card appears for a terminal that was ended from outside (closed by its agent, put to sleep), as opposed to one whose attach fails. By the terminal service's rules, an attach to such a pane starts a fresh shell rather than returning an error, which suggests the card would not appear. That is a reading of the code, not something seen.
  - MagicCanvas.tsx at 93a6edcb has no "Try again" or "Back to map" text (manager's check).
- **What today's branch duplicates:** press-to-resume is the same behaviour on the map card's Connect, a second path beside S2.44's "Try again". It should be one path.

### S2.76 (R-25606, 9 Nov)
- **Decided:** every terminal on the map traces to a request of his or a recorded owner. A dead terminal, or one with no owner, is listed and shown once in plain words, and "closing needs his button".
- **State:**
  - The list is shipped (unasked-terminals.json).
  - Since 9 Nov, a dead terminal with an owner is no longer listed.
  - Still open: "show the list to him once in plain words" and "a way to record an owner when an agent starts a terminal".
- **What today's branch duplicates:**
  - The stored outcome per terminal duplicates the dead-terminal state the S2.76 sweep already computes. The manager has agreed it does not ship.
  - The `by` field on close requests and sleep records who ended a terminal, not who started it, so it does not cover S2.76's missing owner-at-start.

### S2.106 (R-27298, 12 Nov)
- **Decided:** the startup watch.
- **State:**
  - It is in the code, scheduled in every bridge release since 12 Nov 09:55.
  - First recorded action 27 Nov 15:54, refused. It has never been seen working.
  - Root cause in TF-231: it acts only on terminals with no conversation id, and agent input refuses any write without one.
- **What today's branch duplicates:** nothing. TF-231 was design only and has been rewritten to the standing rules.

### D23
- **Decided:** "it closes a bot-started helper once its result is recorded, closes Noam's own terminals only with his tap".
- **State:** not built (Slice 3, "Later" group 5.3).
- **What today's branch duplicates:**
  - The stored outcome ("closed by its agent", "asleep") describes the helper's end state, which D23's supervisor owns.
  - Press-to-resume would bring back helpers that D23 says leave the map once their result is recorded.

### How D23 and S2.76 fit together: a clarification, not a conflict
- **The manager's reading:**
  - A helper that finishes normally is closed by the supervisor (D23).
  - A dead terminal, or one with no owner, is shown to him and closed by his button (S2.76).
- **The builder reads them the same way.**
- **S2.76's second shipment matters here.** "9 Nov SHIPPED (release unify-8b2e886979, live): a dead terminal that has an owner (a bot's helper …) is no longer listed (R-25657)." So since 9 Nov, at his request, the audit lists only dead terminals with no owner.

**GAP for him (not settled here): a helper that has an owner but died without a recorded result.**
- D23 does not close it, because no result is recorded.
- S2.76 does not list it, because it has an owner (since 9 Nov, R-25657).
- So it stays on the map with no rule that closes it, shows it to him, or brings it back.
- Several of today's dead "Agent: …" cards may be in this case. Which ones is not established.
