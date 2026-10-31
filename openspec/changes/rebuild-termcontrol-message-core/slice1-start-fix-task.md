Goal: Make the Start button on the health-coach trial page actually work.
Task: Slice 1 fix (D83) — Start must take a fresh verified copy and settle the old chat's stuck helper results; refusals must be visible.

Read first in openspec/changes/rebuild-termcontrol-message-core/: decisions.md (D83, D1, D7, R28, R58), then termcontrol/trial-control/ (README, switch.mjs, legacy.mjs, integration.mjs, history.mjs, prepare-history.mjs, provision.mjs) and termcontrol/trial-chat/trial-switch.tsx.

Found live (31 Oct): Noam pressed "Start trial on this chat" and nothing happened. The old health-coach bot (92e6640f5c55) has 25 helper events stuck in "observed" (counted as waiting work by legacy.mjs `pending`), and its chat keeps changing, so the earlier import no longer matches (history.matches()). Both make readiness refuse; the page showed no clear reason.

Build:
1. Start performs, in order and all-or-nothing: verify old bot idle (no running turn, no open helper terminals); take a fresh, consistent copy of the old history now and import it (exact, manifest-checked, as prepare-history does) into the trial record; import the stuck "observed" helper results as visible, attributed items in the new chat; ONLY after the copy is verified, mark those old helper events as moved ("moved to the new chat", with the new item id) in the old store so they stop counting as waiting; then switch ownership. Any failure leaves the old chat exactly as it was.
2. Back to the old chat stays fully reversible; moved helper events are not re-opened silently — record in the old store that they were moved.
3. The page: the Start control must always say, in plain words, why it is disabled or refused (list every reason), show progress (copying history, N of M), and never be silent.
4. Prove it privately with fake providers on a COPY of the live health-coach files (never the live store): stuck results become visible new-chat items; start succeeds after changes to the old chat; start refuses cleanly when a helper terminal is open; failure mid-way restores; start then back then start again works. Run the trial-chat, trial-control, core, runner suites with real AI blocked (fake claude/codex first in PATH; node /media/endlessblink/data/.dev-tmp/endlessblink/claude-1000/-media-endlessblink-data-my-projects-ai-development-devops-termfleet/5bd7e671-06a0-4c5b-a439-a9811ddb34af/scratchpad/run-blocked-ai.mjs <files> does this).

Do NOT press the live button, do NOT ship, never touch Noam's running terminals, never push to GitHub. Commit only your files on main; keep the tree otherwise clean. Report in plain words. When done: termfleet-team close self
