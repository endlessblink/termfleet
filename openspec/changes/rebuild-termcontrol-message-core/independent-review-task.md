Goal: Find every place the TermControl rebuild plan was shaped around today's code instead of the right base.
Task: Independent review of the rebuild plan, one question per decision.

You did not write this plan and have no stake in it. Noam caught the planner fitting the design to existing files (no database) to keep the change small — the same habit that produced a week of patches. He asked: "how do I know that you haven't followed that habit anywhere else?"

Read everything in
/media/endlessblink/data/my-projects/ai-development/devops/termfleet/openspec/changes/rebuild-termcontrol-message-core/
(decisions.md D1–D66, design.md, proposal.md, specs/*, tasks.md, coverage.md, fitted-to-existing-review.md), then the current code it replaces (termcontrol/bridge, termcontrol/app, scripts/termfleet-*-status-hook.mjs, src/).

For every decision and every design choice ask: is this the right base for a reliable, fast, token-efficient system, or was it shaped around what exists today (or around a symptom)? Also look for anything missing at the base that nobody decided (e.g. how ids are generated, schema migrations, backups, concurrency, security of the core service, how the phone authenticates to it, observability, tests that check behaviour rather than source text).

Output: openspec/changes/rebuild-termcontrol-message-core/independent-review.md
- a table: item, verdict (RIGHT BASE / FITTED / SYMPTOM / MISSING), why in one plain sentence, the base alternative;
- FITTED, SYMPTOM and MISSING rows first, each phrased as a question Noam can answer with two options.
Commit only that file. Read-only otherwise: no code or plan edits, never touch Noam's running terminals, no real AI calls, never push to GitHub. When done: termfleet-team close self
