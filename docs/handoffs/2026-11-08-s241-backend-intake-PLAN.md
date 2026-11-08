# S2.41 — backend-owned child intake: build plan (written 8 Nov 2026, from a read-only trace and a failed subagent attempt)

Task: plan task S2.41, Reliability path lane. Noam's words (R-24672/R-24673, 6 Nov): "wait no patching! fix this structurally". On 8 Nov (R-25276) he said "so do it fully", then chose "Build it carefully now" on the question card.

## Read this first: facts that corrected earlier assumptions

- Main already has the hardened heartbeat writers (`publish_child_heartbeat_files`, `publish_child_launch_heartbeat`, `write_child_file` in `src-tauri/src/commands.rs` near line 4390-4411) and the window state file (`publish_child_window_state`, `.window-state`: loading / polling / failed). A subagent worked from an OLD checkout and wrongly reported them missing. Always check `git log -1` and that these functions exist before trusting any report.
- A subagent cannot write code in this repo: the sure gate (`scripts/termfleet-sure-gate.mjs`) ignores answers recorded inside a subagent. Do not bypass it (`TERMFLEET_SURE_GATE=off` is Noam's switch only). Write the code in a top-level session: `termfleet-sure "<Root cause + Confidence: HIGH + fix + side effects>"`, then `node scripts/termfleet-plan.mjs S2.41`, then `... cause "<assumption>" "<rule replaced>" --test <test file>`.
- Phase 1 as first designed (a process timer rewriting `.listener` and `.project-launch`) is NOT worth building: `.project-launch` carries the window's own capability version, so a timer would overwrite it; and a fresh `.listener` with no taker only makes a request wait and time out, while the CLI already waits while the window state says loading. Skip phase 1.
- Today it works: `termfleet-child status` says app running, listening, layer polling. The remaining gap is only: while the window is closed, loading or stuck, a start request is not started.

## What phase 2 must do (only this)

Backend (app process, not the window) takes simple start requests, starts the daemon session exactly once, and records it; the window later attaches the card.

Scope for the first build: version 1 requests with an explicit `cwd`, no `handoff`, no `replace`, no `projectId`, not exclusive-owner, not scoped. Everything else stays window-handled (v2 project launches need group validation from workspace state; v3 handover and `replace` need native quarantine and tab state; a request with no `cwd` takes it from the parent tab in the window store).

Known behaviour of the window path that the backend path must match (see `src/lib/childRequestLoop.ts` `handle()`, ~line 35-200):
- 6 starts per minute limit (`MAX_SPAWNS_PER_WINDOW`, `SPAWN_WINDOW_MS`) and result `{ok:false, reason:"rate-limited"}`.
- provider availability check (`checkAgentProvider`), result `{ok:false, reason:"provider-unavailable", detail}`.
- the daemon already enforces the Claude launch denial at spawn time (`provider_launch_policy::check_command`).
- the startup command comes from `childStartupCommand` in `src/lib/childTerminals.ts` (~line 354): shell provider runs the task text; opencode `opencode --prompt <quoted>`; claude with model `claude --model <q> [--permission-mode acceptEdits for haiku] <quoted>`; otherwise `<provider> <quoted>`; always followed by `; exec "${SHELL:-bash}" -l`. Keep ONE source of truth: either port with matching golden-string tests on both sides, or make the TypeScript builder a Tauri command.
- the child pane id is `terminal-${tab.id}-${tab.activePaneId}`; the window mints the tab id in `createDefaultTab`, which accepts `id`, `activePaneId` and `splitLayout` overrides, so it can adopt backend-minted ids (the v2 `launchRequestId` match at the addTab lookup is the precedent).
- the result file is written by `child_request_complete` (`src-tauri/src/commands.rs` ~2040) as `{requestId, completedAt, ...result}`; the CLI polls `<id>.result.json` every 250 ms.
- exactly-once intake: `child_request_claim::take` (`src-tauri/src/child_request_claim.rs`) hard-links to `.claimed`, removes the original; one winner; an interrupted claim is never replayed.
- daemon session creation without a window: `DaemonRequest::EnsureSession {id, cwd, command, cols, rows}` (`src-tauri/src/daemon.rs` ~107/1097, `pty.rs` `ensure_detached` ~2087), idempotent by session id; Tauri wrapper `commands::daemon_ensure_session` (~1094).

## Steps

1. New `src-tauri/src/child_intake.rs`, started from the app process (`lib.rs` setup) on its own timer (about 1.5 s), independent of the window. Pure core with an injectable starter so tests use a fake: parse request, eligibility (the scope above), rate limit from recent intake records, mint tab and leaf ids, write `<id>.intake.json` with state `starting` BEFORE starting, call the starter, update to `started`, write the result file. Crash recovery: a `starting` record is re-checked against the daemon session list (never started twice: same session id). Skip minting if an intake record already exists.
2. `child_requests_take` must leave requests the backend handles alone, so the window and backend never both take one. Decide the rule in one place (a shared eligibility function), and test that a request is taken by exactly one side.
3. Window: new command to list pending intake records; for each, plan placement (`planChildLaunch`), `addTab` with the minted ids, mark the record `attached`. On open, reconcile: a `started` record with no card gets one; a record whose session the daemon no longer lists becomes `abandoned`. Cap of 8 children per parent cannot be enforced by the backend (needs live tab state): enforce it at attach time and keep the 6 per minute limit in the backend.
4. CLI `scripts/termfleet-child.mjs`: `ensureListener` should accept a live app process heartbeat for eligible requests even while the window is loading (it must still name the failing layer: app, window, poller).
5. Tests, headless only, throwaway `XDG_DATA_HOME`: Rust unit tests for eligibility, ids, idempotence (run twice, one session), crash recovery, rate limit; CLI tests in `tests/child-terminals.spec.ts` (a fresh `.listener` must still count as listening); a node integration test that writes a request with no window process and asserts one started session, one intake record, one result. Never start a real provider; use a stub command. Never run `termfleet-child spawn`.
6. Release: `bash /media/endlessblink/data/.dev-tmp/endlessblink/pipeline.sh <tag> <fix-proof test>` (fix-proof test must FAIL on the old code by assertion, not by a missing import: use a source-level test that reads the files), `CARGO_BUILD_JOBS=2 npm run release:install` (it refuses if another build runs; wait), restart the bridge, relaunch only the app window (terminals keep running), check `node scripts/live-status.mjs`.

## Constraints and house rules

Commits on main, nothing pushed. No headed browser, no `tauri dev`, no xdotool (private screens only). No live calls to cloud models. Short plain final messages; end a turn that touched shipped code with the computed "Live version:" line. Ask Noam only through AskUserQuestion. The claim gate wants proof output from the same turn for any "live / shipped / lost / matches" claim.

## Status at the time of writing

Nothing built for phase 2. This plan and the plan note on S2.41 are the only changes. Main HEAD at writing: see `git log -1`.
