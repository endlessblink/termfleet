# Private integration evidence — 31 October 2026

State: **in_progress** for the live slice; private source integration is ready
for planner review. Issue **TF-164** remains **verifying**. TF-163 was already
reserved in the historical regression matrix, so this new issue uses TF-164.
No release, real bot turn, ownership transfer, paid provider, push, terminal
closure, or desktop interruption was performed.

## Parent comparison

Baseline: archive of `ebddce0c4508bb7c33a6c8dd2c68d7b6e51f3b5d`, with the
checkout's node_modules linked. It is a source archive, not a second git
worktree. Working run includes the shared checkout's unrelated dirty work.
Each run used fake `claude` and `codex` first in PATH and both
`TC_CLAUDE_BIN` / `TC_CODEX_BIN` pointing at blockers (exit 97). Local focused
fixtures override those paths with their own fake executables only.

Required command: `node --test --test-concurrency=4 --test-timeout=120000
termcontrol/test/*.test.mjs tests/*.test.mjs`, plus core/import/runner/chat/control
test files in the working run.

| Run | Tests | Pass | Fail | Cancel | Skip |
| --- | ---: | ---: | ---: | ---: | ---: |
| Parent | 2411 | 2320 | 84 | 4 | 3 |
| Working full run | 2512 | 2418 | 87 | 4 | 3 |
| Final focused integration after review | 95 | 95 | 0 | 0 | 0 |

The full run is **not green**. Name-based comparison is retained in
[test-comparison.json](test-comparison.json); rerun it with
`node termcontrol/trial-control/compare-tests.mjs <parent.tap> <working.tap>`.
It reports six newly failing names and three parent failures absent in the
working run. The six are accounted for, without rewriting the original result:

- `helper result survives core outage`: timed out in the broad run; passes
  in the final 95-test suite against the final integrated code.
- `PC app (WebKit): scrolled up, the view never moves while the bot works`:
  broad run failed its synthetic login setup (302), before scroll assertions.
  All four existing phone/WebKit scroll cases pass on focused rerun.
- Four names from another agent's untracked `routine-owner-intake.test.mjs`
  fail on focused rerun. Copying that same test unchanged into the parent
  archive reproduces all four failures there (2 pass / 4 fail). These are
  outside this integration's ownership and remain open to that agent.

Some late source/test additions happened after full-run glob expansion. The
final 95-test suite explicitly includes the finished durable import/provision,
history-drift boundary, runtime shutdown and switch changes. No assertion of
all-suite success or causal real-chat improvement follows from these checks.

## Final private checks

`node --test --test-concurrency=4 --test-timeout=120000` over:
`termcontrol/core/test/*.test.mjs`, `termcontrol/core/import/*.test.mjs`,
`termcontrol/runner/test/*.test.mjs`, `termcontrol/trial-chat/test/*.test.mjs`,
`termcontrol/trial-control/test/*.test.mjs`: **95/95 pass**, 52.9 seconds.

Independent review found two boundary gaps before commit: rollback rebased
unknown old-store changes, and attachment fingerprints were absent. Both are
corrected. Only exact transfer-written audit notes are excluded from an
immutable baseline. A real Bots/core test changes the shared ledger while
archived, proves off restores ownership, and proves the next on refuses the
stale import. Changed/missing original picture bytes also refuse. Re-review
identified no remaining serious issue in this scoped patch.

The first post-review 95-test run passed94 and failed one browser screenshot
capture with `Page.captureScreenshot: Unable to capture screenshot`, rather
than a behavior assertion. The full repeat above passed95/95. Both logs
are retained; the failed run is not silently replaced by the repeat.

Synthetic native history: 3,601 entries; 50 recent-page reads 133.8 ms,
observed heap growth 7,977,056 bytes, response 404,075 bytes. Synthetic imported
history: 3,667 entries; first projection plus 50 reads 247.2 ms, heap growth
11,953,728 bytes. These are measurements of these fixtures on this run, not
limits or physical-phone benchmarks. Paging, old unresolved items, changed
states and imported raw words remain covered.

Additional checks pass: strict trial TypeScript, trial asset build, frontend
`npm run build`, `verify:typography`, `verify:map-terminals`, scoped
`git diff --check`, and syntax checks. The frontend retains its existing large
chunk/mixed-import warnings. No Rust source changed. Frozen packaging source
builds the exact archive; actual release packaging/deployment remains unrun.

Private HTTP E2E exercises the actual account/session check, default-off
admission, fixed bot archive/exclusion, fake reply, owned core restart, queued
and helper refusal, repeated on/off and exact bot/routine/watch restoration.
Runtime tests cover a borrowed writer, unclean marker, unavailable core and
bounded shutdown of its exact owned stopped writer. No provider child is
inferred dead merely because a gateway PID is gone.

## Retained local artifacts

These files contain test output, not production chat exports:

| File | SHA-256 |
| --- | --- |
| `/tmp/tc-s1-parent-results.tap` | `8e1faa37458f1db30d479c71e3e83598563fe5ccc1b27cf6a42c7b518823d660` |
| `/tmp/tc-s1-working-results.tap` | `1539d9c328276e5b14b97ea419b10e427aedf24b43fd23ef5e9f6c5b8fbe73d2` |
| `/tmp/tc-s1-supplemental.tap` | `26b84b9f58e9a7bf7971be94d105097fd6eb89633a4d7eca46bb574b8b9f75cb` |
| `/tmp/tc-s1-existing-rerun.tap` | `d46d3b2b081869deda5e40b8e59ccbdab694e88e6f14f3665e26c1e40c8752b2` |
| `/tmp/tc-s1-parent-routine-probe.tap` | `37cf99a24c6c96edfb3675ed786109b538a7db7d51ca23c3eaad97d70743a294` |
| `/tmp/tc-s1-comparison.json` | `b28fb645c9d5ab075a598073b1ff1eee9a9758e495dd9121627e4ec62b0f452d` |
| `/tmp/tc-s1-build-final.log` | `a3625e1c2594928efa24c51bbf2d2e80d6ef98bde76c293f04419d7cb8e8e328` |
| `/tmp/tc-s1-final95.tap` (screenshot failure) | `43c7cec309530a5f90df38391eef717e94e28619ae8dc0c4e498343cd8b08c79` |
| `/tmp/tc-s1-final95-repeat.tap` (95/95) | `ee5b80931ea01a9eb9f43ef110f2abe7ce384a2dacd88b66da9c36dc25d3ff5b` |

## Still open

Actual reviewed release, authenticated live route, phone performance and
behavior, Noam's explicit trial approval, imported real history verification,
equal-window real-use scorecards, and the required trial observation period.
The locked design's D44 reversible dismissal/Undo and old-screen read adapter
are separate unfinished work. See [planner procedure](README.md) for exact
commands and refusal/rollback gates. Never mark the live slice done from this
private evidence.


## D82 trial page button — private implementation (31 October)

The assigned button slice is privately implemented and tested. Slice 1 live
acceptance remains **in_progress**; this helper did not ship, use the live switch,
call real AI, close operator terminals, or push. Main already contained the
underlying switch; this slice exposes it with owner authentication and a read-only
readiness report. Unknown readiness never enables start. Every helper is named
without being closed. Starting/returning refuse duplicate clicks, and a lost
response only reads durable state. Reopening an interrupted transfer offers
explicit return rather than automatic retry. Chat Stop remains available when
ownership or connectivity is unknown.

The readiness regression first failed because the method did not exist, then
passed. Fresh verification:

```sh
TC_CLAUDE_BIN=/usr/bin/false TC_CODEX_BIN=/usr/bin/false node --test --test-concurrency=1 --test-timeout=180000 termcontrol/core/test/*.test.mjs termcontrol/core/import/*.test.mjs termcontrol/runner/test/*.test.mjs termcontrol/trial-chat/test/*.test.mjs termcontrol/trial-control/test/*.test.mjs
# 98 passed, zero failed/cancelled/skipped; 85.7 seconds
TC_CLAUDE_BIN=/usr/bin/false TC_CODEX_BIN=/usr/bin/false node --test --test-timeout=120000 termcontrol/trial-chat/test/browser.test.mjs termcontrol/trial-control/test/integration.test.mjs
# final UI source: 10 passed, zero failed/cancelled/skipped
npx tsc -p termcontrol/trial-chat/tsconfig.json
node termcontrol/trial-chat/build.mjs
npm run build
npm run verify:typography
npm run verify:map-terminals
node --check termcontrol/trial-control/integration.mjs
node --check termcontrol/trial-control/switch.mjs
git diff --check
```

Only fixture-local fake Claude/Codex executables override the false provider
binaries. Focused switch/integration25/25 and isolated runner18/18 also pass.
Retained logs: `/tmp/tc-d82-private-tests.log` (first concurrent run),
`/tmp/tc-d82-private-serial.log` (98/98), `/tmp/tc-d82-focused-tests.log` (25/25),
`/tmp/tc-d82-runner-recheck.log` (18/18), `/tmp/tc-d82-final-browser.log` (10/10).
The first concurrent run had97passes, one runner fixture startup timeout and one
file lifetime cancellation. The unchanged runner waits only three seconds for
its private core and registers cleanup after startup; its timeout kept the file
alive until the120second test limit. The isolated runner and sequential complete
suite pass. The original failure is retained, not erased or called a green run.

Private headless desktop1400x940 and phone390x844 checks show no horizontal
scrolling and preserve design A header/sidebar/composer geometry. A disposable
visual reviewer compared both with the locked mockups: the narrow band uses the
existing dark brown palette, subtle borders, rounded button and restrained
text; phone wraps its explanation above the button. It consumes some history
height, with the composer and control visible. Screenshots/geometry are in
`/tmp/termcontrol-trial-chat-evidence/`; the approved mockups were not modified.
This is private visual evidence, not live owner-device proof.

Registry reference `termcontrol` / surface `termcontrol-web` passed the workflow
checker before edits. Purpose, Noam ownership, web channel, service, secret
references and no-terminal-intervention boundary are unchanged. Read-only user
service provenance lookup returned `Failed to connect to bus: No medium found`;
no loaded release claim is made. The external registry already contains unrelated
uncommitted edits, so this receipt is kept with the slice for its owning planner
to reconcile instead of committing another agent's registry changes.

The shared checkout began with unrelated untracked `.backups/`, `.worktrees/`,
`docs/design/` and `live.json`; they are preserved. No tracked unrelated edits
were included. Next: planner reviews the source commit and ships; Noam alone
uses the signed-in page's readiness/start/return controls. Production readback,
physical phone use and equal-window real-chat scorecards remain planner gates.


## D83 — fresh Start and stuck helper results (31 October)

Private implementation only; live Slice 1 and TF-164 remain in progress.
Start now imports and manifest-verifies a fresh consistent snapshot, verifies
again after core restart, and only then records moved old helper results with
new item ids. Earlier trial records remain retained. Copy progress is polled
while Start is pending; all independent readiness/refusal reasons are shown.
A granted return handoff without a verified link to the observed results still
refuses. No live source, provider, terminal, release, or public remote changed.

The opt-in live-file test copies health-coach, ledger and saved owner words
into a private temporary fixture and never prints source text. It proves all
25 observed results have exact text, recorded attribution, visible imported
items and corresponding old moved ids; fresh history after the earlier import;
open-helper refusal with unchanged files; failure after archive with byte-exact
old-folder and scoped-routine rollback; interrupted Back retry retaining moved
states; repeated Start/Back; and retained earlier trial records. The unchanged
copy additionally refuses an unrelated unbound granted return handoff. Only
the private fixture explicitly cancels that separate grant to exercise success;
the real grant is untouched and remains a live readiness gate.

Review corrected recovery to select the durable fresh record before checking
its worker marker in every reopened phase. Six reopened-phase marker guards
pass. Rollback stages and verifies the replacement before displacing either old
directory; backup bytes are synced before the switch journal references them.
A restore-stage failure regression confirms the current old files and routines
remain untouched. Helpers proven already closed use the same closure evidence
in preflight and archive; no terminal is closed by the transfer.

Required suite command (the provided runner places fake claude/codex first in
PATH and sets both provider overrides to blockers):

```sh
TC_D83_COPY_LIVE=1 node /media/endlessblink/data/.dev-tmp/endlessblink/claude-1000/-media-endlessblink-data-my-projects-ai-development-devops-termfleet/5bd7e671-06a0-4c5b-a439-a9811ddb34af/scratchpad/run-blocked-ai.mjs \
  --test-concurrency=1 --test-timeout=120000 \
  termcontrol/core/test/*.test.mjs termcontrol/core/import/*.test.mjs \
  termcontrol/runner/test/*.test.mjs termcontrol/trial-chat/test/*.test.mjs \
  termcontrol/trial-control/test/*.test.mjs
```

The live-file test is opt-in; ordinary suite runs never read those private
sources. Its source paths were resolved against the loaded gateway without
reading credentials. An unbound granted handoff cannot be silently erased just
to make Start pass. Planner must settle it through its owner before attempting
a live trial, then separately authorize release and live/phone/scorecard proof.

Retained runs: initial sequential104/104; concurrent110/111 (copy test expected
old generic wording after the refusal became specific; test-only assertion
corrected, focused copied-live rerun1/1); concurrent111/112 (unchanged runner
Stop-from-another-client test failed; isolated runner18/18 passes). These failures
are retained in /tmp/termfleet-d83-final-suites.log and
/tmp/termfleet-d83-verified-suites.log; isolated diagnostics are in
/tmp/termfleet-d83-runner-details.log. Final sequential result recorded below.

Additional checks: headless chat browser6/6; strict trial TypeScript and frontend
build pass (existing chunk warnings retained); typography/map source checks,
scoped JS syntax and diff checks pass. No Rust changes. No production or physical
phone success is claimed, and no scorecard improvement can be claimed without
an authorized ship and equal real-chat windows.


Final D83 sequential result: **112/112 PASS**, zero failures or skips, including
the opt-in copied-live source test. Log /tmp/termfleet-d83-final-sequential.log,
SHA-256 d828b8c80812b7182ee9f103b4b49ce6feaf78247c52935bacda7762c68d44e6.
The failure run hashes are 1d69c144a845dc2d697a6efda2f9fa84149cb807f19f60d7dc077cb4143365be
(test wording) and c2374514a576bb5a6f4c3e03b50cab6107bd28f623e5ef0d873dc1928a04b73c
(concurrent runner Stop). No source change followed the final green run.
The external bot registry received one scoped evidence line atop its existing
dirty changes; none of that checkout's unrelated work was staged or committed.
The configured project-notes utility is absent; the continuity entry was appended
to the existing canonical TermFleet project note instead.
