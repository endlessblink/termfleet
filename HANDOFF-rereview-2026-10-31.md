# Handoff: re-review TermFleet against real use, then fix (2026-10-31 10:05)

You are the main agent on TermFleet/TermControl (Noam's mandate 2026-10-30: "you are the main agent on this", "touch everything, merge everything and get a working environment e2e", "just fix it properly and safely"). New instruction 2026-10-31 10:00, his words: "So it seems like you need to re-review everything and really test if your structural fix did anything". He chose "Start a fresh agent".

## Read first
- `GOAL.md` in this repo (main checkout): the 9 checks, everything done overnight, the root cause found at 10:0x, the re-review method, and exact next steps.
- `MORNING-SUMMARY.md` and `docs/review-2026-10-30-why-it-keeps-breaking.md` (in the unify worktree / main).

## State
- One code line: main checkout = release source = live. Ship with `node scripts/tf-release.mjs ship --yes` (from main, clean tree), undo with `rollback --yes`. Live release: unify-<sha of latest main commit>.
- Automatic work is ON since 00:31 (Noam: "Do it"). Pause backups in the previous session's scratchpad.
- Tests: run with real AI blocked - fake `claude`/`codex` scripts first in PATH plus `TC_CLAUDE_BIN`/`TC_CODEX_BIN` set; `node --test --test-concurrency=4 --test-timeout=120000 termcontrol/test/*.test.mjs tests/*.test.mjs` from the repo root. ~78 failures predate this work; compare per test name. Screen tests are flaky under full load - rerun alone.

## Do, in order
1. Measure real behaviour since 2026-10-31 00:00 vs the same window 10-29/30 (method in GOAL.md). Report plainly to Noam what improved and what did not.
2. Fix: helper results never reach the bot - `server.mjs` never passes `completionObservation` to `new Bots(...)`, so `completionEventPermitted` (bots.mjs ~1760) always refuses and events stay 'observed' (paper-bot 07:57Z). Wire it with a private-bridge test that one finished helper wakes its bot exactly once.
3. Fix: chat noise (activity lines, hand-off bodies, NOT-delivered notices) - fold into one quiet "working…" row with Details.
4. Re-measure after each ship.

## Rules that bind you
- Never push termfleet to GitHub: the repo is PUBLIC; publishing only via a sanitized branch + PR.
- No live calls to cloud LLMs from tests; no Claude launches (policy denies); headless, muted browsers only.
- Never fake Noam's sign-in (Retry, closing terminals you did not start, approvals stay his).
- Fix the base, not symptoms; no new guards on top. Say "not done" in the first sentence when it is not.
- Replies to Noam: 1-3 plain sentences, no jargon or paths.

First command: `cd /media/endlessblink/data/my-projects/ai-development/devops/termfleet && sed -n '/## Re-review mandate/,$p' GOAL.md`

## New case from Noam 10:01 (health-coach_dev screenshot)
Two hand-offs to the claude-and-conquer terminal "תיקון תכנון אוכל" (cfb49027) came back "NOT delivered / no turn started", then the bot started a second agent and posted a "concurrency alert" because cfb49027 then appeared working; the bot finally answered it cannot count the animations because the audit file in its reminder is missing. Investigate delivery to that pane (is it stuck at a prompt or input box? why "idle" in the list but "working" in its status file?) as part of the re-review.

Note: Claude launches are denied by policy, so this handoff runs on Codex.
