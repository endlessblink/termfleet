# Request lifecycle investigation — 2026-10-29

## Chat access return — 2026-10-29 17:09 UTC

Noam explicitly approved the separately reviewed paused normal return. Fresh
450-file candidate checks and preserved authority-state checks passed, the exact
override was replaced, effective command verified and the chat service restarted
once. Authenticated readback proves PID 88127, reviewed source digest
`b1d898d7743620aa1dac019c028068b2c2ac783f645a76766bd0264b086ffc9d`,
automatic work paused, exact frontend bytes and successful bot-list access.
Saved authority fingerprints still match across both queues, conversation
identities, operation records, daemon and all nine terminal sessions. See
[executed return and proof](normal-return-decision.md). No provider, private-chat
read, visual trial, replay, unpause, desktop/daemon restart or terminal closure
was performed. R-20626 is **ready** for Noam to refresh and open a bot chat;
manual/visual confirmation is outstanding. This supersedes older references
below to current inspection mode and missing return approval. The overall audit
and original product requests remain **in_progress**.

## Current operation readback — 2026-10-29 16:52 UTC

Follow-up: restoring chat access is now the active user priority. The
[exact paused return preview](normal-return-decision.md) is prepared, with an
explicit normal entrypoint, automatic pause, waiting notifications disabled and
dock changes disabled. Eight existing regressions and two production-style
synthetic startup cases passed; both cases ran beyond 125 seconds with unchanged
retained authority files, read-only fake-daemon requests and no process/provider
or outbound connection attempts. The 450-file source/assets/dependency manifest
matches the reviewed committed runtime. This is offline evidence only. A linked
approval question has been presented for the separately reserved normal return;
no normal activation has occurred. Current gate: **manual_action_required** for
that exact return approval. Initial live acceptance will read metadata, frontend
bytes and bot-list metadata only; it will not fetch private individual chats or
retire their question cards. Original request outcomes remain unfinished.

The exact controlled-maintenance preview was approved by Noam's `go` and executed.
This supersedes historical references below to missing maintenance permission and
the old running background PID. Authenticated readback now identifies PID 4090423
and frozen graph `a56c0d23e122440e1c260a85480fdd004dfc64c15beb6087ca335af024dad22c`.
The operational server is not loaded; dispatch and recovery are disabled. Before
and after fingerprints match exactly across saved bot conversation identities,
ordered queues (two messages), pause, operation records, daemon identity and all
nine terminal sessions. See [executed decision](maintenance-decision.md) and its
direct readback/preservation artifacts. This controlled interruption does not
prove a clean drain or settle old unknown effects. No provider trial, replay,
pause release, desktop/daemon restart, closure or normal restoration occurred.
Bot chats remain unavailable in inspection mode. The overall request remains
**in_progress**; normal activation is a separate reviewed action requiring
explicit approval. Narrow command/hook repairs already verified remain distinct
from unverified operational-server changes and unfinished original requests.

State: **in_progress** for the overall workflow repair. The bounded audit, read-only diagnostic and narrow coordination repair (TF-159) are delivered. Existing owners are continuing the continuation and integration candidates; their work is not replaced by an approval request. Production activation and authenticated product acceptance remain later gates. The underlying continuation, closure, release-reporting and token-saving work is **not complete**.

## Verdict

Intake and delivery have durable evidence. They do not provide a durable guarantee of execution through verified product completion. Multiple mechanisms contribute: a turn may end with partial work; recovery has deliberate exclusions and maintenance fencing; installation and loaded processes diverge; token accounting and token savings are different promises. The evidence does not establish one cause for every historical failure, nor does running this investigation outside the cockpit establish independence or reliability.

Scope: Agent-Manager's TermFleet work and the three named workers. Other bots retain their ownership. No external messages to people, real provider invocations, spending, publication, deletion, visible browser control, live service restart or signal, live queue replay or terminal closure was performed. Teammates were contacted for ownership, evidence and coordinated source repair; isolated tests use synthetic stores and fake local runners.

## Direct observations

- Repository identity came from `pwd`, `git remote -v`, the installed `termfleet-team` symlink and the service's configured executable: this checkout, origin `endlessblink/termfleet`. Dirty plan/issue/matrix files and other worktrees were preserved. Main moved from `f44d56f` to `dbdfb92` during investigation; this is a shared changing source tree, not a frozen release candidate.
- `termcontrol.service` is active, PID **85549**, started **2026-10-28 20:27:50 local**, executing this repository's bridge. Its working directory is home, so cwd alone would have identified the source incorrectly. Registry reference **termcontrol** passed the path checker, registry digest `41899389d02e161019c04187a7b45fa5c075cdfe5f628813b264a8d7786fc71f`; that checker proves path consistency only.
- The daemon responds as PID **2068834**, build `1:1792765418313`, with nine live sessions. Doctor finds one daemon/listener and no duplicate live conversation writer.
- Installed-release verifier passes for `7f48dfcbfbed-0f3b9ceda662-72a3a30757a1-27230c3d5fe3`, binary SHA256 `0f3b9ceda662e1a16d0aeb9c61ed0d237684510839144c75db0657c45483b519`.
- The actual open app is PID **1506185**, loaded release `44c6674cbe13-aa4517a48763-304bf167188e-7b45e62702f5`, executable SHA256 `aa4517a48763ec6bbdb9db7e6258722ca1010eb3d58e553d8a0a06d719f49875`. The actual daemon is from `c7595307dfa1-b9e857c6b72f-c23932bd0537-b01a2fbc7c05`, executable SHA256 `b9e857c6b72f9e803e2250ea7a619829510bbc0ed4323faaf418850c9de99d37`. These hashes came from `/proc/<pid>/exe`, not worker assertions.
- Doctor no longer reproduces the **62-minute** frontend/build warning. It does reproduce **running window older than installed release** and **keeper code age October 23 versus installed October 29**. The daemon is deliberately retained to preserve live PTYs; age alone does not prove a particular bug is present.
- A maintenance marker exists, last modified **2026-10-28 20:25:57 local**. Source `server.mjs:460–500` places delivery reconciliation, completion collection, recovery and stall-wake inside the same paused event callback; `automatic.schedule` also fences callbacks. This demonstrates coupling in source, not independently authenticated proof of the live bridge's exact imported modules.
- A direct headless GET to the scoped action-evidence endpoint returns **401**. Authentication was preserved. No credentials or authorization files were read. Thus the current loaded bridge fingerprint, authenticated rendering and original-user product outcomes remain independently unverified here.

## Four reconstructed requests

The linked [content-free export](request-evidence.json) preserves capture identifiers, assignment/status transitions and complete indexed action counts. It omits message bodies and raw transcripts. All times below are UTC. Read `generated_at`, ledger digest and database high-water event ID in the export before comparing it with later evidence.

| Original request | Intake → assignment/delivery | Worker acknowledgement and execution | Tests / loaded release / user-visible result / closure |
| --- | --- | --- | --- |
| **R-20566**, “המערכת ממשיכה להישבר כל פעם במקומות דומים - דברים נשארים פתוחים וסוכנים מדווחים על זה כאילו זה הגיוני.” | Captured **13:51:36.861**, message `d7756d26e08b`; worker `0ff` receipt `D-9076cfa5` **13:53:11.275**; partial recorded **14:03:05.423**, reassigned `D-9001bdd2` **14:46:55.501**. | Index has **3 delivery events**, no task-specific execution proof. Worker later explicitly described an isolated continuation candidate during audit coordination. That acknowledgement does not prove all original work executed. | No independent installed continuation test, verified original-user outcome or closure. Source-only candidate is owned by `0ff`. |
| **R-20573**, “מרגיש שכל הזמן המערכת מודיעה על דברים לא גמורים, דברים שהפיתוח שלהם נעצר וכו” | Captured **14:03:24.937**; `D-033e4c97:queued` assignment **14:04:46.303**; partial updates follow; received reassignment `D-9001bdd2` **14:46:55.497**. | **34 indexed events**: 15 tool starts, 15 tool successes, one started/completed bot turn, queued and received delivery. These are platform events, not proof that the worker repaired continuation. | No installed repair or owner acceptance in the evidence. The recorded earlier stop/resume times are worker-declared evidence; private transcript execution was not independently inspected. |
| **R-20561**, “✘ Current release build: release build predates the frontend build by 62m ago” | Captured **13:44:24.237**; assigned to `c09` **13:44:50.060**, with later deliveries and partial updates. | **197 indexed events**, including 82 successful tools, 8 failed tools and 7 completed bot turns. None by itself establishes desktop release adoption. | Fresh install checksum passes; the reported old build warning has cleared. Actual open app hash still differs from installed hash. Bridge fingerprint/visible result/closure remain unverified. Separate earlier **R-20461** is recorded ready, not evidence this complaint is closed. |
| **R-20035**, “אני צריך הפחתה אמינה בצריכת טוקנים.” | Captured **Oct 28 13:57:27.262**; repeatedly partial and assigned to an older worker, then `601` with `D-63593314` **Oct 29 14:48:03.019**. | **3 indexed delivery events**; latest says `worker_started`. Worker acknowledged candidate `82d996f` during coordination. This proves neither token savings nor why every prior scheduling decision occurred. | Worker reports 72 offline passes for grouping a proven shared reply; no ordinary-work before/after savings proof. Main later integrated shared-response source (`dbdfb92`), but source integration is not authenticated loaded acceptance. |

At export time this bot's ledger contains **129 partial, 9 assigned, 182 ready, 33 done, 295 answered and 167 context** declarations. The 138 assigned/partial items are not directly comparable to the supplied 142 unfinished snapshot without its timestamp and filter definition. Ready also does not mean owner-confirmed. There is no evidence that the unseen 127 records all failed for one reason.

## Demonstrated mechanisms and limits

1. **Assignment is overloaded.** `termfleet-team.mjs:332–342` records both queued and received work as assigned; queued is encoded in the delivery suffix. `requirements.mjs:268` updates ownership without requiring semantic acknowledgement. `delivery.mjs:200–203` permits receipt from a marker or an idle-to-working transition. Missing: explicit original-request acknowledgement and task-specific execution receipt. This explains why “assigned / Prompt submitted” is insufficient; it does not prove the worker never worked.
2. **Stopping is not completion.** `requirements.mjs:650–653` requires open parts for partial, but `stopProblem:735–743` permits that state to end. `termfleet-asks.mjs:464–478` intentionally limits repeated stop blocking. Tests preserve this lighter reminder behavior. Missing: a persisted continuation disposition, a next admitted execution and its result. Removing the reminder cap would discard an existing anti-loop protection and is not an established repair.
3. **Recovery can observe nothing while maintenance is active.** In current source the pause encloses receipt reconciliation and completion processing as well as outbound actions. Separately, recovery excludes working/waiting/followed/ambiguous helpers, checks latest ownership and waits nine quiet minutes; failure/attempting receipts suppress same-episode repeats. `stall-wake.mjs` treats a helper's working/waiting status as a reason to skip its owner. Missing: loaded source identity, per-worker eligibility at the missed tick, retained-operation state and actual scheduler/admission receipts. The marker plus source demonstrates a plausible shared stall mechanism; it is not sufficient to assign every historical stall to it.
4. **A notification is a request for investigation.** Completion events tell the owner a turn ended; watchdog/recovery messages log or wake owners. They do not force an ensuing repair or independently validate it. Missing: linkage from each notification to a durable owner decision, action and verified outcome. Announcements of unfinished development can therefore be accurate yet leave the owner's original harm untouched.
5. **Installed and running are separate gates.** Direct hashes demonstrate this failure now. Bridge source, bridge imports, desktop embed and daemon all have independent lifecycles. Retaining live PTYs is deliberate protection. Missing: authorized transition to a frozen reviewed candidate, actual loaded hashes and original-user acceptance after that transition.
6. **Evidence form is weaker than truth.** Ready/done checks validate evidence shape, links and certain owner confirmations; they do not independently execute or interpret every test. Action evidence explicitly covers platform tools/turns/deliveries, not arbitrary worker shell actions or unrecorded reasons. A successful tool/turn is never promoted to completion by this audit.

## Candidates, ownership and falsifiable predictions

| Candidate | Behavior it changes | Prediction / required falsifier | Present proof |
| --- | --- | --- | --- |
| **Delivered here: scoped read-only audit export** | Removes the 15-request / five-event visibility limitation for explicitly requested investigation, retaining full indexed counts and stage-specific unknowns. Does not change scheduling or task authority. | A 150-event fixture must return 150, never infer product completion, exclude another bot, leave input bytes unchanged and not create a missing database. Live four-request totals must match independent SQL counts. | Red missing-module test, then **2 tests pass**; direct SQL agrees **3 / 34 / 197 / 3**; compilation and diff checks pass. |
| **Delivered here: explicit coordination send (TF-159)** | `termfleet-team send --observe` discusses request identifiers without reassigning them or enrolling/following a queued helper. Normal sends retain existing ID inference. Coordination still sends worker input; it is not a read-only sandbox. | Same-ID coordination leaves assignment/recovery identity unchanged while obtaining the ordinary receipt; missing receipts and authority/interrupt/spoof flags must refuse. Ordinary sends must still assign. | Three CLI regressions failed before repair; four pass afterward with all49 affected checks. Installed symlink trial **15:14:41 UTC**, received `D-e379fe64`, items empty, before/after assignment digests identical; [proof](observe-live-proof.json). |
| **Durable continuation disposition**, owned by `0ff` | Records unfinished ownership and separates observation from an admitted parent attempt; crash/reassignment must not lose or duplicate intent. | In private fault tests and then authorized installed trial, interrupted/partial work obtains exactly one valid continuation or an explicit actionable refusal, without answering approvals or closing others' sessions. | Worker reports isolated component passes and baseline repeated-question failure. Not independently installed here. |
| **Observation separate from new effects**, coordinated through `c09` and `0ff` | Lets passive late-receipt/completion reconciliation converge under a maintenance fence while retaining the fence on new wakes, sends, retries and closes. | A paused trial updates a known already-delivered receipt but produces zero outbound input/close/wake and retains uncertain operations across restart. | Source coupling demonstrated. No approved runtime activation and no claim that existing pause safeguards can simply be removed. |
| **Frozen release adoption**, owned by `c09` | Transitions the correct process to the exact reviewed artifact, distinguishing window, bridge and daemon. | Loaded executable/source identities must match the intended artifact and the original complaint must pass on that product; checksum-only success fails this criterion. | Installed binary passes; actual open app and daemon differ. No signal/restart performed. |
| **Proven shared-response grouping**, owned by `601`, integrated by `c09` | Includes an identical durable shared quick reply once while preserving originals and avoiding a larger prompt. | Exact-identity/text cases shrink context; ambiguous/changed cases preserve it; ordinary comparable provider measurements show savings without losing requests/approvals. | Worker reports 72 offline passes, source integration observed; actual savings and loaded acceptance remain unproved. |

## Checks and investigator effects

- Bounded baseline diagnosis: **91/93** lifecycle checks passed before the CLI repair. Two failures: `bot-events.test.mjs:197` repeated question expected two cards, got one; `helper-liveness-safety.test.mjs:36` automatic-close expectation expected one, got zero. A worker reports the first also fails its unchanged baseline, but this audit did not independently run that separate baseline. Do not weaken either guard to manufacture green acceptance.
- CLI repair: **49/49** focused coordination/ledger/orchestration/picture/sidecar tests pass. A broader related run encountered two owner-word/caller fixture failures; both were independently reproduced in an unchanged **dbdfb92** detached worktree at `/tmp/termfleet-investigator-source-baseline`. No caller guard was relaxed. Independent source review found no blocker; its requested send-only, forged-caller and receipt-marker regressions were added. The live installed CLI resolved to this checkout with source SHA256 `2474371d54dd046f7c9cb0225551883e70941447a54b58d48f21a9fbcbddb942`; no bridge/window/daemon rebuild is needed for this interpreted CLI change.
- The audit export's two tests cover 150 indexed events, scope isolation, no product-completion inference, unchanged input bytes, no database creation and corrupt-ledger failure. Python compilation and `git diff --check` pass. No frontend/Rust behavior was changed by this audit, so no build or runtime restart was used to validate the export.
- `npm run verify:installed-release` passed with the hash above. Doctor passed current/installed build checks and retained the two age warnings. Direct scoped unauthenticated GET returned 401 as expected.
- **Investigator perturbation:** the first ownership-coordination message named two request IDs. Despite `--no-req`, `requirementIds:115–124` extracts identifiers before processing that option, and delivery `D-af721204` appended assignments for R-20566/R-20573 at **14:59:52.028**. This can reset a recovery episode's assignment clock. It is not completion evidence. Subsequent coordination avoided request identifiers. The earlier **14:46** deliveries remain distinguishable in the export. This observation is not evidence that the same effect caused earlier failures.
- The helper source explorer initially failed because its configured model was unavailable; a default helper completed a read-only source trace. That tool failure was not treated as product failure or task completion.

## Exact remaining gates

The integration worker reports that an automatic approval review previously rejected **SIGUSR2 and bridge restart** because paused/retained work could be affected and exact approval was absent. This is a worker-reported restriction, not a newly observed rejection in this audit. Its reported loaded bridge hash was `1afdda7c5b9463943e7c975b70082a510d9eb45a703b22f9a8b9fbc380e4a12c` at **14:50:18 UTC**; it explicitly said the evolving disk hash was not a frozen activation candidate. These claims were not substituted for authenticated readback.

Before asking for a production transition, the existing owners must deliver the frozen combined candidate and demonstrate reconciliation of retained/uncertain work without replay or loss. Only then can Noam approve the exact runtime transition if still needed. The actual desktop window also requires the established button approval before any visible relaunch/control. Authenticate the existing product through an authorized headless surface to read back loaded bridge identity and run the original-request checks. No new credential access, broad restart, daemon replacement or repeated generic approval request is justified by this audit.

The audit therefore delivers diagnosis, a working safe evidence tool, a verified narrow coordination repair and specific evidence gaps; it does **not** declare the original workflow repaired or all owner requests complete. The findings and next integration checks were delivered to the existing lifecycle and integration owners; no ownership of their source files was taken.

## Reproduce the safe checks

```bash
python3 -m unittest tests.test_request_lifecycle_audit
node --test termcontrol/test/team-observe.test.mjs termcontrol/test/requirements-ledger.test.mjs termcontrol/test/orchestrate.test.mjs termcontrol/test/pictures-to-terminals.test.mjs termcontrol/test/pane-sidecar-readers.test.mjs
python3 -m py_compile scripts/audit-request-lifecycle.py tests/test_request_lifecycle_audit.py
python3 scripts/audit-request-lifecycle.py --ledger /home/endlessblink/.local/share/termfleet/requirements/ledger.jsonl --database termcontrol/data/agent_events.db --bot 315a7bfa1cef --request R-20566 --request R-20573 --request R-20561 --request R-20035
npm run verify:installed-release
node scripts/termfleet-doctor.mjs
```

## Follow-up after the owner's request to continue

The installed official Superpowers systematic-debugging skill was found and read
in the Codex plugin cache; the FlowState-local shortcut's missing target was not
treated as proof that no installed skill existed. Root-cause investigation
continued using the read-only [blocker authority map](blocker-authorities.md).

Direct synthetic evaluation proves the next boundary: a partial note mentioning
external approval still evaluates as `owed`, while canonical waiting without an
observed authority evaluates as `unknown`. No existing mapped source supplies a
complete arbitrary manual-blocker authority tied to current assignment and
disposition revision. The current host callback remains absent, so automatic
permission correctly remains false. This is a demonstrated source limitation,
not a retroactive explanation for every stalled request.

Coordinated narrow change `3170eef` adds an explicit diagnostic-only projection:
fixed authority-unverified text, enum-only metadata, stale/malformed observation
handling and no private note/transcript copying. Six focused tests failed for the
missing interface before implementation and pass afterward; the combined
continuation suite passes 55 checks. The integration owner independently reviewed
the module and retains shared bridge/display ownership. This investigator also
ran 17 diagnostic integration/attention checks successfully against the owner's
work-in-progress source. Neither source checks nor the owner's fixture-backed
browser checks prove a loaded bridge produced this diagnostic.

Fresh installed-release verification still passes the same `7f48dfcbfbed` release.
Doctor still reports exactly two warnings: the running window and keeper predate
that installed release; the old 62-minute build warning remains absent. No signal,
restart, pause release, replay, visible screen control or provider acceptance trial
was performed. Runtime activation and authenticated original-request acceptance
remain open, separately from the unsupported blocker authority itself.

### Confirmed reminder defect, TF-160

During this conversation, the injected summary kept reporting answered requests
as open. Direct source tracing found that numeric legacy marks only validate
their wording: the transcript command itself is their record. Shell commands
nested inside a tool-orchestration program are not parsed as those legacy marks.
More narrowly, the submit hook already loaded exact source/ask-number ledger
items to display their IDs but omitted the existing status aggregation rule.
Thus even durable per-item answers were not reflected in its aggregate count.

Three synthetic regressions failed before the fix; the cross-conversation
isolation baseline passed. The hook now reuses `statusFromItems` in that same
source-scoped pass. Four focused and 48 related checks pass; independent review
found no blocker. An installed-entrypoint trial at 15:55:26 UTC used a synthetic
conversation and isolated file-backed ledger/cache: one answered request counted
done, one new request remained open, and the original answered record was
unchanged. See [installed hook proof](installed-hook-proof.json). An unconfirmed
visual delivery still projects ready even if a legacy command says done. Stop
enforcement, ownership, assignment and ledger disposition rules are unchanged.
The next genuine prompt's displayed result is a separate readback, not claimed
from the synthetic trial. This explains misleading reminders observed during
the investigation, not all genuine unfinished work or past scheduling choices.

The integration owner's later bounded metadata lookup found zero pending
activation cards, correcting the earlier unverified assertion that a card was
already waiting. The previous automatic-review rejection remains documented;
no verified card identifier or current activation grant is available. A concrete
read-only restart preflight was requested before presenting any new operation.

### Further bounded readbacks

The current ledger was also projected through the installed-target hook function
using synthetic request numbering and an exact already-captured message key.
No private transcript was read and the ledger bytes were unchanged. Three
answered requests count done; only the original investigation and its continuation
remain visible. See [current reminder proof](current-reminder-proof.json).
The initial extra prediction that both unfinished requests would be labelled
partial was wrong: the existing aggregate rule retains open when all parts are
unfinished. That naming rule was preserved, not changed to make the trial pass.

The investigator could directly read `/proc/85549/status` and verify SIGUSR2 is
registered; the other worker's earlier unavailable result was specific to its
inspection environment. A bounded 40-commit source comparison matched the
worker-reported loaded digest at `d541d905` and `c54089b8`, across 28 source files.
The integration owner independently reproduced both matches. The matching source
contains the pause-and-drain handler, which calls `bots.closeDown({maxMs:0})` to
stop new replies and save queues. No signal has been sent; handler identity does
not substitute for an actual drain acknowledgement or full quiescence proof.
See [handler baseline](loaded-handler-baseline.json) and the
[concrete maintenance plan](activation-plan.md). Two durable queue entries and
unknown old effects must remain distinct from completion. No existing approval
card or grant was verified; the prior rejected operation has not been retried.

### Restart admission candidate, before repair trials

Independent source inspection found that `shutdownGracefully` sets `stopping`
before waiting for bot replies, but the HTTP callback only adds `Connection:
close` and still invokes the handler. Therefore new mutations can be admitted
while shutdown waits. Existing `restart-safe-replies` fixtures deliberately
expect a new bot message to be queued during this interval; this is an existing
availability behavior, not evidence that every accepted operation is protected.

The coordinated candidate, owned by the server integration owner, refuses new
HTTP work before invoking its handler once shutdown starts. Falsifiable
prediction: fresh and reused connections cannot mutate, enqueue or launch work
after the fence; previously accepted work and saved queues remain accounted.
Refusal must be explicit and retryable, not a false successful delivery. Source
inspection shows the phone keeps non-successful sends visible with resend/edit
controls, but this outbox is memory-only; it cannot prove text survives a page
reload. That compatibility boundary needs a focused synthetic UI check.

This candidate does not upgrade the old running process, prove legacy effects
settled, eliminate the existing shutdown timeout, authorize replay or establish
safe activation. No production restart is justified by a future green admission
test alone. The integration owner independently confirmed that the old drain
acknowledgement cannot certify HTTP admission, HTTP settlement or old outcomes.

The integration owner delivered `b373227`: an eight-line HTTP admission fence
before dispatch, stream registration and accepted-work accounting. Its recorded
RED baseline had four failures and one passing control; it reports 37 passing
checks after repair, including a real isolated server restart using a fake local
runner. Independent inspection verified that the changed restart fixture keeps
pre-shutdown queued work and excludes refused work from both chat and recovery.
This investigator separately ran the five actual-callback HTTP checks and two
headless phone/desktop outbox checks: all seven passed. These use synthetic state
and no real provider. Accepted-body completion versus shutdown timeout and
legacy uncertain outcomes remain outside this result; the live process was not
reloaded and full restart safety remains unproven.

### Reminder follow-up across finishing and compaction

The first TF-160 repair covered new-prompt reminders only. Further direct tracing
found the same stale aggregate in Stop and SessionStart; two regressions failed
before extending the repair. The cleanup plan was limited to extracting the
existing exact-source/ask-number projection and reusing it for these hook events,
with no parser or enforcement-rule changes. Eleven focused and 55 related checks
now pass. Promise-of-future-work, genuinely open and mixed work, once-only
enforcement, bot/cross-source isolation and unconfirmed-visual guards remain
covered. Independent review found no blocker; its three suggested isolation
regressions were added and passed.

The installed command itself passed a separate file-backed synthetic Stop and
compaction trial at 16:15:56 UTC: answered work does not falsely block; compaction
counts it done; an unfinished request and a promise to continue still block; all
ledger bytes are unchanged. See [installed finish-hook proof](installed-finish-hook-proof.json).
This needs no server restart. The next genuine conversation hook remains a
separate observation, not claimed from this isolated acceptance trial.

### Original-request ledger readback, 16:23 UTC

A fresh read-only four-request export is saved separately as
[follow-up evidence](request-evidence-followup.json), with a content-free
[delta](request-evidence-delta.json). All four remain recorded partial. Their
indexed action totals are unchanged at 3 / 34 / 197 / 3, while the database's
overall high-water event ID advances from 4917 to 5021. New partial declarations
are not execution, test, loaded-product or closure proof. Source work documented
above is separate evidence; unchanged platform counts do not prove no shell work
occurred. The scoped ledger now reports 138 partial and zero assigned, compared
with the initial 129 partial plus nine assigned; the unfinished total remains
138. The supplied 142 snapshot still lacks the timestamp/filter needed for a
like-for-like reconciliation.

### Independent authenticated runtime metadata, 16:25 UTC

The earlier direct unauthenticated request returned 401 as expected. Inspection
then identified the documented loopback `/embed` product sign-in route. A fresh
Playwright API-only in-memory context used that existing route without forged
headers, page loading, auth-file access or cookie-value inspection. This is
local product sign-in, not an existing human session. An exact nonmatching
request filter returned zero action events, excluding action/transcript content.

The authenticated metadata directly confirms PID 85549, loaded at
2026-10-28T18:27:51.144Z, source fingerprint `1afdda7c5b9463943e7c975b70082a510d9eb45a703b22f9a8b9fbc380e4a12c`,
automatic pause true and no drain acknowledgement. See
[live metadata proof](live-runtime-metadata-proof.json). This independently closes
the loaded-bridge metadata gap and corroborates the earlier bounded source
match. The context was disposed. No signal, replay or runtime change was made;
authenticated rendering and original-request product completion remain unproved.

The readback command also supports a bounded 20-minute in-memory session hold
for a separately approved transition. Its input accepts only maintenance identity
readback or exit, never a signal, reload, arbitrary URL or mutating command. A
direct CLI trial confirmed unknown commands are refused and the old normal
server returns 404 rather than falsely claiming maintenance identity. The trial
exited and disposed its context; no session is currently retained by it.

### Prepared quarantine and exact manual gate

`830c814` adds opt-in startup quarantine and read-only existing-session
validation. Independent source review found the module graph appropriately
narrow. This investigator ran all eight startup tests successfully, including
the requested normal-server import trap and three-file packaging failure when
the flag is absent. The owner's nine focused count also includes one session-idle
test; its 15 adjacent checks are separately reported, not added to the eight.

Only the three exact committed source files were copied to a new task-owned
artifact outside shared source. [Manifest](maintenance-artifact.json) records all
file digests and graph digest `a56c0d23e122440e1c260a85480fdd004dfc64c15beb6087ca335af024dad22c`.
An independent trial of this actual frozen package with isolated synthetic state
passed authenticated identity, refusal of dispatch/login/unlock, unchanged
retained fixture bytes and unchanged artifact bytes. See
[frozen proof](frozen-maintenance-proof.json). No live config or auth state was
copied. Source graph identity describes quarantine only, not loaded normal code.

The current effective unit starts `server.mjs` directly; a flag alone cannot
activate quarantine. Direct service-property inspection confirms the existing
1024 MB Node heap, Restart=always, KillMode=mixed and 5 min 30 s stop timeout.
The [sanitized hook check](service-hooks-proof.json) found no ExecStartPre/Post,
ExecStop/Post or OnFailure hook. A persistent new drop-in and one manual bridge
restart are specified in the independently reviewed
[decision preview](maintenance-decision.md), with an exact [override](maintenance-override.conf).

This is a distinct controlled-interruption proposal, not a clean-drain claim:
the old process may have unobservable accepted work that can be interrupted.
Bot chats would be unavailable in quarantine until a separately authorized normal
activation. Existing pause, records, terminal identities and unknown outcomes
remain protected; no replay, provider trial, screen/daemon control or automatic
normal fallback is authorized. Status for this live operation is
**manual_action_required**: explicit acceptance of that stated scope/risk. The
overall investigation and original requests remain unfinished. The documented
earlier automatic-review rejection has not been retried or bypassed.
