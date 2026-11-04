# Prompt for the next agent: make TermFleet/TermControl trustworthy enough to be Noam's daily driver

You are continuing work in /media/endlessblink/data/my-projects/ai-development/devops/termfleet (branch main). Everything of the previous agent is committed except possibly docs/regression-matrix.md (not theirs; never `git add` it). NEVER push to GitHub. Never `git stash pop`. Untracked noise (.backups/ .worktrees/ live.json etc.) is never committed.

## Noam's order (his words, 3-4 Nov 2026)
- "have wayyyy too many tasks in review + how reliable is termfleet? can I go back to using it as a daily driver? do a deep review e2e"
- "I cant test the 54... its just wasteful" / "we need to find another way to test them" / "and then archive them and bring them back if things fail"
- "whatever can be merged - merge. whatever is already done - remove. whatever is actually relevant - keep"
- "pick tasks you can implement without me testing." / "ok so finish all you can"
- "just a cocnise report!" / "1-2 sentences tops. in a table even better. non technical"
- Earlier standing orders: "you keep patching, do a systemic fix end to end"; "you keep saying you fixed while you never have"; fixes must be structural, "never patches, never symptomatic, never false positives".

## Goal and definition of done
Noam can use TermFleet (terminals) and TermControl (chat and bots) every day. Done = (1) the Review pile is proven and archived or reopened by evidence, not by asking him to test; (2) the daily real-chat scorecard stays clean for a full day; (3) nothing is claimed that the turn did not prove.

## How to work (binding)
- Replies to him: 1-3 plain sentences, no paths, no code, no ids, no tables unless he asks. He has ADHD: decide for him. Every question only through AskUserQuestion with at most 2 options and links when he must choose between things he cannot see. Never ask him to run or test anything; you run checks yourself.
- Hooks you will meet: plan driver (blocks stopping while plan tasks are open; pause with `node scripts/termfleet-plan.mjs pause "<why>"` only for a real decision/real-time wait), claim gate (a final message saying fixed/live/passes needs that turn's proof: show test output "# pass N", ship output "Live:", service check), asks hook (mark every request `termfleet-asks done|ready|partial|answered <n> "<proof>"`; evidence must include a path or link), no-patch gate (before editing code: `node scripts/termfleet-plan.mjs cause "<rule that failed>" "<rule it now changes>" --test <file>` then `termfleet-sure "1. Root cause ... 2. Confidence: HIGH ..."`), design gate (visible changes need a mockup he approves), no-trial gate (no "try it yourself" wording).
- Never take over his screen: headless only (playwright headless, xvfb-run). Ask before stopping any process or moving any record. Do not hand over or spawn successors unless he asks.
- Ship command (restarts only the chat bridge, about 2 s, terminals untouched): `TF_FAKE_AI_BIN=/media/endlessblink/data/.dev-tmp/endlessblink/claude-1000/-media-endlessblink-data-my-projects-ai-development-devops-termfleet/5bd7e671-06a0-4c5b-a439-a9811ddb34af/scratchpad/fakebin node scripts/ship-safe.mjs <regression test files>`. The tree must be clean of tracked changes first. It is flaky under load (load average was ~8): rerun up to 3 times; read the output, do not pipe through tail and ignore the exit code.
- Shell notes: inline `python3 -c`, `node -e` and `sleep N && ...` are blocked; write scripts into your scratchpad and run them; use run_in_background loops for waiting.
- "Fixed" only when his real chat shows it (`node scripts/seen-proof.mjs`, scorecard `node scripts/real-reply-quality.mjs --since "<time>"`); until then say "shipped, not yet seen".

## What was done in this session (all committed; releases shipped)
- Plan cleanup: 313 old plan entries classified (docs/plan-review/batch1.md, batch2a/b/c.md, decisions.md holds Noam's per-entry answers). Live ones merged by topic into docs/plan-review/carried.json (29 added, done/archived removed). MASTER_PLAN.md is GENERATED: edit only via `node scripts/plan-door.mjs status|add|edit|render|check`. Carried entries now have a `state` (Planned/Review/In progress) and `archived` flag.
- S2.35 shipped: an interrupted delivery pauses only itself (termcontrol/bridge/automation-pause.mjs); optional `settleDelivery` hook exists but is NOT wired in server.mjs yet.
- S2.23 shipped: replies missing the required done-when block are recorded (missing-block.jsonl per bot).
- S2.25 shipped: a finish killed between its row and its wake is still woken (bot-events.mjs `wakeOwed`); chose "chat record decides", no new store.
- S2.24: scripts/link-check.mjs classifies waiting helper events (stale vs lost). Not wired into the minute watcher yet.
- S2.26: real-chat replay (scripts/record-chat-fixture.mjs, scripts/lib/score-chat.mjs, termcontrol/test/real-chat-replay.test.mjs, fixtures in termcontrol/test/fixtures/real-chats). The "lets-fix-this" case was skipped (Noam: skip).
- S2.28: scripts/scan-cleaner.mjs (lists old scans; stopping needs exact pids + --yes after his yes). Fast scan tool choice and re-running the Desk request "lets fix this" still need his OK.
- S2.30 (partial): the minute watcher records browser counts to ~/.config/termcontrol/health/browser-counts.jsonl; the cap per bot must be chosen from a day of those counts.
- S2.37 (the answer to "too many in Review"): scripts/proof-sweep.mjs reads the real-chat scorecard per item (docs/plan-review/proof-signals.json maps 8 items to columns; 46 Review items still have no signal) and the phone usage log; scripts/scenario-check.mjs is a synthetic user (private bridge on a copy of one bot, fake provider, headless phone) with 5 passing scenarios; scripts/archive-proven.mjs + scripts/lib/proven-items.mjs archive an item with a proof link, and `node scripts/proof-sweep.mjs --apply` brings archived items back when their signal fails.
- Found by the synthetic user: the phone tap recorder (/api/usage beacon in termcontrol/app/index.html) had been placed inside a script tag with a src, so it never ran; fixed and shipped (release unify-163f13077c). phone-usage.jsonl in ~/.config/termcontrol is still empty because Noam has not used the phone since.
- Watcher fix: a stuck delivery now alarms after 30 min with a true message ("everything else keeps running"); a stuck non-delivery operation still says it holds everything. One real unconfirmed delivery (held message to pane terminal-0cf327ef, since 00:14 on 4 Nov) is pending; do not replay it; moving its pending file aside needs Noam's OK.

## Deep review findings (4 Nov)
- Chat/bots: problem replies fell from 13-19 per day (Thu-Sat) to 3 of 35 (Tue) and 1 of 46 (Wed); bridge ran 24 h without a crash; issue registry check passes (160 records) but 123 are "verifying", 7 fixing, 2 reproducing, 6 triaged, 9 reported, 13 resolved. Board: 54 carried items in Review.
- Terminals: `npm run doctor` has 1 warning: the terminal keeper (daemon) runs code built 23 Oct, the installed release is 29 Oct, so keeper-side fixes are not active; replacing the keeper kills live terminal processes (content restores) and needs Noam's explicit OK. Read docs/runtime-truth.md first.
- Tests: full `node --test termcontrol/test/*.test.mjs` run (timed out at 900 s, 95 failing lines): confirmed OLD failures (also fail on commit c497013c): bot-menu-clean-asks "a request follows its items", bot-remove (2 tests), 5 maintenance/drain server tests (automation-drain-server / "actual pause ...", "actual maintenance handshake ..."), project-picker*, bot-progress-question-server, idle-cleanup-ui, team-close, the bot-provider RTL browser test. Many phone-UI browser tests (swipe, long press, attention at 390/1400 px, project folder pick) failed under load: re-run them alone on a quiet machine before judging them.
- Open mystery: a real followed Codex agent (pane terminal-6d8834be, followed by bot cb1a5cf9f0ab "in-control") finished at about 00:43; the bot was woken within a minute (follow ended, bot replied) but NO system "finished" row appeared in the chat for that pane. Find out why (bot-events.mjs around the `rowSince` / `owed` logic, lines ~246-262).

## Exact next steps (in this order)
1. Run `node scripts/termfleet-plan.mjs list`, `termfleet-asks list`, `node scripts/proof-sweep.mjs --days 1`, `npm run doctor`, and re-read docs/runtime-truth.md and openspec/changes/rebuild-termcontrol-message-core/HANDOFF-2026-11-02-night.md.
2. Explain the missing finished-row for the followed Codex agent (see above); write the failing test first, fix structurally, ship, then prove on the next real finish.
3. Grow the synthetic user (scripts/scenario-check.mjs): one scenario family at a time (bot replies, helpers/finish, terminals list, board). For each of the 54 Review items: run its own tests + a scenario, then `node scripts/archive-proven.mjs <id> --proof <path-or-link>`; items with no machine proof stay Review with a named gap. Add proof-signals for more items.
4. Re-run the old failing tests on a quiet machine; fix the genuine ones (the 3 confirmed old ones first), quarantine the load-flaky browser tests so red always means something.
5. Wire scripts/link-check.mjs into the minute watcher (alert only on LOST) and wire `settleDelivery` for bot-chat deliveries in server.mjs; add the sunset/safety row discipline (S2.29, S2.33) as a ship-time check.
6. After a full day of the scorecard being clean and phone taps showing in phone-usage.jsonl, report to Noam in two sentences whether he can use it daily; ask (AskUserQuestion) for his OK on: replacing the terminal keeper, the TokenEconomizer trust tap (S2.9), using the new chat for a day (S1.7), re-running the Desk request, and moving the pending delivery file aside.

## First commands
`cd /media/endlessblink/data/my-projects/ai-development/devops/termfleet && git log --oneline -8 && node scripts/termfleet-plan.mjs list | head -8 && node scripts/proof-sweep.mjs --days 1`
