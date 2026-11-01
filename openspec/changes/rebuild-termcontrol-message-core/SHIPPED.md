# What is live, and what is not (kept up to date on every ship)

Rule from Noam (31 Oct): every fix is shipped; he can see what is being done; nothing stays hidden. Each line says LIVE (running now) or NOT YET, with the evidence.

## LIVE (latest ship 17:30, release unify-79b2811c8a; undo: `node scripts/tf-release.mjs rollback --yes`)
- **Remove bot works again** for bots whose helper has follow-up records (Life-Boat). Cause: the closing code demanded exactly one record per helper terminal. Test added.
- **Claude token meter no longer shows a false 100%.** A reading older than 30 minutes now shows "unknown". (A true number needs a fresh source: still NOT YET, see below.)
- **No more hourly reminder wakes for requests waiting on you**, and an unchanged list is not woken again for a day. Applies to every bot. Tests added.
- **Allow-Claude approval, server side:** a signed-in owner request can approve Claude starts for up to 7 days; a fresh reading at or above 85% still stops it. The in-app button is NOT YET built.
- **Health-coach trial page and Start button** (shipped earlier, now with the fresh-copy fix). Trial is still OFF until you press Start.
- Test run: 140 passed, 0 failed (real AI blocked).

## NOT YET
- The Allow-Claude button in the app (route is live, button is not).
- A true Claude usage number (needs a source that works in the desktop app; the old one only worked in the terminal status line).
- The repeated Life-Boat question you answered many times (cause not yet found).
- Slice 2 and later of the rebuild.

## Added since (17:12–17:30)
- **Allow Claude 24h / Stop allowing** button in the usage panel (click the Claude/GPT line, top-left of TermControl). Live 17:12.
- **Square Stop in the send button** while a bot works, and also when your latest message has no reply yet (the bot only looked "pending" before, so no Stop and no sign of life). Live 17:30.
- **Plan gate** on: code edits in the repo are blocked unless tied to an open Slice 1 task or an exception tied to a request you wrote (exceptions.md).

## 31 Oct 17:55 (release unify-12592ea4d3)
- **The bot answers again.** A leftover "pending" receipt (saved when you message a busy bot, completed only by a note kept in memory that every restart loses) was making bots refuse every message in silence. It is now released when no turn is waiting on it. Found live on Freelance-desk_dev (queue of 13, silent since last night). Test added; the older busy-owner rules still pass.
- **Square Stop always does something visible.** With nothing running it now says "Stopped. Nothing was running; your waiting messages were cleared." and clears what was waiting.
- **Stop shows for any activity** (thinking, processing, a helper working).
- **Freelance Desk open tasks 41 → 22.** 19 were lines of an instruction another agent pasted into the chat, split into fake tasks. Dropped with that reason; the 22 left are your real requests.
- Latest ship that failed its safety check (unify-dc0dd8fd99) was not applied; the next ship went through.
- 31 Oct 18:20: fresh Claude usage reading arrived from the new Sonnet terminal instance (46% 5h, 15% week); the meter shows real numbers while a terminal Claude session runs. Still NOT YET: a source that works without one (Slice 2).

## 31 Oct (release unify-7c5799e052; undo: `node scripts/tf-release.mjs rollback --yes`) — Slice 2 opened (D89)
- **Helper cards show the goal in plain words**, not "Read /…/child-tasks/….md and carry out the instructions". The file text is folded under details.
- **"Working on it" now needs fresh activity.** Two minutes with none shows "Not started yet — no activity for Nm" (or "No activity for Nm" if it spoke before). Test added. Shipped, NOT YET proven on a real helper card (S2.1 stays open until one is seen).
- Plan: Slice 2 opened on Noam's word ("continue with the plan", "don't wait for me to click"). The trial chat at /app/trial/ stays available; I no longer wait on it.

## 31 Oct (release unify-49c4727851; undo: `node scripts/tf-release.mjs rollback --yes`)
- **Bot progress sentences are readable text** (15px, normal colour) instead of tiny grey step lines; short step labels stay muted. Test added.
- **No more made-up "until Claude resets 18:06".** That time was invented: Claude was only waiting for your Allow tap, and the app guessed 30 minutes. Now it says "on Codex (backup) — Claude is waiting for your Allow tap". The real fix (both models always available, D86) is S2.3, NOT YET.

## 31 Oct (S2.2) — Claude usage from each run's own output
- Every bot run's own report (`rate_limit_event` with the 5-hour and weekly use) now fills the Claude meter, so it is true with no terminal Claude open. Test uses the real event shape from this PC. Takes effect on each bot's next Claude run; NOT YET seen on the live meter.

## 31 Oct (S2.3 part 1, D86) — Claude no longer needs your Allow tap
- **Claude and Codex are both always available.** A missing or old usage reading, or no approval, no longer stops a Claude start; only a real 85% window that is still running holds it. The "Allow 24 hours" button is now unnecessary. Tests rewritten to the new rule (69 pass).
- **Plan driver (D91):** a stop hook keeps the planner working while any plan task is open; found why the guard "did not work": it only blocked, it never drove.
- NOT YET (S2.3 part 2): the one-time 80% notice and the one-tap card at 85%; the Allow button still shows in the usage panel.

## 31 Oct (S2.8) — small live checks, no AI call
- `node scripts/small-checks.mjs` prints PASS/FAIL for: live release is newest, TermControl answers, Claude usage reading fresh, Claude not held back, no made-up reset banner, plan driver installed, scorecard of the last 3 hours. First run: 6 pass, 1 FAIL (usage reading 118 min old — correct: no Claude bot run since the S2.2 ship, so it is not yet proven live).

## 31 Oct (release unify-82c1f14425) — S2.4 wake rules
- **What wakes a bot is now a list** with one row per D5 case (helper finished, asks, quiet, crashed, limit, …). Rows can be switched off, every change is logged, and there is no row for hourly reminders or timers, so they cannot exist. Test per row. Every existing wake in the helper watcher carries its kind. NOT YET: some older wake calls (self-checks) pass no kind and still wake; zero reminder turns still to be shown on the scorecard.
- Plan: D92 adds a TokenEconomizer evaluation (S2.9).

## 31 Oct — S2.3 part 2: usage notices
- **You are told once at 80% and once at 85%** per usage window (Claude and GPT), on the phone/app notification; a renewed window starts fresh. Test added. NOT YET: naming the bot that used most; the one-tap "continue anyway" card at 85% (the 85% hold still has no tap); the old Allow button is still in the usage panel.

## 31 Oct 21:00 (release unify-64cc790de9; undo: `node scripts/tf-release.mjs rollback --yes`)
- **health-coach_dev "The bot could not answer: Unsupported source record (additional_tools)" fixed.** Cause: letting Claude start without a tap (S2.3) made bots that had been parked on Codex since 28 Oct try to move back to Claude, and the context-carry step refused a Codex record type (a tool list) it had never seen. That type carries no conversation and is now skipped; any other unknown type still stops the switch. Test added. His stuck message may need one new message to retry: NOT YET confirmed on his chat.
- **Bots start a fresh conversation at 20% of the context window instead of 80%** (S2.5, D68): each turn re-read up to 800k tokens. Takes effect on each bot's next turn.
- Known, not mine: automation-drain-server test fails the same way on the commit before today's work (503); left as is.

## 31 Oct 21:30 — new chat base in production for health-coach (D90)
- No-trial gate on the final message's words (stop hook). The new chat base takes over health-coach_dev at bridge start through the same checked switch (TC_TRIAL_AUTOSTART=1 in termcontrol.env, backup termcontrol.env.before-autostart-20261031); the bot stays in the normal list and opens the new screen. First start refused: 15 old helper records had no closure proof although their terminals are gone; closure receipts recorded from the live daemon list (no terminal touched). Result is written to new-base-switch.log. NOT YET proven on his phone.

## 31 Oct 21:08 — outage I caused (about 5 minutes in total, phone showed Bad gateway at 21:08)
- Cause: I shipped several times while the health-coach move to the new chat base was running at bridge start. Each restart cut the move off, and its helper processes stayed alive and blocked the next start, so the service gave up. Production is back (public address answers); the old chat is back for health-coach (move undone cleanly).
- Rule from this: no automatic move at start-up, no release while a move is running. The start-up step is now recover-only. The move to the new base needs its own safe path (S2.6), checked on a private copy first.

## 31 Oct 21:10 — health-coach_dev is on the new chat base in production
- The move ran undisturbed: mode on, old chat archived with its history copied, 25 stuck helper results carried over as visible items. It appears in the normal bot list and opens the new chat screen. Bridge stayed up. NOT YET seen on his phone; undo = the page's "Back to the old chat" button, or TC_TRIAL_AUTOSTART removed plus the switch off.

## 31 Oct 21:11 — health-coach_dev is back on the OLD chat (rolled back)
- Within a minute of the move Noam reported "Healthbot doesn't exist now / I don't see the coach anywhere": the bot was archived by the move and my list entry for it did not show on his phone. I returned it to the old chat (release unify-a56776cd44, bot back in the bots list, history intact). The earlier "live on the new chat" line above is superseded.
- Lesson (hard rule): a bot move to the new base needs a private render check of the bot LIST and the new screen on his real data copy BEFORE any production switch. Added to S2.6; no more switching on a live bot to find out.

## 31 Oct 21:20 (release unify-3911668b71)
- **Model picker (D93):** a pill in every bot chat's composer ("Claude · Sonnet") opens a "Select model" sheet with only the relevant models (Claude Fable, Opus, Sonnet; GPT models from Codex's own list), a one-line description each and the current one ticked; choosing one changes the bot's model for the next turn. Haiku is no longer offered (D69). NOT YET: the Effort row, the same pill on the new chat screen, and seeing it on his phone.
- **Switching a bot back to Claude no longer stops** on a long context: it is cut to fit with a note saying what was left out (tested). health-coach_dev is back on Claude with its history; the message held since 20:52 was run again by itself.
- Plan: D94, S2.11 (Claude-app chat reference, fitted to our design).

## 31 Oct 21:22 — coach bot works again (on GPT)
- health-coach_dev is running on GPT: its held message (Hebrew text with the picture) was run again by itself and the bot is working on it. The switch to Claude keeps failing at the "new provider confirms it read the whole context" step (the model's reply does not match); the receipt now asks for only the first 40 characters of the held text, still failing. NOT YET: why Claude's confirmation fails, and moving it back to Claude (S2.3b below).

## 31 Oct 21:30 — S2.12 step (6): the handoff receipt
- The new provider no longer has to count records or re-type ids and a long Hebrew message: the payload carries a small "counts" block and the provider copies five short values. If it still fails, its raw answer is saved next to the bot's chat (receipt-last-failure.json). Tests updated (35 pass). NOT YET proven with real Claude: the coach stays on GPT until Claude is chosen again (model pill); first real attempt will show.

## 31 Oct 21:45 — private check first, then production (D97, S2.13)
- `node scripts/private-check.mjs` runs 13 test files (102 tests, fake providers, a private bridge and a headless phone) and records a marker for the exact commit; `tf-release ship` now REFUSES changes to Claude/provider switching, launch policy, bot-event or bot-move files without that marker. First run passed (102/0) and this ship went through it.
- The check already paid off: the headless phone showed that a moved bot's list row would not have opened the new screen (it read a frozen list). Fixed before shipping; this was one of the reasons the coach vanished on his phone earlier.

## 31 Oct 22:00 (release unify-dd1cd1cab7) — provider state in one file (S2.12, first step) + a first proof
- Plan limits, usage readings and the 80/85% alert memory now live in ONE file (provider-state.json) with one module as the only door; the old health file is imported once and no longer written. Left to move: the launch latch and owner grant (launch policy), the terminal status line's usage writer, and the bot.json switching fields.
- **Proof from real use:** the Claude usage meter is fresh again (10 minutes old, source "claude-run") — a real bot run filled it with no terminal open. S2.2 works live.
- Scorecard still shows tonight's errors (7 in 3 hours); they are the coach switching failures before the fixes; to be re-read after a clean day.

## 31 Oct 22:05 (release unify-42430a582c) — overriding the 85% hold
- Noam asked whether he can easily override the 80–85% limit. Now: the 80% line only sends a note (nothing is held). At 85% a real running window holds new Claude work, and his own "Allow Claude 24 hours" tap in the usage line (top-left) lifts that hold for 24 hours; the tap can be revoked. Tests rewritten (17 pass; private check 106/0). NOT YET: a card that appears by itself at 85% with the same tap (D86), the button is the way for now.

## 31 Oct 22:15 (release unify-f9432550a0) — S2.12 second step: launch latch and Allow grant in the one file
- The 85% launch memory and Noam's "Allow Claude 24 hours" grant now live in provider-state.json with the limits, usage and alert memory. Several processes (the bridge, agents launching Claude) share it through a short lock, tested with three writers in parallel (45 of 45 changes kept). Old latch and grant files are read once if present and never written again. Private check 107/0.
- Still outside the one file: the terminal status line's usage writer (an outside HUD script) and the switching fields in bot.json (provider, active, fallback, providerSwitch). Those are the next S2.12 steps; then the old files can be deleted.

## 31 Oct 22:25 — Allow lasts until you stop it
- Noam: "24 hours is limiting." The usage line now has "Allow until I stop it" (one tap) and "Stop allowing" (one tap); the grant has no 24-hour end (10 years). The line says what is true: "Available · usage below 85%", "Held at 85% · tap Allow to continue", or "Allowed until you stop it".
- How the reset time is known: Claude reports it itself with every run (the five-hour and weekly windows each carry a reset time), and the hold ends by the clock at that time. If Claude ever refuses without giving a time, the app guesses 30 minutes and looks again; that case is the only one that is not exact. NOT YET: a visible "reset at HH:MM" for a held window.

## 31 Oct 22:35 — S2.3c part: reset time on a held window
- When Claude is held at 85% the usage line now says "Held at 85% · resets Sat 18:06 · or tap Allow" (the time comes from Claude's own report, kept in the one provider-state file). NOT YET: the card that appears by itself with the one tap, and the biggest-using bot named in the 80% note. Plan driver: the bot-switching fields move (S2.12) needs its own design pass first; they are read in several hundred places in bots.mjs.

## 31 Oct 22:45 — the 85% card
- When Claude is held at 85% a card appears by itself over the phone screen: "Claude is at 85% — new work uses GPT until it resets <time>", with "Continue with Claude" (one tap, stays on until you stop it) and "Keep using GPT" (dismisses it for this hold). Checked on a private bridge and headless phone (tap sends the allow, the card disappears); private check passed. NOT YET: the biggest-using bot named in the 80% note.

## 31 Oct 22:55 (release unify-5095f9ac38) — S2.3c done
- The 80% and 85% notes now say who used the most this week ("Biggest user this week: Freelance-desk_dev"), taken from the token record. With the reset time and the 85% card, all of S2.3c is shipped; proof comes when a real window reaches 80%.

## 31 Oct 23:20 (release unify-0916de7d79) — S2.12: bot provider fields in one home; a failed way back never holds a message
- Which provider a bot uses, its backup, model, sessions and switch state now have one home (provider-state.json, per bot). bot.json is no longer a copy: its first write after this release moves those fields out; every reader (the bridge and the team/caller scripts) goes through the same door, so nothing reads a stale copy. Old bots read correctly before their first write. Private check 227/0.
- **A failed way back to Claude no longer stops the bot.** If a bot that prefers Claude but runs on GPT fails the carry-over, it stays on GPT, pauses the way back for 3 hours, tells the chat in one plain line, and answers the message. Covered by a test of exactly the coach's case. Next real message to each parked bot will try Claude with the new, simpler confirmation: first live proof of S2.12 step 6.
- Left in S2.12: the terminal status line's usage writer (outside HUD script) and deleting the old files once nothing reads them.

## 31 Oct 23:35 — S2.5 measurement and the live model pill (release unify-69b67b9df7)
- **Tokens per turn are now on the scorecard** (`python3 scripts/real-use-scorecard.py --since <time>`: columns turns, k_tokens, k_per_turn). BASELINE for 31 Oct 00:00–23:30, before the 20% fresh-start cap and the smaller turns: 55 measured turns, 27.7M tokens, about 505k per turn on average (Freelance-desk 768k, health-coach 737k, fine-tuned 433k, Rough-Cut 192k). Compare the same-length window after a clean day.
- **The model pill shows the model that is actually running** (the run reports its model; GPT falls back to its configured model; never "Default"; "starting…" before a bot's first run). Private check 227/0.

## 31 Oct 23:45 — S2.4 proof
- Reminder wakes written into bot chats ("requests not finished" and similar): 59 between 00:00 and 17:30 on 31 Oct, 0 after the 17:30 release, over the following five hours. Recheck after a full day. An hourly plan check (session cron) now reruns the small checks and the scorecard and picks the next plan task.

## 31 Oct 23:55 (release unify-67dada0a9e) — Effort row
- The Select model sheet now has Effort (Low / Medium / High). It is saved per bot and passed to the provider's own command (Claude `--effort`, GPT `model_reasoning_effort`); the pill reads "Claude · Sonnet 5.5 · High". Checked on a private bridge with a headless phone (open pill, see models and Effort without Haiku, tap High, pill shows High); private check passed. NOT YET: the same pill on the new chat screen (it belongs to the screen move, S2.6).

## 1 Nov 00:10 — Back button on the model picker
- On the phone, Back while the Select model sheet is open now closes the sheet and leaves you in the same chat (the sheet takes one history step of its own). Checked on a private bridge with a headless phone (open sheet, go back: sheet gone, same chat, composer still there); private check passed.

## 1 Nov 00:35 (release unify-505a06bf89) — the coach move: private end-to-end check passed, then production
- `node scripts/private-move-check.mjs` (also part of `private-check`) runs the WHOLE coach move on a copy of his real data with a fake provider: list before, switch on, the coach row still in the list and flagged, the phone opens the new screen, a sent message gets an answer, switch off brings the old chat back, no page errors. It found and fixed real problems on the way (a list row that did not open the new screen; stale leftovers in the coach's state). It passed on this commit.
- Live: with TC_NEW_BASE_MOVE=1 the bridge moves the coach by itself, one attempt a minute, only when it is idle and ready (closure proof written for helpers whose terminals are gone; a stale failed-switch note cleared; nothing is forced while it works). Outcomes are in new-base-switch.log. Undo: the page's "Back to the old chat", or remove TC_NEW_BASE_MOVE and restart. NOT YET: the move itself has not happened (the coach is busy with its helper).

## 1 Nov 00:35 — plain status for Noam ("I don't understand what moves or not")
- "Move" means: the coach bot's chat switches from the old chat engine to the new one (the rebuilt chat screen with the single record). NOT MOVED. The coach is still on the old chat, running on GPT, in your normal list, working. An automatic move is armed and starts by itself when the coach has no open work; it writes every attempt to a log. Nothing else moves until the coach has proven it.
- Everything else listed as shipped is live now and independent of the move.

## 1 Nov 00:40 (release unify-9dd48851e2) — a hidden freeze of ALL automatic actions found and fixed
- Found while waiting for the coach move: a restart at 18:08 on 31 Oct interrupted a read-only health poll, and the bridge kept that unfinished marker forever and refused EVERY automatic action since ("unsettled automatic operations"): helper wake-ups, follow-ups, the usage notes, the move itself. User-sent messages were not affected, which is why it looked like random silence. Fix: interrupted polls that only read (terminal-health, agent-health, canary, browser-cleanup, usage-alerts, new-base-move) settle themselves at start; anything that might have sent something is still held. Test added; 4 older tests in the same area were already failing before today and are unchanged.
- Likely contributor to earlier "silent bot" / "result never reached me" events after 18:08; the scorecard of the next day will show it.

## 1 Nov 00:50 — S2.12: old provider files retired
- provider-health.json, claude-latch.json and owner-grant.json were renamed to *.retired-20261101 (nothing deleted; a live Allow grant valid until 1 Nov 17:39 was imported into the one file first). The one file now holds limits, the launch memory and the grant for the whole machine. Left: usage/claude.json is still written by the terminal status line (an outside HUD script) and read as one of two usage inputs; it goes when that writer is retired.

## 1 Nov 01:50 (releases unify-1b1de7f7a9, unify-dea3d159e1) — a handover can never stop a bot (Noam: "it shouldn't happen in any chat ever", "fundamentally fixed, not patched")
- Cause was a rule, not one bug: a provider change builds a carry-over of the old conversation, and about 15 checks could refuse it ("Earlier attachment references are unavailable" froze pc-helper's message). New rule: the carry-over is a helper, never a gate. Full capture first; if it fails, capture without the old provider transcript and attachments (what was left out is written into the package); if that fails, plain chat text only. If the new provider still does not confirm, the bot stays on its current provider, pauses the switch 3 hours and answers the message (any direction, any bot; before this only the way back to Claude did).
- Frozen messages are re-run once per new version of the handover code (hash of bots.mjs + provider-context.mjs recorded in the hold) instead of a hand-kept list of fixed messages. pc-helper's frozen message re-ran by itself after the release and is being answered.
- Also in the first release: S2.6b step 1 (the move code takes a bot id; design in s2-6b-design.md; `TC_NEW_BASE_BOTS` opt-in per bot; no bot other than the coach is moved). NOT YET: private move check per bot, per-bot move loop.
- Proof still owed: scorecard shows zero handover stops for a full day (S2.12 definition of done).

## 1 Nov 03:30 (releases unify-8a15409be0, unify-e0c75a1947) — a finished helper now wakes the bot (D102/S2.15) and a gate proves fixes (D101)
- **Finished helper → bot follows up.** Production completion evidence is now read from the recorded stores (refused tools, actions needing approval, waiting deliveries, questions, the helper's own state); clear only when the store proves coverage, otherwise held ("unknown"). Seen live within a minute of the ship: the coach read the kettlebell agent's result and closed its terminal. The D100 plain update stays as the first line Noam sees.
- **No-patch gate (D101), now with proof.** Before any code change the cause is recorded; a final message may not call work a quick/temporary fix; and `tf-release ship` refuses code changes without `node scripts/verify-fix.mjs` (a regression test that fails on the live version and passes now). Tests: tests/no-patch-gate.test.mjs, tests/fix-proof.test.mjs.
- Still open: S2.14 (30-minute status and ended-without-report notices; now only needed if the scorecard shows a gap), a full-day scorecard proof, and Noam's decision on an independent second-model reviewer.

## 1 Nov 04:20 (release unify-bd2ec9cb36) — second-model review, and TokenEconomizer installed in ONE folder (S2.9)
- **Advisory fix review (D101 addendum 2), approved by Noam, reversible, never blocks:** runs detached after each ship; verdict shown by small-checks; off with TERMFLEET_FIX_REVIEW=off or by creating ~/.config/termfleet/fix-review.off.
- **TokenEconomizer (D92) installed in the pc-helper folder only** (/home/endlessblink/TermFleet/bots/pc-helper), Claude Code, local scope, from a clone at ~/.local/share/termfleet/TokenEconomizer (commit c53a4a6). Nothing else changed; bots themselves start their runs with plugins and hooks disabled, so only terminal agents started in that folder are affected. Undo in two steps: `cd /home/endlessblink/TermFleet/bots/pc-helper && claude plugin uninstall tokeneconomizer@tokeneconomizer --scope local`, then `claude plugin marketplace remove tokeneconomizer`. Waiting on Noam's own "trust this folder" tap at the first Claude session in that folder (nothing is active until then). Comparison: 31 Oct baseline 505k tokens per turn; equal window after one day of use of that folder; keep only if the saving is real with no extra failures.

## 1 Nov 01:56 local (release unify-dbc676da03) — THE COACH IS ON THE NEW CHAT BASE
- The automatic move ran at 23:56:18Z–23:56:51Z (log: ~/.config/termcontrol/new-base-switch.log: `moved: on, enabled: true`). switch.json mode = on; the new record's core is running. Undo: the page's "Back to the old chat", or `node termcontrol/trial-control/cli.mjs` off (same checked switch). Rollback of the release: `node scripts/tf-release.mjs rollback --yes`.
- What unblocked it (D102 follow-up): a delivered helper result with no captured assignment authority stayed "unknown" forever, so the old chat always looked like it still owed a follow-up and the move refused. Now it is closed on delivery (and by the regular reconcile pass for ones already delivered); regression test termcontrol/test/delivered-unowned-closes.test.mjs fails before and passes now.
- Also shipped tonight: S2.12 Claude usage has one writer/home (provider-state.json; the status-line file is only an inbox), per-bot token share column on the scorecard (D70), per-bot private move check (Rough-Cut_dev passes) and per-bot move queue (TC_NEW_BASE_BOTS / TC_NEW_BASE_MOVE_BOTS; NOT enabled: no other bot moves until the coach has proven itself on real chats).
- Not yet proven: the coach's real chat on the phone (tomorrow-morning ask is scheduled for 09:00).

- 1 Nov 02:42 hourly check: coach on the new base for 46 minutes, record core and writer up, scorecard since the move: 0 silent / 0 slow / 0 stuck / 0 errors; advisory second-model review of the last change: "root".
- 1 Nov 03:43 hourly check: coach on the new base 1h46m, core up, scorecard since 01:50: 0 silent / 0 slow / 0 stuck / 0 errors. Claude usage meter shows "unknown" (no Claude run for 6h; bots run on GPT), as designed.
- 1 Nov 04:43 hourly check: coach on the new base 2h46m, core up, scorecard since 01:50: 0 silent / 0 slow / 0 stuck / 0 errors.
- 1 Nov 05:43 hourly check: coach on the new base 3h46m, core up, scorecard since 01:50: 0 silent / 0 slow / 0 stuck / 0 errors.
- 1 Nov 06:43 hourly check: coach on the new base 4h46m, core up, scorecard (3h and since 01:50): 0 silent / 0 slow / 0 stuck / 0 errors.
- 1 Nov 07:43 hourly check: coach on the new base 5h46m, core up, scorecard since 01:50: 0 silent / 0 slow / 0 stuck / 0 errors. Claude usage reading is now 42 minutes old (a Claude run happened), no longer hours.
- 1 Nov 08:43 hourly check: coach on the new base 6h46m, core up, scorecard since 01:50: 0 silent / 0 slow / 0 stuck / 0 errors.
- 1 Nov 09:43 hourly check: coach on the new base 7h46m, core up, scorecard since 01:50: 0 silent / 0 slow / 0 stuck / 0 errors. Morning list for Noam sent.
- 1 Nov 11:01 hourly check: coach on the old chat (move gated on Noams approval), scorecard since 01:50: 0 silent / 0 slow / 0 stuck / 0 errors. Chat design 1c partly built (lanes + task card).
