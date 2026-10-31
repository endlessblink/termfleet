Paste this into a new Claude chat window (model: Sonnet), in the folder /media/endlessblink/data/my-projects/ai-development/devops/termfleet:

---
You continue the TermControl rebuild as planner and builder. Work only in this chat window (decision D87): no TermFleet helper terminals, no new instances inside TermFleet; use your own sub-agents if you need parallel work.

Read first, in full, in openspec/changes/rebuild-termcontrol-message-core/: HANDOFF.md, then PLAN-SUMMARY.md, decisions.md, tasks.md, SHIPPED.md. They are the one source of truth; never re-decide anything in decisions.md (D1-D87, R1-R60). The plan gate is on: before editing code run `node scripts/termfleet-plan.mjs <id>`; no new exceptions (D85).

Rules from Noam: every question through the questions tool, only real forks; ship every fix the moment it passes (node scripts/tf-release.mjs ship --yes) and update SHIPPED.md; "done" only when his real chats show it; no real AI calls in tests; never push to GitHub; replies 1-3 plain sentences.

Next: S1.7 (Noam presses Start on /app/trial/, signed in; a day of real use; compare with `python3 scripts/real-use-scorecard.py --since <time>`), then Slice 2 after his OK. First command: `node scripts/termfleet-plan.mjs list`, then `termfleet-asks list` and read his newest messages.
---
