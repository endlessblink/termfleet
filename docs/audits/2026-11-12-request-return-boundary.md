# Request return boundary — 12 November 2026

Status: **in_progress — delivery source fix and private reconstruction checks; monitor release installed on disk, running-app verification pending; not reliable yet.**

## One failed journey

All times below are UTC; only receipt metadata was inspected.

| Step | Evidence | Verdict |
| --- | --- | --- |
| 1. Receive | Bot `3227127c7b85`, owner message `50291a070188`, request `R-27776` | Saved |
| 2. Assign | Delivery `D-821b43cd`; exact pane `terminal-557b7cdb-897a-46b8-bff4-68a1b98f2958-68a28ecc-870c-42d2-aca1-4ded5344a3dd` | Assigned |
| 3. Dispatch | Action receipt `received`, `worker_started` at 14:43:46.083; Codex session `01a1d036-ecd3-7351-af58-53773f0d87c0` | Receiver acknowledged |
| 4. Execute | Turn `01a1d036-f0f4-7ce0-afe5-4d53a7e8b8e3` completed at 14:50:03.123 | Terminal completed; intermediate progress delivery not independently established |
| 5. Return | Exact completion captured 14:50:17.868, event `2c132181036e976496b9f2064985d1ac9f584fbc546d82c80b73cc99c2e853a7`; no wake verdict and no parent answer until owner follow-up at 15:41:30 | **First observed missing receipt: parent wake/checked return after captured completion** |
| 6. Recover | Live barrier retains one unnamed uncertain operation; event sweep returns before reconciliation | Live journey remains blocked; private reconstruction only is verified |

The reply at 14:44:41 predates the completion and cannot count as its return. Follow-up delivery `D-4ce29cf6` was not confirmed; it was not replayed.

## Cause and limits of attribution

Authenticated installed metadata reported global pause `unsettled automatic operations`, with anonymous operation `a23737f8-a930-47d7-8e51-a8b629f82ff1` retained. It was created at 11:07:10.568; a terminal-health recovery was recorded blocked 154 ms later. Saved shell recovery metadata predating that event reproduces `Saved recovery identity needs attention.` in the installed implementation, with zero daemon calls.

The recovery preflight returned an error without `notSent:true`. The barrier therefore treated a proven pre-effect refusal as an unknown operation and paused all unrelated automatic work. Source causality is reproduced. The historic marker lacks caller/pane identity, so its exact producer cannot be conclusively attributed from the stored receipt. Several other production wrappers also use the anonymous label.

The installed bridge is `unify-865ad148e9`. An additional defect deletes anonymous uncertain markers on startup. Restarting alone would therefore erase uncertainty, not establish recovery. The source correction retains those markers, while preserving existing scheduled/read-only exceptions and delivery-local holds.

## Changes and checks

- `terminal-health.mjs`: only the two pre-dispatch validation refusals gain `notSent:true`; post-dispatch failure remains uncertain.
- `automation-pause.mjs`: absence of an operation label/reference no longer authorizes deletion after restart.
- `recovery-refusal-isolation.test.mjs`: missing/shell metadata, zero dispatch, admission remains open, journal prevents retry; post-dispatch failure retains identical pending bytes across reconstruction.
- `barrier-unreferenced-marker.test.mjs`: anonymous unknown remains paused and retained, with no effect authorized.
- `recovery-completion-return.test.mjs`: actual health/barrier/completion/publication/parent-return components, isolated fake provider child; interruption modeled by reconstructing stores before reply and after reply; exactly one checked original-chat reply, one provider input, one recovery attempt, original assignment preserved.

Focused command: `node --test termcontrol/test/recovery-refusal-isolation.test.mjs termcontrol/test/barrier-unreferenced-marker.test.mjs termcontrol/test/terminal-health.test.mjs termcontrol/test/automation-pause.test.mjs termcontrol/test/automation-drain.test.mjs termcontrol/test/uncertain-delivery-local.test.mjs` — **55 passed**. Two preflight tests failed before the first fix; two restart tests failed before the retention fix. Syntax checks and `git diff --check` passed.

Return integration alone: **1 passed**. Broader adjacent suite: **43 passed, 3 failed**. The identical three failures reproduce on untouched `ebe1b162` in a private nested checkout: dependent-approval fixture admits a parent run; a scheduled interrupted marker fixture expects global pause; cadence source extraction includes `import.meta` in a classic VM script. These are not declared repaired or waived for release.

Exact-commit regression proof for `62621de5db0d9eaf83ed4504e701203015722e3a` fails on installed `865ad148e9` and passes on candidate. Immutable bridge artifact `unify-62621de5db` built without promotion. The first full private release suite passed 986 checks and failed one provider-picker retry assertion: its `/Codex/` success wait already matched Claude's backup label before the retry request. The test now awaits the visible refusal and actual successful POST response, then checks Codex as primary, retaining retry-count and persisted-receipt assertions; the named test passes. Full release admission must be rerun on that test correction.

## Installed verification gate

The bridge, keeper, terminal input, and pending operations remain unchanged. Live unknown operation and separately held delivery `468b215f-ee05-471b-aaea-b3dad2a11760` remain intact; authenticated read-back still shows bridge PID 776017 and both retained records.

The canonical desktop installer completed and promoted monitor sizing revision `62621de5db0d` to immutable release `62621de5db0d-3182c7baddcf-0a71f3758830-ce8ff41df776`. `npm run verify:installed-release` passes from the exact release checkout; running it against the main checkout's different frontend build correctly rejects the mismatch. Binary SHA-256: `3182c7baddcf677ee8716d722d00e5e02d90e7edbaa335deeac0d392b27638ea`. This proves installed files and launcher provenance, not the running window or visual fill. Visible reopening/resize approval is pending.

The second full bridge private release suite on `0bb8927884` passed 986 checks and failed the competing outside-command store test at `bot-stores-module.test.mjs:94`. The provider-picker test now passes. The untouched store test reproduced the same failure in isolation: it assumes every nonblocking writer succeeds under contention. Its preservation scenario now waits on the canonical reentrant lock; a separate child-held-lock check proves ordinary contended writes return false without changing saved state. Both focused tests pass. Production store behavior is unchanged; this does not establish that callers handle every refused write. Full release admission must run on this correction, with no waiver.

The next gate on `cf2018ce76` passed 987 checks and failed the private restart fixture when its fake daemon parsed a zero-byte EOF as JSON. The unchanged restart test passed alone; the historical client's cancellation cause remains unproven. Candidate `536a7ead1e` tolerates only empty abandoned connections, explicitly probes empty and split JSON exchanges, and retains all original-message/shutdown/recovery assertions. Nonempty malformed JSON still fails. The focused restart test passes. Exact-commit red/green recovery proof and immutable bridge build succeeded for this candidate. Its complete private release gate passed **988 tests, zero failures**, and both isolated bot-move checks with no page errors. The receipt permits release admission; it does not supply installed or real-chat proof.

Current handoff state: **manual_action_required** for the two pending owner questions: visible app reopening/resize under the screen rule, and disposition of the anonymous unknown action without replay. Once answered, continue bridge promotion with preserved evidence and a safe rollback boundary, then the installed six-step interruption/recovery journey and equal-window real-use scorecards. Candidate worktree stays pinned to `536a7ead1e`; later documentation-only commits are not substituted for its release receipts.

Before promotion: exact-commit regression proof, release admission checks, and a forward/rollback path that preserves unknown operation records. Existing ship and rollback both restart a bridge; the old rollback target deletes anonymous unknowns and is not safe for this incident.

To resume unrelated automatic work, the historic anonymous action needs an evidence-backed disposition or an explicit owner decision to abandon it without replay, retaining its record. This is a decision about an unknown outcome, not confirmation that recovery succeeded. Do not delete/relabel it merely to pass a test.

Then verify the same six steps in the installed app with a harmless exact request; interrupt after durable completion but before parent return, recover the same ownership, and read back exactly one original-chat answer. Compare equal real-use scorecard windows; a private fixture or an empty window is not proof of reliability. Visible desktop interaction requires the owner's button approval under the screen rule.
