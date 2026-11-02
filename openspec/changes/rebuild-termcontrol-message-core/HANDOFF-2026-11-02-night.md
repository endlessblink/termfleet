# Handoff, 2 Nov 2026 about 22:30 (Claude, context nearly full)

Read first: the plan is the database now. Edit it ONLY with `node scripts/plan-door.mjs` (status, add, edit, render, check). It rewrites openspec/.../tasks.md and MASTER_PLAN.md. Never hand-edit those two files (the outside watcher alarms).

## What is live (all proven on the real system unless noted)
- Alarms outside the bridge (scripts/health-watcher.mjs, timer every minute), daily drill (scripts/alarm-drill.mjs, 16+ alarms), invariants inside the bridge (promised time, idle order, leaked tag, paused automation).
- One ship command: `node scripts/ship-safe.mjs <test files>` (needs TF_FAKE_AI_BIN=<scratchpad>/fakebin). Stops on any failed check. The private check is flaky under load: rerun once.
- Seen-it gate (termfleet-asks refuses done/ready on topic termcontrol-rebuild without scripts/seen-proof.mjs proof). Claim gate (Stop hook scripts/termfleet-claim-gate.mjs, installed in ~/.claude/settings.json, backup in scratchpad).
- Work orders: only his typed messages (origin owner) create one; non-blocking. Idle-queue kick, restart intake release, finished/blocked rows, order watchdog.
- Browser: bots' Chrome runs in its own systemd scope (bot-browser.mjs); leftover cleanup after bridge stop (scripts/cleanup-leftovers.sh).
- Assignment contract (scripts/lib/contract-send.mjs, wired in termfleet-team send) ON ONLY for Freelance-desk_dev via ~/.config/termcontrol/rollout.json (24 h canary from 2 Nov 19:15; compare on `node scripts/real-reply-quality.mjs` before promoting).
- Task database ~/.local/share/termfleet/plan-tasks.db: plan lines + the whole requests ledger (shadow-written, counts watched).

## Open right now (most important first)
1. NOAM'S COMPLAINT, NOT FIXED YET: Watchpost's termfleet board must show the cleaned plan. Found: Watchpost (devops/watchpost, service watchpost.service, runs /usr/bin/node v20) syncs MASTER_PLAN.md into <project>/.watchpost/db.sqlite with upsert only (never removed old tasks) and re-read the file only at start. I fixed both in watchpost (modules/task-engine.js reconcile, server.js re-sync on file change, committed locally in that repo, NOT pushed) and restarted the service with his OK. After that `/api/tasks/stats?cwd=<termfleet>` shows 108 tasks (83 planned, 23 done, 2 in progress) but the table has 123 rows; 15 not read and the board's ids differ from /api/beads/graph (that endpoint serves other data). NEXT: compare the engine's ids with the table (run the engine's parseMarkdown on MASTER_PLAN.md with /usr/bin/node), fix whatever drops rows, then take a HEADLESS screenshot of the board (playwright, never his screen) and look at it. Noam: "you must find a way to review what I see exactly and clean it all properly".
2. S2.34: review the ~260 old entries archived in docs/plan-review/archive/MASTER_PLAN-journal-2026-11-02.md in batches (a subagent did batch 1: docs/plan-review/batch1.md, 9 questions still open for Noam); bring back only live ones into docs/plan-review/carried.json.
3. S2.31 assignment contract: 24 h canary result, status/implement wording in reports, reconcile PLAN-0301 3.1 with the Desk owner. Incident write-up: docs/incidents/plan-0301-2026-11-02.md.
4. S2.35: an interrupted delivery must not pause all automation (happened 17 h on 1 Nov and again 19:35 2 Nov; fix = move the record in ~/.config/termcontrol/automatic-operations/*.pending.json aside with his OK, then structural fix).
5. Remaining plan steps S2.22 b, S2.23, S2.24, S2.25, S2.26, S2.27, S2.28, S2.29, S2.30 (window cap), S2.32 (requests ledger as the one writer), S2.33 safety rows.

## House rules (Noam)
Short plain replies; questions only through the question tool; never push to GitHub; every visible change needs a mockup and his yes; record the cause before code (`node scripts/termfleet-plan.mjs cause ... --test <file>` then `termfleet-sure`); "fixed" only when the real chat or his board shows it; ask before stopping any process or moving any record; no trial wording; never use his screen (headless only); handover is only when he asks.
