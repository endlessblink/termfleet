# Handoff — TermControl rebuild planner (31 Oct 2026, 17:35) — Sonnet

You continue as planner and builder (D84: build here with your own agents; no separate code copies). Read first, in this folder: PLAN-SUMMARY.md, decisions.md (D1–D84, R1–R60), tasks.md, SHIPPED.md, exceptions.md, coverage.md. Never re-decide anything in decisions.md.

## Binding rules from Noam today
- Every question to him through AskUserQuestion, recommended option first. He is tired of questions: ask only real forks.
- The plan gate is ON: before editing any code file in the TermFleet repo run `node scripts/termfleet-plan.mjs <id>` (an open Slice 1 task, or an exception: `node scripts/termfleet-plan.mjs exception "<what>" --req R-<his request id>`; the id must be in his live ledger). Also the older sure gate: record `termfleet-sure "1. Root cause … 2. Confidence: HIGH …"` first. Off switches exist but never use them without his say.
- Ship every fix the moment it passes (`node scripts/tf-release.mjs ship --yes`, clean tree), then update SHIPPED.md. Nothing hidden: say what is live and what is NOT YET.
- "Done" only when his real chats show it. Run tests with real AI blocked: node /media/endlessblink/data/.dev-tmp/endlessblink/claude-1000/-media-endlessblink-data-my-projects-ai-development-devops-termfleet/5bd7e671-06a0-4c5b-a439-a9811ddb34af/scratchpad/run-blocked-ai.mjs <test files> (PATH overrides are blocked in the shell). Scratch helpers there: check-module.mjs (syntax check of the phone page), patch-*.py (surgical edits: use these for index.html, never reformat it).
- Never push to GitHub. Never touch his running terminals. Replies 1–3 plain sentences. Track requests with termfleet-asks (topic termfleet-fixes / termcontrol-rebuild).
- Models: Sonnet minimum for Claude; never cheaper models for work.

## State (all live unless marked)
- Slice 1 built and tested privately: SQLite core (termcontrol/core), health-coach runner (termcontrol/runner), design A chat screen (termcontrol/trial-chat), history import, trial control + Start button (termcontrol/trial-control). Release live: unify-79b2811c8a (undo: tf-release rollback --yes). The trial is OFF: Noam must press Start on /app/trial/ (signed in). Start now takes a fresh copy of the old chat and carries over 25 stuck helper results (commit 030cc076) — NOT yet proven on his real chat.
- Live fixes today (exceptions E-1..E-5): Remove bot with follow-up helper records; Claude meter shows unknown when reading is old; no hourly reminder wakes for requests waiting on Noam (and unchanged lists wake once a day); Allow Claude 24h button in the usage panel (server rule + route: a fresh reading at/above 85% still stops Claude); square Stop in the send button while a bot works, also when his message has no reply yet.
- Plan gate (scripts/lib/plan-gate.mjs, hook termfleet-plan-gate.mjs in ~/.claude/settings.json; backup settings.json.before-plan-gate-20261031).
- Other agents: Codex "Read and follow" terminal parked its work on branch parked/rereview-2026-10-31 (do not discard). The Rebuild planner chip may exist in the app; this handoff replaces it.

## NOT YET (next, in order)
1. Verify Noam sees the square Stop and working animation after reload on a pending bot (screenshot he sent: Freelance-desk_dev with "test" and no Stop; fixed in 79b2811c8a).
2. S1.7: Noam presses Start on /app/trial/; then compare scorecards: `python3 scripts/real-use-scorecard.py --since <time>`; he approves or lists problems; only then tick S1.7 and open Slice 2 (a deliberate stop; the gate will say so).
3. Claude usage truth: the meter is "unknown" because the only writer was the terminal status line (D11/D66/R22). Needs a source that works in the desktop app (each run's own output). Claude launches by agents still need his Allow tap (policy since 28 Oct).
4. Hourly "…requests not finished" event notes still exist in old chats as history; the repeated Life-Boat question is moot (Life-Boat archived).
5. Slice 2 (tokens D67–D71: Desk is 72% of Claude use, ~350k tokens a turn; Langfuse), later slices per PLAN-SUMMARY.md.

## First command
`node scripts/termfleet-plan.mjs list` then `termfleet-asks list` and read Noam's newest messages before anything else.

## Update 18:40 — D87: work from a Claude chat window only (no TermFleet terminals); see START-HERE.md

## Update 18:10 — exception freeze (D85)
Noam called today's work symptom patches. Do not add exceptions. Next work is S1.7 (he presses Start on /app/trial/, real-use compare) and then Slice 2 per the plan; the Claude approval problem is solved properly there (D22/D24/D52: a refusal becomes a Waiting-for-you card with one tap). Until then Claude needs his tap on "Allow 24 hours" in the Claude usage line (top-left of TermControl). Live fixes since the first handoff: stale pending owner receipt release (bots answer again), Stop always visible, Freelance Desk open tasks cleared (he works on the Desk elsewhere: all 22 dropped at 18:05).
