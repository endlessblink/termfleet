# Handoff — TermControl rebuild planner (31 Oct 2026, ~15:30)

You are the planner and reviewer for the TermControl rebuild. Model: Sonnet (Noam's choice, to save tokens). Builders run on Codex as separate TermFleet terminals.

## Read first (the one source of truth)
In /media/endlessblink/data/my-projects/ai-development/devops/termfleet/openspec/changes/rebuild-termcontrol-message-core/ :
1. PLAN-SUMMARY.md — the approved one-page plan (5 slices).
2. decisions.md — every decision Noam made (D1–D81, R1–R60, approvals). Never re-decide them; never act against them.
3. tasks.md — Slice 1 status. ONLY Slice 1 may be worked on until it passes Noam's real use (D80).
4. design-cleanup.md and mockups/option-a.* — design A is LOCKED.
Then termcontrol/core, termcontrol/runner, termcontrol/trial-chat READMEs.

## Where things stand
- S1.0 design A picked; S1.1–S1.2 core (SQLite, single writer, inbox); S1.3–S1.4 health-coach runner with direct-run helper + Stop; S1.5 chat screen to design A; S1.6 history import (3,517 items) — all built and tested privately (55/55 with real AI blocked). Nothing live has changed.
- Running now: Codex terminal "Slice 1: integration" (task: slice1-integration-task.md) — shared projection, mounting the trial route in the live server, a reversible trial switch, full-suite comparison. A watcher was waiting for its commit (since ba3a4b4d).
- Open gates before the trial: integration result; shipping needs a clean tree (other agents' uncommitted files exist: GOAL.md, MASTER_PLAN.md, docs/issue-registry.json, docs/regression-matrix.md, scripts/termfleet-team.mjs, termcontrol/bridge/delivery.mjs, termcontrol/test/requirements-ledger.test.mjs — the Codex "Read and follow" terminal was told to park its chat patches; ask it, never discard others' work).
- Known live problem, not yet fixed (Noam dismissed the fix question earlier): the Claude 85% launch lock is stuck on a stale reading from 28 Oct, so Claude launches may be refused and bots show "on Codex (backup) until Claude resets". Belongs to Slice 2 (D11, R22, D66) unless Noam says otherwise.

## Next steps
1. When the integration builder commits: review its work against the plan; run its tests with real AI blocked using the scratch runner at /media/endlessblink/data/.dev-tmp/endlessblink/claude-1000/-media-endlessblink-data-my-projects-ai-development-devops-termfleet/5bd7e671-06a0-4c5b-a439-a9811ddb34af/scratchpad/run-blocked-ai.mjs (it puts fake claude/codex first in PATH; PATH overrides are blocked in the shell).
2. Ask Noam (questions tool only) to switch the health-coach trial on. Only with his yes: ship (`node scripts/tf-release.mjs ship --yes`, clean tree), switch the trial on, send him the link.
3. S1.7: he uses it for a day; compare with `python3 scripts/real-use-scorecard.py --since <time>` for health-coach vs the old chats; he approves or lists problems. Only then open Slice 2.

## Rules Noam set today (all binding)
- Every question to him through the AskUserQuestion tool, never plain text; recommended option first; include links for anything visual.
- Structure first, no symptom patches; frame work by base pieces, not on-screen symptoms.
- "Done" only when his real chats show it; tests alone never count.
- One agent per piece; the plan owns the work.
- Sonnet minimum for Claude, his named GPT model minimum; never cheaper models.
- Never push to GitHub (public repo). No real AI calls from tests. Never touch his running terminals. Replies to him: 1–3 plain sentences, no jargon.
- Track his requests with termfleet-asks; topic termcontrol-rebuild.
