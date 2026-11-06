# Dropoff — 2026-11-06 — in_progress — TermFleet plan continuation from S2.36

Noam explicitly approved this handover with a button ("Yes, hand over", 6 Nov 2026, after the question "Start a fresh TermFleet instance to carry the plan on, from S2.36 onward, with a full handoff?"). It is a same-provider (Claude) successor. This handoff grants no other permission: nothing here authorises a commit, push, release, keeper/daemon stop, spend or public post. The earlier root `HANDOFF.md` (4 Nov, reliability/completion-evidence work) is a different, still-valid record: keep it, read it, do not overwrite it.

## Original requests, in Noam's exact words (this session, in order)

1. R-24562..64: "how complex would it be to implement the deepseek super agent framework reliably in termfleet - model agnoistic. e2e? reserach online what is the deepseek super agent framework - and give me a perplexity prompt I can run to expand everything"
2. R-24565: "<medium.com link> - I mean this" (the Medium article by UdaykiranEstari on DeepSeek's super agent; Medium blocks automated reads, so the article itself was never read)
3. R-24566: "will implementing this help with termfleet issues like token expanditure, agents getting dissconnected from terminals and general non reliability and quality?"
4. He pasted the Perplexity result (R-24567..72, the risk list).
5. R-24573: "so what are the benefits of deepseek super agent?" then R-24574: "but I already supervise one agent in the agent tab"
6. R-24575: "so check it" (check the four Super-agent ideas against the agent tab)
7. R-24576: "right now the issues are what I outlined, agents getting dissconnected from tterminals - not updated when terminals finish, not sending messages to terminals etc"; R-24577: "and also bleeding tokens"; R-24578: "and losing context in long running chats"
8. R-24579: "check if there is an alternative better finetuned framework that we should adopt or borrow from"
9. R-24601..08: "should we borrow all of this? ... this is covered by tasks in master_plan.md? anything must be structural and fix the issue e2e and no patches at all"
10. R-24609: "One gap I found: nothing in the plan controls the agents' own compaction. ... so lets add this e2e in a structural way" and "shouldnt this [DeepSeek follow-up delivery and quiet background fixing] be at the end of the plan though?"
11. R-24610: "so what should we work on to get termfleet usable faster but not skip anything that makes it fully reliable?"
12. R-24612..17: the six-step order, "can you add this as a task lane in watchpost?"
13. R-24664: "why not create a task lane here?" (screenshot of Watchpost Flow tab, empty because the active project there was imaginebox)
14. R-24665: "so all other agents will know exactly what is the order of the tasks"
15. R-24666: "the tasks live both in master_plan.md and reflected in the sql lite db?"
16. R-24668: "restarted it"
Standing steering from earlier in the project that still governs: "i dont want to stop until the plan is finished" (plan driver, D91); "No trial! Only production!" (no-trial gate D90: never offer a test/trial/"try it"; ship, then check yourself with `node scripts/small-checks.mjs` and the scorecard); "only fundamental fixes", "anything must be structural ... no patches at all"; "do we need a gate that will force you to actually validate what you say?" (S2.36).

## Goal and definition of done

Goal: make TermFleet reliably usable. His named pains: (a) agents not told when a terminal finishes, (b) messages to terminals not arriving, (c) agents disconnected from terminals, (d) token spend ("bleeding"), (e) context lost in long chats and by the agents' own compaction. Fix them structurally and end to end, in this order (now recorded in the plan as RELIABILITY PATH 1/6..6/6 and as dependencies):
1. S2.35 + S2.31 delivery base and assignment contract (an interrupted delivery must never pause all automation)
2. S2.25 durable event log (who is owed a report is computed from a record)
3. S2.39 keep terminal work connected until the checked answer reaches the right chat
4. S2.38 proof before "done"
5. S2.22 -> S2.24 -> S2.5 token cuts (one prompt builder, separate state stores, then smaller turns)
6. S2.40 compaction control
Last, deliberately: S3.1 (DeepSeek ideas: follow-ups straight to the right worker; quiet background reproduce-and-fix in watch-only mode).
Done for each task means the task's own proof (written in tasks.md) plus a seen-proof or scorecard reading from his real chats. "Tests pass" alone never counts (project CLAUDE.md, "Fixed means fixed in Noam's real chats").

## What was done this session, with evidence

Research (no code):
- DeepSeek Super-agent = design essay "Exploring Super-agent Design: Towards a More Autonomous Agent System" (31 Oct 2026) + MIT research prototype github.com/deepseek-ai/dsh-superagent-prototype on deepseek-ai/deepseek-harness (Cordis plugin runtime). Two layers: a resident Router that talks to people and dispatches, and isolated Workers that do the work; triggers filtered by a code fast path then an LLM slow path; Thread subscriptions deliver follow-ups straight to the Worker; independent Watchdog; compute/state/environment split. Ablation (synthetic, scheduling only): 12.4/15.7 min vs 20.4/29.5 min for one session, but 23.2M vs 6.1M cache-read tokens. Prototype does NOT implement the essay's cloud loop, local daemon or progress-aware watchdog. Sources: agentspulse.github.io tutorial, mindstudio.ai, startupfortune.com, dealroom, plus Noam's pasted Perplexity result.
- Alternatives surveyed (awslabs/cli-agent-orchestrator Apache-2.0; Agent Orchestrator Apache-2.0; Bernstein Apache-2.0; Emdash Apache-2.0; Claude Squad AGPL-3.0 = ideas only). None is a better base than TermFleet's own PTY daemon. Ideas worth borrowing, folded into EXISTING tasks (sunset rule S2.29a: retire an old mechanism before adding one): Bernstein's no-AI scheduling and replay journal outside agent memory (-> S2.25/S2.5); Agent Orchestrator's crash restart and routing CI failures back to the producing session (-> S2.39/TF-WP-03); AWS CAO's role-based tool limits (-> an "allowed actions" field on the assignment contract S2.31); DeepSeek's task record (-> Work Order). Licence rule used by the repo (docs/borrowed-ideas.md): rebuild from the idea, never copy code.
- Agent-tab check (read-only subagent): Work Orders exist in code (termcontrol/bridge/work-order.mjs); direct follow-up delivery partial; quiet background fixing absent; watchdog exists (watchdog.mjs, 15 min, flags only, restarts nothing). Weakest links found: finish signal is a poll that can be missed ("a hook can be missed", session-status.mjs:177); terminal writes are never retried (send.mjs:29-36) so delivery is not acceptance; the keeper daemon runs old code until reboot; bots restart fresh at 20% context (bots.mjs:118-120); each turn re-sends brief + memory (6000 chars) + Work Order; handover carries 12 messages x 1500 chars; hourly stall wakes once burned tokens (now daily); agents' own compaction is not controlled, only measured. Held mid-turn Codex messages were 37% of Codex tokens (held-messages.mjs:1-4).

Plan changes (all through the plan door, never by hand; `node scripts/plan-door.mjs check` passes, "plan file and MASTER_PLAN.md match the current committed database generation"):
- Added S2.40 (compaction can never lose what the record holds) and S3.1 (DeepSeek ideas, opened only after Slice 2).
- Notes "RELIABILITY PATH n/6" on S2.35, S2.31, S2.25, S2.39, S2.38, S2.22, S2.24, S2.5, S2.40.
- Notes "DEPENDS ON ..." on S2.25 (S2.35, S2.31), S2.39 (S2.25), S2.38 (S2.39), S2.22 (S2.38), S2.24 (S2.22), S2.5 (S2.24), S2.40 (S2.5).
- Generator change so those notes become the Deps column: `scripts/lib/plan-generate.mjs` now has `depsOf()` and passes it into each row (was a hardcoded "-"). Test added at the end of `termcontrol/test/plan-generate.test.mjs`. Evidence: `node --test` on plan-generate, task-door, plan-door-cli = 10/10 pass; Watchpost's graph for termfleet (`/api/beads/graph?cwd=...`) shows the links S2-35/S2-31 -> S2-25 -> S2-39 -> S2-38 -> S2-22 and S2-5 -> S2-40.
- Notes on S2.35 and S2.36 recording the live checks below.

Live state checked 6 Nov after Noam restarted the app:
- Machine rebooted 07:36; the old keeper daemon was already gone (so no keeper interruption was needed); Noam relaunched from the dock; `node scripts/termfleetctl.mjs status --json`: daemon reachable, one live session (the "imaginebox" Codex pane, a Blender production-workspace job for Noam, restored from its saved session and continuing). `npm run doctor`: daemon matches installed release 008c5434...; three warnings (TC-054 and TC-055 say built daemon older than source; session-registry note).
- `node scripts/small-checks.mjs`: 8 pass, 1 FAIL = "Claude usage reading is fresh (under 30 minutes): 3269 min old". Scorecard line: Things Noam would have hit: 0.
- Automation is NOT paused: no `~/.config/termcontrol/automatic-actions.paused`. One old pending record `~/.config/termcontrol/automatic-operations/468b215f-ee05-471b-aaea-b3dad2a11760.pending.json` (a held delivery, 4 Nov 00:14, legacy aggregate with no matchable receiver reference) stays labelled "uncertain"; by design (automation-pause.mjs `hardReason`) it is never replayed and does not stop other automation. 52 delivery/pause tests pass (automation-pause, automatic-delivery-receipts, delivery-reconciliation, held-quarantine, held-integrity).
- Claim gate (S2.36) is installed and fired twice this session; its 14 tests pass (claim-gate.test.mjs, unproven-claim.test.mjs).

## Request-ledger state (termfleet-asks)

Answered/done: R-24562..R-24579, R-24601..R-24610, R-24612..16, R-24665, R-24666, R-24668, R-24575 (done). Partial (open parts named): R-24617 and R-24664 = "a dedicated lane of its own": lanes in Watchpost come from the plan's section headings (lane = text before " — "), the plan door cannot create sections or move tasks, and copying the six tasks into a second lane would break the one-source-of-truth rule S2.32. The order is visible on the existing tasks and as dependency links instead. If Noam still wants a literal lane, it needs a new "add section" capability in the plan door (scripts/plan-door.mjs, termcontrol/bridge/task-door.mjs `addTask` requires an existing section) — ask him before building it.

## Files touched (uncommitted)

`git status` shows modified: `MASTER_PLAN.md` and `openspec/changes/rebuild-termcontrol-message-core/tasks.md` (both GENERATED from the plan database by the door; never hand-edit), `scripts/lib/plan-generate.mjs`, `termcontrol/test/plan-generate.test.mjs`. New: this file. Plan database: `~/.local/share/termfleet/plan-tasks.db` (the only source; MASTER_PLAN.md and tasks.md are views). Nothing is committed; Noam has not asked for a commit. Untracked pre-existing items to preserve: .backups/, .pause-ship.sh, .ship-when-calm.sh, .watchpost/, .worktrees/, docs/design/built/, docs/design/chat-mockups-v2/finished-blocked-rows.standalone.html, docs/design/chat-mockups/, docs/design/termcontrol-chat-rebuild-2026-10-31/, docs/proofs/, live.json.

## Decisions and why

- Do not adopt any outside framework wholesale; borrow ideas only (all rivals are tmux/worktree based; TermFleet's PTY daemon is stronger; sunset rule).
- DeepSeek follow-up delivery and background fixing go last (S3.1) because they add mechanisms without fixing the disconnects.
- Order of work is the six-step reliability path above (foundations before tokens, tokens before compaction; chat-look tasks S2.11/S2.16/S2.17 and S2.28 deferred).
- Order expressed as `DEPENDS ON` notes -> Deps column, not as a new lane.

## Rejected approaches

- Hand-editing MASTER_PLAN.md (alarm; generated). Creating a duplicate "reliability lane" of copied tasks. Copying code from AGPL Claude Squad. A live provider test: Noam's global rule forbids live cloud-LLM calls on his accounts; only local Ollama for tests, and `small-checks` was used for the live read.
- Replacing the keeper daemon to go live: moot (reboot already did it); do NOT stop daemons or kill terminals without his approval; `npm run stop:all` is the only sanctioned way (docs/runtime-truth.md section 2).

## Open problems

- S2.35 stays open: needs proof read from his real chats that an interrupted delivery settles itself; the leftover 4 Nov record is a legacy aggregate. Installed commit 222c2549 notes (tasks.md S2.35) say future registration-only scheduler parents need per-effect journals.
- S2.36: the replay of the old false claims is only partly tested ("ship worked after a failed check" has a test; the "not accepted reading of PLAN-0301" replay and the "nothing deleted needs the archive file read back" rule have none). Next code step: add those two tests/rules.
- S2.2/S2.12: Claude usage reading 3269 minutes stale (small-checks FAIL).
- The Medium article was never read (bot check); the Perplexity result was the substitute.
- The no-trial gate fires on the word "trial" or phrases like "day of real use"; never offer Noam a test.

## Running processes, services, constraints

- TermFleet desktop app and keeper daemon are running on release 008c543417a7-... (installed, aligned). One live terminal: Codex "imaginebox" (Blender work for Noam, do not interrupt it). Watchpost on http://localhost:6010 (pass `cwd=$(pwd)`). Plan driver (D91) is currently PAUSED by me with a reason; run `node scripts/termfleet-plan.mjs resume` first.
- Hard rules: never take over his screen (no headed browser, no `tauri dev`); no live cloud-LLM calls on his accounts; never tell him to run commands; plain 1-3 sentence final messages; say up front whether an action kills terminals; answer him through AskUserQuestion only; use `termfleet-child spawn` never tmux; work on main, no branches; no commit/push without his word; `ctx_*` tools for reads/searches/shell; code edits are gated (run `termfleet-sure "<five points>"`, then `node scripts/termfleet-plan.mjs <task id>`, then `node scripts/termfleet-plan.mjs cause "<cause>" "<rule replaced>"` before the first edit; the format-on-edit hook can reshape whole files, prefer surgical edits); ledger commands: `termfleet-asks answered|partial|done` (done needs a path or link as evidence; partial needs `--open "<what remains>"`).
- Context-fill auto-handover is disabled by his global rule; this handover exists only because he approved it by button.

## Authorization record

- Granted, this session only: the handover itself (button answer, 6 Nov). Earlier button answers: "Yes, build it" (plan generator dependency change), "Replace it now" for the terminal service (moot, reboot already replaced it; do not reuse it as permission to stop anything), "Yes, replace it now" earlier (same, moot). Nothing was granted for commits, pushes, releases or spending. Nothing revoked.

## Exact next steps

1. `cd /media/endlessblink/data/my-projects/ai-development/devops/termfleet && node scripts/termfleet-plan.mjs resume && git status --short | head` (first command).
2. Continue S2.36: add the two missing replay tests/rules, run `node --test termcontrol/test/claim-gate.test.mjs termcontrol/test/unproven-claim.test.mjs`, then record a plan note via `node scripts/plan-door.mjs note S2.36 "..."` and `node scripts/plan-door.mjs check`.
3. Then follow the reliability path: S2.35/S2.31 live proof, S2.25, S2.39, S2.38, S2.22/S2.24/S2.5, S2.40 — each: diagnose the first broken transition, structural fix, small checks + scorecard + seen-proof, then plan note. Check `npm run issues -- check` / `list` before any bug-class change.
4. Report to Noam in plain words, and ask before any step that kills terminals, commits, or installs.

## Addendum (later on 6 Nov): the handover could not be started, and Noam's correction

- `termfleet-child spawn --dropoff` failed ("cannot identify your TermFleet card": the author session ran outside a TermFleet pane). The helper form (`--task-file`) failed too: TermFleet reported "not listening" (`termfleet-child status`: listening false, listenerAgeMs about 93,000,000 = 26 h), although the app was running and sampling (desktop-samples-2026-11-06.tsv current to the minute).
- Noam answered the question "How should the plan carry on?" with "Fix the spawner first", then interrupted a read-only diagnosis with: "wait no patching! fix this strcuturally" (R-24672, R-24673). So: no rebuild/relaunch hack, no hand-written heartbeat file; fix the design.
- Diagnosis so far (read-only): the `.listener` heartbeat (~/.local/share/terminal-workspace/child-requests/.listener, last value 1793877327738 = 5 Nov about 09:55 UTC) is written only inside the Tauri command `child_requests_take` (src-tauri/src/commands.rs ~line 2005), which is called only by the window's poll `tick()` in src/lib/childRequestLoop.ts, and `tick()` returns immediately while `useWorkspaceStore.getState().hydrating` is true. UNPROVEN which of "hydrating never cleared" or "the command failed" is the cause: the window console cannot be read without driving his screen (forbidden), and app-output.log carries no webview console lines. A probe that does not take over his screen is needed (for example a backend-side counter of `child_requests_take` calls, or a headless run under xvfb-run).
- Plan: new task S2.41 (structural fix: intake and heartbeat owned by a backend that outlives the window; window only attaches cards; CLI reports which layer is down). I also (my mistake) gave S2.41 a note "DEPENDS ON S2.35"; Noam never asked for that and the door cannot remove notes. Raise it with him; if wrong, the structural cure is a door capability to retract a note, not editing the database by hand.
- The handoff above is otherwise still accurate. This file's intended first command stays the same, but the successor cannot be started with `termfleet-child` until S2.41 is fixed; Noam must open a new terminal himself and paste: "Read docs/handoffs/2026-11-06-plan-continuation-HANDOFF.md completely and continue."

## Addendum 2 (6 Nov, later): state when this session stopped

Noam said: "I want the best flow that will get us to where we need to get to" and then "ok so move it to the front and start" (R-24716/17, R-24722). Aim as I stated it and he accepted: TermFleet usable daily because agents stay connected to terminals, learn when they finish, messages arrive, tokens and context are not wasted; every fix structural, proven in his real chats, no patches.

Done since the first handoff text:
- Plan notes are now "last note wins" (`depsOf` replaces earlier DEPENDS ON notes, `laneOf` takes the last LANE note) in scripts/lib/plan-generate.mjs, with tests; 13/13 plan tests pass. S2.41 got "DEPENDS ON -" so the wrong link is gone. The generated "### Delivery Lines" block (Watchpost's Lanes screen reads it) now reads: Sequence S2-31, S2-35, S2-41, S2-25, S2-39, S2-38, S2-22, S2-24, S2-5, S2-40. S2.41 status set to working via `node scripts/plan-door.mjs status S2.41 working`. `node scripts/plan-door.mjs check` passes.
- All 10 tasks carry "LANE Reliability path"; the plan generator also writes the Delivery Lines block (`deliveryLinesBlock`, test added). Watchpost (separate repo /media/endlessblink/data/my-projects/ai-development/devops/watchpost) Flow screen: I made ONE loading-order change in flow/index.html (`renderGraph()` right after the plan loads, before the slow activity requests), approved by Noam by button; /api/changelog takes 16-19 s on termfleet and was blocking the whole screen. Watchpost working copy has other uncommitted changes (MASTER_PLAN.md, bots/api.js) that are not mine. Lanes screen hides a flow until an agent has a live instance on it: the lane is the "1 hidden flow" line under "Other planned flows".
- Uncommitted in termfleet: MASTER_PLAN.md, openspec/changes/rebuild-termcontrol-message-core/tasks.md (both generated), scripts/lib/plan-generate.mjs, termcontrol/test/plan-generate.test.mjs, docs/handoffs/2026-11-06-plan-continuation-HANDOFF.md. Nothing committed; Noam has not asked for a commit.
- Earlier ledger mistake of mine to remember: do not add plan notes that Noam did not ask for; notes cannot be deleted, only superseded by a later note now.

S2.41 diagnosis progress (read-only): the window's loading flag `hydrating` is cleared only when `hydrateWorkspace()` (src/stores/workspace.ts ~line 2101) finishes a whole async load (disk layout, daemon attach, history scans; the saved workspace has 1407 persisted sessions). `tick()` in src/lib/childRequestLoop.ts returns early until then, and only `child_requests_take` (src-tauri/src/commands.rs ~2005) writes `.listener`. So one slow or stuck load silences the spawn signal with no named reason. Still unproven whether this is what happened on 6 Nov (needs a non-screen probe).

Planned structure for S2.41 (not started in code): (1) split "app alive" from "window polling": a backend timer in the app process writes an app heartbeat, and the window writes a state heartbeat ("loading"/"polling") even while hydrating, so `termfleet-child status` can say which layer is down; (2) requests stay queued on disk and the CLI waits with a named reason instead of failing; (3) longer term, backend-owned launch so a helper starts as a daemon session whenever the daemon is up and the window only attaches the card. Remember: a Rust change needs `cd src-tauri && CARGO_BUILD_JOBS=1 cargo check`, then `npm run release:install` and `npm run verify:installed-release`; the app relaunch is Noam's action from the dock; terminals survive an app relaunch (daemon is separate); never stop the daemon without his word. Code edits are gated (termfleet-sure, then `node scripts/termfleet-plan.mjs S2.41`, then `... cause "<cause>" "<rule replaced>"`).

How to start a fresh instance (the spawner is the thing broken): Noam opens a new terminal in TermFleet and pastes: Read /media/endlessblink/data/my-projects/ai-development/devops/termfleet/docs/handoffs/2026-11-06-plan-continuation-HANDOFF.md completely, then continue S2.41 and the Reliability path lane.

## Addendum 3 (6 Nov ~23:15): state after the goal ran

Noam set the goal (/goal Carry TermFleet's Reliability path lane to done ...) and approved by button: replacing the service twice, applying the plan-database recovery, committing on main WITHOUT push and shipping. Standing limits from the goal: never stop terminals/commit/push/spend/post/write owner approvals or change the Claude launch-approval rule without his button; never ask him to test or click; no trial wording.

Done and proven (evidence in plan notes S2.41, S2.42, S2.31, S2.25, S2.34 via `node scripts/plan-door.mjs` and in the ledger):
- S2.41: starter signal (.window-state), per-layer verdict, own listener files replaced to 0600; every failed service request answered with a readable error; a Codex helper started from outside a pane works (one card); a Claude helper start is refused by the standing owner-approval rule and now says so. Release 5380e43e live after a service replacement.
- S2.42: service-owned revival of agents that were live (markers + start-up pass + one-time adoption): the Codex imaginebox agent came back by itself twice; the Claude load-check agent is refused by the launch rule and keeps its marker.
- S2.31: assignment contract promoted to every bot (rollout.json, backup at the scratchpad rollout.json.backup, rollback = promoted false); canary scorecard silent 14 to 0, errors 5 to 1, same-minute owner 8 to 0. Needs 24 h of all-bot scorecard before calling it done.
- S2.25 first slice: the owed-report rule is one pure module (termcontrol/bridge/owed-reports.mjs) with a 288-case replay test; used by the sweep.
- Plan database incident: a full-suite test run (another session) wiped the live plan three times; restored from generation 57 with a byte-identical proof; openStore now refuses the real plan database inside tests (termcontrol/bridge/task-store.mjs).
- Commit b759af22 on main (not pushed) holds my own files. Release unify-b759af2260 is built but NOT shipped: ship gate D101 refuses ("prove it fixes the failure first: node scripts/verify-fix.mjs <test>") and verify-fix says "commit first: the proof is recorded for an exact commit" which needs a clean tree; other sessions' uncommitted files (artifacts/pane-panel/*.png, src/components/PaneContextPanel*, SplitPane.tsx, docs/issue-registry.json) block it.

Open, in lane order: ship the bridge side (above); S2.35 leftover unsettled 4 Nov delivery (legacy aggregate, null reference) and its real-day proof; S2.25 denied event kind and shadow comparison; S2.39; S2.38; S2.22 -> S2.24 -> S2.5 token cuts; S2.40 compaction control; Claude approval path (needs Noam's own tap in the app, S2.3); starting a helper while the window is down. Known unrelated small-check failures: Claude usage reading stale; bridge release (unify-b14df34c98) older than the newest build.

A fresh CLAUDE instance cannot be started by `termfleet-child` (the daemon refuses every Claude launch under the owner-approval rule); Codex instances can. Noam can open a terminal himself and paste: Read /media/endlessblink/data/my-projects/ai-development/devops/termfleet/docs/handoffs/2026-11-06-plan-continuation-HANDOFF.md completely, then continue the Reliability path lane.
First command: cd /media/endlessblink/data/my-projects/ai-development/devops/termfleet && node scripts/termfleet-plan.mjs resume && git status --short | head

## Addendum 4 (6 Nov ~24:00): final state of this session

Noam chose: continue in a FRESH session and clear the goal here (button answer). The 20-minute check in this session is cancelled. Nothing is running in the background.

Since addendum 3 (all committed on main, none pushed; my commits: b759af22, 4fb10e74, 25d1d576 test plan-order-view, and the guard-fix commit after it):
- Root cause of the 6 Nov plan wipe: termcontrol/test/fixtures/owner-report-http-fixture.mjs imports a fixture into the account's plan database (it assumes it runs inside the private check's throwaway HOME). Run with a plain `node --test` (another session did) it wrote the REAL database three times. Fix: termcontrol/bridge/task-store.mjs `refuseRealPlanWriteInTests` guards the write paths (task-door mutate and initializePlanAuthority) and compares against os.userInfo().homedir (not $HOME), env TF_PLAN_DB_PROTECTED lets a test name a throwaway file; reads stay allowed. Test: termcontrol/test/plan-store-isolation.test.mjs.
- Plan database backups: the scratchpad plan-db-backup (wiped state) and plan-db-backup2; the restore scripts planrestore.mjs/planapply.mjs prove restoration from the generation snapshot.
- Ship attempts: bridge release unify-b759af2260 was built but never shipped. From a CLEAN worktree (`git worktree add --detach .worktrees/lane-ship HEAD`, node_modules symlinked, `git checkout --detach main` to refresh): `node scripts/verify-fix.mjs termcontrol/test/plan-order-view.test.mjs` passes (needs an assertion failure on the live version, so use plan-order-view.test.mjs, not tests that import new exports); `node scripts/private-check.mjs` ran 957 tests, 956 pass, 1 FAILS: termcontrol/test/plan-progress-completion.test.mjs "fixed installed CLI observation mints one-use task authority..." (expected 1, actual 2). It predates this lane (it uses the installed CLI and the real home); another session ("Fix failing check blocking bots chat releases") owns it. After it is fixed: rerun private-check, then `node scripts/tf-release.mjs ship --yes` from the clean worktree, then verify on the live bridge. Other sessions' uncommitted UI files may keep the main checkout dirty, which is why the worktree is used (advice from the "Termfleet design overhaul" session).
- Live now: S2.41 and S2.42 (release 5380e43e service), S2.31 promoted to every bot (24 h all-bot scorecard still owed; rollback = promoted false in ~/.config/termcontrol/rollout.json, backup in scratchpad rollout.json.backup). Built, committed, not live: S2.25 first slice (termcontrol/bridge/owed-reports.mjs + the sweep using it), the starter's layer verdict in scripts/termfleet-child.mjs.
- Not started: S2.35 leftover (old unsettled 4 Nov delivery, legacy aggregate), S2.39, S2.38, S2.22 then S2.24 then S2.5, S2.40. Claude approval path needs Noam's own tap in the app (never write an owner approval).

Resume prompt for Noam to paste into a new terminal, then set the goal again if wanted:
Read /media/endlessblink/data/my-projects/ai-development/devops/termfleet/docs/handoffs/2026-11-06-plan-continuation-HANDOFF.md completely (all addenda), then continue the Reliability path lane from the ship of the committed bridge work.
