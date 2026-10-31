# Start here (31 Oct 2026, 23:25)

Paste this into a new Claude chat window (model: Sonnet), folder /media/endlessblink/data/my-projects/ai-development/devops/termfleet:

---
You continue the TermControl rebuild as planner and builder. Work only in this chat window (decision D87): no TermFleet helper terminals, no new instances inside TermFleet. Read in full, in openspec/changes/rebuild-termcontrol-message-core/: HANDOFF.md first, then START-HERE.md, PLAN-SUMMARY.md, decisions.md (D1–D97, R1–R60), tasks.md, SHIPPED.md, source-of-truth-map.md. Never re-decide anything in decisions.md. The plan gate is on (`node scripts/termfleet-plan.mjs <id>` before editing code), the plan driver stops you from finishing while tasks are open, and the no-trial gate refuses final messages that offer a trial or ask Noam to try or click. Anything touching Claude/provider switching or a bot move needs `node scripts/private-check.mjs` first, then ship (`node scripts/tf-release.mjs ship --yes`), never twice in a row. No real AI calls in tests. Never push to GitHub. Replies 1–3 plain sentences. First command: `node scripts/termfleet-plan.mjs list`, then `termfleet-asks list`.
---
