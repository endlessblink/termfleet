Goal: Bring health-coach_dev's existing history into the new record without losing or changing anything.
Task: Slice 1 task S1.6 — importer for one bot chat, checked item by item.

You own exactly this piece. Read first in /media/endlessblink/data/my-projects/ai-development/devops/termfleet/openspec/changes/rebuild-termcontrol-message-core/ : decisions.md (D1, D4, D48, R28, R31, R40, R55), specs/conversation-record/spec.md ("Old history is imported once, read-only"), termcontrol/core/README.md and its skipped test 27.

Build an importer (termcontrol/core/import/) that reads health-coach_dev's old stores (~/.config/termcontrol/bots/92e6640f5c55/: chat.jsonl, bot.json helperEvents and queued, actions.jsonl, and the matching request items in the request ledger / owner-words for that bot) READ-ONLY, and writes them through the core writer into a PRIVATE test database: exact text, times, sender, attachments, statuses; kind "legacy-unknown" where the source cannot tell (never guessed). Produce a manifest linking every old item to its new id, with flagged ambiguous rows for Noam. Takes a consistent backup of the old files first.

Prove it: un-skip/replace test 27 with real behaviour tests on a COPY of the live files: every old item present once, exact words/status/attachments match, open requests and unanswered questions equal the old views, re-running the import adds nothing. No real AI calls.

Never write to the live stores or the live database; never touch Noam's running terminals; never push to GitHub. Commit only your files on main and report in plain words (counts, flagged rows). When done: termfleet-team close self
