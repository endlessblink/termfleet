# TermFleet / TermControl delay and token audit — 2026-10-28

Audit status: **complete — bounded evidence review**, reconciled through the
independent authenticated readback at2026-10-28T16:22:50UTC. Product repair and
ordinary-use acceptance are separate statuses below. No longitudinal savings,
billing attribution or universal task-success claim is made. The original
diagnostic record is retained below as historical evidence, not current status.

## Current status-card findings — 2026-10-29

Verified owner message1ac8963d3f06 (R-20537/R-20538), plus R-20532, led to a
bounded independent diagnosis. The reported worker had correlated tool calls
and outputs through09:46UTC after its09:26task start, without a later completion;
its sidecar remained at09:34:37 user-prompt state. Therefore the worker was
performing work; the status observation was stale. The exact owner-visible
checkmark/client payload was not captured. By current app source an idle/unread
card checkmark denotes an unseen ended-turn answer, not a completed goal; that
source distinction does not prove which state the owner saw.

Confirmed separate parser fault: `codexLastAgentMessage` collapsed newlines
before `carryStatedLines` parsed line-oriented Goal/Task declarations. A two-line
declaration became one Goal containing the Task, with no Task field. Minimal
repair **9ce65fa**, quality regression **cc28f4d**, preserves the bounded message
line boundaries; existing field normalization, narration, pane/session ownership
and4000-character cap remain. Registered hook invokes this canonical script on
fresh events, requiring no bridge restart or provider/model call.

Two tests failed before repair.56/56 focused status/owner/goal checks pass,
including the actual executable in isolated XDG storage with PreToolUse and
PostToolUse `functions.exec` plus transcript commentary and Stop. One additional
label-quality regression passes; independent review found no blocker. Canonical
`npm run verify:task-line` has104passed and2failed: active-terminal task coverage
and recent machine-written Codex opening text. These broader failures remain
open; no broad rerun or green-suite claim.

Own organic sidecar at09:49:08 was still `codex-user-prompt`, same original
conversation, with neither declared field. **Later installed persistence proof**:
after a natural final reply with distinct Goal/Task, the10:08:52.825UTC sidecar
retains both exact Hebrew declarations separately, with the original pane and
thread01a18306-1bc4-72a3-844e-eac45c1398f7. The next user-prompt event carries them
forward, and the repeated missing-declaration reminder is absent. The activation
owner independently read once and confirmed both exact fields and identity.
This proves the bounded declaration/persistence repair beyond fixtures. It does
not prove organic PreToolUse/PostToolUse delivery, rendered card correctness or
the original owner-visible checkmark cause; those broader status gaps and the
three original complaint items remain open. No fabricated live hook event,
manual status overwrite, provider trial, forced stop or auth change was used.

| Current complaint | Confirmed / repaired | Exact remaining proof |
| --- | --- | --- |
| R-20532 work not shown | Real worker tool activity contradicts apparent inactivity; newline parser and actual declaration persistence independently proved | Organic tool events reaching the exact pane and the current displayed card |
| R-20537 inactive/checkmarked worker | Stale sidecar is confirmed; card versus message checkmark meanings identified in source | Owner-visible checkmark plus authenticated matching payload; its exact cause is not established |
| R-20538 always verify | Source regression failed first; installed persistence independently read; canonical failures reported | Rendered status and broader active-coverage/machine-opening failures remain open |

## Progress receipt repair — 2026-10-29

TF-150 / agent-ops BUG-96: source commit **5afb16d** replaces the progress CLI's
unconditional display claim with an exact live conversation match, a bounded
durable publication and read-back receipt. The conversation feed merges those
publications by pane/provider/session, rather than reconstructing messages from
attempted tool input. Bot callers remain on their existing guarded publication
path. Missing, contradictory or ambiguous identity and storage errors fail closed.
The CLI reports `saved` and `display:unconfirmed`; neither means the owner saw it.

Two focused guards failed against the old implementation. The repaired suite
passes8/8 (long nested Codex message, Claude feed/cache, failures, conversation
reuse, history/text bounds and one final);28/28 adjacent mobile/handoff/queued
message tests pass. Independent read-only caller_regression review found no
blockers. `node --check termcontrol/bridge/server.mjs` and `git diff --check` pass.
No provider/model trial, billing claim, daemon restart or unrelated repair.

Actual own CLI publication at09:37UTC saved receipt
`ce8adbb499777256b76bf04836df49ff`, SHA256
`33b858c70312ae49f5896098235525d2a5cb5dd917f209a8db5cbe777f81e44c`,
for the original helper pane and Codex session. Authenticated09:40:39UTC feed
baseline returns the exact same pane/session but **zero matching receipts**:
bridge85549, loaded2026-10-28T18:27:51.144Z, source digest
`1afdda7c5b9463943e7c975b70082a510d9eb45a703b22f9a8b9fbc380e4a12c`.
Thus storage is proven; installed feed/display remain pending the activation
owner's registered bridge-only load, preserving the maintenance pause, two
durable pending items and daemon/conversation identities. Source is frozen for
that coordinated load. Readback command: `node /tmp/termfleet-progress-live.mjs`.

Activation owner subsequently reports **manual_action_required**: automatic review
rejected the exact live SIGUSR2/drain plus `termcontrol.service` restart before
execution, citing possible paused-queue alteration/disruption and lack of direct
owner authorization for that operation. No signal or restart occurred; PID85549
remains current. The activation owner already has an explicit approval card
pending. Do not duplicate it, bypass rejection, release the pause or replay the
two durable pending messages. This is an installed-proof gate, not a failed
source regression or a reason to reopen the completed bounded audit.

Bounds:8192UTF-8 bytes per message,64 recent records per pane,600KiB maximum store
read. This adds no cross-pane retention sweep or hard same-OS-user security
boundary; missing Claude session identity fails rather than guessing by folder.
`npm run doctor` reports an unrelated desktop release/frontend-build mismatch
and old running app/keeper; those observations do not require restarting the
daemon to activate this bridge-only change.

## Consolidated answer to the five complaints

| Complaint | Confirmed evidence and root cause | Current repair / remaining uncertainty |
| --- | --- | --- |
| Something basic broke | Signed bot caller context was lost at the Codex tool-shell boundary under core environment inheritance. A bot ID alone correctly failed authorization. Separately, generated helper instructions became owner obligations, and the actual reviewer task lacked an observation link. | Scoped caller repair de86aaf and origin repair355afae are in the loaded source. Supported observation registration recovered this exact task's completion. No authentication bypass. New marked-wrapper behavior is fixture-proven; all legacy wrappers and future bot tasks are not universally proved. |
| Too many Codex tokens and unclear answers | Cumulative thread snapshots had been mistaken for consumption; side subprocess usage was not recorded. Instruction stack38673bytes, three tool descriptions11725characters, minimal brain brief12381bytes and side prompt2757bytes are measured payload sizes, not tokens. Owner-correction evidence records wrong folder names and missing location; old side routing could paraphrase/drop an empty-item correction and its prompt discouraged filenames. | Main interval accounting and side recording03c236f are live. Exact correction routing31e6b2f is live and fixture-proven. Eight trusted intervals show substantial cached input; sixteen observations remain unknown. No comparable savings, subscription cost or corrected-folder understanding is established. The documented standalone token-script contract is still incompatible with its implementation. |
| Works for a long time without results | One host readlink process used21913240KiB RSS and99.9% CPU for over two hours; it was terminated and memory pressure fell. Missing intermediate Codex publication was reproduced. Same-day188completed turns averaged124.6s, maximum1606s, with9at least600s. | Progress repair a964b65 is loaded, isolated chat proves progress before completion and one final. The specific runaway process ended; the broken Claude path has no repair proof. Long-turn metadata does not prove useful result, retry cause or speedup. Per-invocation SIGTERM deadlines are not a hard bound on an ignoring child or a chain of turns. |
| Review end to end | Intake, instruction load, provider accounting/cache, side replies, tools/retries, delegation/wakes/publication, elapsed/results, clarity and installed provenance are reconciled in this report. Source, historical diagnosis, isolated repair proof and actual installed observations are distinguished. | The audit deliverable is complete. Remaining product repairs and acceptance checks are named below; missing future savings does not keep the audit open. |
| Launched tasks do not return | Exact task-to-reviewer observation was absent. Supported owner-authenticated registration linked the existing bot-owned assignment and original conversation. Completion event b333b6c192c312555b097f3c4a70f5b75c10cdb62b4b76caeefba35b87a543fb is delivered to reviewer767d3792e7b8. | Independent16:22:49UTC readback: zero unresolved helper turns, inflight work or queued returns for this reviewer. One actual completion is proved. A fresh ordinary delegated task is ready for the owner to try; different task types and subsequent completions are not inferred from this one. |

## Evidence by stage of the request-to-result path

| Stage | Evidence / quantity | What it supports and what it does not |
| --- | --- | --- |
| Request intake and completion obligations | Original generated-launch reproduction added5owner items and blocked first Stop; active-stop retry was allowed.355afae adds explicit private-wrapper origin and control-envelope filtering, preserving genuine adjacent/quoted requests and unmarked legacy history. | Confirmed origin defect;83affected tests and22goal/session checks cover source repair. Loaded ancestry is verified. No proof of an infinite same-finish loop or retroactive cleanup of old obligations. |
| Instructions and prompts | Historical disk stack38673bytes; selected tool descriptions11725characters. Minimal constructed brain brief12381bytes and side prompt2757bytes. Brain brief is sent on initial/rebrief paths, not automatically every Codex turn. Side process starts fresh per side batch. | Quantified context burden and a plausible contributor to overhead/conflicting replies. These sizes overlap different surfaces and must not be summed as one invocation. No tokenizer, billed-cost or causal answer-quality result. |
| Codex usage and caching | Installed CLI0.164.0 emits thread-cumulative counters. Trusted summary16:22:50UTC:8intervals,10829245input,10574592cached subset,254653uncached,24710output;24observations including16unknown; writeFailures0. Latest recorded interval endpoint16:09:31.950UTC. | Consumption over explicit independent session intervals, which may span invocations. Cached input is included in total input. First resumed/legacy/identity-missing snapshots are excluded; raw81M/140M historical counters are not current consumption. Cost is unknown, including when a numeric summary cost field is0. Not an aligned before/after comparison. |
| Side replies | Old runSide parsed answers/errors without accounting.03c236f wires emitted usage through the existing decoder/monitor on close, including failed/timeout exits; callback errors cannot change the answer. Actual thread identity is required before a new-thread zero baseline. |6fake-subprocess/decoder tests and76integration tests pass. Read-only16:23:49UTC query found no ordinary bot-side-reply rows yet. Live code presence is not organic coverage or savings proof; absent usage remains unknown. |
| Tools, retries and host pressure |217failed-tool rows:6explicitly synthetic and211generic;84turns contain generic failures, maximum10per turn. Runaway readlink host measurements and post-termination memory recovery are in the historical record. | One proven host resource fault, plus bounded failure prevalence. Generic metadata cannot identify repeated commands, production-only traffic or a retry root cause. No raw private command/transcript content was read. No arbitrary retry suppression is justified. |
| Delegation, wakes and publication | Real reviewer completion delivered once; no pending return at readback. Main30min/idle10min and side90s timers request SIGTERM. Nudge kinds have10min cooldown; testing-link correction cap2; no total correction-chain budget. One cutover coordination cycle waited for a coordinator that itself waited for cutover; ending its reply allowed natural idle. | Actual completion receipt and concrete coordination hazard. Timer/cooldown source is not useful-result proof or guaranteed process termination.47unmatched steer_persisted rows lack terminal/read coverage; they are not47proven lost messages. Temporary continuation routines were removed after readback; none substitutes for this report. |
| Elapsed time and outcomes |188completed turns: mean124.6s, maximum1606s (26min46s),9at least10min, none at least30min. Snapshot377turn rows/259request-linked,2672tool rows/2197linked,59delivery rows/57linked. | Representative long-work case is the26min46s completed turn;9/188were at least10min. These are lifecycle outcomes, not9failed or9useful results. Incomplete linkage prevents a reliable task-success rate. The two-hour host lookup is a separate host fault, not that turn's measured cause. |
| Reply clarity and visible progress | Recorded owner folder-correction case: finetune/finecut/finetuned were acknowledged with wrong names and no location (TF-151).31e6b2f sends clear short corrections verbatim through the existing inbox before side response. Historical missing Codex progress was reproduced; a964b65 preserves publication checks and one final. termfleet-say still only prints success; top-level summary extraction is truncated140characters and can miss nested/batched calls (TF-150). | Confirmed transport/presentation defects and an observed unclear-answer case; not a general semantic score.101suite includes actual isolated HTTP correction transport and headless390/1400 progress/final checks with fake provider/daemon. It does not prove organic installed progress, corrected-folder meaning or phone acceptance. Whitespace reflow cannot repair meaning. |
| Installed runtime |03c236f loaded16:17:05.433UTC, PID2845687, digest f153987f6fb41e5d72c87dec4b5a60bf038c72063d494efdcddff3ddd31f3108; independently matched16:22:49UTC. Contains355afae,a964b65,31e6b2f,de86aaf,6385762. Daemon2068834, terminal/conversation identities and original chat prefixes retained by coordinated activation. | Exact loaded source, not disk HEAD alone. Unpaused, no active/retained/delivery work in the observation. Installed panel8cards/8resolution buttons/nooverflow at16:12:45 proves controls, not semantic correctness. No new restart, provider trial or visible screen control for this audit reconciliation. |

## Priorities after the completed audit

1. **High: replace the false progress receipt (TF-150).** Use a pane-bound durable
   receipt. Nested/batched/long output must be exact or explicitly fail; preserve
   final publication and deduplication. The successful shell exit currently proves
   neither visibility nor delivery. This remains a repair candidate, not shipped.
2. **High: prevent recurrence of the host path fault.** Verify the installed Claude
   executable and symlink ownership, then repair the exact bad link and bound path
   resolution. Do not rerun unbounded canonicalization or stop a parent conversation.
   The old process was removed; recurrence prevention remains unproved.
3. **High: repair the token-drain script/skill mismatch.** Implement or remove its
   undocumented interval/JSON contract, reuse trusted snapshot semantics, and test
   resumed/unknown/cache/reasoning cases without inference. Do not use its existing
   totals for billing, fixed overhead or savings. Current bot recorder is separate.
4. **Medium: bound repeated corrections by request and failure cause**, only after
   identifying a repeated chain. Offline falsification must preserve fresh owner
   input, legitimate new helper completions, pending work and permission prompts.
   Current generic failure counts justify diagnosis, not disabling protections.
5. **Medium: consolidate repeated instructions with owner review.** Preserve all
   authority and verification rules and prove lossless reconstruction. Payload
   reduction alone does not prove fewer tokens or clearer answers.

Already shipped: caller propagation, explicit helper origin, intermediate progress,
exact short-correction forwarding, interval accounting and side usage recording.
Their remaining ordinary-use checks are separate product acceptance, not missing
audit sections. Use normal authorized work; no synthetic/live improvement search
or paid counterfactual is needed to complete this review.

## Readable evidence and delivery

- Historical static-audit reconciliation: the current exact-ID disposition in
  [reliability-audit-reconciliation-2026-10-28.md](reliability-audit-reconciliation-2026-10-28.md)
  covers all118attached request IDs. Shared audit task is agent-ops TASK-91;
  repair ownership and ordinary acceptance remain separate.
- Later runtime readback16:37:18.579UTC: e20f8aa/PID3090042 loaded16:36:53.011UTC,
  digest f5c1e6b422606ec5beb4b724ef79ebf8db213c5e4d11781c181c15fefde10ca5,
  supersedes the16:22snapshot. Owner reports106/106checks and retained daemon/
  identities. Stale side prose after a newer correction is now withheld; ordinary
  semantic correctness and savings remain unproved. Current provider endpoint
  reports quota-latched, Claude denied, credentialIsolation:false; this is not a
  protected payment boundary or guarantee of zero spending.
- Existing report: this file (original committed audit af32bf6, now reconciled).
- Current exact affected-suite output: `/tmp/termfleet-exact-03c236f.tap`,101/101;
  canonical caller/delivery36/36 and side integration76/76 are earlier narrower
  evidence, not additional101tests or independent production trials.
- Actual supported readbacks: `/tmp/termfleet-reviewer-observation.mjs` and
  `/tmp/termfleet-token-live-readback.mjs`; metadata only, authenticated local
  embedded route, no credential-store reading or provider requests.
- Activation records: existing owner backup
  `/home/endlessblink/.config/termcontrol/maintenance-backups/side-usage-03c236f-20261028T161703Z/released.json`
  and `after.json`; execution log `/tmp/termfleet-side-usage-cutover.log`.
- Measurement definitions and interval endpoints:
  [token-reduction-measurement.md](token-reduction-measurement.md).
- Ordinary result-return try:
  [existing reviewer conversation](https://control.in-theflow.com/#bot:767d3792e7b8).

Why the prior response stopped: the report existed, but its original snapshot was
not reconciled with the later caller/measurement findings, and audit completion
was incorrectly coupled to future product savings/semantic acceptance. A real
completion event had reached the reviewer, while the final reply pointed to
scattered plan notes rather than this consolidated report. This revision and
explicit report-path delivery remedy that handoff failure. No scheduled wake is
substituted for delivery, and no universal product-completion claim is made.

## Historical baseline — superseded status, retained observations

## What the evidence establishes

There is more than one problem. A runaway host process caused substantial memory
pressure; separate software paths drop progress messages and manufacture work from
machine instructions. These findings explain plausible parts of the reported
experience. They do not establish that every delay or unclear answer has one cause.

| Priority | Finding | Evidence | Current state |
| --- | --- | --- | --- |
| Immediate | Runaway path lookup consumed about 21 GiB and a full CPU core for over two hours | PID374425, `readlink -f /home/endlessblink/.local/bin/claude`, parent Codex2436155; RSS21913240 KiB | Exact lookup process terminated; its parent conversation and terminal daemon retained |
| High | Codex bot messages are read but omitted from running chat | Fake Codex stream: one intermediate message parsed, zero visible messages and zero running `said` entries; final reply delivered | TF-149; reproduced, not fixed |
| High | Progress command can report success without delivery | `termfleet-say` prints a success line; actual display depends on recognizing a top-level command summary, truncated to140 characters | TF-150; source/extraction proof, authenticated delivery unverified |
| High | Generated launch text becomes owner requests | Synthetic launch produced five owner items and blocked the first Stop | TF-115; reproduced, not fixed |
| High | Token measurements cannot yet establish savings | Current measurement contract distinguishes cumulative thread snapshots from observed intervals; interval correction is concurrently dirty/source-only | TF-147; no allowance or billing attribution established |
| Medium | Instructions/tool output create substantial context load | Global+repository instructions and continuation/tool rules total38673 bytes on disk; three selected lean-ctx descriptions total11725 characters | Size is proven; its contribution to tokens, latency or answer quality is unquantified |

## Host and running services

Observed at approximately17:08–17:24 Asia/Jerusalem (UTC+02:00).

Before intervention, memory was78 GiB total,60 GiB used,17 GiB available;
swap57/58 GiB used. The runaway process had21913240 KiB RSS and99.9% reported
CPU usage. Its exact command was a path lookup, not a work-producing build.
The target is a self-referential-looking relative symlink:
`~/.local/bin/claude -> claude/versions/2.1.241`; a bounded `stat` of the target
returned “Too many levels of symbolic links.” Do not rerun unbounded canonicalization.

Only PID374425 received SIGTERM. A subsequent process lookup found it gone.
Available memory first rose to38 GiB, then42 GiB; swap use later fell to46 GiB.
Memory pressure10-second averages fell from some9.89/full7.69 to0.00, with a
later sample0.05. These are host measurements, not a measured per-task speedup.
The broken Claude path remains unrepaired and could trigger another bad lookup.

The bridge is active: PID1257104, start16:31:13 IST, zero recorded systemd
restarts, approximately560 MB service memory. The terminal daemon is reachable:
PID2068834, six live sessions. Its1963 persisted session records are historical
inventory, not1963 running agents. Neither service nor the desktop was restarted.

At the later scheduling check, `vmstat` showed83% CPU idle. Agent weight20 is
a contention weight, not a CPU quota: idle CPU remains usable. Raising all
terminal priorities does not address model wait time or unnecessary continuations,
and is not supported by current CPU evidence. No blanket priority, model or
reasoning-setting change was made.

## Missing updates: two independent paths

### Bot brains

`termcontrol/bridge/bots.mjs`:

- `parseBrainLine()` returns `{ text }` for a completed Codex agent message.
- `runBrain()` collects that text and forwards the event.
- `Bots.brain()` records `said`, activity and session events, but omits `text`
  from the running message history and chat.

An isolated fake executable emitted a progress message, waited for a release
marker, then emitted a final message. While waiting, the parsed message existed,
the bot remained working, and neither running chat nor `said` contained it.
After release, one final reply appeared. This establishes an in-process delivery
gap without making a model request; it does not establish the loaded bridge's
exact source digest or a physical-phone result.

`runBrain()` also defaults to30-minute total and10-minute idle deadlines.
Its idle timer resets on stdout activity, not on a useful message delivered to
Noam. A process can therefore remain active without providing a visible update.
The deadlines are not themselves proof of a hang.

### Terminal fallback

`scripts/termfleet-say.mjs` only writes “Shown to Noam.” to stdout.
`termcontrol/bridge/feed.mjs` reconstructs the text from a tool summary;
`termcontrol/bridge/adapters/codex.mjs` truncates summaries to140 characters.
Short top-level calls are recognized. Nested/batched calls can fail recognition;
long calls can display truncated text. Successful exit is not a delivery receipt.
The terminal adapter separately supports structured assistant messages, so this
does not prove that all terminal commentary is dropped.

## Request intake and completion

`scripts/termfleet-child.mjs` generates launch instructions containing Goal,
Full instructions, bot registry and checkout context. `ownerTextOf()` in
`termcontrol/bridge/requirements.mjs` and `injected()` in
`scripts/termfleet-asks.mjs` do not distinguish that generated origin.
`captureItems()` records synthetic instructions; `stopProblem()` treats their
untaken items like outstanding owner requests.

The synthetic launch created five items and blocked the first Stop. A retry with
`stop_hook_active=true` was allowed, so an unlimited same-finish loop is **not**
established. `<hook_prompt>` is also accepted by both filters in isolation;
whether actual hook feedback re-enters owner intake remains unverified.
Current request-list observation also contained generated registry/path instructions.

## Token use and unclear answers

The resource fault cannot explain token billing on its own. Synthetic owner items
establish unnecessary bookkeeping and a continuation opportunity, not its account
cost. The audit itself also incurs context/tool overhead.

The installed token-drain skill points to `scripts/codex-tokens`, but that file
does not implement its documented interval/JSON arguments. Its source recursively
finds usage records, labels first input as fixed overhead, adds reasoning to
output, and assumes a cache price factor. Those operations are unsuitable for
the skill's current conservative measurement contract. No totals from that script
were used. A separately named analyzer was blocked by the tool allowlist; no
allowlist or protection setting was changed.

The current bot interval-recorder correction passes focused tests but is being
edited concurrently. Existing cumulative81M/140M observations in project records
must not be called post-cutover consumption. No new paid trial, quota estimate or
claimed saving is part of this audit.

The instruction stack is large and contains multiple output/continuation rules.
This is a plausible contributor to process-heavy or cryptic answers, but causal
proof is absent. `readable-replies.mjs` changes whitespace; it does not rewrite
meaning, so paragraph wrapping cannot fix unclear reasoning. This review did not
read private conversations or infer answer quality from them.

## Verification receipts

All tests below are baseline diagnosis, not approval evidence for a repair.

- `node --test termcontrol/test/token-monitor.test.mjs termcontrol/test/codex-completion-delivery.test.mjs termcontrol/test/requirements-ledger.test.mjs termcontrol/test/bot-question-scheduling.test.mjs`:64/64 pass; `/tmp/termfleet-audit-baseline.tap`.
- `node --test termcontrol/test/bot-side-reply.test.mjs termcontrol/test/bot-events.test.mjs termcontrol/test/readable-replies.test.mjs termcontrol/test/requirements-lock.test.mjs`:36/37 pass; `/tmp/termfleet-audit-delivery-baseline.tap`. Failing case: repeated same question after an answer expects two cards, gets one. These files are concurrently changing; do not attribute this failure to the audit.
- `node --test docs/termfleet-audit-baseline.test.mjs`:3/3 diagnostic assertions reproduce missing progress, synthetic owner items and hook-envelope acceptance; `/tmp/termfleet-audit-synthetic.tap`. These assertions deliberately document defects; keep this diagnostic outside acceptance suites and update it when the defects are repaired.
- `node docs/termfleet-audit-extraction.mjs`:bounded extraction/classification examples; no model calls.
- `npm run issues -- check`:registry valid before audit changes; rerun after recording this audit.

Relevant source SHA256 at observation: bots`d15ef211219e59b9292d989f1fcb05f83ea3533074cfb4a94828c042f3ecdc5c`, requirements`919f41dcd67ae8a05a3cd51f3cc18fccbab135c4f82730c9d5608345dbe9ecf9`, feed`a20e6406b12bfeddbe8ab60c67c12025fbe4cc3ad512786071ba7d0ffc320c68`, Codex adapter`0889120b1f3ebe5a41c5f32e962b3fe82c2bf53edd972de2f2d8733d1f493f70`, asks`d670a2f1a9f49b2bc246c9ec6666b18dbd8d25dcdc6bf0ae1a5b71395c9ea0d8`, say`ed7e012ed5c2d0b2726e6014a9f43b6837c24ad5105d2d592cd1465a346c5e41`.

## Concrete repair candidates and falsification checks

1. **Publish bounded Codex progress before completion.** Preserve message identity,
   distinguish progress from final publication, and deduplicate final delivery.
   A fake stream must show an update while still running, exactly one final, and
   retain existing action/approval guards. Then prove authenticated chat delivery.
2. **Give progress publication a real pane-bound receipt.** Nested, long and batched
   calls must either produce exact durable text or report failure. A successful
   shell exit alone must never certify visibility.
3. **Separate machine launch origin from owner requests.** Use explicit provenance,
   not a blanket filter for words such as Goal. Genuine user requests containing
   those words must still be captured. Generated wrapper and hook-envelope fixtures
   must add no owner obligations, with real task assignment preserved.
4. **Finish current interval-meter deployment and observe ordinary work.** Coordinate
   with its existing owner, retain terminal/conversation identities, use a proven
   drain, and compare aligned same-session intervals with unknown baselines excluded.
5. **Bound path lookups and repair the Claude symlink after verifying the installed
   executable.** Never guess a replacement or stop the parent conversation.
6. **Consolidate duplicated instruction/tool preambles only after ownership review.**
   Preserve requirements, approvals and verification. Exact reconstruction proves
   lossless size reduction; it does not prove account savings or answer improvement.

No production code was changed for these candidates. Unrelated dirty work was
preserved. No visible browser, desktop takeover, daemon restart, model experiment
or installation was performed. Authenticated live chat, physical-phone behavior,
installed release equivalence, actual token savings and improved task completion
time remain unverified.


## Read-only activation preflight, 2026-10-29 15:57 UTC

Integration `6b03695` is saved; sanitized snapshot: `/tmp/termfleet-activation-preflight.json`, with preservation-only metadata at `/tmp/termfleet-activation-preflight-inventory.json`. Live bridge PID85549 still loads `1afdda7c5b9463943e7c975b70082a510d9eb45a703b22f9a8b9fbc380e4a12c`; candidate disk digest is `ccedd160c1906c7013012600d384b5f8f79f7fee8417f1fd0259aaad62726a88`. Service is active/running, KillMode mixed, SIGTERM15, stop timeout5min30s. Daemon2068834 and nine sessions remain. Maintenance marker is present; paused true, quiescence_verified false, maintenance acknowledgement absent. Two durable queued messages remain; bot inflight/retry/provider-switch flags and registered active/retained/delivery counts are zero. These zeros do not prove absence of legacy unknown effects; HTTP inflight and side-reply counts remain unproven.

The prior rejected operation was SIGUSR2 to the bridge followed by restart of termcontrol.service. It has NOT been retried or authorized here. A later exact approval would permit only a fresh registered drain and bridge-only graceful load, conditioned on acknowledged drain, preserved exact queues/conversation identities, unchanged daemon/session runs and pause marker before/after. Unknown work must remain retained, never treated as settled or replayed; inability to prove this preservation refuses restart. Current disk source is not a certificate of the old loaded shutdown behavior. No daemon restart, pause release, model trial or real bot/group close is included. Automatic continuation/manual-blocker authority and helper close remain disabled independently of loading source. No approval-card identifier was established: bounded metadata lookup returned zero pending questions in the two relevant bots; no duplicate card was created.


### Loaded-handler qualification (no signal performed)

The old bridge advertises `registered-automatic-drain-v1`, but no completed drain acknowledgement is available and the exact loaded SIGUSR2 handler identity/behavior has not been certified. Therefore SIGUSR2 is **not currently eligible**, even if an owner later approves a short server interruption. The previous preflight wording is conditional design, not permission or technical proof. `/proc/85549` was unavailable to this inspection; systemd independently still reports that PID active/running, so no process disappearance is inferred.

Abort before any signal if loaded handler capability/source is unproven or the existing rejection is unresolved. Abort before restart if drain acknowledgement is absent; active reply/side/HTTP work is active or unknown; admission races cannot be contained; either queued entry/order/hash or conversation identity changed; pause marker is absent; or daemon/terminal runtime identities changed. Preserve both original durable queue entries byte-for-byte and in order, all terminal/conversation IDs and the pause marker. No auto-resume, replay or inferred settlement of legacy outcomes. A post-load mismatch is failed acceptance with pause retained, not authorization to replay or attempt another restart. Exact scoped owner approval would cover only the bridge interruption; it cannot confer missing manual-blocker authority or technical drain proof. Sanitized preflight fields were corrected in `/tmp/termfleet-activation-preflight.json`.


### Independent source linkage supersedes the handler-identity gap

Parent independently recomputed all 28 fingerprinted source files at both `d541d90524ae0e0871adbc8d8af5a297a2831217` and `c54089b84aac24a4414ed3fc6396b8b6d54e902a`; both exactly match the authenticated readback digest `1afdda7c5b9463943e7c975b70082a510d9eb45a703b22f9a8b9fbc380e4a12c`. Both matching server versions contain the same SIGUSR2 handler and pauseAutomaticWork implementation: persist pause, begin registered drain, save queues through closeDown(maxMs0), observe registered callbacks and report bot reply/side counts. This establishes bounded source linkage for that handler, replacing the earlier unproven-identity statement. Peer directly observed SigCgt SIGUSR2 bit; parent has not independently read that bit.

No signal or drain has been performed. Handler source explicitly keeps registered_work_settled and restart_boundary_proven false, even when registered callbacks finish. The prior exact activation rejection, absent drain acknowledgement, preservation checks, unknown legacy outcomes and disabled blocker/continuation authority remain unchanged. A fresh PID or loaded-digest mismatch invalidates this baseline; no approval is inferred. Updated sanitized plan: `/tmp/termfleet-activation-preflight.json`.
