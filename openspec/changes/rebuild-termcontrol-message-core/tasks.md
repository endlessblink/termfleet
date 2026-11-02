# Tasks

Build order is enforced (D80, D81): ONLY Slice 1 may be started. A later slice opens when the previous one passes on Noam's real use (scorecard + his own try), never on tests alone. Each slice has one owning agent at a time (D14). Checks run with real AI blocked.

## Slice 1 — one real chat end to end on the new base (start here)

- [x] S1.0 Design cleanup of the chat screen (design-cleanup.md): three mockups inside the real interface with links (D73); Noam picks one; his pick is locked (D18/D55) before S1.5 starts; verified by Noam's choice recorded in decisions.md
- [x] S1.1 (built, 26/27 behaviour tests pass, import deferred to S1.6; real-use proof at S1.7) SQLite record with the conversation-record schema (unique ids, kinds, states, transactions); verified by a test per scenario in specs/conversation-record that applies to one chat
- [x] S1.2 (built and tested with restarts, duplicates, late events; real-use proof at S1.7) Small local core service as the only writer, plus the outside inbox for reports (R1, R24); verified by a restart test: a report sent during an outage lands exactly once
- [x] S1.3 (built, fake-provider tests pass; live switch not done) One bot's chat on the record: Noam's message → bot turn → one helper as a direct run (D62) with structured ids → result with proof back in the chat; verified on a private bridge with fake providers, then on one real bot chat checked by Noam
- [x] S1.4 (built, fake-provider tests pass; real-use proof at S1.7) Stop in that chat (D38, R14, R37): halts the bot and its helper at once, holds queued items; verified on a real running helper
- [x] S1.5 (screen built to design A, 55/55 tests with real AI blocked; not yet mounted in the live app) That chat's screen at the trial link, built to the mockup Noam picked in S1.0 (D3, D4, D40–D43, D72): ticks from events, folded internal items, no jumping, no flashing, Grok Bot look; verified on Noam's phone and desktop with his real messages
- [x] S1.6 (private import proven; live switch remains S1.7) Import that one chat's history, checked item by item (R28); 3,517 originals and 3 attachment blobs, 160 open requests, exact old views and restart replay verified; see termcontrol/core/import/EVIDENCE.md
- [ ] S1.7 (MOVED 1 Nov 01:56 local, live; real-chat proof owed) (switched 21:10 then rolled back 21:11: the coach vanished from his list; redo only after a private render check of list and screen; D90: no trial; production switch of health-coach with small-task checks, no waiting on Noam) Real-use check: Noam uses the trial chat for a day; scorecard for that chat vs the old one; Noam approves or lists what is wrong

## Slice 2 — all bots on the new base, small turns, true usage (opened 31 Oct by D89)

- [x] S2.1 (old screen shipped 31 Oct 17:50; the new screen already has it by design: "Working" only for a report under 30 s old, else "Not sure · last report Ns ago"; proof on a real helper card pending) Live progress on every helper card (D88, D43, R16): the task shows in plain words (no file path); "Working" only with a fresh event; no first event in 2 minutes shows "not started yet" + reason + Stop; verified on a real helper card
- [x] S2.2 (proven live: fresh reading from a bot run, 31 Oct 22:00) True Claude usage from each run's own output, not the terminal status line (D11, D66); verified by a fresh reading with no terminal session open
- [x] S2.3 (80%/85% notes, always-available launch, Allow until stopped: shipped; reset time shown on a held window: shipped 22:35; the 85% card and the named biggest user shipped 22:45-22:55) Launch permission from a policy list: both providers always available, 80% notice, 85% hold with one tap (D86, D24); replaces the 24-hour Allow button
- [ ] S2.12 CLAUDE END TO END = PROVIDER STATE IN ONE PLACE (D95, D96): one table in the record, one writer, one view for the meter, launch decision, alerts and bot switching; delete provider-health.json, claude-latch/owner-grant, usage/claude.json writers and tonight's patches as sources (map in source-of-truth-map.md); verified by the scorecard on his real chats: zero provider-switch errors, zero switching cards, zero silent bots for a full day
- [x] S2.13 (shipped 21:45, used on every ship since) Release gate (D97): tf-release ship refuses a change to provider-switching, launch policy or bot-move files unless a private end-to-end check passed on that exact commit (marker written by the check); verified by trying a ship without it
- [x] S2.3c (shipped 31 Oct 22:55; proof when a real window reaches 80%) Usage and limits shown in plain words (D86, D70, Noam R-21143/R-21144): a held window shows its real reset time ("resets at HH:MM", from Claude's own report); a card appears by itself at 85% with the one tap to continue or move work to the other model; the biggest-consuming bot is named in the 80% note; verified on a private phone check with a held window, then on his usage line
- [ ] S2.3b Find why Claude's confirmation of the carried-over context never matches (log its raw answer), fix it, then let bots return to Claude by themselves; verified on health-coach_dev
- [x] S2.4 (rule list shipped; PROVEN 31 Oct: 59 reminder wakes in chats before 17:30, 0 after, over five hours; recheck after a full day) Bots woken only by rules; zero reminder turns (D5, D8); verified on the scorecard
- [ ] S2.5 Small turns built from the record (D68) and per-bot weekly share with one 80% alert (D70); verified by tokens per day on the scorecard
- [x] S2.7 (shipped; it has refused my stops all session) Plan driver (D91): a Stop hook keeps the planner working while any task is open; verified by a test and by it refusing a stop now
- [x] S2.8 (shipped; proof on real use pending) Small-task checks (D90): one command sends a tiny known task to a bot/helper and reports pass/fail and time, plus the scorecard; verified on a real bot
- [ ] S2.9 TokenEconomizer evaluation (D92; Noam approved ONE folder on 1 Nov 00:20; install is local-scope, and its hooks need his "trust" tap at the first session start in that folder, which only he can give; baseline for the comparison is the 31 Oct scorecard, 505k tokens per turn): one helper folder, equal-window scorecard comparison of tokens and failures; keep only if the saving is real
- [x] S2.10 (Effort row shipped 23:55, live model shipped 23:35; the same pill on the NEW chat screen is NOT YET; pill and Select model sheet shipped 21:20 in the main app's bot chat; Effort row and the same pill on the new chat screen NOT YET) Model picker pill + "Select model" sheet with Effort in every bot chat (D93); verified by a private render check on a copy of his bot list, then on his phone chat
- [ ] S2.11 (LATER, after the coach bot works: Noam R-21127; includes D99 mixed Hebrew/English direction check) Fit the bot chat (pill always shows the LIVE model, never "Default") to the Claude app's chat reference (D94): composer with +, model pill, mic, Stop; "Queue a message…" while busy; folded command lines; working line with time; verified side by side on his phone with screenshots
- [ ] S2.6a Private end-to-end check of the coach move on a COPY of his real data (script scripts/private-move-check.mjs, not yet written; list/open render part done in termcontrol/test/new-base-bot-in-list.test.mjs; switch/runtime/gateway/browser parts pass in termcontrol/trial-control/test and trial-chat/test, 59/0): copy ~/.config/termcontrol/bots/92e6640f5c55 and the trial record dir (39 MB, TC_TRIAL_DIR) into a temp config; private bridge with a fake provider that speaks the runner protocol tc-run/1 (reads {identity,...} on stdin, answers assistant text = JSON events received/progress/result with the same identity; see termcontrol/runner/provider.mjs); headless phone: sign in, POST /api/trial-chat/switch on, the coach row is in the list and opens /app/trial/, send a message, get the fake answer, Stop works, switch off returns the old chat; then ship the check marker and move the live coach. Private render check: headless page with a copy of his real bot list shows the moved bot in the list and opens the new screen, before any live switch (Noam R-21117/R-21118)
- [ ] S2.6b Make the move work for ANY bot, not only the coach (today the move code, its record folder and the list row are tied to the one fixed bot id 92e6640f5c55): one record folder per bot, the id passed in, the list row flag per bot; each bot's move passes the private move check (S2.6a) on a copy of ITS data first; order: Rough-Cut_dev, paper-bot_dev, fine-tuned, then Freelance-desk_dev and Agent-Manager last (biggest)
- [ ] S2.14 (build only if the scorecard still shows a gap after S2.15) (D100, Noam R-21167/R-21168) Every "working on it" promise closes toward Noam: finished-agent update shipped 1 Nov; still-running status after 30 minutes and ended-without-report notice NOT YET; verified on the scorecard by results-never-reached-him = 0 over a full day
- [x] S2.15 (shipped 1 Nov 03:30, live: the coach followed up a finished agent within a minute; full-day scorecard proof still owed) (D102, Noam R-21166..R-21173) Recorded completion evidence: per-turn ledger of denials/approvals, production completionObservation, finished helper wakes the bot; verified by a private end-to-end run and scorecard results-never-reached-him = 0 for a day
- [ ] S2.16 (D103 + addendum: the moved bot keeps the OLD screen and the full chat list; the old bot view API reads the record; no redirect to the trial page) (D103, Noam R-21232..R-21236) Mockups of the bot chat on the new base in the OLD shapes, side by side with the old chat, phone and desktop, no trial wording; Noam approves them, then the approval record lets the automatic move run; verified by his written approval and a private render check at both widths
- [ ] S2.17 (D105, Noam R-21266) Build the chosen chat design in the OLD screen, behind a switch that is OFF until he has seen the built result: (a) work rows in the thread that change in place (Working then Finished with the agent's quoted result), (b) one amber "Waiting for you" strip, (c) right panel = requests by topic + agents with live status, Open terminal and Stop; his bots list untouched; Impeccable gate applies; verified by real screenshots of the built screen on his coach data at desktop and phone width, shown to him before the switch is turned on
- [ ] S2.6 Remaining bots move to the new base one at a time, each checked on real chats

- [ ] S2.18 (FOLLOW-UPS 2 Nov for reliability: run the health watcher as a SEPARATE process outside the bridge so a bridge failure cannot silence it, with a heartbeat that alerts if the watcher itself stops; and a daily drill that breaks a private copy on purpose and confirms the alarm fires) (BUILT AND LIVE 2 Nov: scripts/../termcontrol/bridge/invariants.mjs; promised-time alert proven on his real chat; paused alert proven by tests only) (Noam R-22047/R-22055, structural plan docs/structural-review-2026-11-02.md, STEP 0a) Alerts: a check every minute that sends a red notice when automatic actions are paused over 2 minutes (named cause), an agent finished with no row within 3 minutes, an open order sits idle, a reply promises a time. Proof: pause automation on a private copy, the notice arrives within 2 minutes; each alert fires once.
- [ ] S2.19 (BUILT AND LIVE 2 Nov: scripts/ship-safe.mjs, termcontrol/bridge/rollout.mjs, restart no longer refuses messages) (STEP 0b) Rollout rule and ship command: any new behaviour is ON for ONE bot for 24 hours and compared on the real-reply-quality scorecard before the rest; the ship command stops on any failed check (no hand-made chain); the private move check independent of live data (done 2 Nov, keep tested). Proof: a deliberately failing check cannot ship. ALSO (Noam 2 Nov 10:20, "Server is shutting down. This request was not accepted"): a ship must never refuse his messages; the old bridge took 2 min 12 s to stop (10:18:31 to 10:20:43). Messages arriving during a restart are held and delivered, or the restart waits for a quiet moment and tells him first.
- [ ] S2.20 (BUILT AND LIVE 2 Nov: scripts/seen-proof.mjs; first real proof R-21995; daily scorecard post NOT yet) (STEP 0c) The seen-it gate: termfleet-asks done|ready is refused unless the real event is in the chat record (row plus the bot's answer after it), a passing screen check exists (needs a logged-in headless session for scripts/live-chat-proof.mjs), and the scorecard is clean; a screenshot alone never counts. Daily scorecard posted to Noam.
- [ ] S2.21 (BUILT AND LIVE 2 Nov: origin on every new row; old rows unlabelled and never create orders) (STEP 1) Every message row carries its origin (Noam, routine, agent, system); only Noam's own messages create an order or count as his words; old rows labelled once from the record. Proof: replay today's Freelance-desk_dev routines, none creates an order. (Interim: ownerLast marker shipped 2 Nov.)
- [ ] S2.22 (STEP 2; part a BUILT AND LIVE 2 Nov: every prompt recorded, termcontrol/bridge/prompt-record.mjs; part b the builder rewrite waits for about 50 recorded real turns, proof = identical prompts) One prompt builder with named ordered sections replacing about 46 ad-hoc appends. Proof: identical prompt to the old one on 50 recorded real turns before any change.
- [ ] S2.23 (STEP 3, RE-SCOPED 2 Nov by data: of 2,407 stored real replies none carries a leftover control tag, so the failure is a missing required block, not an unparsed one. Built: leak alert in invariants.mjs. Still to build: the system names when a block is required (open order and an agent finish) and flags its absence; then merge the tag takers into one parser.) One structured reply block (checks, met, done, blocker) parsed and validated in one place; old tags accepted one week with a counter. Proof: recorded real replies all parse or raise a visible error.
- [ ] S2.24 (STEP 4 CHANGED 2 Nov after Noam said the cross-check does not feel reliable enough: NO data migration for now. Do 4-lite instead: keep the one file per bot, clear stale fields, and add the cross-reference checker over it. The split comes back only if the checker shows the single file itself causes real failures. ORIGINAL TEXT: STEP 4; MUST include a cross-store consistency check run by the health watcher: every reference between stores (order to request, event to chat row, helper to pane) is verified every minute and a mismatch raises a red notice, so stores can never drift silently, Noam 2 Nov "if we separate them all can start diverging and we will never know") Split the bot's state (settings, conversation, order, helper events) into separate stores with one writer and atomic saves; Work Order as its own module (proposed, confirmed, working, blocked, done). Proof: two-writer stress test on a copy of real data loses nothing; backup and rollback.
- [ ] S2.25 (STEP 5) Durable event log for agent events (finished, blocked, denied); who is owed a report computed from the log; runs beside the old poll for a week. Proof: kill the bridge mid-finish, the row and wake still arrive after restart.
- [ ] S2.26 (STEP 6) Real-chat replay tests (dust, routine, lets-fix-this) fail on old code and pass on new; flaky browser tests separated.
- [ ] S2.27 (carried over from the end-to-end plan) Show each bot's order in the sidebar and the right panel (approved mockup work-order.standalone.html); the system enforces the route rule (no step without a check it serves); routine turns must not be steered by his open order; decide whether chat-style bots (health-coach) get done-when rows.
- [ ] S2.28 (carried over, Noam R-21941 and orders of 2 Nov) Process cleaner that stops old scans but ASKS HIM FIRST; then dust or another fast scan tool; re-run his unfinished Freelance-desk_dev request "lets fix this" only with his OK; prove every item on his real chats ("shipped, not yet proven" until the scorecard is clean for a day).

## Slice 3+ — opened only after Slice 2 passes
## Later — terminal engine (parallel check done: 2 fixed, 0 broken, 42 unknown) (parallel, D9) — owner: Codex "Terminal reliability check"

- [ ] 0.1 Verdict for each of the 44 D9 issues written to terminal-check.md (fixed with proof / broken with reproduction / unknown), checked by reading the file
- [ ] 0.2 Root-cause fixes planned as their own change for every BROKEN row, verified by Noam approving that change

## Later — full conversation record (D1, D4, D6, D7, D15, D18, D20) — first, everything else waits on it

- [ ] 1.1 Entry format and kinds implemented per specs/conversation-record; verified by a test per scenario in that spec
- [ ] 1.2 Single writer with process lock; verified by a test that a second writer and a direct file write are refused
- [ ] 1.3 Outbox with idempotent drain; verified by a restart test (report during outage arrives exactly once)
- [ ] 1.4 Derived states (waiting with position and reason, received, finished-claimed/proven, locked approvals); verified by scenario tests
- [ ] 1.5 Importer for old chats, requests, owner words, questions, helper records, with backup; verified on a copy of the live data: open requests and unanswered questions match the old views exactly
- [ ] 1.6 Mirror to old stores for the trial; verified that the old app shows new entries unchanged

## 2. Agent events (D2, D25) — after 1.1–1.3

- [ ] 2.1 Id marker on delivered messages, no instruction blocks; verified by a delivery test with text + picture
- [ ] 2.2 Claude and Codex hooks append received / working / waiting / progress / stop to the outbox and exit; verified by hook tests that the hook never blocks with the service down
- [ ] 2.3 OpenCode plugin reports the same; plain shells show unknown; verified by tests
- [ ] 2.4 Reporting-broken detection; verified by removing a hook in a private test setup

## 3. Bot wake rules (D5, D8, D12, D31) — after 1

- [ ] 3.1 Wake-rule list loader with validation and change log; verified by tests adding/removing a rule without affecting others
- [ ] 3.2 Default list with the 15 D5 cases; verified by one test per row, including "finished twice wakes once"
- [ ] 3.3 Remove hourly reminders and timer wakes; verified by the scorecard showing zero reminder turns on real chats
- [ ] 3.4 Bot context built from record items, short hand-offs; verified by token cost per real-chat day on the scorecard

## 4. Record views (D3, D32, D34, D19) — after 1 and 2.1

- [ ] 4.1 One chat screen for bots and terminals at the trial link, Grok Bot look kept; verified on real chats on phone and desktop widths
- [ ] 4.2 Kind-based folding, ticks from events, attachment previews; verified by scenario tests and Noam's real picture messages
- [ ] 4.3 Request list, question cards, sidebar, health and Quest as views; verified that phone and desktop show the same counts
- [ ] 4.5 Stop on every bot and terminal chat whenever the record shows something running (D38); verified on a real working terminal chat and a bot with a running helper
- [ ] 4.4 Desktop map cards read Goal/Task from the record; verified on live panes ("not reported" instead of guesses)

## 5. Terminal supervisor and policy lists (D11, D22, D23, D24) — after 1

- [ ] 5.1 Usage readings with read time; reset-passed counts as renewed; stale never blocks; verified with the 28 Oct stale reading that blocked Claude
- [ ] 5.2 Launch policy list (D86: both providers always available, 80% notice, 85% hold with one tap) and prompt policy list; verified by tests and a real helper start in a known folder
- [ ] 5.3 Supervisor closes finished bot helpers, caps helpers, refuses under memory pressure; verified on real use for a day

## 6. Trial and switch-over

- [ ] 6.1 Run old and new side by side on real chats; verified by daily scorecards for both
- [ ] 6.2 Switch the default link only with Noam's approval after the scorecard improves; verified by reading back the live version

## Workflow follow-up

- Write the remaining specs (bot behaviour D16/D17/D21/D26/D28/D29; service, release and phone extras D27/D35/D36/D37) and add their task groups before those pieces start.
- Archive the change after switch-over.
