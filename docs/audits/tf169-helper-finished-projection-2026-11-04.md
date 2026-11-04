# TF169 — helper turn-end visibility

Status: in_progress / verifying. Source and isolated integration evidence only;
the next real helper finish after authorized deployment remains unverified.
Bot workflow reference: `termcontrol`.

## Demonstrated cause and regression

The lifecycle observer durably accepted an exact Codex completion and retired its
follow while the pane still had aggregate `state: working`, `turn: idle`, and
`producing: true`. The visible finished row required aggregate idle, so the ended
follow could disappear from future sweeps without that row ever appearing.

Before correction the focused fixture accepted one event and ended the follow,
but had zero finished rows (expected one). A restart with an accepted receipt and
already-ended follow also had zero rows. A separate aggregate-idle regression
demonstrated two rows for one turn when both projection paths ran.

## Structural correction

`projectHelperCompletions` projects the exact accepted event identity, independently
of permission to run a provider, close a terminal, or declare successful work.
Backfill requires the current bot generation, latest owner request, matching event
digest, and exact canonical pane/incarnation/provider/session enrollment with a
resolved source and cursor. Missing, stale, foreign, initializing, or unresolved
associations produce no row.

The plain observation says “Agent · turn ended; result unverified.” Its distinct
`helperCompletionId` links the accepted identity without routing it into the
helper result report card. The initial headless browser test caught that routing
problem before the distinct marker was introduced. The raw helper report retains
`helperEventId`. Neither marker supplies successful-work or close authority.

Lifecycle publication now precedes the aggregate-state fallback. Exact event
de-duplication survives subsequent idle states and restart. A failed row write
leaves the durable receipt available and retries before follow retirement. Sweeps
also repair a missing row for an intact accepted receipt after follow retirement.

## Passive observer authority

A separate regression demonstrated that the bound `acceptHelperEvent` method
could reach `wake` despite `observationOnly: true` when the automatic gate was
open (two unexpected wake calls). The D100 wake branch now excludes passive
observation; reconciliation already excludes it. The passive facade still exposes
no chat publication, wake, drain, input, close, or follow-retirement capability.

## Fresh checks

- 74 focused event/lifecycle/projection/observer checks passed; an additional exact
  foreign enrollment-session refusal was then added and all 11 projection cases
  passed. Commands:
  `node --test termcontrol/test/helper-finished-projection.test.mjs termcontrol/test/finish-blocked-row.test.mjs termcontrol/test/bot-events.test.mjs termcontrol/test/helper-completion-observer.test.mjs termcontrol/test/helper-completion-observer31.test.mjs termcontrol/test/bot-lifecycle-admission.test.mjs`
- `node --test termcontrol/test/helper-finished-projection-ui.test.mjs` passed on
  an isolated authenticated server with headless Chromium, desktop and phone
  widths, initial load, reload, and offline/reconnect. It checks one visible row
  and real menu copy of a separately supplied synthetic report with fenced data.
  System observation rows have no copy menu; this does not claim otherwise.
- `node --test termcontrol/test/passive-helper-completion-process.test.mjs`
  passed against the isolated paused server with inventory-only fake daemon,
  refused host-private reads, subprocesses, and non-inventory input. Its fixture
  now supplies a synthetic model instead of falling back to the host model
  configuration, and waits for both the durable receipt and complete chat row.
  No guard was relaxed.
- JavaScript syntax checks and `git diff --check` passed.

No production process was interrupted, restarted, or deployed. Synthetic helper
results are code and isolated browser evidence, never real-chat delivery proof.
Acceptance still requires a real post-deployment completion with the exact row
visible once and a real-use read-back. The regression matrix is intentionally
unchanged per the handoff's preservation instruction.
