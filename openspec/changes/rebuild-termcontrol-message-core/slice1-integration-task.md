Goal: Make the health-coach trial chat reachable from Noam's phone, ready to switch on with his OK.
Task: Slice 1 integration — close the open gates before the live trial (S1.7).

You own exactly this piece. Read first: termcontrol/core/README.md, termcontrol/runner/README.md (trial transfer + undo), termcontrol/trial-chat/README.md ("Parent integration — not performed", "Gates still open"), and in openspec/changes/rebuild-termcontrol-message-core/: decisions.md, tasks.md (Slice 1).

Do:
1. Core: add the shared conversation-wide projection (R41) — open items, activity and request counts for the whole conversation, not just the recent page; paged reads stay (R42). Behaviour tests, including a large synthetic chat sized like health-coach's real history (3,500+ items) for speed and memory.
2. Mount the trial chat in the live server exactly as trial-chat/README describes (after the identity check, allowMessages=false by default), plus the private provisioning: a supervised core process on its private socket, one scoped health-coach runner — all OFF until an explicit trial switch.
3. A single reversible switch command for the trial (on / off / status) that follows the runner README procedure, refuses to turn on unless exclusive ownership is verified, and whose "off" restores the old bot exactly. Test it privately end to end with fake providers.
4. Run the full suite with real AI blocked (fake claude/codex first in PATH, TC_CLAUDE_BIN/TC_CODEX_BIN set): node --test --test-concurrency=4 --test-timeout=120000 termcontrol/test/*.test.mjs tests/*.test.mjs plus the new core/runner/trial-chat tests; compare failures by test name with the parent commit (~78 failures predate this work).

Do NOT turn the trial on, do NOT ship (no tf-release) — the working tree has other agents' uncommitted files; commit only your own files. Never touch Noam's running terminals; never push to GitHub. Report in plain words: what is ready, test comparison, and the exact steps the planner will take to ship and switch on. When done: termfleet-team close self
