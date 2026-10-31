# Tasks

Each group is one piece with one owning agent at a time (D14). Every task's check runs with real AI blocked; a piece is done only when the real-use scorecard on live chats shows its problem gone (never tests alone).

## 0. Terminal engine check (parallel, D9) — owner: Codex "Terminal reliability check"

- [ ] 0.1 Verdict for each of the 44 D9 issues written to terminal-check.md (fixed with proof / broken with reproduction / unknown), checked by reading the file
- [ ] 0.2 Root-cause fixes planned as their own change for every BROKEN row, verified by Noam approving that change

## 1. Conversation record (D1, D4, D6, D7, D15, D18, D20) — first, everything else waits on it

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
- [ ] 5.2 Launch policy list and prompt policy list; verified by tests and a real helper start in a known folder
- [ ] 5.3 Supervisor closes finished bot helpers, caps helpers, refuses under memory pressure; verified on real use for a day

## 6. Trial and switch-over

- [ ] 6.1 Run old and new side by side on real chats; verified by daily scorecards for both
- [ ] 6.2 Switch the default link only with Noam's approval after the scorecard improves; verified by reading back the live version

## Workflow follow-up

- Write the remaining specs (bot behaviour D16/D17/D21/D26/D28/D29; service, release and phone extras D27/D35/D36/D37) and add their task groups before those pieces start.
- Archive the change after switch-over.
