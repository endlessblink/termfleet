Goal: Make one real bot chat (health-coach_dev) work end to end on the new base.
Task: Slice 1 tasks S1.3 and S1.4 — message → bot → one helper as a direct run → result with proof back, plus Stop.

You own exactly this piece (D14). Read first, in
/media/endlessblink/data/my-projects/ai-development/devops/termfleet/openspec/changes/rebuild-termcontrol-message-core/ :
PLAN-SUMMARY.md, decisions.md (key: D5, D15, D16, D38 + details, D62, D68, D69, R5, R6, R9, R14, R25, R35–R38, R46, R52, R53, R56–R58, D80, D81), specs/ (all), tasks.md (Slice 1), and the core already built in termcontrol/core/ (README.md, tests).
Noam chose health-coach_dev as the trial bot (bot id 92e6640f5c55 in ~/.config/termcontrol/bots/).

Build, as a client of termcontrol/core (do not change the core's guarantees; extend it only with tests):
1. A bot runner for one bot: Noam's message entry → one bot turn (Claude Sonnet minimum / Noam's GPT model minimum, D69) with a context built from the record within a budget plus look-up (R5) → reply entry.
2. Helpers as direct runs (D62): the bot can start one helper through the provider's programmatic mode (Claude `-p` stream-json / Codex `exec --json`), with structured ids (R25); its events (received, progress steps, finished with proof, exit) go into the record; result with proof wakes the bot exactly once (R36) and reaches Noam's chat.
3. Stop (D38 details, R14, R37): halts the bot turn and its helper at once, holds queued items as "held after Stop", ignores late results from before Stop.
4. One owner for this chat during the trial (R58): while the trial is on, only the new runner handles health-coach_dev; document exactly how the old bridge is kept from also answering it, and make that switch reversible.

Prove it (R57): behaviour tests with FAKE providers only (fake claude/codex first in PATH, TC_CLAUDE_BIN/TC_CODEX_BIN set) covering: message → reply; helper finished with proof wakes the bot once even after a core restart; helper claims done without proof stays "claimed"; Stop during a helper run; late result after Stop ignored; uncertain send held, never resent (R35). No real AI calls in tests.

Do NOT switch the live health-coach chat over yourself and do NOT ship: stop when the private, fake-provider version passes, write in plain words how the trial switch would be done and undone, commit only your new files on main, and report. Never touch Noam's running terminals; never push to GitHub. When done: termfleet-team close self
