# Plan review, batch 2b (87 old plan entries), written 2026-11-03

Summary: LIVE 30, DONE 43, OBSOLETE 1, DUPLICATE 6, UNSURE 7 (total 87).

Method: read each entry in `docs/plan-review/archive/MASTER_PLAN-journal-2026-11-02.md` (between its `line` and `end`), checked that each named test file or script exists (every "exists" below was looked up on disk, not assumed), searched `git log --grep` by id, looked the id up in `docs/issue-registry.json`, searched current code (`src/`, `scripts/`, `termcontrol/`, `src-tauri/`), and read the S2.x lines in `openspec/changes/rebuild-termcontrol-message-core/tasks.md` (none of the ids in this slice appear in S2.x). Tests were not run: "exists" means the file is in the repo. Many old entries say "Done" in their own text; I counted those as DONE when the named files and commits exist, but I could not prove they still work today. Id collisions: registry TF-098 and TF-064 have different titles from the plan entries with the same id (entries #1 and #57 below say so). Current `MASTER_PLAN.md` has no entry for TC-093..TC-124, TC-203/204, TF-079, TF-018, TF-110 or TF-073.

| line | date | id | class | reason | evidence |
|---|---|---|---|---|---|
| 36 | 2026-10-21 | TF-098 | DONE | Bot Activity log is built and recorded as proven 12/12; only an approval-card link gap is left open. | `termcontrol/bridge/action-log.mjs`, `termcontrol/test/action-log.test.mjs`, `scripts/termfleet-action-log-hook.mjs` exist. Registry TF-098 is a different issue (reply menu, triaged), so the id is shared. |
| 287 | 2026-10-06 | - | UNSURE | Mode B native guard work is "verifying" with its source report and proof file outside the repo; I cannot tell if it was ever integrated. | Entry cites `SOURCE-GAPS.md` under `/home/endlessblink/Documents/Codex/...` and `test-proof.json` (not found in repo); no git commit or registry id. |
| 311 | 2026-10-05 | TF-079 | LIVE | Roomy fleet is built and verified in isolation; owner phone acceptance is still pending. | Registry TF-079 state "verifying"; `termcontrol/test/run.mjs` exists; no commit by id; no entry in current MASTER_PLAN. |
| 350 | 2026-10-02 | TF-073 | LIVE | Agent name fix is still in progress. | Registry TF-073 state "fixing"; entry status in_progress; no commit by id. |
| 364 | 2026-10-02 | TF-018 | LIVE | Terminals-missing-after-relaunch check is unfinished (25 of 32 still alive after a relaunch). | Registry TF-018 "verifying"; entry status in_progress; no commit by id. |
| 376 | 2026-09-26 | TF-015 | LIVE | Sluggish app still reported "remains sluggish"; partial fixes shipped, no closure. | Commits 3bced3e0, a118d290, bafc1b93 cite TF-015; registry "verifying"; `docs/performance-investigation-2026-09-26.md` and `tests/terminal-interaction-latency.spec.ts` exist. |
| 458 | 2026-09-13 | - | LIVE | Goal-completion gate is coded, but the two last boxes (dock-launched check, high-confidence gate) are unticked. | `scripts/termfleet-goal-approval-hook.mjs` and `scripts/termfleet-cockpit-completion-hook.mjs` exist and reference `update_goal`; entry shows 2 of 5 boxes open. |
| 494 | 2026-09-05 | - | LIVE | Quest timer and map-terminal fixes are coded; the last box (inspect in the rebuilt dock app) is open. | `tests/gamification.spec.ts`, `gamification-panel.spec.ts`, `gamification-quest-beam.spec.ts`, `map-terminal-rendering.spec.ts` and `scripts/verify-impeccable-gamification.mjs` exist; 1 box unticked. |
| 2449 | 2026-08-09 | - | DONE | Startup loader correction marked DONE with fresh evidence. | `tests/startup-splash.spec.ts` exists; related commit f20c8f5e (TC-065). |
| 2486 | | TC-070 | DONE | Marked DONE 2026-07-30: live sessions restore after competing windows. | `tests/workspace-hydration.spec.ts`, `tests/test_installed_release.py` exist. |
| 2573 | | TC-068 | DONE | Marked DONE 2026-07-30: expensive chats are flagged. | Commit c1ff5cda "[TC-068]"; `tests/session-transcript.spec.ts`, `agent-budget.spec.ts`, `agent-workstream.spec.ts` exist. |
| 2698 | | TC-065 | DONE | Marked DONE 2026-07-29: first-paint loading screen. | Commit f20c8f5e "[TC-065]"; `tests/app-shell.spec.ts`, `startup-splash.spec.ts`, `scripts/regenerate-icons.mjs` exist. |
| 2862 | | TC-062 | UNSURE | Drawing board is built, but the entry waits for Noam to judge how it looks in the live app. | Commits d2d32e7c, 73125935, 1834ec43; `tests/map-drawing-board.spec.ts` and `docs/embedded-canvas-editor-offset-research.md` exist; status "Spike done, pending operator judgement". |
| 3059 | | TC-025 | DONE | Map filters redesign marked Done. | Commits 7b47f925, cd7bca16; `tests/map-terminal-rendering.spec.ts` exists. |
| 3160 | | TC-027 | DONE | Task-extraction lane marked Done. | Commits c3cc31c7, ccc7bc68; `tests/agent-status-summary.spec.ts`, `agent-workstream.spec.ts` exist. |
| 3286 | | TC-031 | DONE | Ctrl+Z restore and safe preview close marked DONE 2026-06-18. | Commit 0e98ba5f; `tests/keymap.spec.ts`, `terminal-keyboard-passthrough.spec.ts`, `localhost-preview.spec.ts`, `operations-rail.spec.ts` exist. |
| 3573 | | TC-002 | DONE | App-shell rebuild marked Done long ago; the shell has since been rebuilt many times. | Entry status "Done"; no commit by id; no test named (weak evidence). |
| 3666 | | TC-005 | DONE | Operations map marked Done; the map exists and is the main surface today. | Entry status "Done"; `src/components/MagicCanvas.tsx` exists (10,535 lines). |
| 3784 | | TC-008 | DONE | Visual QA loop marked Done. | `docs/visual-qa-review.md` exists. |
| 3969 | | TC-011 | DONE | Daily flow audit marked Done. | `tests/terminal-user-flows.spec.ts` exists. |
| 4134 | 2026-05-30 | TC-014 | OBSOLETE | Native GTK/VTE typing-latency path was abandoned and replaced by the canvas renderer. | Title says SUPERSEDED by TC-017; commit 0fec2ad8 "Pivot plan to TC-017 (supersede TC-014)"; `docs/terminal-renderer-decision-perplexity-query.md` exists. |
| 5347 | | MC-001 | DONE | Canvas workspace-mode switch marked Done. | Entry status Done; map/split modes exist in `src/components/MagicCanvas.tsx`. |
| 5374 | | MC-006 | DONE | Canvas navigation and renaming marked Done. | Entry status Done; `src/components/MagicCanvas.tsx` exists. |
| 5396 | | MC-004 | DONE | Canvas regression fixtures marked Done. | Entry status Done; `tests/map-terminal-rendering.spec.ts` exists. |
| 5444 | | TC-020 | DONE | Localhost preview pane marked Done. | `tests/localhost-preview.spec.ts` exists; preview close covered in TC-031. |
| 5757 | | - | UNSURE | Idea that an outside agent (Hermes) drives terminals through TermFleet instead of tmux; unclear if still wanted. | `scripts/termfleetctl.mjs` exists (a local CLI that reads daemon sessions), so part may be built; `termfleet-team` CLI also exists; no id or status in entry. |
| 5800 | | - | DUPLICATE | "Key files / refs" list of the Hermes entry at line 5757. | Refers to TC-009/TC-016/TC-017 and `src-tauri/src/daemon_client.rs`, which does not exist (stale file name). |
| 6263 | | TC-016 | DONE | Multi-agent orchestration marked DONE. | Commits b3457a62, e9d3d0b5 (TC-016h), 6fc4e9db. |
| 8117 | | TC-023 | DONE | Cross-platform substrate marked Done 2026-06-22. | Commits 410d0e8e, a9b957e0, b0cb1b99 cite TC-023. |
| 8137 | | - | DUPLICATE | "Cleanup plan" is the work plan under TC-023 (line 8117), already marked Done. | Same section as line 8117; plan text is behaviour-preserving wrappers. |
| 8311 | | TC-034 | DONE | Group terminals by path marked Done 2026-06-22. | Commits e3b59832, bff67bea cite TC-034. |
| 8349 | | - | DONE | Verification notes for TC-034 show 9/9 passing proof. | `tests/project-reconciliation.spec.ts` exists. |
| 8458 | 2026-07-17 | TC-035 | DONE | Hardening follow-up items are listed as DONE. | Commits a23a9b33, 929a3673, 7c895cbc; `tests/map-terminal-rendering.spec.ts` exists. |
| 8502 | | - | DONE | Plan to inject a stable pane id into the PTY is implemented. | `src-tauri/src/pty.rs:367` builds `TERMFLEET_PANE_ID={pane_id}` and `:1435` comment names the hook that reads it. |
| 8617 | 2026-07-13 | TC-041 | DONE | Reconciliation note says TC-041 and TC-054 are both done. | Commits e013de75 (reconcile), 67ae45d9 "feat(TC-054) per-pane agent auto-resume", bd583fbe. |
| 8688 | | - | DUPLICATE | Implementation slices of TC-041 (line 8763). | Same ticket; slices 1-3 reported done in the reconciliation at line 8617. |
| 8763 | | TC-041 | DONE | Header still says TODO but the same file says it was built and reconciled (stale header). | Commits e013de75, bd583fbe; reconciliation text; `scripts/verify-restart-restore.py` exists. |
| 8807 | | - | DUPLICATE | "Durable manifest" is a design section of TC-041 (line 8763). | Same ticket; manifest code reported landed 2026-06-30 (line 8869). |
| 8869 | | - | DONE | Restart-manifest slice reported DONE 2026-06-30. | `scripts/verify-restart-restore.py`, `scripts/verify-agent-restore-visible.sh`, `tests/agent-workstream.spec.ts`, `src-tauri/src/pty.rs`, `commands.rs`, `src/components/Terminal.tsx` exist (the `XDG_DATA_HOME/...workspace.json` path is a runtime file, not repo). |
| 8996 | | TC-059 | DONE | Project rail grouping marked Done. | Entry status Done; `tests/project-rail.spec.ts` exists. |
| 9112 | | TC-069 | DONE | Stop invalid resume loops marked DONE 2026-07-30. | Commits a6cae40c and bf9622e9 (merge of PR 9). |
| 9189 | | TC-071 | DONE | Launch pressure guard marked DONE 2026-08-05. | `tests/test_desktop_launcher_guard.py` exists. |
| 9240 | | TC-073 | UNSURE | "In verification" since 2026-08-06; nothing says it was closed. | No commit by id; no test named; no registry entry. |
| 9353 | 2026-08-09 | - | DONE | Restored-card leak fixed; entry records passing checks and a promoted release. | Entry cites `npm run verify:task-line` 85/85 and a release id; no test file named. |
| 9395 | 2026-08-10 | - | DONE | Task row now always shows a goal or "Waiting for a clear goal"; fix recorded with fresh proof. | "Waiting for a clear goal" string present in `src/` or `scripts/`. |
| 9437 | 2026-08-10 | - | DONE | Procedure-label rejection shipped on all cockpit surfaces. | Entry records fix and fresh proof; no named test file. |
| 9485 | | TC-077 | DONE | Doctor false warnings fixed, marked DONE 2026-08-10. | `tests/test_doctor_ownership.py` exists. |
| 9536 | 2026-08-11 | - | DONE | "Reconnect this chat" menu group shipped. | Text "Reconnect this chat" found in `src/components/SplitPane.tsx` and `MagicCanvas.tsx`. |
| 9582 | 2026-08-11 | - | DUPLICATE | Same Reconnect-this-chat feature as line 9536, second write-up for the right-click menu. | Same strings in `SplitPane.tsx` / `MagicCanvas.tsx`. |
| 9631 | 2026-08-12 | - | DONE | Sidebar session surfaces separated; test passed 3/3. | `tests/project-rail.spec.ts` exists. |
| 9678 | 2026-08-14 | - | DONE | Desktop memory limits raised to stop the crash loop. | `scripts/termfleet-desktop-launcher.sh:381-382` sets MemoryHigh / MemoryMax; `tests/test_pressure_watchdog.py` exists. |
| 9726 | 2026-08-14 | - | DONE | Watchdog no longer recycles on moderate I/O; regression suite 19/19. | `tests/test_pressure_watchdog.py` exists. |
| 9774 | 2026-08-17 | - | UNSURE | Stop-guard fix claims 3/3 tests, but the named test file is not in the repo. | `tests/test_directive_validation_guard.py` does not exist; `scripts/termfleet-goal-approval-hook.mjs` and `scripts/termfleet-cockpit-completion-hook.mjs` exist. |
| 9830 | 2026-08-15 | - | DONE | Restored quest terminals count visibly; 25/25 recorded. | `tests/gamification.spec.ts`, `gamification-panel.spec.ts`, `gamification-quest-beam.spec.ts` exist. |
| 10061 | 2026-08-20 | - | LIVE | Fix for revived killed agents is coded, but the real dock restart confirmation is still listed as required. | Entry says the closeout gates "remain required"; no commit by id; no test file named. |
| 10146 | 2026-08-15 | - | LIVE | Close-ownership fix passed installed gates, but its last line says user approval is the final gate. | Entry text: "User approval remains the final acceptance gate"; no named test file. |
| 10320 | 2026-09-28 | TF-062 | LIVE | Codex scrolling fix reopened; installed-Codex movement still unverified. | Registry TF-062 "verifying"; commit 5d8ff530; `tests/terminal-viewport.spec.ts`, `tests/selection.spec.ts` exist. |
| 10359 | | TF-064 | DONE | Doctor "Cross-project access" check exists and was marked DONE. | `scripts/termfleet-doctor.mjs:774-784` has "Cross-project access"; registry TF-064 is a different issue (map positions), so ids collide. |
| 10553 | | TC-080 | LIVE | File commands and web-frame permissions are still wide open as the review described. | `src-tauri/src/commands.rs:2593` `fs_delete` still only refuses a path with no parent; `src-tauri/tauri.conf.json` CSP still has `frame-src http: https:`. |
| 10565 | | TC-083 | LIVE | Daemon version check is still a single number compared for equality. | `src-tauri/src/daemon.rs:23` `PROTOCOL_VERSION: u16 = 1`, compared with `==` at lines 252 and 329; no banner found. |
| 10577 | | TC-086 | DONE | Bridge hardening was built (cross-site write refusal, spoofed header handling, idle sign-out). | Commits 50319355 and 82ef8cfe cite TC-086; `termcontrol/bridge/server.mjs` exists. Confirmation for destructive keys not checked. |
| 10589 | | TC-089 | LIVE | The very large files are still very large; no split done. | `wc -l`: MagicCanvas.tsx 10,535, WorkbenchSidebar.tsx 8,515, workspace.ts 5,658, pty.rs 6,773, commands.rs 4,184. |
| 10601 | | TC-092 | UNSURE | Retiring the old terminal-workspace-tauri fork needs Noam's approval, and I could not find the fork at the path the entry names. | `devops/cc-linux-enhancments/terminal-workspace-tauri` not found on disk; no commit by id. |
| 10614 | | - | LIVE | Top-10 list (retention engine, release pruning, screenshot lifecycle, safe delete) is not built and is not in the current plan. | No `retention`/`prune`/`janitor` scripts in `scripts/`; no TC-093..TC-097/TC-101/TC-124 in current `MASTER_PLAN.md`. |
| 10705 | | TC-109 | LIVE | Long-uptime fixes (bounded queue, soak harness) have no sign of being built. | No soak script in `scripts/`; no commits for TC-109..TC-120; not in current plan. |
| 10731 | | - | DUPLICATE | Suggested order for the same TC-078..TC-129 review items listed at line 10614. | Text is an ordering of the TC-0xx/1xx ids above. |
| 10788 | 2026-10-02 | - | DONE | Pointer to review reports; the reports are in the repo. | `docs/reviews/termfleet-review-2026-10-02.md`, `termfleet-deep-dive-2026-10-02.md`, `termfleet-plugins-and-assembly-line-2026-10-02.md`, `termfleet-status-and-tasks-2026-10-02.md` exist. |
| 10819 | 2026-10-04 | TC-201 | DONE | Git reconciliation marked DONE. | Commits 73377910, 3162e1a8; `docs/git-reconciliation-tc201.md` exists. |
| 10855 | 2026-10-04 | TC-170 | LIVE | Session-authority v2 is in "shadow" mode and legacy paths are not retired. | `docs/session-authority-v2-checkpoint.md` and `docs/termfleet-morning-handoff.md` exist; entry says default remains shadow; no commit by id. |
| 10886 | 2026-10-05 | TC-203 | UNSURE | Agents tab inside TermFleet was built, but the calm list (TC-204) was "in progress" and chat work has been rebuilt since. | Commits b9d2f78b (TC-203 built), 619fb60c; registry has no TC-203; chat rebuild change is in `openspec/changes/rebuild-termcontrol-message-core`. |
| 10920 | 2026-10-05 | - | LIVE | TermControl missing-session incident is "verifying"; Hebrew latency, finger-following drag and conditional close are still pending. | `docs/termcontrol-incident-20261005.md` exists; entry lists pending items; no commit by id. |
| 10967 | 2026-10-25 | - | DONE | Agent activity history is marked DONE (seven-day event store). | `termcontrol/bridge/events-db.mjs`, `token-monitor.mjs` and tests `termcontrol/test/events-db.test.mjs`, `opencode-adapter.test.mjs`, `token-monitor.test.mjs` exist (the `/tmp/...proof.json` file is not in the repo). |
| 10984 | 2026-10-26 | TF-110 | LIVE | Map-count mismatch not reproduced yet; registry still verifying. | Registry TF-110 "verifying"; `termcontrol/test/inventory-parity.test.mjs`, `layout-ownership.test.mjs`, `docs/termcontrol-map-audit-20261026.md` exist. |
| 11031 | 2026-10-26 | TF-118 | LIVE | Try-line/receipt rule is active but the item is still verifying. | Registry TF-118 "verifying"; `docs/regression-matrix.md` exists. |
| 11233 | | TF-142 | LIVE | Link-check fix is in source; the running bridge still uses old code. | Registry TF-142 "verifying"; entry says bridge not restarted. |
| 11272 | | - | LIVE | Codex completion delivery is source-integrated, still in_progress. | `termcontrol/test/codex-completion-delivery.test.mjs`, `docs/codex-completion-delivery.md` exist. |
| 11284 | | - | LIVE | Token-interval correction in progress; activation recorded but follow-up open. | Entry status in_progress; `termcontrol/bridge/token-monitor.mjs` exists. |
| 11342 | | BUG-90 | LIVE | Delayed-response follow-up has "loaded proof pending". | Commit 8b61beda; entry says in_progress. |
| 11399 | 2026-10-29 | TF-155 | LIVE | Status-banner recurrence and progress-question fix is in verifying. | Registry TF-155 "verifying". |
| 11428 | 2026-10-29 | TF-157 | DONE | Separate Goal and Task fix was marked complete in the entry and the registry. | Registry TF-157 state "resolved". |
| 11467 | 2026-10-29 | TF-158 | LIVE | Creator-receipt identity is parent source only; registry still verifying. | Registry TF-158 "verifying"; commits 7f48dfcb, 2cc3a3a8, 052fde68. |
| 11492 | 2026-10-29 | TF-158 | LIVE | Bounded daemon config entry is tested but the owner-startup work it supports is open. | Same registry state and commits as line 11467. |
| 11523 | 2026-10-29 | TF-118 | LIVE | Delivery-versus-discussion detector fix is source verified, not shipped to all paths. | Registry TF-118 "verifying"; `termcontrol/test/bot-testing.test.mjs`, `progress-publication.test.mjs` exist. |
| 11546 | 2026-10-29 | TF-012 | LIVE | Release-installation read endpoint added, still verifying. | Registry TF-012 "verifying"; `termcontrol/bridge/release-installation.mjs` exists and `server.mjs` references it. |
| 11562 | 2026-10-29 | TF-158 | LIVE | Blocker authority map and quiet diagnostic are verifying. | `docs/audits/2026-10-29-lifecycle/blocker-authorities.md` and `termcontrol/test/helper-continuation-diagnostics.test.mjs`, `helper-continuation.test.mjs`, `helper-continuation-integration.test.mjs`, `helper-continuation-e2e.test.mjs` exist. |
| 11582 | 2026-10-29 | TF-160 | LIVE | Finish/compaction reminder follow-up is verifying. | Registry TF-160 "verifying"; `docs/audits/2026-10-29-lifecycle/installed-finish-hook-proof.json` exists. |
| 11618 | 2026-10-31 | - | LIVE | Trial button is ready in private source; live activation still marked in progress. | `termcontrol/trial-control/EVIDENCE.md` exists; commits cbe8cc3a, 1b1de7f7, 030cc076 touch `termcontrol/trial-control`; `termcontrol/app/index.html:3846` routes trial bots. |

## For Noam to decide

Obsolete:
- Line 4134, TC-014 (native terminal typing latency): the old native-window approach was dropped for the canvas renderer, so this can be removed.

Unsure:
- Line 287, Mode B native guards: its source report and proof files sit outside the repo, so keep or drop it?
- Line 2862, TC-062 drawing board: it is built, but waiting on your judgement of how it looks; is it accepted?
- Line 5757, Hermes driving TermFleet terminals: a local control CLI exists, so is this still a goal?
- Line 9240, TC-073 cheap background status refresh: in verification since August, was it ever closed?
- Line 9774, directive validation stop guard: its test file is missing, so was this fix really finished?
- Line 10601, TC-092 retire the old terminal-workspace-tauri fork: the old folder is not where the entry says; do you still want it archived?
- Line 10886, TC-203/TC-204 Agents tab and calm list: first part built, calm list unclear after the chat rebuild; still wanted?
