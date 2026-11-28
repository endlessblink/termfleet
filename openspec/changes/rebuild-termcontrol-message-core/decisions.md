# Decisions (Noam, grill session 2026-10-31)

Source of truth for this rebuild. Every agent reads this first. Structure before anything; no symptom fixes.

Scope (decided): rebuild the chat app and the message core; keep the terminals and desktop app, but check their reliability for real first. Keep the Grok Bot look and feel. New chat ships as a second link next to the old one; becomes default only after the real-use scorecard improves and Noam approves. "Done" = real chats + Noam trying it, never tests alone. The plan owns the work; one agent per piece at a time.

Foundations (agreed frame): (1) one record of everything with ids and one writer; (2) agents report events, nothing guesses from screen text or text matching; (3) the chat only displays the record, one screen for bots and terminals; (4) bots wake only on real events, no timers.

## D1 — The one record REPLACES the old stores
Chat files, request ledger, saved owner words, question cards, hand-off and helper records stop being separate stores. One append-only record per conversation, one writer; every message, hand-off, helper result, question and request has its own id. Request list, question cards and chat are views of it. Old history is copied in once, read-only, with a backup; the old app keeps running on the old stores until the switch.
Rejected: "sit on top" — keeps many writers, the record would have to catch up and guess (the cause of this week's drift).

## D2 — Agents report events directly
Each message delivered to a terminal agent carries its id. The agent's own hooks (Claude, Codex; OpenCode plugin) write received / working / waiting / finished for that id to the one writer. Agents without working hooks show "unknown" — never a guess from screen text, log text or timing. Reading agent logs is allowed only to copy in old history, never for live state.
Rejected: app reads agent logs live — lags, breaks on format changes, and is the text-guessing that caused unrecognized messages.

## D3 — One chat screen for bots and terminals
One screen, built once, draws every conversation from the record. Bot-only parts (questions, routines) and terminal-only parts are sections of the same screen, shown when the record has them. Replaces today's three separate chat drawings.
Rejected: separate screens — they drift apart again.

## D4 — Each item's kind is stamped when written
The writer records the kind (owner message, bot answer, agent-to-agent hand-off, helper result, status/progress, question, delivery event) from who sent it and through which path. The screen never infers kind from text, prefixes or similarity. Old items without a kind are shown plainly as "unknown kind", never reclassified by guessing.
Rejected: screen works it out — text guessing is what shows hand-off walls and delivery codes today.

## D5 — What wakes a bot, and what is only shown to Noam
Rule: SHOWN = visible to Noam on screen from the record, costs no tokens. WAKES = the bot gets a turn because judgment is needed. Decided: helper progress is shown live and the bot sleeps; "wrong direction" is reviewed at each milestone, and at least every 30 minutes of continuous work.

| # | What happens | Shown to Noam | Wakes the bot |
|---|---|---|---|
| 1 | Helper received its task | yes | no |
| 2 | Helper starts or finishes a step ("step 3 of 7: …") | yes, live | no |
| 3 | Helper asks something | yes, as a card if it is Noam's call | yes, if the bot may answer it (folder trust, routine permission) |
| 4 | Helper working but quiet too long (no step, no running tool) | yes, "quiet for N min" | yes, to check on it |
| 5 | Helper crashed or closed | yes | yes |
| 6 | Helper hit a usage limit or was refused | yes | yes, to move the work to the backup |
| 7 | Helper finished with a result | yes | yes, to report it |
| 8 | Helper says finished but shows no proof | yes | yes, to send it back |
| 9 | Helper may be heading the wrong way | yes, the review's verdict | yes, at each milestone and at least every 30 min of work |
| 10 | Second helper for the same task or folder | yes, "blocked: already running" | no, blocked before it starts |
| 11 | The bot's own turn fails | yes, one plain line | no, it switches to the backup itself |
| 12 | Bot idle with unfinished requests | yes, in the request list | no (no hourly reminders) |
| 13 | Noam's message, answer or approval | — | yes; Stop halts at once |
| 14 | Noam's own scheduled routines | — | yes, at the times he set |
| 15 | A message not received in time | yes, once | yes, the sender |

Noam: "Complete for now" — new cases are added as they show up in real use.

## D6 — If the writer is down, reports wait in a local outbox
An agent's report (received, finished, …) that cannot reach the one writer is saved in a small local outbox and delivered once, in order, when the service is back. Event ids make re-delivery harmless (never doubled). Nothing is dropped.

## D7 — No hidden queues
Every waiting item is a visible state in the record: waiting (position, and why), running, answered, failed (why). The same item can never be queued twice (ids). Proof it is needed (31 Oct 10:58): Freelance-desk_dev held 8 messages in a hidden list for hours with no error — an old "lets stop for the time being", the daily reliability check twice, the lean-ctx skill request twice, and three copies of the hourly reminder — while Noam saw only 👀.

## D8 — The wake rules are a list, not code
The table in D5 lives as data the service reads, not as logic spread through the code. Adding, changing or removing a row needs no code change and cannot break other rows. An event with no row is shown to Noam and wakes nobody. Every row has its own test case, and each change to the list is recorded with who made it and when.

## D9 — The terminal reliability check runs in parallel
A separate agent checks the terminals for real (copies and private screens only; Noam's running terminals untouched) while the record is built. Anything found broken is fixed at its root before the new chat goes live.

## D10 — Record format first, then the rest in parallel
The exact shape of the one record (items, ids, kinds, states, events) is written and approved as its own short spec first. Agent reports, the chat screen and the wake rules are then built in parallel against that spec, so no piece invents its own idea of the record.

## D11 — Usage and limits are facts with a time, never stale guesses
Noam (31 Oct): the Claude meter showed 0% left although the allowance reset yesterday (really 6% used). Usage/limit readings are recorded with their source and the time they were read. A reading older than its refresh window is shown as "not known since <time>" and never blocks work or switches a bot to backup by itself.

## D12 — Spend as few tokens as possible on every model, without losing reliability or speed
Design rule for every piece: a bot turn happens only when a wake rule (D5/D8) needs judgment; progress is shown from the record without bot turns; hand-offs carry the task and a pointer to the record, not long instruction blocks; a bot's context is built from the relevant record items, not by re-reading whole chat histories; nothing is sent twice. Each piece reports its token cost per real-chat day on the scorecard.

## D13 — Codex's unshipped chat patches are parked
Saved aside, never shipped. Its message-ID contract and delivery-receipt work feed the record spec (D10).

## D14 — Builders are mixed by piece
Each piece goes to whichever agent fits it and has allowance (Claude or Codex), one agent per piece at a time. The Claude planning session keeps this plan and checks every piece against it before it ships.

## Carried over unchanged (existing rules the rebuild must keep)
Approvals and "Noam's own words" stay verified as today; agent text never becomes Noam's approval. Stop halts a bot at once. No real AI calls from tests; never push to GitHub; Noam's terminals are never closed or typed into by the checks.

## Next
Write the record-format spec (D10) for Noam's approval; then start the terminal check (D9) and the parallel pieces.

## D15 — "Done" needs a checked proof item (gap: done without proof)
A "finished" item must link a proof item: a test run after the change, a screenshot, or a link. The system checks the proof exists, is newer than the change, and (for links) opens live. Without it the item shows "claimed, not proven" and nothing closes. No extra reviewer agent by default.

## D16 — Every task carries Noam's exact words and standing rules (gap: misreads asks, ignores rules)
Each task or hand-off links Noam's exact words from the record and the standing rules for that bot/project, attached automatically by the writer. A bot's summary may be added but never replaces them.

## D17 — Replies pass an automatic plain-language check (gap: jargon, walls of text)
Before a bot reply is shown, a rule check (no file paths, code, internal ids, over-length) runs without AI cost. A failing reply gets one rewrite; the original stays under Details.

## D18 — Approved = locked (gap: approved work overwritten)
Noam's approval saves that exact version in the record. A later change to it is blocked until he OKs it, and the agent is told which approval blocks it.

## D19 — Every task shows an estimate and one slip alert (gap: no time estimates)
A task starts with an estimate shown next to its live progress. If it runs past the estimate, Noam gets one plain notice with the new estimate and the reason.

## D20 — Attachments have their own id and receipt (gap: pictures/files not arriving)
Each picture or file is stored once where every agent can reach it, gets its own id in the record, and the receiving agent confirms it per file. Noam sees a preview and a separate tick per attachment. No file paths pasted into text.

## D21 — A provider switch rebuilds context from the record (gap: switch drops context)
The new provider reads the same record (Noam's words, rules, recent items, open tasks); no history is copied between providers. Anything that cannot move is named exactly; nothing is claimed "carried over" without proof.

## D22 — A policy list answers startup and routine permission prompts (gaps: folder-trust/hook prompts, routine permission stalls)
A list Noam approves (same mechanism as D8) says which prompts are answered automatically, e.g. trust a known project folder, trust TermFleet's own hooks. Each automatic answer is logged in the record. Any prompt not on the list becomes a card per D5 #3.

## D23 — One terminal supervisor (gap: idle terminals, PC freezes, memory)
One part owns every helper terminal: it closes a bot-started helper once its result is recorded, closes Noam's own terminals only with his tap, caps the number of live helpers, and refuses new ones while the PC is under memory pressure (shown to Noam as the reason).

## D24 — A launch policy list chooses models (gap: expensive models, launches past the allowance)
A list Noam approves says which model each kind of task uses and the allowance limits. Every launch is checked against it and against fresh usage (D11).

## D25 — Hooks never block; the system watches their health (gap: broken hook kills turns; busy shown as crashed)
A hook only drops its report into the local outbox (D6) and exits at once, so it can never stop or slow an agent's turn. An agent that stops reporting is shown as "reporting broken" — never guessed busy or crashed — and the fault is fixed at the hook.

## D26 — Links are checked from where Noam will open them (gap: PC-only links sent to the phone)
Every link is checked to open from the phone side before it is sent. A PC-only link is converted to one he can open, or marked "opens on the PC only".

## D27 — One code line and only the newest approved build is published (gaps: old build published, version sprawl)
One code line per project (main = release = live). Only the newest build Noam approved can be published; what is live is read back and shown with its version.

## D28 — Choice options are checked against reality (gap: made-up options)
Each option on a choice card points to a real thing (file, character, version, link) that is checked to exist. Anything else is labelled "new idea".

## D29 — Research lives in the record (gap: paid research ignored)
Research results are saved as items attached to the project and attached automatically to every task on that topic, like standing rules (D16).

## D30 — Question cards close only when settled (partial: stale/repeated questions)
A card closes when Noam answers or dismisses it, or when the asking agent records it no longer needs it, with the reason. Never by timer, never by guessing from screen text.

## D31 — Reaction speed: received at once, turn starts within 30 seconds (partial: slow or no reply)
The received tick shows immediately. The bot's turn starts within 30 seconds, or Noam sees why it is waiting (D7). Slow starts are counted on the scorecard.

## D32 — Every phone screen is a view of the record (partial: other phone screens)
Terminals list, requests, health and chats all read the one record, so no two screens can disagree. The look stays the same.

## D33 — Every guard follows the list-and-record rule (partial: misfiring guards)
Each guard (delivery warnings, watchdogs, reminders) is a row in a list like D8, reports once into the record, and clears itself when its cause is gone. No day-old or repeated warnings.

## D34 — Everything reads the one record; nothing stays on its own data (Noam: "terminals should pull from the same source of truth, why should something stay untouched?")
Desktop map cards, sidebar, phone screens, the Quest game layer and every status label read the one record. "Keep the terminals" now means only the terminal engine (running shells and drawing their text), which is checked under D9 — not any status, label or card around it. Supersedes the narrower scope line above and D32's "phone screens" limit.

## D35 — The core service restarts without dropping the phone and has a memory ceiling (TF-097)
On restart the phone reconnects and catches up from the record; nothing in flight is lost. The service has a memory ceiling and reports its own health into the record.

## D36 — Voice on the phone, sign-in recovery and private remote access are in this rebuild (TF-083, TF-030, TF-135)

## D37 — Workstream Quest is rebuilt on the record too (TF-021, 024, 027, 048)
Quest points and timers come from record events (what Noam already does), not separate timers.

## Approvals
- 31 Oct: Noam approved the one-record spec (specs/conversation-record/spec.md).

## D38 — A Stop button on every chat, shown from the record (Noam: "a stop button was never added although requested")
Found 31 Oct: a Stop exists only in bot chats and only while the app believes the bot state is "working"; it is hidden in terminal chats and whenever the guessed state is wrong. New rule: every chat (bot and terminal agent) shows Stop whenever the record says something is running for it (a turn, a helper, a queued item about to start). Stop ends the turn and its helpers at once and is recorded.

### D38 details (grill, 31 Oct)
- Stop in a bot's chat halts the bot's current turn AND every helper working for it, at once. Terminals stay open, nothing is lost.
- Items still waiting for that bot become "held after Stop", visible; Noam resumes or dismisses each. Nothing runs by itself after Stop.
- No confirmation: Stop never deletes anything; resume is one tap.
- Stop appears in every chat (bot and terminal) whenever something runs. Not in the lists, no global stop-everything (not chosen).

## D39 — Every request Noam made is part of the plan (Noam: "all of this should be part of the one source of truth plan that the spec is based on")
- The request audit (requests-audit.md) is a source of the plan, like coverage.md.
- A request marked done/ready that does not really exist is reopened in Noam's list with the reason and becomes a plan row; nothing is called done again without real-use proof.
- Each gap the audit finds is put to Noam as a grill question through the questions tool; his answer becomes a decision here.
- From now on every new TermFleet/TermControl request is linked to a decision in this plan, or flagged as a gap, the same day.
- No building starts until every audited request is covered or Noam marks it out of scope.

## Request-audit gaps (requests-audit.md), grilled 31 Oct
- D40 Drafts saved (R-16412): text and attachments being typed are saved per chat and survive refreshes, restarts and switching chats until sent or cleared.
- D41 Scroll never jumps (R-16423, 16429, 16432, 16435): the chat stays where Noam is reading; new items never pull him down unless he is at the bottom; a "new below" chip instead.
- D42 No flashing (R-20823): only the changed message redraws; nothing else blinks or moves while a reply streams in.
- D43 Truthful running animation (R-16564, R-17156): shown only while the record says a turn or tool is running; stops the moment it ends.
- D44 Dismiss and hide (R-16460, R-18704): any task or request can be dismissed with one tap (recorded, undoable); the requests panel can be hidden per chat and stays hidden.
- D45 Groups (R-20481, R-20527): right-click or long-press a group to close it; "Delete group" removes it for good after one confirmation; the chats inside are kept.
- D46 Group dialog (R-16385, R-16392): a clean, readable add-bots / new-group dialog on phone and desktop, approved by Noam from a picture first.
- D47 Solid menus (R-20526): every menu and popup has a solid background on phone and desktop.
- D48 The one record is a SQLite database from day one (Noam: "why not 2? isn't not having a db the reason for some of these issues?" and "why didn't you suggest sql lite from the get go"). Yes: many JSON files rewritten whole by several writers, with no all-or-nothing saves and no duplicate refusal, are a direct cause of lost, half-saved, duplicated and returning items. The writer is the only process that changes it; every view, agent and the Obsidian copies read from it; uniqueness of ids is enforced by the database itself. Supersedes the "append-only files" choice in design.md. Why it was not proposed first: the design was fitted to the existing files to keep the change small — the same habit as patching.
- D49 Complaints (R-17164, 17244, 17309, 17318, 17388): a complaint is a record item first (cause, status), copied automatically to an Obsidian note; agents get the open complaints with every related task; it closes only with real-use proof.
- D50 Request notes (R-16364): every request keeps its own Obsidian note, written automatically one-way from the record.
- D51 Shared rules are enforced in code (R-17671, R-18602): every agent reads and writes the one record (D48) through the writer, and shared rules are enforced by the writer and the policy lists, not only by instructions.
- D52 Approvals as policy rows (R-18149, 18580, 18581, 20031): screen takeover, spending and deleting are rows in the policy list that always require Noam's button approval, recorded in the record.
- D53 Full slash menu (R-19140, 19141, 19142): "/" anywhere in a message opens a searchable list of every installed skill and command for that bot.
- D54 Hebrew order everywhere (R-18731): every screen keeps mixed Hebrew, English and numbers in the right order, checked with Noam's real messages.
- D55 Chosen dashboard design is locked (R-18748, 18751, 18785, 18799, 18897, 18935): the design he picked is an approved version (D18); every rebuilt screen is checked against it before shipping.
- D56 Verify before any change (R-18791, R-18794): every agent records a short confidence check (cause, confidence, what it will verify) before changing code; low confidence means investigate first; enforced like today's /sure gate.
- D57 Merge watcher (R-19351, marked ready but MISSING): one watcher merges a branch only when its checks pass and its work is approved, then removes the branch; every merge recorded and undoable; a policy row under D27.
- D58 Same cloud Claude conversation (R-19434, marked done but MISSING): investigated after the core ships; D21 already rebuilds context from the record for any provider.
- D59 Watchpost page (R-18685): a separate fix, not part of this rebuild.
- D60 The 50 screenshot / short-reply requests: an agent recovers each one's screenshot and original conversation and writes what Noam asked in plain words; only those not already covered come to Noam as questions.
- D61 Estimates (R-20501, marked done but MISSING) confirm D19.

## Fitted-to-existing review (fitted-to-existing-review.md), grilled 31 Oct
- D62 (F1) Bot-started helpers run through the agents' own direct interfaces, not text typed into a terminal. One provider-adapter contract: start a task, stream events with ids, stop. Claude and Codex via their programmatic modes; other models (DeepSeek, Qwen, local Ollama, …) via OpenCode's structured mode, which supports many providers; anything without a direct mode falls back to terminal typing and shows "receipt unknown" (D2). Typing into terminals remains for terminals Noam drives by hand. Noam still sees every helper live.
- D63 (F2/F3) Everything in SQLite: wake rules, policies, guards and agent reports (outbox) are tables in the one database, with history. No side files.
- D64 (F4/F5) A small separate core service owns only the record; the phone/bot service is its client. No mirror into old files: the old app reads through a thin adapter during the trial.
- D65 (F6) New screens are shared components (React, as the desktop uses), for phone and desktop, not one large page.
- D66 (F7) Usage is read from each run's own output and recorded with its time, never from a status-line file that can go stale.

## Tokens and weekly subscriptions (grilled 31 Oct; measured first)
Measured, last 7 days: Claude new tokens 644M — the Freelance Desk folder 72% (486 separate SDK sessions, about one per message or routine, each reloading a huge context; single turns near 350k tokens). Codex 8.8B — politic-fighter 40%, agents fixing TermFleet itself 25%.
- D67 One token policy for every bot and agent (Desk, Life-Boat, game bots, TermControl); the Desk is fixed first as the biggest drain.
- D68 A turn's context is small and built from the record: Noam's exact words, standing rules, open items, recent messages, with a size cap; long history is summarized once and reused. No fresh session reloading everything per message.
- D69 Model floor (Noam: cheap models "caused issues where new issues were being introduced… that is a big no no"): Claude work uses Sonnet at minimum; GPT work uses the model Noam named "sol 6.1" at minimum. Never route to Haiku, mini or local models to save tokens. Savings come from fewer and smaller turns (D5, D12, D68), not weaker models.
- D70 Each bot has a visible weekly token share on the scorecard; at 80% Noam is told once, with the biggest consumers, and he decides. No automatic downgrade below the D69 floor, never a silent stop.

## Screenshot-request gaps (context-recovery.md), grilled 31 Oct
- D71 Langfuse (R-16555, approved 25 Oct, never built): every bot and agent turn is traced in a local self-hosted Langfuse; cost per bot, task and turn; the scorecard and the D70 80% alert read from it.
- D72 Nothing internal in Noam's view (R-16924, 17010, 18127, 19390, 20519): only items meant for Noam show; agent instructions, checks, warnings and testing panels stay under Details or are not shown; no broken markup, odd quote marks or cut-off titles; his ready-to-test list holds only checks he can do himself.
- D73 Design choices come as at least three mockups (R-18898): built inside the real interface, with links; his pick is locked (D18).
- D74 Investigate before "I don't know" (R-19319, 19320): an agent must check the record of what happened and say what it found; an empty "I don't know / forwarded" is refused by the plain-reply check (D17).
- D75 Requests are split into points and worked in parallel (R-19336, R-20524): each point is a record item; independent points run in parallel within the supervisor's limits (D23), each showing owner and next step; the request closes only when every point is settled.
- D76 Questions from a closed terminal close with a reason (R-18547): "the terminal that asked has closed"; the question stays in history. Extends D30.
- D77 Every notice has an exact recipient (R-20522): stamped in the record; shown only in that bot's chat; a notice without a clear recipient goes to the health screen, never to a random bot.
- D78 Other products' requests go to their own backlogs with Noam's exact words: R-16362 and R-20447 are already in the Freelance Desk's own register (P-0019 "Other…" button, P-0022 "said done but not seen"); R-20229 handed to the ImagineBox terminal with --req.
- D79 The approved dashboard groups real work by topic, keeps corrections under Details, and shows useful Hebrew task and terminal summaries (R-19033, R-19040); part of D55.
- Mapped without a new decision: R-19387 cloud delegation → D58 (after the core); R-20626 return-to-service → D35. Unrecoverable (original conversation missing): R-20746, R-20791 — kept on the list as "context lost", Noam can re-send if still relevant.

## Independent review (independent-review.md), all 60 grilled one by one, 31 Oct
- R1 (D6) Outage: reports wait in a small inbox outside the database; only the core moves them in. Database stays the one truth.
- R2 (D63) "Everything in SQLite" means one truth; small temporary holding places are allowed where safety needs them.
- R3 (D25) Hooks get a small time budget; a report that cannot be saved is shown as a visible failure, never silent.
- R4 (D5 #10) Duplicates are blocked by task / provider conversation, not by folder; independent work in one folder is allowed.
- R6 (D15) Proof must prove the request: tied to the request, its acceptance check and the exact live build; a random fresh screenshot or link does not count.
- R7 (D17) Plain replies by structure: a short plain outcome first, evidence and detail behind Details; requested detail is honored. No ban list.
- R8 (D18) Approved = locked is enforced where changes happen (edit, publish), tied to the exact approved content — not only noted in the record.
- R5 (D12/D68) Context: a measured budget (Noam's words, rules, open items, recent messages) plus look-up — the full history stays in the record and agents search any part when needed. Noam asked why not move everything to the new instance: that is what costs the Desk ~350k tokens a turn, and huge contexts make models miss things.
- R9 (D23) The supervisor owns helper runs, with or without a visible terminal; same stop, limits and owner; any run can be opened to watch live.
- R10 (D27) Release = an exact approved build, read back after release to confirm it is the one running; one development line.
- R11 (D29) Research is stored with date and scope and looked up when relevant; agents record which pieces they used. Replaces "attach all".
- R12 (D35) A separate health watcher notices a failed core and tells Noam; on return the phone catches up exactly from where it stopped, or reloads fully when needed.
- R13 (D36) Voice, sign-in recovery and remote access each get their own spec (behaviour + security) before building; the core stays private behind the phone's signed-in gateway.
- R14 (D38) Stop is shown when work is running OR its state is unknown, and shows its progress ("stopping…", "stopped").
- R15 (D39) One dated table: request → decision → test that proves it → owner, with outstanding and out-of-scope rows marked; a decision number alone is not coverage.
- R16 (D43) The running animation needs fresh signs of life; when reports stop it shows "not sure" with how long ago it was last seen.
- R17 (D48) Backups use the database's own consistent snapshot plus an attachment list, and a restore is test-run.
- R18 (D51) Shared rules are enforced at the risky action itself (visible window, spending, deleting, publishing), so an agent cannot bypass them through its own shell.
- R19 (D52) An approval tap approves one exact action and target, once; stale or repeated taps are refused; Noam may choose to approve a clearly limited range.
- R20 (D56) Before a risky change the agent writes its theory, the evidence, and the check that would prove it wrong; a confidence level alone is not enough.
- R21 (D57) The merge watcher merges only the exact version that passed and was approved; re-checks if anything changed; one merge at a time with a written undo step.
- R22 (D66) Per-run cost and the account's weekly window are separate readings, each with its time; an unknown account window shows "unknown", never estimated from run totals.
- R23 (design #2, D64) design.md and tasks are updated to the small separate local record service; the in-service wording is removed.
- R24 (design #3, tasks 1.3/2.2) One report path: hook → small inbox → core → database; the per-process file recipe is removed from design and tasks.
- R25 (design #4, D62) Direct runs carry message ids as structured data; text markers only for hand-driven terminals that support them.
- R26 (design #5, D63) Policies are versioned tables (who/when, roll-back); "four files" wording removed.
- R27 (design #6, task 1.6, D64) Old screens read through a thin adapter; old writers retire per moved conversation; the mirror task is removed.
- R28 (design #7) Import is checked item by item: a full manifest, each old item linked to its new one, exact words/status/pictures verified; unclear rows flagged for Noam, never guessed.
- R29 (rollback) The new record stays the truth after the switch; rollback swaps screens back and loses nothing that arrived since.
- R30 (tasks/proposal) Every decision (D1–D79, R1–R60) becomes spec scenarios with a test and an owner before any parallel building starts.
- R31 (identity) Every message, delivery attempt, event and run gets its own unguessable unique id, created before it is sent, with explicit links (request → attempt → run → result).
- R32 (pane identity) A terminal keeps its exact conversation across restart/resume; one conversation never runs in two terminals; a restart is a new run with the same identity.
- R33 (conflicts) Every change states the state it expects; a stale second action is refused ("already answered").
- R34 (event order) Each source numbers its events; the core keeps true order and ignores a stale "running" arriving after Stop or finish.
- R35 (uncertain sends) An uncertain send is held as "unsure" and checked, never blindly resent.

## D80 — Build in thin slices (Noam asked: "is what we are building too over engineered and hardcoded or still right?")
Answer given: the base (record, ids, events, direct runs, rule lists as data) is right and not hardcoded; the full plan drifts toward over-engineering for a one-person, one-PC system. Decided: after the specs, build the record plus ONE real chat end to end (Noam's message → bot → helper → result back, with Stop) on the trial link within days, judge it on real use, then add the rest slice by slice. Defense against hostile local programs (e.g. R-review "database protection") is deferred until something needs it.
- R36 (wake execution) Each wake is saved with its event and rule and claimed by one worker; after a restart it is resumed or marked failed, never run twice.
- R37 (Stop execution) Stop sets a cut-off: queued work is held, late results from before Stop are ignored, child helpers stop, and the actual stop time of each is shown.
- R38 (provider switching) After a failure before any action, the backup continues; if something may already have happened, the work is held for review, never repeated blindly.
- R39 (outage limits) Reserved disk headroom; near-full storage refuses new work with a clear notice; nothing already accepted is lost.

## D81 — "One user" means one trusted owner, not light use (Noam: "as a single user, I encountered enough issues for several users because I use what I build as a power user")
Keep everything that handles heavy real use: many bots, many terminals, parallel helpers, long histories, restarts, duplicates, ordering, concurrent actions, disk limits (R31–R39 stand). Cut only defenses against untrusted parties (hostile local programs, multi-tenant security) and ceremony without a reliability payoff. D80 is enforced by tasks.md: only Slice 1 may be started; later slices open after Slice 1 passes on real use.
- R40 (schema) Each database layout change is a numbered upgrade run after a checked backup, all-or-nothing; an incompatible old client is refused clearly.
- R41 (derived views) The core computes the current state once; every screen reads that shared view and knows its freshness.
- R42 (history) Recent messages load instantly, older ones page in on scroll; tested on Noam's biggest real chats for speed and memory.
- R43 (core access) Each agent may report only about its own conversation and run; owner actions come only through the signed-in phone/desktop. Light-weight, per D81.
- R44 (database protection) Deferred per D81: all our parts go through the core; revisit only if needed.
- R45 (phone identity) Phone requests are signed in and checked at the gateway, then forwarded; the core is never exposed to the network.
- R46 (untrusted content) Sender and kind are set by the core, never by text; links are checked safely; text cannot pose as Noam's approval.
- R47 (attachments) Stored once, checked, and handed only to agents in that conversation, with a per-agent receipt.
- R48 (ticks) Each tick means one exact checked stage (sent / agent received); nothing shows "read" or "understood" unless really known.
- R49 (reporter health) Each agent's reporting is checked with a small probe, so idle and reporting-broken are told apart, never guessed from silence.
- R50 (deadlines) One saved scheduler fires time-based events once each, surviving restarts; a bot gets a turn only when a rule needs judgment. No nagging timers.
- R51 (rule precedence) Rules have a defined order ("never" beats "do"); each change is versioned, tested against the others and can be rolled back.
- R52 (restart truth) The real process exit is recorded and matched with any late final report; "exited", "crashed" or "unknown" only from evidence.
- R53 (safe cleanup) Before closing a finished helper: result delivered, owned by the bot, no unsaved work or independent chat inside; otherwise it stays open and says why.
- R54 (task authority) agent-ops stays the one shared task list; the record stores links to those tasks and what ran.
- R55 (retention) History is kept; anything sensitive can be redacted or removed on Noam's request, consistently in backups and copies.
- R56 (observability) Every step logs the same ids, so any lost or stuck message can be followed to the exact step where it stopped.
- R57 (behavioral proof) Tests run the real database and core with fake AI and deliberately crash, duplicate, delay and race things; no tests that only read source text.
- R58 (trial ownership) Each trial chat is handled by exactly one backend; both screens are views of it; nothing sent or answered twice.
- R59 (scorecard) Fair comparison: equal windows, rates per message, cost and speed spreads, and Noam's own use counted.
- R60 (terminal unknowns) Each of the 42 unknown terminal issues gets one small private test that settles it; those affecting daily use block the switch-over until settled; the rest stay listed.

All 60 independent-review points answered (31 Oct). Next per R30: turn D1–D81 and R1–R60 into spec scenarios with tests and owners, then start Slice 1 only (D80).

- 31 Oct: Noam approved the one-page plan (PLAN-SUMMARY.md): 5 slices, slice by slice.
- 31 Oct: Noam picked chat design A — "Familiar chat" (mockups/option-a.html, option-a-desktop.png, option-a-phone.png). Locked as the approved design (D18, D55): S1.5 builds to it; changes need his OK.
- 31 Oct: Noam chose health-coach_dev as the Slice 1 trial bot.
- 31 Oct 16:06: Slice 1 shipped (release unify-e06e51dafb; undo: tf-release rollback --yes). Trial is OFF. health-coach history prepared (3,521 items) and provisioned; TC_TRIAL_DIR set (env backup ~/.config/termcontrol.env.before-trial-20261031). Switch-on needs Noams signed-in cookie (TC_TRIAL_COOKIE) via the cli; old bot has 9 helper enrollments that must be closed before on. Scorecard before: 80 things hit on 31 Oct 00:00-now (health-coach 20).
- D82 (31 Oct) The trial switch is a button on the trial page, pressed by Noam while signed in; no cookie is handed to agents. It checks the old bot is idle and its helpers are closed, then switches; a second button returns to the old chat.
- 31 Oct 16:23: trial start/return button shipped (release unify-4bede35241, undo: tf-release rollback --yes). Trial still OFF; waiting for Noam to press Start on /app/trial/ while signed in. Old bot has helper enrollments to close first (readiness check lists them). Goal: new health-coach chat live and in use.
- D83 (31 Oct 16:45, found when Noam pressed Start and "nothing happened") The trial start must not require a frozen old chat. Found: (a) the old health-coach bot holds 25 helper results stuck in "observed" (the known never-delivered bug), which the start check counts as waiting work; (b) the old chat keeps writing, so the import copy made earlier no longer matches and the check refuses. Decision: Start takes a fresh, verified copy of the old history at that moment, imports the stuck helper results as visible items in the new chat (Noam finally sees them), marks them "moved to the new chat" in the old store only after the copy is verified, and says each refusal reason on screen in plain words with the control never silent.
- D84 (31 Oct 17:00, Noam: "wont this balloon the project" / "why arent you doing the work from here?") No separate code copies per builder. The planner does the remaining work directly in the one working folder; no new builder agents unless Noam asks; only one agent writes to main. This ends the shared-folder collisions without extra copies.
- D84 (31 Oct 17:10, replaces the earlier draft) Noam: "you build it here with your agents, but can we move everything to a new instance here when your context is getting full?" The planner builds in this session with its own agents (no separate code copies); when context nears full, write the handoff into the plan and continue in a new instance of the same kind. Needs the stuck Claude launch lock fixed first (D11, R22), otherwise a new Claude instance is refused.

## D85 — Exception freeze (31 Oct 18:10, Noam: "again it feels like we are doing symptoms")
Seven exceptions (E-1..E-7) in two hours were all patches to the old app. From now on no new exceptions unless Noam says an emergency in his own words. Everything else goes through Slice 1 (S1.7) and Slice 2, where the base fixes live: approvals as cards with one tap from a policy list (D22, D24, D52), a true usage source (D11, D66), bots woken only by rules (D5, D8). E-7 (a refusal banner) is NOT built: it would be one more patch; the same need is covered by D52.

## D86 — Both models always available; a warning before one runs out (Noam 31 Oct 18:25: "I need both models accessible always! unless they are near being finished and then I need to know that")
Claude and Codex are both usable by every bot and agent at any time. Neither is switched off by a rule, a stale reading or a missing approval. The only thing that limits a provider is real usage near its limit: at 80% Noam is told once (which bot uses most), at 85% (fresh reading) that provider is held and he is told at once with a one-tap card to continue or to move work to the other provider. Supersedes the standing rule that every Claude start needs his tap (the 24-hour Allow button is a bridge until Slice 2 turns launch permission into this policy list, D24). Needs a usage source that is always fresh (D11, D66): from each run's own output, not the terminal status line.

## D87 — Work from the Claude chat window only, until TermFleet is stable (Noam 31 Oct 18:40: "I want things to work from here exclusively for now! termfleet is not stable!")
No helper terminals and no new instances inside TermFleet for planning or building. Work happens in a Claude chat window in this app (a new window when one fills, started from START-HERE.md), using the session's own sub-agents when parallel work is needed. TermFleet is still the thing being fixed and shipped to, but it is not the place agents live. Reverses the "Rebuild planner (Sonnet)" terminal (closed 18:40). Applies until Noam says TermFleet is stable.

## D88 — A delivered task shows in plain words and "working" needs proof (Noam 31 Oct 18:55, screenshot of a Rough-Cut helper card)
The card showed only "Goal: … Full instructions: Read /home/…/child-tasks/….md and carry out the instructions in it" and then "Working on it" for 2 minutes with nothing visible. Covered already: D62 (direct runs instead of typed pointers), D43/R16 (animation needs fresh evidence), D72 (nothing internal in his view), D22 (startup prompts from a list). Added: (1) the task a helper receives is shown in plain words, never as a file path; (2) a helper that has not sent its first event within 2 minutes shows "not started yet" with the reason (for example a trust prompt, no hook, process missing) and a Stop, never "Working on it".
- Slice 2 priority note (31 Oct 19:00): live progress on every helper card is the first visible Slice 2 item (Noam: "2 minutes and nothing is happening" while the helper was actually working).

## D89 — Do not wait for Noam's clicks; continue with the plan (Noam 31 Oct: "i dont want you to wait for me to click on things" / "continue with the plan"; asked "are you attached to openspec planning system?")
The plan is a tool, not a boss: it serves getting working things to him. S1.7 (Start button + a day of use) no longer blocks building. Slice 2 opens now on his word. The trial stays available at /app/trial/ for when he wants it; the scorecard compare for it runs whenever he presses Start. D80's "next slice only after real use" is relaxed by this instruction for Slice 2 only; Slice 3+ still open one at a time. The first Slice 2 item is live progress on helper cards (D88).

## D90 — No trial: everything goes live in production as it is ready (Noam 31 Oct: "What trial?! I want everything live in production as its ready. And i want ways to test them with small tasks and i dont want to stop until the plan is finished.")
Supersedes D82 and the S1.7 "day of trial use" step. Each piece ships to production the moment it passes (tf-release ship), with a one-command undo, and is then checked with small real tasks and the scorecard on real chats. The /app/trial/ page is not a step Noam must take; the health-coach switch to the new base is done as a normal production switch, not a trial he operates. No part of the plan waits for his click.
## D91 — The plan guard must drive, not only block (Noam 31 Oct: "Why is the openspec guard doesnt work?")
Why it failed: (1) it only blocked edits and let me stop, so "S1.7 waits for Noam" became a reason to idle; (2) any open task name satisfied it, so I could name a task that did not fit the edit; (3) it did not know the plan had more work. Fix: a Stop hook refuses to let the planner finish while any plan task is open, and tells it the next task in order; the only ways to stop are a real question to Noam (a pause note) or an empty plan. Task fit stays a judgment, so each edit's task is named in the commit message.

## D92 — Evaluate Microsoft TokenEconomizer for the token work (Noam 31 Oct, asked "Should we add this to the plan?")
Yes, as a measured evaluation inside Slice 2 (D67–D71), not a blind install. What it is (Apache-2.0, read from its README): a plugin for Claude Code/Codex/Copilot CLI that learns repeated facts per repository (stated at session start after 3 sessions confirm), stops loading tools that go unused (5–10 prompts), and steps in when a turn is stuck in a failure loop. Reported: 18.4–30.9% lower cost on 277 SWE-Bench tasks, at a cost of about one point of Pass@1 on Opus 4.8. Fit: helps terminal agents and helpers working in a repo; it does NOT shrink the bot turns that cost the Desk ~350k tokens (that is D68, built from the record). Cautions: its loop-guard and fact-review use a judge model (its own cost, and D69 forbids cheap models); each agent must trust new hooks; a 1-point success drop is a real cost. Rule: try it on one terminal-helper folder, compare tokens and failures on the scorecard against an equal window, keep it only if the saving is real with no extra failures. Ideas worth copying either way: tool pruning by non-use, facts that need repeated evidence.
- D90 addendum (31 Oct, "On actual content!!! The gate should force you to not be able to suggest any test or trial"): a Stop hook (scripts/termfleet-no-trial-gate.mjs) reads the planner's final message and refuses it if it offers a trial, a "day of use", or asks Noam to try, test, press or click something. Judged on the words of the message, not on a flag.
- D90 addendum 2 (31 Oct, "Only if i explicitly ask a trial"): a trial, test period or "try it" step exists only when Noam asks for one in his own words; the no-trial gate stays on otherwise.

## D93 — One model picker in every chat, like the Claude app's (Noam 31 Oct, with two phone screenshots: "I want this type of model selector that has all the relevant available models from all providers (not all, just the relevant ones)")
Each bot chat composer gets a pill showing the current model and effort (for example "Sonnet 5.5 · Medium"). Tapping it opens a bottom sheet "Select model" with one row per relevant model — a name and one plain line — across providers (Claude and GPT), the current one ticked, and an Effort row under it. "Relevant" follows D69: only models at or above the floor (Claude Sonnet and up, GPT at the model Noam named), no older or cheaper ones, and no list of everything a provider offers. Choosing one changes the bot's model for the next turn and keeps the conversation (D86: switching providers carries the context). Replaces the model/provider fields buried in bot settings.

## D94 — The Claude app's chat design is the reference for our chats, fitted to our main design (Noam 31 Oct: "In general i like this design" / "Just fit it to our main design" / "Add that to the plan")
The Claude app's phone chat (composer with a "+" button, a model pill, mic and square Stop; "Select model" bottom sheet with a one-line description per model and an Effort row; folded "Ran N commands" lines; "Queue a message…" while busy; a clear working line with time) is the reference for how our bot chats look and behave. We copy the structure and manner, never its colors or fonts: everything uses our own tokens (surface, line, accent) and Rubik, per the approved chat design A (D18/D55). Applies to the new chat screen and to the bot chat in the main app.
- D94 addendum (31 Oct, screenshot of Freelance-desk_dev showing "GPT · Default"; "Should always show the live model - in the design stage in the plan"): the model pill always shows the model that is actually running now (its real name from the run's own report, for example "GPT-6.1 Sol" or "Sonnet 5.5"), never "Default" and never the saved setting alone; when the bot has moved to its backup provider the pill shows the backup's live model. Part of S2.11.

## D95 — "Claude works end to end" is one named goal, not scattered patches (Noam 31 Oct: "So we need to fundamentally fix the claude issue e2e. Where in the plan is it?")
Where it was: spread over D11/D66 (true usage, S2.2), D22/D24/D52/D86 (launch permission and both models always available, S2.3), D68 (small context, S2.5) and the switch carry-over in the Slice 2 line of PLAN-SUMMARY; the last link (the receipt handshake, S2.3b) was only added tonight. That is why it kept breaking in new places. Now one goal, S2.12, with one definition of done: every bot runs on the provider chosen for it and returns to it by itself; no step needs Noam's tap; proof is the scorecard on his real chats showing zero provider-switch errors, zero "needs you" cards from switching and zero silent bots for a full day.
The chain and its state (31 Oct): (1) launch needed an Allow tap — fixed, always available (D86); (2) usage meter stale/false — meter now fills from each run, unproven; (3) invented reset time — fixed; (4) switch back blocked by unknown record type additional_tools — fixed; (5) context too big to carry — now cut with a note, fixed; (6) the receipt handshake (the new provider must repeat counts and ids exactly) fails on Claude — OPEN, the root of the coach bot's trouble; (7) every bot has been parked on Codex since 28 Oct — returns only once (6) is fixed; (8) per-turn context cost — 20% fresh start shipped, unproven.
Direction for (6), to settle by evidence not guess: log the model's raw answer, then replace the exact-copy handshake with a check that cannot fail on formatting (the core compares what it can compute itself) — decision only after the logged answer is read.

## D96 — One owner per fact, shown by a map; Domain 1 (Claude/provider) becomes one table first (Noam 31 Oct: "The several places is a total fail ... this is happening across more domains")
source-of-truth-map.md lists, from the code, every fact that lives in several places (provider, requests, helpers, bot settings) and the plan slice that removes it. Provider state is moved into the record first, as one table with one writer, because it caused tonight's outages; S2.12 is redefined as that move (and deleting the seven files and tonight's patches), not as more fixes in the old files. Before each later slice starts, its domain's map row must be complete.

## D97 — Private end-to-end check, then straight to production (Noam 31 Oct: "anything touching Claude or a bot move gets a private end-to-end check first ... and then immediately merged into production so that I can test it?")
Yes, in that order and nothing in between. (1) Any change that touches Claude/provider switching or moves a bot between chat bases first passes a private end-to-end check: a private bridge and headless phone on a copy of his real data, with fake providers, covering the whole path (list, open, send, answer, switch, return, undo). (2) The moment it passes it is shipped to production with a one-step undo; nothing waits for him. (3) He tests it on the real thing; the scorecard on his real chats decides "done". Never the other way round (no live bot is used to find out). A ship that touches those files without a recorded passing private check is refused by the release script (S2.13).
- D92 addendum (1 Nov 00:20, Noam answered the question card): "Yes, one folder" — TokenEconomizer may be installed in ONE helper folder for a one-day equal-window comparison. Local scope only; removed if tokens do not drop with no extra failures. Its trust prompt at the first session start in that folder is Noam's own tap.

## D98 — "Stuck helper results" are a deliberate fail-closed gate, solved by real agent events, not by wiring a guess (found 1 Nov 01:00 by reading the code)
The scorecard's "results never reached him" counts helper completions left in state "observed". Cause, read from the code: `Bots.completionObservation` defaults to "unknown" (`() => null`) and production never supplies one (only test fixtures do; the fixture says so: "Production has no adapter for complete denial/pending-tool coverage and defaults unknown"), so `completionEventPermitted` is always false and those completions are never auto-delivered as continuation turns. The bot is still woken by the plain helper-finished event (D5 row 7), which is why chats show "The Codex terminal agent … ended turn" lines; what stays undelivered is the automatic follow-up built from the completion record. Decision: do NOT wire a production observation that guesses denials or pending tools. The honest fix is Slice 3 (agents report real events: received, working, waiting, stop; D2, D25) which gives real coverage; until then the scorecard keeps counting these as "stuck" so the cost stays visible.

## D99 — Mixed Hebrew/English text must read correctly on the new chat screen (Noam 1 Nov 02:xx, screenshot of the coach's OLD chat: a Hebrew reply with English words and code chips scrambled the order)
- Each message and each line sets its own direction from its first strong letter (dir="auto"); inline English words, ids and code chips are isolated so they never reorder the Hebrew around them. Checked by a private render of a mixed Hebrew/English message on the phone-size screen (task S2.11 includes it; the Claude-app chat is the reference).
- The same screenshot shows empty "Helper result received ▶ Details" boxes: covered by D72 (nothing internal in his view) and D22 (the kind is set when written); both exist only on the new screen, so they go away when the coach moves (S2.6). No patch to the old screen.

## D100 — "It said it was working on it and never finished or updated" is covered now, not in Slice 3 (Noam 1 Nov: "that is what I want being covered")
Found in the coach's real chat (31 Oct): it handed the kettlebell fix to an agent, said "in progress, I will check the evidence when it returns", the agent finished (two "Helper result received" notes), and nothing more ever reached Noam. Cause: the follow-up turn after a helper result is held by the D98 gate (no real "complete" evidence in production), so the bot is never woken. D98 deferred this to Slice 3; that left exactly this failure open.
Rule: every "I am working on it / I handed it to an agent" promise is closed toward Noam by the system itself, without AI and without approval:
1. When a helper agent finishes, Noam gets a plain update in his own language at once: the task, the quoted result preview (marked "not yet checked") and "I have not checked the result yet; I will tell you what I find." (shipped: `plainHelperUpdate`).
2. The held follow-up stays a visible open item with the stall nudge (15 quiet minutes) until the bot answers; Slice 3 real events replace the gate (D98), the update in 1 stays.
3. Still to build (S2.14): a status line for an agent that is still running after 30 minutes ("still working, last activity <time>"), and one when its terminal ended without any report.

## D101 — A gate stops patches (Noam 1 Nov: "no patches ever", "you should have been stopped by a gate for suggesting a patch")
Why no gate caught it: the existing gates only check the plan task (D80), trial talk (D90) and open tasks (D91); nothing looked at WHETHER A CHANGE FIXES THE CAUSE. So a relay beside a broken gate (D100 step 1) and a fallback list passed.
Rule, enforced by scripts/termfleet-no-patch-gate.mjs (installed in Claude Code settings; backup settings.json.before-no-patch-20261101):
1. Before any code change in the repo the agent records the root cause for the active task: `node scripts/termfleet-plan.mjs cause "<the rule that produced the failure>" "<the rule this change replaces>"`; each at least a full sentence; words like patch/stopgap/workaround/safety net/for now are refused in it. Valid 2 hours, per task.
2. A final message that calls the work a patch, stopgap, workaround, band-aid, safety net, quick fix, hack, "for now" or "until Slice N" is refused (negations like "not a patch" pass). A stopgap is never reported as the fix.
Off only with TERMFLEET_NO_PATCH=off when Noam says so. Tests: tests/no-patch-gate.test.mjs.

## D102 — Completion evidence is recorded, not guessed: the real fix for "it said it was working and never followed up" (Noam 1 Nov; replaces the D98 hold)
Root cause (read from the code 1 Nov): the follow-up after a finished helper runs only when production supplies `completionObservation` (bots.mjs completionEventPermitted), and the three evidence kinds it needs (questions, denials, deliveries) are not stored anywhere durable: denied tools and approvals live only in the latest turn's run output (last-run.log, overwritten each turn). So the gate can never be satisfied honestly, and every finished helper is left "observed".
Fix (revised after reading the code, 1 Nov 03:00): the evidence DOES already exist in durable stores, so no second ledger is built (that would break D96 one source of truth): refused tools are recorded in the durable action evidence (`tool_permission_declined`), actions needing Noam's approval in the action log, waiting deliveries in the action evidence (queued without received), questions in the strict chat, the helper's own state in its enrollment. What was missing is only the adapter that reads them: `termcontrol/bridge/completion-observation.mjs`, set as `bots.completionObservation` in the bridge. It answers "clear" only when the store proves full coverage (a full evidence page that may miss older rows, or no store, stays "unknown", never guessed clear), and the follow-up then runs by the existing path. `lastResult.blocked` is about closing the terminal, not about reading the result, so it is not a blocker.
Definition of done: a private end-to-end run (fake provider, fake helper rollout) where a helper finishes, the bot wakes by itself and answers Noam; scorecard "results never reached him" = 0 over a full day of real chats. Task S2.15.

### D101 addendum — proof, not words (Noam 1 Nov: "make it as reliable as possible"; researched: reproduce-first / phase-gated debugging, independent second opinion)
Words and a written sentence cannot prove a fix. A code change now ships only with a regression test that FAILS on the live version and PASSES on the new one: `node scripts/termfleet-plan.mjs cause "<rule>" "<change>" --test <test file>`, then `node scripts/verify-fix.mjs` (runs the new test against the live commit in a temporary worktree, then against HEAD, and records a marker); `tf-release ship` refuses code changes without that marker (exit 5; off only with TERMFLEET_FIX_PROOF=off). Also fixed: the gate's own false alarm on the words "no-patch". NOT built, needs Noam's decision because it spends his accounts: an independent second-model reviewer that reads the diff and the cause and says whether the cause is the root cause.

### D101 addendum 2 — independent second-model review, approved 1 Nov ("both approved", "easily reversible", "and not block anything")
After every ship, `scripts/review-fix.mjs` runs DETACHED (it never delays the ship): GPT through codex reads the recorded cause, the named regression test and the code diff, and writes `VERDICT: root | beside | unclear` plus one sentence to `~/.local/share/termfleet/fix-reviews/<sha>.json`. It is advisory: hard 3-minute limit, always exit 0, a missing/slow/failed reviewer is recorded as "not-reviewed", and `small-checks` shows the latest verdict. Reverse it in one step: set TERMFLEET_FIX_REVIEW=off, or create `~/.config/termfleet/fix-review.off` (delete the file to turn it back on). Tests: tests/review-fix.test.mjs. It uses Noam's GPT account once per code ship (approved).

## D103 — A bot moves to the new screen only after Noam approved how it looks; the old shapes stay (Noam 1 Nov 08:10, seeing the coach on the new trial screen: "you changed the view without me approving it... a downgrade", then "no. I want automatic move - I just want to see mockups before", "I liked the shapes we had before")
- The coach was moved back to its old chat at 08:07 local (switch off; backup of the machine config: termcontrol.env.before-revert-20261101).
- The automatic move stays (Noam wants it), but it now waits for an approval record `~/.config/termcontrol/new-base-approved.json` ({approvedAt, screen, bots: [ids] or "*"}) that is written only after Noam approves the mockup. No record, no move; the loop writes "waiting for approval" to the log. Code: moveApproved in termcontrol/bridge/trial-bots.mjs; test termcontrol/test/move-needs-approval.test.mjs.
- The mockup shows the bot's chat in the OLD shapes (the look he liked: rounded cards and bubbles of the old chat / Grok Bot look, D3/D94), with the new base's behaviour underneath; no "Trial on" banner, no "private trial chat" wording, no Requests side panel unless he asks for it. Side-by-side old vs new, phone and desktop width, with working links, before any approval question.
- D103 addendum (08:20, screenshot of the trial screen: the left list showed only "health-coach", "removes the rest of the chats for no reason"): the new screen must NOT replace the app shell. It is a different page with only one chat in its list, which hides all his other chats and the old shapes. Design rule: a moved bot keeps the OLD screen (same shell, same chat list with every bot and terminal, same shapes); only the data under it changes: the old bot view reads the new record. So there is nothing to "switch to": the redirect to /app/trial/ is removed and the old view API (`/api/bot`) is served from the record for a moved bot. The deliberate additions he asked for (Stop button, live model pill, no empty helper boxes, no Hebrew/English scrambling) are shown in the mockup as the only differences. Mockup = real screenshots of the old screen for a bot, with those additions drawn on, desktop and phone width, for his approval before the approval record is written.
- D103 addendum 2 (08:40, "it is also a mockup inside of a chat - no actual chat in there"): ROOT CAUSE read from the live record: the importer stored all 3585 old rows as kind `legacy-unknown` (the exact old row kept in payload.legacy.original, with its old role: 914 activity, 399 bot answers, 223 owner messages, 212 events, 175 hand-offs...), and the trial screen decides "owner" by sender, so it showed his messages and none of the bot's answers, with the activity noise around them. Rule: a record row of kind legacy-unknown is rendered as the exact old chat row it came from (payload.legacy.original), so the old screen shows the real conversation; new rows (owner-message, bot answer, hand-off, progress) are mapped to the same old row shapes. This is the data half of S2.16 (the screen half is: keep the old shell).

## D104 — Design gate (Noam 1 Nov: "you must force yourself with a gate to use impeccable design on any design"; scope chosen by him: files AND pictures)
Any change to a design file (styles, HTML, SVG, the app screens, the trial-chat screen, docs/design) or any generated design picture (the codex-image command, image-generation tools) is refused unless the Impeccable skill was loaded in the same session (a PostToolUse hook on the Skill tool records it; 4-hour limit). A command only counts as a picture when it RUNS the image tool, not when the text mentions it. Code: scripts/termfleet-design-gate.mjs + scripts/lib/design-gate.mjs, installed in ~/.claude/settings.json (backup settings.json.before-design-gate-20261101). Tests: tests/design-gate.test.mjs. Off only with TERMFLEET_DESIGN_GATE=off when Noam says so. The refusal also reminds: talk with Noam about the design direction before building it. Exception E-8.

## D105 — Chosen design direction (Noam 1 Nov): "Thread first", chat only, bots list untouched, right panel = requests and agents
Noam picked mockup 1 (docs/design/chat-mockups-v2/1-thread.html, served at http://127.0.0.1:8793/1-thread.html while the preview server runs): only the chat in the middle is redesigned; his current bots sidebar on the left stays exactly as it is (the mockup shows a crop of his real screen). The right sidebar ("Picture of state") becomes live: this bot's REQUESTS grouped by topic with state (needs your yes / agent working / checked), and AGENTS working for it with live status, last activity, Open terminal and Stop. The chat thread shows each agent's work as one row that changes in place (Working then Finished with the agent's quoted result, "not yet checked") and one amber strip for what waits for him. Next: Noam's comments on this mockup, then build it for real in the OLD screen (moved bot keeps the old shell; D103 data half: legacy rows render as the old rows), behind his written approval of the final mockup. The Impeccable design gate (D104) applies to all of it.

## D105 update (1 Nov, after three versions): Noam chose 1c, "Work timeline" ("lets go with this for now")
docs/design/chat-mockups-v2/1c-timeline.standalone.html. In the thread each agent task is ONE card: title, who and how long, its steps with times, and a verdict line ("Checked by the bot" or "Not checked yet"); an inline amber "Waiting for you" card at the end; the right panel is three lanes (NEEDS YOU / IN PROGRESS / DONE TODAY). Bots list untouched. Honest limit: only the steps the record really has are shown (started, last activity, finished with the agent's quoted result); no step is invented. 1 (thread first) and 1b (quiet) stay as alternatives. Build order: right panel lanes, then the helper-result card in the thread (replaces the empty "Helper result received" box), then the inline waiting card.

## D106 — Always a mockup first (Noam 1 Nov: "always need to see mockups...")
I changed what Noam sees (request buttons, the model pill) without showing a mockup first. Rule, enforced by the design gate (D104): an edit to the app's screens (termcontrol/app/*.mjs|html, the trial-chat screen) is refused unless an approval marker exists, valid 24 hours, naming a mockup file that exists and Noam's own VERIFIED words approving it: `node scripts/termfleet-plan.mjs design-approved <mockup file> --owner-words <id>` (checks `termfleet-team verify <id>`). Mockups are self-contained files (scripts/build-mockup.mjs). Tests: tests/design-approval-gate.test.mjs.

## D107 — Freeze boundary includes general terminal and map reliability (Noam, 28 Nov 2026; resolves open item 1 in `docs/handoffs/plan-vs-today-2026-11-27.md`)
General reliability fixes for terminals and the operations map are permitted during the freeze, not only fixes that directly block `health-coach` helpers.

## D108 — Broader chat-screen design runs in parallel with the foundation (Noam, 28 Nov 2026; resolves open item 2 in `docs/handoffs/plan-vs-today-2026-11-27.md`)
Broader chat-screen design work (beyond minimal readability) may advance in parallel with the Slice 1 foundation, subject to D106/D110 (every visible screen change still requires Noam's approval of a specific design he was shown; his button press on a card naming that design is that approval).

## D109 — Folder trust prompt auto-answer stands (Noam, 28 Nov 2026; reconfirms D22, resolves open item 3 in `docs/handoffs/plan-vs-today-2026-11-27.md`)
D22 stands unchanged: known folders from Noam's approved list are answered automatically; everything not on the list is sent to Noam as a question card.

## D110 — A button press on a card that names the design is approval (Noam, 28 Nov 2026; amends D106, resolves open item 4 in `docs/handoffs/plan-vs-today-2026-11-27.md`)
Changing a screen still requires Noam's approval of a specific design he was shown (D106). His button press on a question card that names that design is that approval; he is never asked to type an approval sentence. His words: "תפסיק לבקש אישורים מילוליים כל הזמן!" (R-35696), and his button answer "כן, לחיצה מספיקה" (R-36453). The press is recorded with its own request id by the card-answer hook and accepted by the design gate (E-21). Corrected the same day: this entry was first recorded as "a button press alone is not sufficient", which was the old default and not his answer.

## D111 — Bot helper that dies without a result is recorded, reported, then auto-closed (Noam, 28 Nov 2026; resolves open item 5 in `docs/handoffs/plan-vs-today-2026-11-27.md`)
When a helper opened by a bot dies or stops without returning a result, the system records that it stopped without a result, notifies the owning bot, and then automatically closes the dead helper.

## D112 — Desktop app updates may ship automatically when all safety checks pass (Noam, 28 Nov 2026; resolves open item 6 in `docs/handoffs/plan-vs-today-2026-11-27.md`)
During the freeze, desktop app updates are allowed to install/promote automatically once all required safety checks pass, without requiring a separate per-update confirmation from Noam.

---

## Consolidated Post-1-Nov Decisions (folded 28 Nov 2026 from `decisions-after-1-nov-DRAFT-2026-11-27.md`)

## D113 — Service-side agent revival after terminal service restart (Noam, 6 Nov 2026; R-24759, S2.42)
Agents that were running when the terminal service stopped come back automatically via service-side revival.

## D114 — Map-only focus mode (Noam, 6 Nov 2026; R-24846, S2.44)
The operations map is the only home view; opening a terminal enters full-window focus mode and returns to the map.

## D115 — Terminal ownership tracing and foldable agent folders (Noam, 9 Nov 2026; R-25606, R-25946, S2.75–S2.76, E-17)
Every terminal on the map traces to an explicit owner (closing Noam's own terminals requires his button); agents view supports foldable folders.

## D116 — Unified startup watch for agent-started terminals (Noam, 12 Nov 2026; R-27298, S2.106)
One startup watch monitors every agent-started terminal so terminals do not get silently stuck on startup prompts.

## D117 — Quiet chat look with missing work pieces (Noam, 17 Nov 2026; amends D105, S1.0)
Keep the quiet chat aesthetic and add the missing pieces (task card with steps, done-today list, full width) rather than replacing it with a separate timeline layout.

## D118 — Core-product priority and helper start rule (Noam, 24 & 26 Nov 2026; R-32404)
Bots and the phone chat are the core product; terminals are the support layer underneath. Helper start rule: after Noam's message, a helper may start only for his open requests in that chat; after a routine, only for that routine's own job; otherwise nothing starts (no blind resume of old requests). Freeze scope is governed by D107, D108, and D112.

## D119 — Single global UI language switch (Noam, 28 Nov 2026; R-35637, E-23; replaces per-chat label language S2.96)
One switch in general settings sets the language of all UI labels (including inside chats), Hebrew by default unless English is selected.

## D120 — Stored commitments for bot-stated next steps (Noam, 28 Nov 2026; R-36089–R-36091, E-25; completes D100)
Every `[next: ..]` stated by a bot is a stored commitment with an owner, closed only by a stored outcome (done with evidence, asked as one real card, or withdrawn with a reason). It wakes its bot at most twice before the bridge withdraws it; routine records report real outcomes and pass learnings to the next run.

*(Note: the 28 Nov draft proposal to relax D106 to button-only design approval was explicitly rejected by Noam in D110.)*
