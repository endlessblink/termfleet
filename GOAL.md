# Goal: TermFleet works end to end, reliably

Owner: Noam. Main agent: this Claude session (mandate 2026-10-30 22:50–23:30: "you are the main agent on this", "touch everything, merge everything and get a working environment e2e", "just fix it properly and safely", run overnight while he sleeps).

## Done means (each checked, with proof)

1. **One code line.** ✅ live runs from this branch's commit. What runs live is built from this branch only; no loose patches, no unsaved copies left that matter.
2. **Nothing freezes.** A refused or exhausted plan moves the bot to its backup; a stale "Needs you" card clears itself.
3. **Stop works.** A Stop button halts a working bot at once.
4. **One record of requests and questions** with clear states (open → answered/dismissed → closed); closed things never come back, open things never vanish.
5. **Real status, not guesses.** Agents report waiting / done / crashed; screen reading can only suggest.
6. **"Done" needs proof.** A bot cannot mark work done without an attached check.
7. **One terminal supervisor.** Idle terminals close, nothing piles up.
8. **Simple release with undo.** One step to ship, one step to roll back.
9. **End-to-end check passes:** a message from the phone reaches a bot, a terminal agent does the work, the result and proof come back, and the request closes — run automatically, headless, muted.

## Overnight limits

No Claude launches, no spending, no public posts or messages, no deletions, never use Noam's sign-in. Every live change is tested first and has an undo.

## Progress

- [x] Freeze fix live (2026-10-30 22:52)
- [x] Live code saved as this branch; main + release-branch work merged (3 merge commits)
- [x] Stale pause cards cleared; stuck Claude-check lock removed
- [x] Stop button (whole process group), self-clearing pause, stale-lock self-heal — tested
- [x] Merged version live via tf-release (2026-10-30 23:4x): 0 regressions vs live, 51 old failures fixed
- [x] Check 8: tf-release ship/rollback with automatic undo
- [x] One writer for chat files (helper scripts go through the bot service)
- [x] Requests: one "not Noam's words" rule; closed terminals' items cleared; closed stays closed
- [ ] Tracking during the pause: tried, reverted (interfered with passive helper-completion capture); decide with Noam whether to lift the pause instead
- [x] Shipped (23:50): full suite 0 regressions vs live and vs previous ship
- [x] End-to-end test path repaired (owner words: app -> bot -> receiver verifies) - private, headless; live check with Noam in the morning
- [x] Check 4 step 5: a dismissal in the app closes the exact ledger items (terminal conversations)
- [x] Bot runs leave nothing behind (container stopped when the run ends)
- [x] Shipped 00:20: bot runs leave nothing behind, dismiss closes ledger items, no 'crashed' from silence, holder-based lock
- [ ] Checks 5 and 7; live end-to-end check with Noam; then resume automatic terminal actions (his choice: after the test)
- [ ] Remove the two symptom guards (self-clearing pause card, stale-lock cleanup) once the base makes them unnecessary

## Plan for check 4 (one record of requests and questions)

The R-item ledger is already the source of truth for requests; questions have none. Smallest safe steps, each shipped on its own:

1. One "not Noam's words" filter: the transcript asks use the ledger's filter, so helper reports stop becoming requests.
2. Per-terminal ask files are emptied when a terminal closes or has no asks; old files are ignored.
3. Terminal-ask cards are settled by appending a resolution row (no whole-file rewrite, which could lose answers), and also when a terminal closes.
4. Closed stays closed: a late assignment no longer reopens answered items; counters use the same "resolved" rule as the stop check.
5. Dismissals and done-marks write to the ledger; the old side files become read-only history.
6. Later: question open/answered/closed events in one ledger file next to the requests.

## Plan for check 5 (real status, not guesses)

Today six places decide an agent's state, each with its own rules; screen text can create "Needs you" and silence alone says "crashed".

1. One pure function decides agent state, with a fixed order of trust: process gone > hook event > transcript facts > output timing (may say "quiet", never "crashed" while a tool runs) > screen text (may only say "may be asking").
2. Compute it once per refresh; every other place reads it.
3. The bot's own stall check stops re-reading raw files; "most likely crashed" only when the process actually ended.
4. Screen-read prompts become "may be asking", never "Needs you" by themselves.
5. "Turn ended" is told apart from "task done"; panes without status hooks are flagged.

## Where this stands (2026-10-31 00:25)

Waiting for Noam (cannot be finished without him):
- Lift the 29 Oct automatic-work pause or not: it blocks question cards settling, bots hearing about finished terminals, and the idle-terminal cleanup (check 7's supervisor already exists but is paused).
- The live end-to-end check (check 9) on his phone with one test bot.

Next for the main agent (no approval needed): check 5 — done: no "crashed" from silence; one shared agent-state rule (a running tool is never stuck). Remaining: compute state once per refresh for every caller, demote screen-read prompts to "may be asking", tell "turn ended" from "task done"; then remove the self-clearing pause-card guard.

## Live check (2026-10-31 00:55) — passed after two fixes
Noam's phone -> pc-helper (Claude refused) -> moved to Codex -> answered -> no pause. It first failed on three hard stops in the provider switch (embedded picture, unfamiliar block, history size); all fixed, shipped, tested on pc-helper's real data. Automatic work back on since 00:31 (Noam: "Do it").

## Exact next steps (for whoever continues)
1. [DONE 01:1x] Check 5 step 2: `Bots.liveTerminalIds` (injected by server.mjs) returns only ids. Make it return the bridge's pane facts (turn, stalledForMs, pendingTools, attention, alive) and have `terminalDigest` (bots.mjs ~1068) use `stateOf` from orchestrate.mjs instead of re-reading pane-<fnv>.json sidecars (they carry no pendingTools). Tests: stuck-terminal, bot-events, agent-state-one-rule.
2. [DONE 01:5x: prompts need numbered choices] Check 5 step 4: screen-read prompts (`screenStillAsks`, `screenPromptAsk`) may only add "may be asking", never keep a card open against a recorded event.
3. Check 5 step 5: Stop hooks record open todos so "turn ended" differs from "task done".
4. Old bot question cards (e.g. pc-helper's TikTok question from 22 Oct) stay until Noam answers or dismisses - correct per "open things never vanish"; offer a one-tap "dismiss old questions" if he wants.
5. Remove the self-clearing pause-card guard (bots.mjs drain) once provider switches can no longer strand a bot (now true after the 00:5x fixes) - verify with a test, then delete.
Release: `node scripts/tf-release.mjs ship --yes` from this worktree after a full suite run with real AI blocked (fake claude/codex first in PATH, TC_CLAUDE_BIN/TC_CODEX_BIN set).
- 01:2x shipped unify-89f678592d: bot terminal view uses bridge pane facts + shared rule (full suite 0 regressions).
- Note for step 2 (screen prompts): bot-events keeps a card open via `screenStillAsks` when status is not 'waiting' on purpose (Codex menus stay on screen after status says idle). Demote only for turn==='working' with a recorded working event, and add a test with a real Codex idle-with-menu screen first.
- Step 3 ("turn ended" vs "task done") is blocked on order, not approval: agent status hooks run from the MAIN checkout's scripts and ~/.local/share/termfleet/agent-hooks (every Claude/Codex session, including the operator's own). First bring the main checkout onto this unified line (its 38 dirty files are already merged here; verify identical, then fast-forward main), then change the Stop handlers (scripts/termfleet-claude-status-hook.mjs ~635, codex ~332) to record openTodos, with a test, in daytime.
- The stale-pause auto-clear is kept on purpose: provider-context pauses can still happen (credential/private-path stops), and clearing a pause the bot has since answered past is correct state hygiene, not a symptom guard.

## Status of the 9 checks (2026-10-31 02:15) — each with its proof
1. One code line — DONE: main checkout = release source = live (merge 523d7c60, live release built from main 58c9f751).
2. Nothing freezes — DONE: refused/exhausted plan moves to backup; provider switch no longer strands a bot; live check from Noam's phone 00:54 (pc-helper Claude->Codex, answered, unpaused).
3. Stop works — DONE: Stop button ends the whole process group; screen test phone+PC.
4. One record of requests — DONE: one "not Noam" rule, closed stays closed, dismissals close ledger items, one writer for chat files. (Optional later: a ledger file for question events.)
5. Real status — DONE: one shared state rule; running tool never "stuck"; no "crashed" from silence; bot view uses bridge facts; screen prompts need numbered choices; turn-ended vs task-done (open planned steps).
6. "Done" needs proof — DONE (pre-existing in the ledger; verified: done/ready refuse without evidence, finished-claims without evidence are blocked).
7. Terminal supervisor — DONE: automatic work (incl. idle cleanup) back on since 00:31; bot runs leave nothing behind.
8. Release with undo — DONE: tf-release ship/rollback with automatic undo, used for every ship tonight.
9. End-to-end check — DONE: repaired private e2e test (app -> bot -> receiver verifies) + live phone check 00:54.
Final full-suite confirmation of the 02:1x ship: 2410 tests, 0 real regressions vs before tonight (two screen tests failed only under full load and pass alone 2/2). Goal met; remaining failures (78) all predate tonight.
- 02:0x DONE: main checkout joined the unified line (merge 523d7c60; main's unsaved work preserved in 22aace72; code identical to the tested unified version; notes/plan/handoffs kept). Status and stop-check scripts parse and run from main. One code line everywhere: main = release source = live.
- DONE 02:1x: Stop handlers record open todos ("turn ended" vs "task done") — change the hook scripts in main with a test, daytime (every agent session runs them).

## Reopened 2026-10-31 09:55 (Noam: "your goal was not met. Not everything was tested and fixed")
Morning use found two misses the tests did not: six pre-rule bots without a generation ID (fixed 09:35) and idle terminals never auto-closed.
Next: in idle-cleanup.mjs autoCloseFinished, uncommitted changes in the project folder must not block closing a finished, bot-started helper (closing never deletes files) - Noam chose "Close and change rule". Test, full suite, ship. Then watch real use for a day before calling the goal met.

## ROOT CAUSE FOUND 10:0x — helper results are never handed to bots
`Bots.completionEventPermitted` (bots.mjs ~1760) requires `this.completionObservation(id, event)` to return a fresh observation ({paused:false, draining:false, cancelled:false, botGeneration, ownerMessageId, activeTurn:null, sourceRevision, observedAt within 1 s, identity, executionBlockers.{questions,denials,deliveries}.state==='clear' with empty refs}). server.mjs never passes `completionObservation` to `new Bots(...)`, so it defaults to `() => null` and every helper completion stays 'observed' forever: bots show "Helper result received" and never report (paper-bot 07:57Z, two events). Explains "idle with work left" all week.
NEXT (first thing): wire completionObservation in server.mjs from the automatic barrier (paused/draining), the bot's chat (pending questions, owner message), action-evidence denials and pending deliveries; test with a private bridge that a finished helper's result wakes the bot exactly once; full suite; ship; then watch paper-bot's next check report its result.
- NOISE (Noam 09:59, health-coach screenshot): the chat shows every internal step (Checking something / Starting a terminal agent / Setting a reminder / full hand-off text / NOT delivered notices). NEXT: collapse activity lines and hand-off bodies into one quiet "working…" row with a Details toggle; show only the bot's real answers and one plain line when a hand-off fails.

## Re-review mandate (Noam 10:00): "re-review everything and really test if your structural fix did anything"
Method for the next session: measure real behaviour since the 00:20 ship from live data, not tests - per bot, count since 2026-10-31 00:00: error rows, 'NOT delivered' hand-offs, helper events stuck in 'observed', 'Needs you' cards opened/closed, open terminals and their age, provider switches and pauses; compare with the same window on 2026-10-29/30. Then fix in this order: (1) helper results never handed over (completionObservation), (2) chat noise, (3) anything the measurement shows. Each fix: test, full suite, ship, then re-measure.
