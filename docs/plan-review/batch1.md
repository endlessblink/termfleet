# Plan review, batch 1 (52 unfinished entries), written 2026-11-02

Summary: LIVE 39, DONE 1, OBSOLETE 0, DUPLICATE 0, UNSURE 12 (total 52).

Method: read each entry's text, checked that the named test files and scripts exist, searched git history by id and by file, searched current code, and read the S2.x lines in `openspec/changes/rebuild-termcontrol-message-core/tasks.md`. `docs/structural-review-2026-11-02.md` has no mention of any of these ids. "Tests not run" applies everywhere: I did not run any test or service, so "test file exists" means only that the file is in the repo. Plan ids TF-065..069 collide with different issues in `docs/issue-registry.json` (the registry's TF-065 is a map-card issue, TF-067 is a clipboard issue and so on), so registry state is only noted where the titles match.

| line | date | id | class | reason | evidence |
|---|---|---|---|---|---|
| 9898 | | TF-WP-01 | LIVE | Adapter to the shared agent-ops queue is coded, but the live read-back against the real queue is still open. | `src/lib/canonicalAgentBoard.ts` exists; entry's own Progress line says live authority read-back open; tests not run |
| 9918 | | TF-WP-02 | LIVE | Task-state versus run-state classifiers are coded, but no multi-process live read-back is recorded. | `src/lib/canonicalAgentBoard.ts`, `src/components/CanonicalAgentBoard.tsx` exist; acceptance's multi-process check not verified |
| 9936 | | TF-WP-03 | LIVE | Run registry and heartbeats are coded, but live heartbeat evidence is still open. | Entry says "live heartbeat evidence remains open"; `src-tauri/src/commands.rs` references agent_ops; not verified further |
| 9953 | | TF-WP-04 | LIVE | Board is built; keyboard, screen-reader, narrow-window and external-edit checks are not recorded as done. | `src/components/CanonicalAgentBoard.tsx`, `AgentOperationsBoard.tsx` exist; acceptance list not verified |
| 9973 | | TF-WP-05 | LIVE | Launch-to-completion flow for the installed app has no progress note at all. | Entry has no Progress line; end-to-end installed proof not found |
| 9986 | | TF-WP-06 | LIVE | Combined real-app proof is still the last open step of this chain. | Entry lists passing source gates but no final installed canonical-versus-live agreement receipt (read to line 10046 only partly) |
| 10173 | | TF-MAP-01 | LIVE | Sidebar-order work passed tests but the running dock app still needs relaunch and visual read-back. | Entry's own "Current evidence" says relaunch and read-back pending; tests not run |
| 10188 | | TF-MAP-02 | UNSURE | No desktop map dictation was found, but dictation now exists in the phone/web chat, so the need may have moved. | `termcontrol/test/voice-dictation.test.mjs`, `dictation-mixed-language.test.mjs` exist; no dictation in `src/` (grep) |
| 10199 | | TF-MAP-03 | LIVE | Keyboard shortcuts to jump to chosen terminals: nothing built, still wanted as written. | No code for terminal shortcut assignment found in `src/` (grep, not exhaustive) |
| 10209 | | TF-MAP-04 | UNSURE | A "waiting for you" panel overlaps the new chat design's amber "Waiting for you" strip (S2.17). | `tasks.md` S2.17 describes the strip; desktop panel code not found; a human must say whether the desktop cockpit still needs its own |
| 10384 | | TF-065 | LIVE | Code is committed; only the check that the helper shows in the right project row after relaunch remains. | Commit 93d05281; entry's "Remaining" line |
| 10396 | | TF-066 | LIVE | Code is committed; live read-back after relaunch remains, plus helpers with no starter (TF-069). | Commit dbf7ea31; entry's "Remaining" line |
| 10406 | | TF-067 | LIVE | Tidying old helpers under their starters is not done and waits for Noam's yes. | No commit for this plan item (git commit found under the same id is about clipboard, a different item) |
| 10411 | | TF-068 | LIVE | Dropoff replacing the original card is an undecided design question, not built. | Entry says "decision pending"; no commit found |
| 10419 | | TF-069 | LIVE | Helpers started without a pane id still have no starter; launch paths not yet fixed. | Commit b0f3980a fixed only the Codex-caller case; the rest not verified |
| 10425 | 2026-10-01 | TF-069 | LIVE | Fixes are installed and Noam was asked to confirm in daily use; no confirmation is recorded. | Release e106d39c exists; `scripts/why-did-it-die.mjs` exists; entry says issue is in verifying; same id as line 10419 but a different item |
| 10542 | 2026-10-02 | (TC-078..TC-085+) | UNSURE | An October review backlog of hardening items; its ids were later reused by the mobile lane, so which items are still real is unclear. | Commit d4e9e63d reuses TC-078..082 for a different plan; backlog table at lines 10544 on; items not individually checked |
| 10884 | 2026-10-05 | TC-170 | UNSURE | Lifecycle work says "all flags remain off" and four gates open; unclear if it still matters after the message-core rebuild. | `docs/session-lifecycle-source-checkpoint.md` exists; no later commit found by id |
| 10888 | 2026-10-05 | (native runtime) | UNSURE | Says the installed dock, phone acceptance and soak are pending; no later record found. | `docs/session-native-runtime-checkpoint.md` exists; external handoff folder not verified |
| 10935 | 2026-10-05 | TC-206 | LIVE | Voice dictation works with tests, but Hebrew model cache is incomplete and the mic inside the TermFleet tab is unverified. | `termcontrol/test/voice-dictation.test.mjs` exists; commit e027bc0f (plan only); limits stated in entry |
| 11007 | 2026-10-26 | TF-113 | LIVE | Automatic recovery is live on a disposable test; the universal SQL enforcement is stated as still open. | `docs/terminal-health.md` exists; entry says "universal SQL enforcement remains open"; registry state verifying |
| 11020 | 2026-10-26 | TF-110 (complaint #18) | UNSURE | Waits for restart approval and a desktop-versus-phone count comparison; no later note says it was done. | Registry TF-110 is "verifying"; test names not given in entry; not verified |
| 11027 | 2026-10-26 | TF-114 | LIVE | Request panel change is live on the bridge; only an authenticated production screenshot is missing. | Entry says activated (read-back 426 rows) and screenshot unavailable; registry verifying |
| 11059 | | TF-119 | LIVE | Panel removal is live; real PC clicks and phone behaviour on actual devices are still unchecked. | `docs/regression-matrix.md` exists; entry says "remain unverified"; registry TF-119/120 verifying |
| 11066 | | TF-121 | LIVE | Requests panel removal is live and read back; only the owner's physical-phone check is open. | All 8 named test files exist in `termcontrol/test/`; registry verifying |
| 11073 | | TF-126 | LIVE | Tests exist and passed per entry; coordinated activation and loaded-source read-back were still open. | 5 named test files exist; `eeb3d91f` touches `action-evidence.test.mjs`; registry verifying |
| 11085 | | TF-128 | UNSURE | The "work panel" it improves is replaced by the right-hand requests-by-topic panel planned in S2.17. | No test files named; `tasks.md` S2.17; a human must say whether the old panel still ships |
| 11089 | | TF-129 | LIVE | Caller-identity guards are reported passing; no test files are named so nothing was checked here. | Entry text only; registry verifying; tests not verified |
| 11093 | | TF-130 | LIVE | Readable-answer formatting is live; a real new model reply and a physical phone are untested. | Entry says so; no file names given; registry verifying |
| 11103 | 2026-10-28 | TF-127 | LIVE | Closed-prompt handling is live; physical-device acceptance is open. | Entry text; registry verifying; no files named |
| 11109 | 2026-10-27 | TF-123 | LIVE | Slash skills menu is built and live; nothing shows an open defect beyond owner acceptance. | `termcontrol/test/skills.test.mjs` and others exist; commit fda070a6 |
| 11122 | 2026-10-28 | TF-131 | LIVE | Fix is live on the bridge; F09 and F18 audit items were noted as still open. | `screen-prompt.test.mjs`, `send-once.test.mjs` exist; `choice-receipts.test.mjs` named in the entry does not exist (renamed or removed, not verified) |
| 11130 | 2026-10-28 | TF-132 | LIVE | Stale-approval guard is built; entry says server activation and an atomic observation-to-write binding are unfinished. | `vendor-permission-http.test.mjs` etc. exist; `choice-receipts.test.mjs` missing |
| 11134 | 2026-10-28 | TF-125 | LIVE | Provider-switch context transfer is built and tested; final live acceptance not recorded. | `provider-context.test.mjs`, `provider-context-runtime.test.mjs` exist |
| 11146 | 2026-10-28 | TF-133 | LIVE | Late delivery acknowledgements are committed and activated; only owner confirmation in real use remains. | Commit eeb3d91f; `delivery-reconciliation.test.mjs` exists |
| 11157 | 2026-10-28 | TF-134 | LIVE | One-off image delivery was done and verified; the parser fix is committed, only the owner's acceptance is open. | Commit 501b7f39; `inline-media.test.mjs` exists |
| 11165 | | TF-136 | LIVE | Owner-confirmation guard tests exist; the bridge activation and read-back were still pending. | 4 named test files exist; registry verifying |
| 11173 | 2026-10-28 | TF-135 | LIVE | Remote workspace link works headless; Noam still has to try it over Tailscale from school. | `scripts/private-workspace-proxy.mjs` and its test exist |
| 11181 | | TF-137 | LIVE | Failed-send retention is committed and tested; loaded-bridge proof not confirmed here. | Commit 7e9f7555; `send-idempotency.test.mjs` exists |
| 11205 | | TF-138 | LIVE | Sidecar reader fix is committed; installed CLI target needs its own verification per the entry. | Commit b2effb5f; `pane-sidecar-readers.test.mjs` exists |
| 11214 | | TF-139 | LIVE | Held-message recovery was built and reviewed; no file names given to confirm what is committed. | Entry text only; registry verifying; tests not verified |
| 11232 | | TF-140 | LIVE | Safe-recovery rules were reported passing 78 tests; no file names given, nothing checked here. | Entry text only; registry verifying; tests not verified |
| 11392 | 2026-10-28 | TF-152 | LIVE | Group select/close is built and tested; the live server still lacked the new route and a restart approval was needed. | Commit 7a501467; `bot-batch.test.mjs` etc. exist; entry says "backend still lacks new route" |
| 11401 | 2026-10-28 | TF-153 | LIVE | Attention-reason display is live and shown in screenshots; no open defect beyond owner acceptance. | Entry text; registry verifying; no files named |
| 11410 | 2026-10-29 | TF-154 | LIVE | Close-group view and hide-update banner are built and tested per the entry; owner acceptance open. | Entry text (62/62 tests); registry TF-154/155 verifying; files not verified |
| 11625 | 2026-10-30 | (TASK-98) | UNSURE | Request-to-result repair overlaps the assignment-contract work (S2.31); unclear which owns what now. | `docs/audits/2026-10-30-e2e/REPORT.md` and `passive-delivery-observation-process.test.mjs` exist; `tasks.md` S2.31 |
| 13 | 2026-10-26 | (complaints #5, #2) | UNSURE | Waited on a bridge restart approval; later entries show the bridge was restarted, so it may already be live. | `status-complaints.test.mjs` and the browser test exist; load of the new code not verified |
| 54 | 2026-10-16 | TF-097 | LIVE | Phone-reconnect fix is built and tested; the entry's proof list is cut off and live phone behaviour was not recorded. | `termcontrol/test/restart-invisible.test.mjs` exists; commit c89110c9; registry verifying |
| 64 | 2026-10-16 | TF-096 | UNSURE | Large teammates feature with many commits; entry has 13+ design points and I could not tell which are still unbuilt. | Many commits with TF-096 (e.g. 66a2bc38, 9cbdf182, 2862e75b); `termfleet-team` CLI exists; remaining scope not verified |
| 259 | 2026-10-15 | TF-091 | UNSURE | Goal/Task/Now cards are built and in code; the entry says "uncommitted" so a human must confirm it was accepted. | `scripts/lib/agent-status-goal.mjs` has TF-091 rules; commit 2dc87e07 is related; registry TF-091 is about a different issue |
| 1 | 2026-10-31 | S1.6 | DONE | Importer, tests and live-copy verification are built and proven for the private scope. | `termcontrol/core/import/import.test.mjs`, `verify-live.mjs`, `EVIDENCE.md` exist; commit 723d7bb6; `tasks.md` S1.6 is ticked; tests not run here |
| 5 | 2026-10-27 | TF-122 | UNSURE | The dashboard inside bot chat looks superseded by the S2.17 right panel; no tests named. | No files or commits found by id; `tasks.md` S2.17 describes the replacement panel |

## For Noam to decide

- Line 10188 (TF-MAP-02, talk into a terminal on the map): voice typing now exists in the phone chat; do you still want it on the desktop map, or drop it?
- Line 10209 (TF-MAP-04, "waiting for you" panel on the map): the new chat design has its own "Waiting for you" strip; keep a separate one on the map, or drop it?
- Line 10542 (October hardening backlog, TC-078 and following): old review list, numbers were reused by another plan; keep the list, or archive it and re-create only what you still want?
- Line 10884 (TC-170 lifecycle work, all switches off): still wanted after the chat rebuild, or archive?
- Line 10888 (native runtime checkpoint, Oct 5): still wanted, or archive?
- Line 11020 (complaint #18, stale cards on the map): did the map and the phone ever get compared; done or still open?
- Line 11085 (TF-128, the old work panel): the new right-hand panel replaces it; archive this one?
- Line 11625 (request-to-result repair, Oct 30): does it overlap the assignment-contract task (S2.31); merge them?
- Line 13 (complaints #5 and #2, Oct 26): was the restart done and the fix live, or still waiting?
- Line 64 (TF-096, agents as teammates): big feature; which parts are you still waiting for?
- Line 259 (TF-091, Goal/Task cards): you have been using it; is it good enough to close?
- Line 5 (TF-122, dashboard in bot chat): replaced by the new right-hand panel; archive?
