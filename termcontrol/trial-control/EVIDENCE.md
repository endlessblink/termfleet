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
