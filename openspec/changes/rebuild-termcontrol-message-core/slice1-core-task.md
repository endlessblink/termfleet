Goal: Build the base of the TermControl rebuild: the one record and its only writer.
Task: Slice 1 tasks S1.1 and S1.2 — SQLite record + small local core service + outside report inbox.

You own exactly this piece (D14). Read first, in
/media/endlessblink/data/my-projects/ai-development/devops/termfleet/openspec/changes/rebuild-termcontrol-message-core/ :
PLAN-SUMMARY.md, decisions.md (all of it; key: D1, D4, D6, D7, D48, D63, D64, D80, D81, R1–R4, R24, R31–R43, R56, R57), specs/conversation-record/spec.md, design.md, tasks.md (Slice 1).

Build, in a new folder termcontrol/core/ (do not modify the existing bridge or app in this task):
1. Schema (numbered migrations, R40) for: conversations, entries (unique id, conversation, sender, recipient, kind, relates_to, created, per-source sequence), attempts, attachments, derived states, approvals, policy tables (versioned), inbox. Ids are unguessable unique ids created before send (R31). Uniqueness enforced by the database.
2. The core service: the only process that writes the database (process lock), WAL mode, every change one transaction, expected-state checks that refuse stale changes (R33), true per-source ordering (R34). Local only; each agent scoped to its own conversation/run (R43). Use Node's built-in `node:sqlite` if usable on Node v22.19 (check, it may need --experimental-sqlite); otherwise `better-sqlite3`. Justify the choice in one line in a README.
3. The outside inbox (R1, R3, R24): reporters append to a small inbox outside the database within a time budget; a report that cannot be saved is a visible failure; the core drains it in order, exactly once.
4. A shared current-state view computed by the core (R41) for one conversation: each item's state (waiting with position and reason, received, working, finished-claimed, finished-proven, failed, held-after-stop).

Prove it with behaviour tests (R57) in termcontrol/core/test/: real database, real core process, fake reporters; deliberately restart the core mid-way, send duplicates, deliver events late and out of order, race two answers. One test per applicable scenario in specs/conversation-record/spec.md. No tests that only read source text. No real AI calls (fake claude/codex first in PATH, TC_CLAUDE_BIN/TC_CODEX_BIN set).

Then: commit only termcontrol/core/ on main with a clear message. Do NOT ship (no tf-release), do not touch the live service, never touch Noam's running terminals, never push to GitHub. Report in plain words: what works, the test results, anything you could not do. When done: termfleet-team close self
