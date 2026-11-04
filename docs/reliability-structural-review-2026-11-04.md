# Structural reliability work — 4 November 2026

Status: **in progress; not installed or proven in production**.

This review covers the original global reliability request and the subsequent
daily-driver handoff. No GitHub push, keeper replacement, live terminal
interruption, or replay of a pending delivery is authorized by this report.

## Established causes and changed authority

| Failure | Established cause | Structural change | Remaining proof |
| --- | --- | --- | --- |
| Unfounded repair completion | Existing markers and prose did not establish causal, revision-bound evidence. | Versioned regression evidence binds the old and new revisions, identical test bytes, affected files and completed assertion failures. Canonical repair intake binds request, session and repository; completion checks cause, reproduction, regression, artifact, environment and delivered behavior separately. | Installed hook execution and real delivered observations. Generic free-text claims outside canonical intake remain unsupported. |
| Incomplete or altered requested prompts | Formatting and control parsing processed fenced payloads as instructions or prose. | One shared fence parser separates literal payload from controls and presentation. Saved original text and copy actions retain the complete payload. | Real production reply through the installed release. |
| Rejected answers disappeared | Failed publication checks could discard the draft during correction. | Durable rejected publication records retain original text, digest, reason and exact turn identity; exact repeated rejection is idempotent. | Production rejection and recovery observation. |
| Removed chats or stopped turns could return | Delayed writes lacked generation and Stop admission checks; a wrapper discarded explicit creation options. | Creation is explicit, ordinary writes require an existing matching generation, restored chats rotate identity, and asynchronous main/side results revalidate identity. | Installed real lifecycle observation. |
| Unsafe integration or release confidence | Integration could mutate the target before candidate verification; a release helper discarded a tracked file. | Integration verifies an isolated candidate then updates the target with identity checks; release preparation preserves dirty work and refuses it. Private-check evidence cannot count as production delivery. | Concrete authorized branch integration and deployed read-back. |

Historical responsibility for the original lost response is unknown. The listed
source causes were reproduced or checked in the present implementation; they do
not establish who originally introduced the failures.

## Verification recorded so far

- Focused combined regression run: 91 passed, zero failed.
- Broader reply, literal-content, browser and trial-wrapper run: 104 passed,
  zero failed, skipped or cancelled. Output archive: `f32e6b1a2f6cc7a2`.
- Browser checks use an isolated bridge and headless browser. They cover phone
  and desktop, actual copy actions, rejected original drafts, reload and
  reconnect. They are test evidence, not production evidence.
- Frontend build completed. Existing bundle-size warnings remain.
- Installed-hook inspection found Claude and Codex disconnected; OpenCode's
  installed plugin links to this checkout, but loaded-session activation has
  not been demonstrated.
- The deployed reply producer is restricted to an existing authenticated,
  explicitly selected private headless context and one existing bot request.
  It must compare immutable release bytes, running source identity, exact
  request/reply identity and browser output. A receipt alone cannot substitute
  for fresh observation. Desktop requests are outside that producer's scope.

Evidence, canonical intake, safe integration and release checks also passed:
46 tests, zero failed, skipped or cancelled, output archive `9fd5a9627eae0bec`.
Stop, helper ownership, continuation and event regressions plus the standalone
literal regression passed 69 tests, zero failed, skipped or cancelled, output
archive `84504145fd4d596d`. No actual terminal interruption was sent.

## Entry-path coverage

| Entry path | Executable boundary | Observed here | Production gap |
| --- | --- | --- | --- |
| Claude terminal | Canonical intake and exact-byte installed pre-tool adapter; typed repair completion gate. | Adapter and installer regressions. | Not connected; no installed live invocation. |
| Codex terminal | Same shared gate, normalized tool envelope and canonical request binding. | Adapter, native goal and ordinary progress regressions. | Not connected; no installed live invocation. |
| OpenCode terminal | Existing user-message intake callback and pre-tool shared gate. | Plugin regressions; installed plugin links to checkout. | Active-session reload and live invocation unverified. |
| Helpers and resumed sessions | Provider adapter plus exact session/repository repair index; scope persists by request. | Durable scope, multiple repairs and lifecycle regressions. | Actual helper and resumed-provider execution unverified. |
| Bot main reply | Exact request scope before completion; durable rejected draft and bounded correction. | Real Bots.send with a stand-in provider. | Deployed provider turn unverified. |
| Bot side reply | Generation and Stop admission; rejection preserves draft and reason. | Side lifecycle regressions. | Deployed side turn unverified. |
| Phone and desktop | Shared literal parser, original source and actual copy action. | Headless isolated server, both widths, reload/reconnect. | Deployed version and authenticated real reply unverified. |

Unsupported paths are explicit: generic repositories lacking canonical repair
intake, arbitrary free-text success claims, unmapped external task IDs and
delivered behavior contracts without a producer. Stop hooks do not become
completion gates. This coverage does **not** establish global live enforcement.

## Daily-driver handoff baseline

The current baseline is not clean. In the equal 24-hour window ending
4 November at 00:00, the real-use scorecard found one silent bot and two stuck
results in 35 answers. A separate current proof sweep found failing signals for
long replies, reply pileups and empty replies. Forty-six Review entries lack
an automatic signal. Phone usage now contains taps; the handoff's earlier
empty-log observation is outdated.

The missing followed-Codex finished row has a concrete source explanation:
the lifecycle observer can accept a durable completion while aggregate pane
state still says working; the screen-state row condition requires idle, then
the follow ends before a later sweep can create that row. The candidate is to
project the accepted lifecycle identity into its owner-visible event exactly
once. That regression and implementation now exist: exact accepted lifecycle
identity projects one conservative "turn ended; result unverified" row, including
after reconstruction. Private authenticated phone/desktop checks exercise initial
render, reload and reconnect. They exposed and corrected a metadata collision
that hid the row as a task card. The next real finish is still required before a
production success claim. See the separate TF169 audit; the existing regression
matrix is intentionally untouched under the handoff instruction.

## Follow-on admission and recovery work

- Review archival no longer accepts a proof-shaped path or picks the first of
  two items with the same ID. A fixed per-item verifier must produce a fresh,
  single-use admission tied to the exact item, revision, tests, private scenario
  and actual delivered observation. TF138 has a bounded installed-pane-status
  recipe; this does not prove unrelated items. Unsupported items retain named
  gaps in the coverage audit. No carried item has been archived in this turn.
- The scorecard parser requires complete, unique headers and totals with valid
  counts. Missing or malformed data is unverified, never CLEAN and never grounds
  for reopening an item. Actual failing signals remain distinct.
- Lost-result monitoring extends the existing minute watcher. Only an aged
  canonical pending dispatch with fresh unpaused host facts can count as lost;
  passive observations, Stop, cancellation, stale parents, questions and held
  work remain excluded. Missing coverage is recorded as unknown. The existing
  persistent two-sweep deduplication remains the alert mechanism. The live timer
  and notification path have not been exercised here.
- Bot-chat automatic delivery uses the existing startup settlement hook with
  exact generation/source/send identity. A saved receiver message can settle an
  interrupted intent without replay. Legacy, terminal, held and ambiguous
  outcomes stay unknown; the real pending terminal delivery is untouched.
- S2.29/S2.33 safety and sunset rows live beside each executable step recipe in
  the existing private-check gate. The same exact-revision receipt now includes
  their recipe digest; it cannot omit the rows or their tests. Direct release
  admission covers the changed reply, delivery, watcher and archival surfaces.
  This extends the existing recipe instead of adding another proof store. Rows
  explain exact scope, fault behavior, interruption authority, rollback,
  negative tests, detector and retired authority. The actual rollback command
  was exercised against private release links and a trapped service manager;
  the host service manager and PTY daemon were never reached. All required
  checks must run without skipped tests.

Safety admission regression failed before the change (accepted missing safety
evidence), then passed. Its focused release/rollback/diagnostic/ship checks passed
12/12 with no failures, skips or cancellations, archive `83c78be69723e9e7`.
This establishes source and isolated behavior only; it is not deployment proof.

The broader checks also exposed persistence faults rather than only stale test
fixtures. Queue saves now require a successful same-generation canonical
read-back before removing the memory prefix, retaining queued work when a write
is refused, a bot is deleted or replaced, or a writer falsely claims success.
Legacy identity initialization now performs one guarded helper-state write and
compares saved records by field values, so harmless object field order cannot
reject equivalent durable state. The generation and related completion checks
passed 42/42 (`5d97e8defe925e9d`); maintenance checks passed 38/38
(`60280f2f520d01df`), and restart/provider checks passed 70/70
(`909da37ec66437d6`). These are isolated checks, not live-chat results.

Release review found that an inherited alternate-source test setting could
exercise another checkout. Private checks now pin that setting to their exact
clean checkout for both unit and move subprocesses. The release recipe also
includes actual removed-chat lifecycle and rejected-reply recovery regressions.
Move checks use synthetic isolated chats and fresh private keys; they no longer
copy operator credentials, private transcripts, or the live request ledger.
That change limits their evidence to synthetic behavior and exposed a real
restoration-generation conflict. Restoration now returns an explicit fresh
identity receipt, preserves every other saved setting, and keeps old callbacks
rejected. The real-Bots restoration, switch and two empty-home browser move
checks passed 26/26 (`f42429e4bf260387`); the worker's broader integration family
passed 31/31. No live chat was moved.

The same allowlisted private environment now fences the release smoke check.
It discards inherited home, provider, request and daemon overrides rather than
merely redirecting the bot configuration. A private fake-host trap exercises the
actual startup through its delayed terminal refresh; no real terminal service is
part of that check. Helper close paths also preserve and visibly report unknown
branch ownership coverage, instead of dropping that uncertainty from a
successful ordinary-close result. Exact owned helper disposition remains the
only branch integration authority.

The named remaining historical browser failures were rerun in isolation and
corrected at demonstrated fixture faults: the project picker fixture now serves
the real JavaScript module graph, progress-question setup creates a genuine
fresh bot, and provider-switch checks wait for the saved verification receipt
instead of a temporary label. A failing-provider control verifies rollback.
The combined provider, picker, progress-question and unchanged cleanup checks
passed 12/12 (`998a647b4ebf0e8e`). No failing browser test was quarantined or
silently removed; this is not a claim that the entire repository suite is clean.

An actual-app producer check found an additional literal-rendering boundary:
HTML parsing normalized CRLF in visible code although the copy attribute kept
the original. A real browser regression reproduced the byte mismatch
(`88e3b5bcdaace2ac`). Encoding carriage returns as character references before
parsing now preserves the exact code text; the focused checks pass 3/3
(`e9c2b2a397ea6aa4`). Minimal producer fixtures had not exercised the full app's
click telemetry; the actual-app producer check also reproduced that read-only
observation conflict. The collector now fulfills only exact same-origin usage
and presence POSTs locally, without delivering them or proving notification
behavior. Actual-page LF/CRLF copying across six views, authenticated reconnect,
and nine controls refusing other writes pass 8/8 (`ae479103ec1a32e0`).

The terminal keeper still needs separate owner authorization for replacement.
No current test, build or bridge deployment can prove keeper changes are live.
The daily-driver completion gate remains a full clean day in real chats plus
evidence-based Review disposition; it cannot be satisfied by synthetic tests.

The stable combined recipe passed 502/502 checks (`1cd4fa2dec3fe4a5`), with
59 changed JavaScript modules passing syntax checks and all 168 issue records
valid. The frontend typecheck and build passed (`b9bdbd8efc0cf306`), retaining
existing chunk-size and dynamic-import warnings. These are source/private proof;
the exact committed release still requires its own admission receipt and build.

A subsequent ordinary-send isolation diagnostic invalidated environment-only
containment as sufficient release evidence: caller identity intentionally uses
the operating-system account home, ignoring a redirected `HOME`. A guard stopped
the first attempted authority-store operation before any host write. The selected
replacement is an operating-system process boundary with the account home
physically mapped to a disposable home, private sockets, temporary files, PIDs
and loopback. Production caller resolution remains unchanged. Until the actual
ordinary-send check and complete release recipe pass inside that boundary, the
earlier 502-check result is a baseline, not final release admission.

The two historical request-menu checks and four removal checks also passed
6/6 inside the physical-home/private-network boundary (`a1ac4c4ad967215b`).
Their previously committed canonical-request, helper-enrollment and closure
fixtures retain the negative cases. This closes that named rerun gap without
claiming the complete repository suite is clean.

The ordinary-send regression now passes alongside the physical-home and private
loopback probe (2/2, `db120a3d66bfa4f8`). It checks each caller-store operation
against the exact disposable home inode, reaches a fixture-owned provider through
a fixture-owned service wrapper, and observes its answer in the real bridge's
saved chat. This does not replace the pending combined release check or prove
any production reply.

Independent review also rejected a counterfeit home symlink and a home outside
the owned temporary root before filesystem creation. Re-entry now checks the
actual mount plus inode identity; no environment flag alone skips confinement.
The focused runner family passes 9/9, and an independent boundary rerun passes
3/3. The read-only host root remains visible outside the masked home aliases, so
this is bounded home/control isolation, not a universal confidentiality sandbox.
The unconsumed standalone move markers are retired; the combined exact-revision
private-check receipt remains the sole release admission record.

Read-only service inspection distinguishes two delivery paths: the chat bridge
still points at the older immutable release, while the minute watcher's service
executes this checkout directly. Its existing timer may therefore consume source
changes without a bridge shipment. A successful timer exit alone does not prove
the new helper observations were present; fresh watcher evidence remains
unverified. No service was started, stopped or restarted for this inspection.

The first combined boundary run correctly refused admission: 514 checks yielded
494 passes, nine failures and eleven cancellations (`19f3a1289f65b44d`). Diagnosis
identified bridge-specific pause flags injected into neutral unit fixtures,
nested browser-artifact paths hidden by the private temporary mount, and one
restart fixture writing its generated module beside production source. These
are verification-boundary repairs; the original behavior assertions remain
required and the failed run creates no release receipt.

The next combined run reached 516/517 with no skips or cancellations
(`88144fdbadc13a36`). Its last failing fake-runner fixture depended on the
installed provider executable; it now supplies owned executable placeholders
and explicitly verifies unchanged preflight. That family passes 29/29
(`043a7e18b72db890`). The lifecycle family passes 11/11, provider and stale-pause
families 31/31 (`5b9b723b0ee77572`), and the read-only restart fixture 5/5
(`6cd4ee3059486cfc`). Final admission must still rerun the entire recipe on the
saved clean revision; these targeted results do not certify that recipe.

The exact clean `29a131295fb6` revision produced a valid causal regression proof
(`90138328d2b6497a`), but combined release admission refused and recorded no
success receipt. Its failure reporter exited before draining large diagnostics;
the replacement awaits both stream callbacks. New large-output unit and move
regressions reproduced the loss before the change, then passed with the original
two output/source-binding checks (4/4, `6b7618d1ee1134b9`). Independent review
found no failure-to-success path introduced by the reporting change.

A separately streamed clean run exposes the actual admission failure: 514/517
checks passed, with all three failures reaching the new chat but timing out on
its message box (`d7a818e8dcde5071`). The private move harness relied on an
ignored browser build absent from clean source. The selected correction builds
the tracked source in a disposable tree with its normal asset layout; production
asset routing and authority remain unchanged. Final exact-revision admission and
production delivery are still unverified.

The disposable source builder now copies only ordinary tracked files from the
release source paths, links installed dependencies and builds the chat at its
normal asset location before starting the copied bridge. Focused checks pass
5/5 (`815fc8b56ed8554f`): both synthetic identities complete their phone and
desktop flows, the caller-authority guard remains intact, ignored poisoned assets
and records are excluded, and a tracked symbolic link is rejected before copying.
No production routing override or loader hook is introduced. The complete clean
release recipe remains the next admission gate.

Clean `7938e57aa142` causal proof succeeds (`cc813b5521551866`). Its complete
private run clears the asset failures but refuses admission at 520/521, with
one browser test cancelled at its unchanged 45-second deadline and no skipped
checks (`333a0c54d48f6f5d`). The same test times out alone
(`9c52356c2d4c5ff1`), rejecting parallel scheduling as a sufficient explanation;
the proposed scheduling change was discarded. The collector currently aborts
forbidden requests but delays rejecting the observation until after all six
views. The selected correction rejects immediately on the first forbidden
request and closes its owned page, keeping the exact route policy and all
existing assertions. No release receipt or production success is inferred.

The first-denial regression reproduces further navigation on the old collector
(`e419a904b5acb365`). Its replacement passes the navigation and cleanup checks,
but phase diagnosis shows a second, independent test-budget defect: setup took
16.4 seconds, positive observations another 9.4 seconds, and the first six
rejection controls each passed in 2.3–2.8 seconds before the shared deadline
cancelled the seventh (`cbee5424f866d8fa`). Denial-to-page-close took 2–14 ms;
cross-origin rejection also worked. The test restructuring plan is to reuse
setup through a fixture helper and give each independent forbidden operation
its own fixture and unchanged 45-second deadline. Every LF/CRLF control, positive
six-view observation, broker check, unread-state and zero-write assertion remains
required; no skipped, retried or relaxed case grants admission.

At the requested dropoff, the split cases exposed a cleanup race: closing the
collector page removed its route before a sibling keepalive request was handled
(`f30f10611681ea44`); context interception alone still leaked
(`2a586d93571c1590`). The WIP now settles the active click before closing, keeps
an exact-page context handler through cleanup and exposes bound route methods on
the existing private broker facade. The single-case check passed
(`62b4212a55b8fd33`), followed by all 26 focused checks with zero failures,
cancellations or skips in 53.146 seconds (`3779ddad0166bc93`). Every LF/CRLF
denial retains zero service writes, early refusal and page-closure assertions.
Independent final review, clean exact-revision canonical admission, activation
and production read-back remain pending. No new tests were started for dropoff.

## Continuation review and canonical ownership (4 November)

Independent review of the complete saved collector/test diff from
`7938e57aa14209f8841bacaea52bd220d6055ef9` to `1b5a993f` found no actionable
defect. The review traced the exact-owned-page context handler, fallback for
other broker pages, immediate refusal, active-click settlement, pending-route
draining, exact-handler removal and the bound broker facade. The split tests
preserve the original 45-second deadlines, all nine LF/CRLF denial controls,
six-view positives, unread-state and zero-service-write assertions. The saved
26/26 result remains focused evidence, not clean admission or live proof.

Bounded metadata inspection found both original ledger source paths absent, and
the exact original conversation file in Codex's canonical archived directory.
The ledger still binds the original source and owner-message IDs. This explains
the current recovery failure; it does not establish when archival occurred or
retroactively attribute the earlier intermittent failure. The current desktop
request has a valid canonical metadata/intake binding and now owns its own
repair scope. No old ownership was reassigned, conversation resumed or record moved.

The structural correction separates the original logical owner from the file's
archival location: only a genuinely absent file under the real sessions tree
can recover its exact archived basename. Bounded first-record session, filename,
repository and declared-provider checks remain mandatory. External parents,
symlink escapes, dangling sources, present malformed sources and mismatched
metadata fail closed. Saved intake continues to use the original ledger source;
recovering metadata grants no delivered or completion proof.

The new archive regression failed before the correction with one assertion and
six passes (`837d679111a1373e`); an added dangling-source negative control also
failed on the first candidate (`dbd712b32d270871`) and was corrected before
admission. Final intake and shared-gate checks pass 18/18 with no failures,
cancellations or skips (`b8d7c41f98c8c99e`). Collector/intake syntax and
`git diff --check` pass. TF-168 and TF-172 remain verifying. Exact clean-source
causal checks, canonical private admission, immutable dry shipment, approved
activation and actual delivered proof remain pending at this checkpoint.

## Missing terminal reports: R-23667 / TF-176

This outcome is already planned in S2.14 (closing every handoff promise), S2.15
(completion evidence and bot follow-up), S2.24 (separate durable state stores)
and S2.25 (durable events and computed report obligations). S2.15 was checked
done despite its own full-day proof caveat. It is reopened through plan-door;
no new competing backlog or completion claim was created.

Bounded metadata from the reported pc-helper case shows one original helper
registered with a null provider, followed by four Codex follows for the same
pane and session in the same parent generation. No helper lifecycle enrollment
or completion event exists for that pane. The passive observer requires a
consistent original identity when follow history is present and rejects this
shape. Team start persisted the optional provider argument instead of the
selected provider already returned by the app's successful creation receipt.
This identifies a concrete enrollment failure, not evidence that every missing
report has this cause. No private transcript bodies were emitted.

The correction makes child creation the source of the original provider identity.
Bot launches refuse incomplete, failed, unsupported or conflicting receipts
without retrying the launch. The separate fixed-Codex scoped creation contract
is retained. No observer assertion or historical identity check is relaxed; no
old helper is rebound and no pending result is replayed.

The actual CLI regression failed with `null !== 'codex'` before the fix while
the existing 16 staging checks passed (`f0ddb371cad2be7e`). The expanded test
runs registration into the real bounded lifecycle parser and durable observer,
after repeated follows and a Bots restart. It records one exact completion on
repeated observation, and checks zero wake, dispatch, follow retirement or helper
history mutation. Five negative launch-receipt controls preserve uncertainty.
All 69 focused staging/caller/observer/projection checks pass
(`ef0c788d591bba86`), as do syntax, diff, issue and plan consistency checks.

Separately, exact clean source `2f0b4eee397446dfd5e21bedf39fa0b821d8e5ab`
passed both old-fail/new-pass causal checks, all 540 canonical private checks
and both synthetic bot moves (`63856b9078011b1b`). That admission applies only
to that source and does not admit the newer TF-176 correction. The live bridge
still runs release `0d3cf76627`; no release was activated. Fresh pre-ship live
scorecard (3 November 17:00 to 4 November 17:00 local) records four silent turns
and twelve stuck results. Production reporting remains unproven and TF-176
remains verifying pending fresh exact-source admission and authorized activation.

## Immutable dry-ship boundary correction

Exact source `6036e7e8226614df8d30e8c2b1fe4c95f6752eb5` passed the three
old-fail/new-pass checks (literal reply, archived intake and default helper
registration), all 540 canonical checks and both synthetic moves
(`51e32a239d501a07`). Its immutable dry build succeeded, but actual release smoke
failed (`60127f83762be948`); no switch occurred.

The confined smoke process hides host `/tmp` but had no mount for the exact
immutable release stored there. A bounded syntax-read comparison reproduced
MODULE_NOT_FOUND with source cwd and success with exact release cwd. The
new real smoke regression preserves the original source-checkout check and adds
a read-only archived release under `/tmp`: the former passed and the latter
failed before the correction (`503b1bce44294b53`). The correction sets smoke cwd
to its artifact, reusing the existing exact read-only cwd mount. It exposes no
broader temporary directory, host home, socket or network authority. All nine
smoke, physical-boundary and rollback guards pass (`fe1ccaa225c78aff`).
The existing finished-observation safety recipe now also requires the actual
team-start enrollment regression, so future canonical admission cannot omit it.
Fresh final-source causal proofs, canonical admission and a successful immutable
dry ship are required again; earlier revision receipts are not reused as approval.

The nested exact-revision smoke proof for `b7509c99` then exposed a second source
dependency: the smoke command invoked the checkout's launcher, hidden when both
source and release live under separate private temporary paths. That proof
failed and wrote no success receipt (`2f6153ed65daa4f2`). The smoke command now
uses the launcher's copy inside the exact archived artifact. The archived test
fixture links installed dependencies by resolved entry, so it does not secretly
depend on its disposable source checkout. Both actual smoke paths pass with
the original 20-second deadlines (`37d2ec766a4698d1`). No boundary or assertion
was weakened; final exact-source admission is still pending.

## R-23667: interrupted polling also hides completion evidence

Revision `8e363ecd6be0f2735a51213bb394d790f616f90a` passed all four
causal recipes, 563 canonical checks and both synthetic moves
(`7ac2551b2f9ae812`). These receipts cover that revision only; the further
correction below requires fresh admission and no release has been activated.

Read-only live metadata showed retained `bot-events` and `held-delivery`
operation intents alongside an uncertain delivery, with no maintenance marker.
The automatic barrier retains those aggregate operations and blocks the active
bot-event loop. That loop was also the only publisher of identity-linked finish
rows. Passive source observation persisted receipts but intentionally could not
publish those rows. No marker or delivery was removed, settled or replayed.

The new real-process regression preserved the original paused-server case and
all 45-second deadlines, daemon request guards, provider/subprocess/socket
denials, prior chat prefix, queue, in-flight work, question and retained bytes.
Its added exact-owner case captured the completion but failed with zero visible
finish rows before the correction (`fe9161319c63dc3e`).

A separate drained passive publisher reuses the existing strict projection with
only bound read/chat/append capabilities. It has no wake, reconcile, queue,
terminal-input, follow-retirement or close capability. Publication failures
leave receipts intact for retry. Source observation failures cannot skip the
publication stage. The new real-process case now passes
(`460ce0b72fd5d1a8`) while automatic actions remain paused and interrupted
operation bytes remain identical. The receipt-only observer and its no-finished-
publication assertion remain unchanged.

This is part of S2.14/S2.15/S2.24/S2.25 and S2.35, not a new competing plan.
S2.15 remains reopened. This correction makes an exact recorded turn ending
visible as unverified evidence; it does not claim a checked findings report.
Unknown historical helper identity is still refused. The reported real helper
has that enrollment gap, so neither retrospective repair nor report replay is
claimed. Full operation-local recovery, checked findings in the real chat,
authorized activation and the clean real day remain unverified/in_progress.

The final focused observation/publication/projection/process suite passes all
30 checks with no skips or cancellations (`29f3fcc5b750cead`). Added publisher
checks cover append failure/restart retry, exact deduplication, draining, new
owner, foreign generation and unresolved source while retaining the interrupted
intent byte-for-byte. Syntax, issue validation and diff checks also pass.

## Approved activation blocked safely at the durable artifact check

The owner approved the bridge-only restart through the app button. The real
installation built `~/.cache/termfleet/releases/unify-bbdbb579b2`, but confined
startup failed before `apply`; live release remained `unify-0d3cf76627` and no
process was restarted. The physical private-home replacement hides artifacts
stored beneath the actual OS home. The earlier temporary artifact case could
not expose that installation-location failure.

A new nested, fully confined real-OS-home artifact case reproduces the failure
(`d8fcfc43730e8dbd`), preserving the original two smoke cases, their 20-second
deadlines and every host-read/socket/empty-config assertion. The correction
copies a built artifact with its metadata and verbatim dependency symlinks to
an owned separate temporary directory; the existing exact cwd mount exposes
only that artifact read-only. No private-process-boundary exception was added.
Source-checkout smoke still follows its existing path. No user data, records or
pending work is copied, moved or replayed.

The smoke/boundary/release-safety run passes all 12 cases
(`1918805c9e038b23`). Final smoke cases also pass (`7e1767790c3170c4`), comparing
the actual startup artifact's server bytes and release metadata, verifying its
read-only mount and owned-copy cleanup. The bridge and helper-reporting payload
are unchanged from the approved revision. Fresh exact-source admission and
another successful durable startup are required before any activation or
installed claim.

Revision `22d614e7` passed all 570 canonical checks and both private transfer
scenarios (`149cd12b37f1d667`). Its smoke causal proof was refused
(`dab3f7f0a92a49bd`): child TAP embedded verbatim in a parent assertion diagnostic
was parsed as extra parent failures. The test now encodes that diagnostic as one
JSON string and explicitly checks child process error and signal first. No
production or proof-reader rule changed, and all original assertions and
deadlines remain. The three corrected smoke cases pass (`be24577dd397050c`).
Fresh exact-revision proof remains required before the approved activation.

## Clean source and existing runtime data are separate authorities

Revision `493df7ab` passed 570 canonical checks, both private moves, five causal
proofs and immutable dry startup. The approved durable install restarted only
the bridge. Installed read-back then returned HTTP 503 for scoped action
evidence: `termcontrol/data` pointed into the clean review checkout rather than
the existing live data directory. The previous bridge was immediately restored
with the normal rollback command. Authenticated in-memory metadata again matched
the old release and PID. Pending-operation SHA-256 digests remained identical;
the terminal keeper and dock app were untouched. This was not a successful ship.

The builder now derives the mutable data binding from the existing configured
live release, resolves its existing directory without creating or copying data,
and refuses missing authority. Reusing a built artifact also requires the same
live data binding. Source and dependency locations remain source-owned.
An actual clean fixture repository exercises the real build command with a
separate live store: both retained-directory identity and retained bytes must
match, while a missing directory must refuse. Both completed assertions fail on
the prior builder (`11f8c5c6da3293e4`) and pass on the correction
(`e9b301e15b116fbd`). This guard is part of the canonical release-boundary recipe.
Fresh admission and installed authenticated read-back are still required.

## Corrected installation and bounded live evidence

Installed source is `5e7925e740390b69a81bbfd8a3ced0942e0fc0bc`, after fresh
572/572 canonical checks and both private moves (`1c1bfe9bdd269393`). Six exact
causal proofs passed: literal reply `1f8dc9ffa7321d0c`, default launch
`71afadf625843817`, intake `1495306762f47835`, durable smoke
`bb660460cfed29e6`, existing data binding `26feb44a6d3bca60`, and passive real
server publication `cd4dcd3f63720af0`. Immutable dry startup passed and printed
Would switch (`4edd1992300e8443`). The owner-approved bridge-only install then
passed durable artifact startup and normal health admission.

At 16:20:23.673Z the installed bridge loaded as PID 2222501. Authenticated
API-only read-back through the normal loopback product sign-in matches that
PID and runtime digest
`253167554a481871ba8a5f2a2f53db7c5d078acb096adffda59f47f6dd5b37a8`.
Served index, internal-message and reply-content bytes match this exact release;
the existing event-data directory resolves to the original main checkout data.
CLI links name the durable installed release. Doctor still reports the same
dock app PID 41622 and canonical keeper alignment; neither was restarted.

Ten previously missing conservative finished rows were saved at 16:12:03Z during
the earlier brief installation, across three bots. They match current owner,
generation, exact completion event hash and valid enrollment, and each remains
one copy through the corrected restart and later sweeps. They are turn-ending
observations, explicitly result unverified; no automatic checked finding is
claimed. All three retained-operation file SHA-256 digests are unchanged and
automatic execution remains paused. Desk was not resumed.

Actual installed localhost chat DOM read-back (`42b1c27918e2e6a0`) retains exactly
one such row in bot `3227127c7b85` at 1440 and 390 widths through initial load,
reload and offline/reconnect. A disposable headless memory context used normal
loopback sign-in; no credential file, copied profile, forged cookie, screen
takeover or production fixture was used. Non-GET requests and unrelated GET
routes were blocked, read acknowledgements removed, and an unsettled terminal
card would refuse the check before navigation. Bot, helper and chat records
remain byte-identical. This proves that exact saved row renders in the real
installed chat under these constraints; it does not prove a physical device,
an actual desktop-source request, the original pc-helper incident or checked
findings reaching the owner. Metadata artifacts are under
`/tmp/tf-reviewed-5e7925e7/` (installed-readback, saved-completions,
retained-operation-digests and live-finished-ui JSON).

Equal five-minute windows 18:15:23–18:20:23 and 18:20:23–18:25:23 local both
score zero failures; the first has no owner activity, the second one owner
message and one answer. This unequal, tiny activity cannot establish improvement.
The 24-hour pre-install baseline still records four silent chats and twelve
stuck results. The original missing helper identity, full operation-local
recovery, automatic checked-result delivery, next natural owned completion,
full clean real day and 53 Review proof gaps remain open. Overall status is
**in_progress — installed, not yet proven for the full requested outcome**.

The existing S2.15 task was updated through the plan door and remains open;
plan/database read-back passes. The existing `termcontrol` / `termcontrol-web`
registry records now contain the installed revision, runtime and bounded DOM
evidence; checker passes with lifecycle still unknown and existing consent gates
unchanged. The prescribed project-note updater is absent at its documented
location; a bounded filename search found no replacement. No alternative note
authority or memory was created. This repository audit and the existing plan
retain the current continuation state.

## Continuation: delivery uncertainty scope, 4 Nov 19:20

Read-only installed identity still matches5e7925e7/PID2222501 and its recorded
source/assets/data binding. The three retained operation digests are unchanged.
No new owned completion was saved after the restart. Equal one-hour scorecards
(17:20:23–18:20:23 and18:20:23–19:20:23 local) contain respectively0 and1 owner
requests,0 and1 answers, and0 counted failures. Unequal activity and no new
completion make this insufficient for improvement or full-day proof.

S2.35 already intended delivery-local uncertainty, but live execution lost its
operation type when retaining an unknown outcome. The constructor restored
`delivery:true` after restart while `finish()` omitted it, making the same
uncertainty globally pause unrelated automation until reconstruction. Four new
regressions first failed on explicit uncertainty, missing receipt, synchronous
throw and asynchronous rejection. Shared typed retention now derives scope from
the original operation kind in every path. Unknown pending bytes stay exact,
the same item cannot replay, unrelated work continues, and restart agrees.
Receipt storage failure still blocks globally; strengthened create/rename
failure assertions prove that in the same process, too.

Focused suite57/57 (`fa5201656b1d19b4`) and strengthened persistence suite13/13
pass; syntax, diff, issue validation and doctor pass. Independent read-only
review found no actionable defect. This extends the existing S2.35 guard and
TF-143; it does not change unrelated regression-matrix history. Exact clean-source
admission, immutable startup and source-specific activation authority remain
pending for this new correction. Installed5e7925e7 remains unchanged.

Independent source mapping also confirms legacy aggregate `bot-events` and
`held-delivery` records have null references and no exhaustive child-effect list.
Neither timestamps nor matching child deliveries prove every effect settled.
They stay retained and globally blocking. A future structural scheduler must
track parent lifetime without treating it as an effect, and journal **every**
actual wake, send, reconcile and related mutation with stable target/occurrence
identity and receiver evidence before removing aggregate execution journals.
No whitelist, legacy rewrite, replay, provider call, Desk resume, terminal close,
keeper restart or release activation was performed in this continuation.

Original pc-helper metadata remains unchanged: creation provider null, later
follows lack authoritative follow-assignment receipts, lifecycle says the turn
ended, but no valid owned completion event or checked report exists. Do not
retrofit creation authority from those later follows. Overall **in_progress**.

Exact committed candidate222c2549234a0a2b492a044bfac64315da266c42 subsequently
passed fresh causal admission against actual installed5e7925e7
(`f2bb77d6ccc69bb5`), all576 canonical checks and both private move scenarios
(`22c45910b4133e4f`). Immutable dry ship built the exact clean artifact and passed
confined startup, printing Would switch (`b5266dcfcb06e828`). Concrete review:
`/tmp/tf-reviewed-222c2549/RELEASE_REVIEW.md`. No activation occurred. HANDOFF317–320
requires button approval for this new source-specific bridge restart; asked only
after the reviewable build. Previous approval was already consumed by installed5e.
The existing registry now records candidate proof separately from loaded revision;
the checker preserves lifecycle unknown. Overall **in_progress**; this candidate's
activation gate is **manual_action_required** until the button answer arrives.

## Approved222c installation and readback, 4 Nov21:05 local

Owner answered the exact reviewed-release button with "Approve this reviewed
bridge restart". Clean source222c2549234a0a2b492a044bfac64315da266c42 remained
unchanged. Normal durable immutable ship passed confined startup and restarted
only the bridge (`05d7f6cbf26ade0f`). Installed path is
`/home/endlessblink/.cache/termfleet/releases/unify-222c254923`.

Authenticated normal-loopback memory-session metadata confirms loaded
PID3751083 at2026-11-04T19:05:27.623Z and exact source fingerprint
`99dabba0828cb886880bc5a8d3b3ae075cab3730e9602892fbb5a093565bed5b`.
Served assets match, and the original runtime data directory remains authoritative.
All three retained pending-operation digests match the pre-ship baseline; legacy
aggregate holds still pause automation. Doctor confirms canonical keeper alignment
and unchanged desktop PID41622. No terminal/keeper restart, Desk resume, pending
replay, retained-record change, GitHub push, hook or paid review occurred.

The ten saved conservative notices remain exactly one copy each with current
owner/generation/enrollment proof. Actual installed localhost chat DOM at1440/390
shows one exact conservative row through initial load, reload and reconnect;
non-GET and unrelated requests blocked, read acknowledgements stripped, original
bot/chat/helper records unchanged (`d0c3be7c24f2af11`). This is saved-row rendering
proof, not a natural new completion, physical-device acceptance, original missing
helper identity, actual uncertain-delivery transition or checked findings report.
Evidence saved under `/tmp/tf-reviewed-222c2549/`: installed-readback.json,
retained-operation-digests.json, saved-completions.json and live-finished-ui.json.
Historical5e UI evidence was preserved exactly while the fixed-output runner ran.

The prior install's18:20:23–21:05:00 local window still has only one owner request,
one answer and zero counted failures. This has no new owned completion and is not
a clean real day or measured reliability improvement. New installation resets its
own observation boundary to21:05:27 local. Existing S2.15/S2.35 stay open; registry
reference/surface evidence updated with loaded222c and consent requirements intact;
checker passes, lifecycle remains unknown. Overall **in_progress — installed,
full requested result-delivery behavior not yet proven**. Approval gate satisfied.
# Prospective completion ownership correction

Owner button approved this exact revision; installed d5d0b7af at19:32:50.848Z
on4November (21:32:50 local), PID4148607. Durable release
/home/endlessblink/.cache/termfleet/releases/unify-d5d0b7af8c, ship7d6c25b24501f089.
Authenticated source85c1677ed870b7bc2ae7f81f22834af9ccd16f9119e1ac6a5c2ee880274f2180,
served assets and original data binding match. Three retained-operation digests
remain unchanged; global legacy hold stays. Doctor passes. Desktop/keeper
PIDs41622/41366 unchanged. Real installed localhost chat DOM1440/390 initial,
reload and reconnect passed with writes blocked and records unchanged283bef0e2b012c52.
Ten saved conservative notices remain unique; two fine-tuned notices now correctly
show currentOwnerMatches:false after newer owner messages, so they are historical
and cannot authorize new-owner work.

Equal local-time scorecard windows21:30:52–21:32:50 and21:32:50–21:34:48:
before1owner/1answer/1silent, after0owner/1answer/0silent. The answer crossing
the boundary and lack of new post-ship requests prevent a causal improvement
claim. Earlier calls using Z timestamps are not valid UTC windows: the existing
scorecard parser replaces timezone with local. These explicit local windows
supersede those exploratory ranges. No scorecard source change was made.
No natural new helper completion, checked findings, original missing report,
physical device or full real day has been proven. Approval consumed; no replay,
Desk resume, keeper stop or GitHub push. Runtime registry reference termcontrol
updated and path checker passes SHA1b58c54e6943e30298a80f9299209a8332ad9d8e100a1b4fed8cc86aaa54e74c.
Current evidence files live under /tmp/tf-reviewed-d5d0b7af; prior UI proof bytes
were restored exactly after the reused read-only runner wrote its historical path.

Exact source d5d0b7af8c5c5a0fcead55e8ffabc690c74418c3 admitted, not installed:
causal installed222c assertion-failure/new-pass proof ce9ea0c1c92ab524;
canonical576/576 and both private moves83e6a01c671bd4c5; immutable dry ship,
D97/D101 and confined startup smoke Would switch c7c7bfe0ff033644.
Review artifact: /tmp/tf-reviewed-d5d0b7af/RELEASE_REVIEW.md.
HANDOFF317–320 source-specific bridge restart approval remains pending.
Three retained-operation digests unchanged. Installed222c stays authoritative.

Implemented source candidate: six new regression cases; completion suite36/36.
Four original cases failed before the source change (ordinary wake count,
unadmitted RAM work, false receipt acknowledgement, false queue persistence).
Adjacent completion/continuation/manual and owner return/publication suite147/147
passed before the last two focused cases were added. Syntax, diff check and doctor
pass. Independent read-only review found no actionable defect. The existing
post-rename fault wrapper now returns the underlying successful writer result;
its injected failure and all original recovery assertions remain unchanged.
No installed behavior changed; exact release admission remains pending.

Candidate: retain one typed completion obligation, carrying the request to check
the exact result and report findings, instead of also launching an ordinary wake.
The ordinary wake is memory-only and does not pass completionEventPermitted.
Require successful durable helper-state writes before acceptance or RAM queue
insertion. Reuse existing event identity, admission and interrupted-turn recovery;
add no queue, provider permission, replay or dependency.

Regression plan: automaticOpen with refused fresh admission must save one observed
event and launch no ordinary wake; admitted completion must have one durable queue
entry containing the reporting request; explicit false persistence must return no
acceptance and schedule nothing. Existing restart/uncertainty tests remain intact.
This is source work only. Both legacy aggregate holds remain untouched, and the
original missing report and real checked-result delivery remain unproven.

## Completion receipt and follow-retirement continuation

Status: in_progress. Candidate: bind newly observed Codex completion evidence to
its durable event and retire only the exact followed helper incarnation named by
that event. Current duplicate acceptance checks event identity alone, and current
follow cleanup ends every active follow for the pane. Conflicting result evidence
can therefore be acknowledged, or cleanup for an older result can erase a newer
follow. Neither is authority to rewrite historical records.

Cleanup plan: first reproduce those failures with isolated regression fixtures;
persist an immutable projection of lifecycle source, result source, cursor, turn,
timestamps and bounded result digest in the existing event; validate that receipt
before acknowledging observation; persist exact follow-retirement intent alongside
it, then use the existing locked helper-history writer for idempotent cleanup.
Dynamic screen snapshots and closeability are not immutable result evidence.
Manual unfollow retains its existing explicit pane/all behavior. Passive observation
retains no follow-retirement capability. Legacy events without receipts remain
historical and cannot acquire a new strong acknowledgment from current enrollment.
Changed parent generation, owner or Stop invalidates receipt acknowledgment.

Falsifiable proof: conflicting source/result/cursor duplicates refuse without
changing saved bytes; dynamic snapshots remain idempotent; newer follows survive;
a fault after durable acceptance retries only exact cleanup once. Production
activation and real checked-result delivery remain separate, unproved gates.

Source evidence: four initial regressions failed on the unchanged implementation
(`/tmp/tf-receipt-red.log`, 36 passed / 4 failed); the correction now preserves newer
follows and compares immutable source evidence before acknowledgment. Additional
guards cover changed owners, legacy no-upgrade, false successful persistence,
conflicting readback, ambiguous helper history, and the existing acceptance/cleanup
fault retry. Dynamic screen text and closeability do not replace original evidence.

Independent review found a real compatibility defect in the first candidate:
owner-follow scans can extend beyond the completed result. A real-reader regression
failed, then passed after separating the immutable result boundary from the scan
checkpoint (`/tmp/tf-receipt-follow-red.log`). The broader process suite also exposed
ownerless historical observation losing its chat projection. A new regression
reproduced that failure; historical evidence is now saved and projected without
granting acknowledgment, cleanup or dispatch. Original assertions were preserved.
Structural unit guards: 258/258 (`/tmp/tf-receipt-structural-unit.log`). Source syntax
checks and `npm run doctor` pass. The isolated actual server checks now pass 2/2
(`/tmp/tf-receipt-process.log`): ownerless evidence is saved, exact owned evidence
is published while automation stays paused, no dispatch is attempted and retained
bytes stay unchanged. Final independent review found no further actionable issue.
Exact clean-source admission, immutable release, source-specific approval and live
checked-report proof remain pending. Installed d5d0 remains unchanged.

Exact source 31f9b2324823d19779a18f216f404fb43bf80290 has now passed clean admission:
the committed completion regression asserts failure on actual installed d5d0 and
passes on the new source (`/tmp/tf-receipt-exact-causal.log`); canonical private
checks pass 576/576 and both private moves (`/tmp/tf-receipt-private-check.log`).
The immutable review release built and its confined smoke passed; dry ship printed
Would switch without activation (`/tmp/tf-receipt-dryship.log`). Review artifact:
`/tmp/tf-reviewed-31f9b232/RELEASE_REVIEW.md`. New source-specific bridge restart
approval is required under HANDOFF317–320. Earlier approvals are consumed.

A natural completion was observed on installed d5d0 during this work: fine-tuned
turn 01a1a80c-0a6a-7b32-a7c0-0ef2e6f6a9c7 ended at19:45:27.215Z; its one exact
conservative finished notice was saved in the owning chat at19:45:51.665Z (24.450s).
The event remains observed, with no checked findings reply. This establishes
natural observation and saved conservative publication, not checked-result delivery
or UI receipt. Body-free metadata is in
`/tmp/tf-reviewed-31f9b232/natural-completion-on-d5d0.json`. The post21:32:50 local
scorecard still has zero new owner turns, so its zero failures are not causal proof.
All three pending-record digests remain unchanged. Legacy holds and original
pc-helper identity/report gaps remain open; no historical authority was invented.

## Approved receipt-cleanup installation and readback

Owner button approved exact31f9b232, then durable ship completed from its unchanged
clean source (not the temporary review artifact). Loaded19:56:40.387Z /21:56:40
Israel, PID330173; authenticated source
5914f17222dcb67751ebb71ab8619163a75f49474ae3551192c05aa5c00e9f61 matches.
Actual served assets and original data binding match; installed localhost chat DOM
1440/390 initial/reload/reconnect passes with non-GET writes blocked, read
acknowledgments stripped and bot/helper/chat bytes unchanged. Historical5e UI
proof restored byte-for-byte by the evidence wrapper. Three retained-operation
hashes and desktop/keeper PIDs41622/41366 unchanged. Doctor passes. Evidence:
`/tmp/tf-reviewed-31f9b232/installed-readback.json`, `live-finished-ui.json`,
`retained-operation-digests.json`; ship log `/tmp/tf-receipt-approved-install.log`.
Approval consumed. No replay, hold clearing, Desk resume, hook installation,
keeper stop or GitHub push.

Equal120-second local scorecard windows21:54:40–21:56:40 and21:56:40–21:58:40
contain no activity or owner turns; their zero failures are not causal proof.
Installed31f9 natural receipt/cleanup and actual checked findings remain unverified;
a full real day cannot precede21:56:40 Israel on5Nov and requires relevant activity.
The broader reliability work remains in_progress; 53 older proof gaps remain open.

Independent read-only source analysis confirmed ordinary completion execution
requires paused=false. A separate existing manual-return observer can operate only
with an intake-time one-use grant, exact owner/helper identity and all its fresh
idle/queue/question checks. Sanitized runtime metadata for the fresh fine-tuned
event shows no agentTask or ownerTaskReturn claim, no grant, and two queued entries
(`/tmp/tf-reviewed-31f9b232/exact-return-metadata.json`). Thus the narrow return
route supplies no authority for that old report. No grant, owner scope or receipt
was retrofitted. Safely settling unknown-scope legacy aggregates still requires
authoritative per-effect outcome evidence; freshness alone cannot replace it.
The new receipt/cleanup code is shipped, not yet proven on a new natural completion.
