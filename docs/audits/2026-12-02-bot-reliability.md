# Bot reliability: failed launch and full lifecycle audit

Status: in_progress. Owner requests R-38817 through R-38825; related issue TF-178 and task S2.39.

Current checkpoint (2 December, deployed05e7cf196c): lost-ACK recovery,
approval-held reporting, durable notification queue acceptance and compatible
exact-recipient notification pickup are deployed in bridge1233591,
loaded04:41:36.991Z;
all eight live sessions remain on keeper36201. Actual model-call usage is
16/10000 under the durable admission ledger after the queued-owner pilot. TF245 passed focused, old/new,
full release-gate and packaged checks; fresh authenticated readback confirms
the loaded revision and unchanged retained delivery records. Earlier equal pre/post
scorecard windows have zero owner traffic and prove no real-chat improvement.
Prerequisite release windows06:11:00-06:16:00 and06:25:25-06:30:25 Jerusalem are
closed, equal300seconds, and both return no active-chat rows; this likewise
proves no real-chat success. Full pickup windows06:34:00-06:39:00 and
06:41:40-06:46:40 Jerusalem are also closed/equal300seconds with no active-chat
rows. The actual model ledger was12/10000 at04:47Z and is16/10000 after the queued-owner pilot.
The full suite still has57 known failures. Notification loss before queue
acceptance is repaired and deployed after exact release gates. Separate
recipient-pickup misrouting repair TF-246 has exact old/new proof, passed all
release gates, and authenticated loaded/served-asset readback. Real phone
activation/display remains unverified. TF-247 reproduces a queued owner request
inheriting the previous blocked claim; its repair has private actual-provider
proof and exact old/new regression proof, but is not deployed.
Original native launch compatibility, safe
keeper activation and representative real-chat success remain open. The
sections below retain the chronology and their original evidence scope.

New source-confirmed gap TF-248: with A active and independent B then C queued,
the last-operator-only owner-return rule rejects B merely because C arrived.
The local current-C/retained-B case does not fulfill B. Existing owner batch,
request and cancellation authority is under separate read-only review; no
latest-owner protection has been relaxed. TF-247's bounded two-request repair
cannot establish general queue liveness. Its private harness also required an
invalid generic publication receipt on protected turns; the corrected proof
must use exact canonical waiting/reply links plus independently observed host
claim/caller bindings. That does not prove crash-before-publication recovery.

The57 named release-baseline failures remain goal debt. An independent bounded
source audit of frozen05e7 found6 stale-contract assertions (three old blanket
Claude refusals, a Boolean completion acknowledgment where an exact token is now
required, and two assertions still targeting code moved to bot-run),6 possible
private-fixture setup gaps,2 issue-metadata assertions and43 unclassified
functional/UI cases. Source inspection does not attribute the actual failure
positions. Protected raw D97 diagnostics were unavailable to the reviewer;
no alternate access or reruns were used. Priority unknowns include stopped bot
runs, reachable Stop controls, exact question-answer delivery and passive
completion/shutdown recovery. The passing ratchet does not resolve these cases.

## Authority and scope

Noam requested systematic bot stress testing and authorized up to 10,000 GPT model calls, including retries and descendants. The limit is a ceiling, not a target. CLI turns cannot substitute for counting actual model requests. The later fixed actual-provider campaign is admitted through a durable ledger; its current count is given above. Earlier zero-call statements below describe their historical checkpoints.

Noam approved this Codex session implementing repairs despite the standing Opus-builder rule, via the button answer to the builder question. Preserve live terminals and user data; no live daemon restart is authorized by this report. The broader goal remains open until real request-to-result and failure-recovery journeys are proven.

## Observed incident

- Metadata identifies Income-Zen bot `99d8f8a371b9`, owner row `9008ddfab997`, failed handoff `8bfc46820926`.
- Failed launch reason: `unsupported command: unknown field effort, expected one of version, provider, task, model, resume`.
- Live bridge PID1673230 loads immutable `unify-a2a10216eb`; live terminal daemon PID36201 loads `9902cb206d72-7dca81348e2f-c693c5cc65ca-eea2fd87a10a`. Installed desktop is `a2a10216eb4e-bec8e1b15d0d-d4ba4d77c80b-eea2fd87a10a`.
- Read-only daemon status returns protocol1/build1:1795988201710 and eight live sessions. Generic protocol equality does not establish managed-launch field compatibility.
- Current folded and standalone handoff renderers turn a `NOT started:` event into “Handed to”.
- The Dec1 real-use scorecard reports zero failed handoffs for this bot. A synthetic acknowledgment followed by a refused launch also reports zero failures.

No private conversation bodies or credentials are included in this report. No original request has been replayed.

## Candidate and regression-first implementation plan

1. Correct failed-start presentation and accounting. Extract the complete standalone handoff rendering branch and its agent-label helper into a shared pure module; use the same outcome label for folded rows. Keep the existing layout and successful-handoff behavior. Failed rows must not imply a running agent or offer a nonexistent-terminal link. Count historical `handoff` rows beginning `NOT started:` explicitly in scorecard output and totals. Tests must reject false successes before production edits.
2. Reproduce old/new managed-launch compatibility on isolated real native binaries, without launching a provider. Add a capability-specific gate/repair path that preserves explicit model and effort choices and existing PTYs. Do not strip the field to make a launch pass.
3. Audit start receipt ordering and progress ownership through result return. A created terminal is not proof of a running provider, and a first acknowledgment is not completion.
4. Reproduce accepted-but-lost-start-ack behavior in the fake Codex engine. Current source sets accepted only after the start response, potentially triggering a second runner on timeout. This is a hypothesis until reproduced; preserve safe fallback for failures proven before dispatch.
5. Extend isolated stress coverage through concurrency, duplicates, startup prompts/refusals, cancellation, provider failures, restart, reconnect, uncertain delivery, and wrong-chat/late/duplicate completion. Record separate coverage for simulated providers, native binaries, real GPT, installed UI, and real chats.

## Coverage audit

The existing isolated daemon stress test uses shell `ensureSession`, not managed agents. The model/effort regression uses a fabricated native receipt. The refused-start regression checks source text ordering. Rehearsal injects stand-in agents. These checks are useful but do not prove the failed mixed-runtime path.

## Evidence so far

- Registry `termcontrol` refreshed with read-only service/proc observations; checker passes (path consistency only).
- `npm run issues -- check`: 233 records valid.
- New regression run: `node --test termcontrol/test/steps-fold.test.mjs tests/scorecard-failed-starts.test.mjs`: 7 pass, 2 fail on the expected false-handoff and absent-failure-counter assertions, before production edits.
- No deployment or real-chat success claimed. GPT stress-call usage: 0; enforcement not implemented yet.

## Continuation: restored repairs and broader faults

The next goal continuation found the tracked repair edits absent. `git reflog -4` showed a `reset: moving to HEAD` after commit `530ef53b`; the untracked helpers survived. No actor is inferred. The committed plan projection also disagreed with its database. The supported `plan-door.mjs repair` restored the committed database projection; source repairs were restored against fresh failing regressions rather than assuming the previous working tree survived.

Fresh engine fault tests reproduced four duplicate one-shot executions after lost `turn/start` acknowledgments, a lost completed answer after engine death, and a hung pair of simultaneous requests. The candidate now correlates the original turn using `clientUserMessageId`, reads the original provider result, filters late events by exact turn, serializes each bot's requests, and publishes per-request authority only when the request owns the engine. A completed provider result survives an app-server restart without another task submission. Unknown outcomes do not authorize a repeat. Full bridge restart correlation remains outstanding: the request ID is currently in memory.

The handoff reporting worker repeated RED (7 passing, 2 expected failures), then passed 19 focused tests. A headless authenticated synthetic browser passed English/Hebrew at 390px, including folded repeated successes and a distinct failed start. The old browser test expected standalone handoff elements that the current folding logic consumes; it now checks the actual collapsed/expanded presentation. This is isolated UI evidence, not production proof.

An independent lifecycle review found additional cancellation, shutdown, initialization-eviction and early-completion races. These are being locked with deterministic regressions before the engine changes can ship.

Latest local verification: **23/23 engine tests pass**, including the four lifecycle RED cases and a further RED where shutdown raced a scheduled crash reconnect. The cancellation-during-reconnect case is passing protection, not a separately reproduced data-loss defect. Lookup now follows bounded pagination (100 pages or ten seconds), rejects ambiguous correlation/cursor loops/incomplete views, and omits malformed or still-streaming recovered items. The history bound can leave recovery uncertain; it never authorizes a fresh submission. Related runner/provider checks pass 6 with 1 explicit skip because that process lacked a user systemd connection. `npm run build`, JavaScript syntax, Python compile and whitespace checks pass. No source check is substituted for installed or real-chat proof.

## Actual native activation gate

Read-only verification still finds eight live sessions on keeper PID36201, whose executable is the old `9902cb...` release. The installed launcher points to `a2a10216...`. Private tests of the exact native binaries reproduce the old field rejection and prove the installed binary preserves the requested Codex model and effort and reuses a duplicate launch. Inert provider executables make zero GPT calls.

The current product has one canonical keeper socket and no PTY descriptor transfer/adoption mechanism. Its existing-only managed launch path intentionally forbids replacing that owner or falling back to shell input. Consequently an upgrade cannot preserve these eight live PTY processes. No socket was unlinked, no effort was removed, and no live process was stopped.

Concrete activation sequence, pending saved-work/session-ending authority:

1. Record each live pane's exact session/conversation identity and save active work. Resolve every unsaved or unbound session before ending it.
2. End sessions deliberately; re-read the canonical daemon and require zero live sessions. Do not infer zero from stale files or an idle label.
3. Use the established `npm run stop:all` route, never hand-unlink the socket. Start the approved installed release and read back its actual loaded executable/build and canonical socket owner.
4. Verify the exact managed provider/model/effort launch, correct pane identity, completed work, and result return through a real chat. Restore saved conversations only when no existing writer owns that conversation.

Until that gate is satisfied, successful private startup is not live startup. User-facing status remains in_progress.

## Enforceable model-call budget

Actual GPT stress calls remain **0**. New private gateway/SQLite modules reserve each outbound attempt before forwarding, cap cumulative admissions at 10,000, preserve usage across restart, and never refund uncertain outcomes. Seven fake-upstream tests cover process concurrency, abrupt exits, retries, exhausted restarts, fixed routes, disallowed upgrade/CONNECT/redirect behavior, and supported forwarding. A separate mount/network namespace boundary is being implemented and tested against bypass by descendants. No real authenticated model test is admissible until that containment and login compatibility are verified.

The integrated budget/boundary suite now passes **11/11**. Actual private Linux namespaces deny host loopback, external network, filesystem and abstract service sockets, ledger/code paths and host PIDs. Root plus three descendants share one gateway; with cap3 exactly three requests reach the fake upstream and the fourth is refused. The boundary strips inherited environment and capabilities, disables nested user namespaces, and kills detached descendants on termination. Authenticated Codex compatibility is still unverified; no auth store was mounted and no real campaign ledger initialized.

## Next implementation and evidence

The remaining bridge-restart defect is identified in the canonical WaitingList: exact waiting entry IDs survive, but restart recovery moves them and creates a new prefixed execution, while `inflight.issuingTurnId` is regenerated. Durable correlation must attach to the exact taken batch in the existing conversation record, with persisted provider thread/client/turn IDs before dispatch. Recovering a completed result must pass the same publication and authority checks and use a stable publication identity; a bridge crash after append must not publish twice. This needs focused cross-process crash tests and cohesive extraction of restart/publication responsibilities from the oversized bot coordinator. Owner-question/helper grants, pause/cancel and changed generation must retain their existing authority boundaries.

Do not deploy the current slice as a claim that the full goal is solved. Remaining required proof includes bridge restart durability, authenticated bounded GPT pilot, representative complete bot journeys, startup prompts/provider outages/interruption cases, safe native activation, and equal-window real-use scorecards before/after shipping.

## Installed CLI and current native candidate proof

At 2026-12-01T22:54:27Z, `scripts/verify-bot-model-cli.mjs` exercised the actual Codex 0.172.0 native executable (SHA256 `ad83b94c093f0cdd8176a6bc8005a461bdf23a759863e157d40f562b8a9d664d`) inside the private Linux process/network/filesystem boundary. A local fake provider requested a real shell tool action, the CLI created the expected private artifact, and its final answer returned. Both outbound requests retained `gpt-5.3-codex` and `high` effort. A second CLI run was denied with HTTP429, with the durable fixture ledger and upstream count both remaining exactly two. Receipt: `/tmp/tf-model-cli-afHbfr/proof.json`. Real GPT model calls remain zero.

This is native CLI/tool/gateway compatibility proof, not authenticated production proof. The fixture has no login material, uses the verified outer sandbox, and disables the redundant inner CLI sandbox only within that disposable no-auth environment. It reports missing model metadata because the private home starts empty. Authentication handling, ordinary wrapper policy, model catalog access, and protected credential availability to the CLI remain separate integration work; never mount the entire home or session bus to make the pilot pass.

The installed TermFleet target changed during the work to `530ef53bcec1-f5ad24c09b4b-af4b3677f148-eea2fd87a10a`. A fresh isolated native launch probe passed against that exact binary (SHA256 `f5ad24c09b4b13bf08bb2b1345cd6a1d14c9fbbfaa310d237db1e6aa88e5f5ea`): actual inert-provider argv retained the requested model/high effort, duplicate launch reused the existing session, and cleanup left zero private sessions and an exited private daemon. Receipt: `/home/endlessblink/.cache/termfleet/tmp/tf-managed-probe-96mH6z/proof.json`.

`2026-12-02-keeper-readiness.json` records the eight canonical live sessions without reading transcript/argv/environment content. Six have no exact provider conversation binding; the Claude binding is stale; one Codex binding matches the current pane. None has been established safe to end. The live keeper still uses the older release; the successful private probe does not activate that candidate or authorize ending these sessions.

## Closed real-use baseline and coverage limits

`2026-12-02-bot-baseline.json` records the fixed 24-hour window 2026-11-30T22:00:00Z through 2026-12-01T22:00:00Z using the installed scorecard. Four current bot identities select Codex and use legacy chat storage; 41 are archived. Two current and two archived chats had activity in this window: 16 owner messages, 29 answer rows, one slow reply, two errors, one unmet promise, four open questions, and a longest first sign of 86 seconds. These categories overlap and are not a count of independent successful journeys. Failed starts are unmeasured by that installed version, not zero.

The scorecard currently interprets input timestamps as Jerusalem local time, so the baseline collector supplied local bounds explicitly. Its open-question ages depend on collection time and its slow threshold is 15 minutes; neither is sufficient proof of the requested prompt and dependable experience. After shipping, re-score this exact historical window with the newly installed scorecard and compare an equal closed post-ship window using the same implementation. Quiet bots remain untested. Engine-vs-one-shot routing has not yet been established; direct access to the protected engine configuration was refused, so its contents were not read through an alternative route.

Remaining stress priorities after launch and restart recovery are duplicate/stale approval taps, helper-result return during pause/cancellation, uncertain fallback, concurrent owner messages, archived/store transitions, and authenticated text/question/media delivery in the original phone chat. The baseline artifact preserves explicit proof criteria for each. No bot messages were sent and no production process was changed by this collection.

## Additional containment proof and discovered fixture isolation fault

The real native CLI also passed a fabricated-login test with its named filesystem policy denying the private CLI home to tools. A negative control first proved the fake login really was readable without that policy. With the policy, real shell tools and descendants could not read it directly, via process roots/descriptors, or via mount/namespace attempts. A trusted launcher deliberately retained an open descriptor to the fake login; the tool could not reach that parent descriptor. Host network/service sockets and the campaign ledger remained inaccessible. Four fake requests were counted and the next refused. Six tests including the four unchanged default-boundary checks passed; archive `03f05f61eacf12db`. No actual credentials were read or mounted and real model calls remain zero.

The gateway now supports a smaller per-pilot attempt limit while retaining the cumulative campaign ceiling. Its new regression first forwarded eight requests instead of the intended two. After repair, twelve budget/default-boundary checks pass, including concurrent pilot refusal and a later pilot continuing the same durable count without lowering or resetting the overall ceiling. This prepares a two-attempt real pilot; it does not prove real authentication yet.

During restart testing, three private-fixture owner messages used the default owner receipt base before explicit isolation was added. A follow-up audit found two more sends in an existing dead-grant test, for five possible signed synthetic receipts in the live owner-words log. The fixture now asserts its receipt base is inside the private root before sending; a safe pre-send constructor regression reproduced the missing isolation and its fix plus dead-grant checks pass four tests. TF-242 tracks this fault. `2026-12-02-synthetic-receipt-cleanup.md` defines exact text/name/time selectors and the protected-file access gate. A same-length signature-field invalidation utility passes two synthetic-file tests, preserving unrelated rows and later appends and refusing changed IDs/inodes/ambiguous matches. No live-log cleanup has run, and the signing key is outside the inspection/cleanup scope.

## Durable recovery candidate and release preparation

The final private engine/restart/waiting/isolation group passed 68 tests (archive `138ced4d84b4a89d`), independently reviewed from the archived output. The authority/restart group passed 180 tests (`690614f6194209fb`). Review found and repaired two additional crash gaps: partially prepared batches before provider dispatch, and answered waiting rows whose final execution settlement had not been saved. Reply publication is extracted into one shared implementation; recovery resumes its saved continuation work instead of repeating actions. Echo-bearing and protected owner/helper workflows remain outside this ordinary-execution lane. External notifications still have a claim-before-send crash window; a durable chat reply is not notification-delivery proof.

Publication checks initially passed 49 of 50. The remaining rejected-draft test expected three calls even though `holdForCorrection` explicitly allows the initial attempt plus one correction. The same failure reproduced against the original HEAD implementation. The test now requires exactly two calls while preserving its full draft/hash/reason/restart/no-successful-reply assertions; it passes (`a76eb6159140e05e`). Its known-failure baseline entry was removed, reducing that list rather than adding an exception.

The authenticated launcher passed 23 orchestration/budget/default-boundary checks (`bf4e91cf9403b1f8`), followed by 11 focused checks after ledger-identity hardening (`411a829e3a9d7c2a`). The fixed campaign rejects missing, replaced or invalid initialized counters. The first real pilot invocation stopped during setup before forwarding anything: `pilot_setup_or_execution_failed`, counter 0 to 0, receipt `674ba1a2-a167-49dd-85fa-a08218623b70.json` in the campaign receipts directory. Authentication and real provider execution are not yet proven.

Bridge-only deployment must use the supported release packager and exact-commit D101/D97 gates. Existing unrelated untracked work prevents a clean release from this checkout, so use an ignored nested verification worktree containing only the reviewed commit. Do not discard files to pass cleanliness. Before activating, verify the running bridge supports the maintenance admission seal, drain legacy turns and side replies, and preserve pending obligations. New durable records cannot retroactively recover correlation the old bridge never wrote. The ship command has restart retry and automatic rollback behavior; do not invoke it while old work is unresolved. Disable its detached model review with `TERMFLEET_FIX_REVIEW=off` so testing stays inside the metered campaign.

Read-only inspection found no supported old-keeper path retaining explicit model, effort, managed provenance and recovery. Its managed launch rejects `effort`, restricts model selection, and generic shell/handoff alternatives lose required protections. The newer installed binary already passes the private compatibility probe, but the canonical keeper still requires the separate zero-live-session cutover gate. No service was restarted or deployed by this preparation.

## Release check and authenticated pilot follow-through

The isolated verification checkout at `.worktrees/bot-reliability-verification` contains exact commit `058035c0`. D101 passed against deployed `a2a10216eb` (archive `33f6f24e7e9343b4`). D97 passed its first 1039 checks, then failed the whole-suite stage: 4221 tests, 72 failures, 62 listed baseline failures and 11 fresh failures rerun once (archive `00888c2eaf569625`). This is a failed release gate, not deployment evidence.

The fresh failures exposed stale extraction assertions and private fixture setup: checks now exercise the extracted handoff/publication modules; screenshot and media fixtures use their own disposable directories; rejected-reply tests provide fake provider prerequisites; guardrail teardown waits for its released fake turn before removing storage. The affected cohort passes 29/29, with the final three changed files passing 6/6. Evidence: `node_modules/.cache/bot-schema-audit/d97-unresolved-1796169235917.tap` and `d97-unresolved-1796169258748.tap`. The obsolete handoff baseline name was removed, reducing the baseline to 61 entries; no new exception was added.

Whole-suite subprocess reports are retained before verdict reduction. The reporter now preserves bounded failure messages, scalar assertion values, locations and late asynchronous errors without changing verdict fields. Its focused private regression failed 0/2 before repair, then reporter plus gate checks passed 6/6 (`d97-unresolved-1796170184694.tap`). Native CLI fixtures explicitly opt in to one hash-verified, read-only executable snapshot, while authentication, configuration and neighboring package files remain hidden. Exact nested-boundary proof passes 9/9 (`ec9d1fb972db76ed`); the default does not expose the executable. These are private checks, not live bot proof.

The fixed authenticated campaign has used **6 of 10000** outbound model attempts as of 2026-12-02T00:11:53Z. The initialized ledger was not reset. One attempt and a later diagnostic attempt using `gpt-5.3-codex/high` failed; the diagnostic identified model-unavailable HTTP400. Two subsequent pilots explicitly selected the current bot model `gpt-6.1-terra/high`. Both reached HTTP200 but neither completed the required harmless tool action or returned the required result. Latest receipt: `081695b4-13d4-4cb2-a7ac-b38863d33785.json`, archive `04d9e43e0cb6fbeb`: count4 to6, two upstream200 responses, one client abort, third generation request refused at the per-pilot cap. No additional real call is justified until that failure is diagnosed. HTTP200 alone is not success.

TF-243 now preserves two failing private cases: exact launch intent is missing after recreation, and a pre-dispatch refusal permanently removes the request from owed work. Existing authority guards pass. A typed native outcome must distinguish a launch that never happened from uncertainty after dispatch; retrying a historical error string would risk duplicate agents and bypass original authority. The RED test remains work in progress and is excluded from the release candidate. Native lane ownership and checked continuation design remain unresolved. Bridge activation also remains unperformed: read-only cutover evidence retains three uncertain deliveries and eight live keeper sessions. No original-chat success, notification delivery, safe keeper replacement or owner acceptance is claimed.

## Real provider success and active-work cutover correction

The real pilot failure was reproduced with the actual advertised Code Mode tool: its companion `codex-code-mode-host` was absent from the isolated executable set. The previous fake provider forced a direct tool call and therefore missed that advertisement-dependent failure. Missing-host negative control passes (archive `cdfdb23e178832de`); mounting only the SHA-pinned companion makes the advertised Code Mode command, file proof and final answer pass (`68e2d9d5600b2e73`). That synthetic proof also checks credential, file-descriptor, host filesystem, host service and descendant isolation. Focused budget/diagnostics/authenticated checks pass 27/27 (`2778b18cde701c9a`).

The subsequent **real** `gpt-6.1-terra/high` pilot passes with unchanged cap2: one command completed with exit0, the private expected file matched, and the final answer matched. Durable campaign count is **8/10000**, receipt `25c012b2-1c1a-47d0-93b5-024c47402b8b.json`, archive `9afffdbad7098468`. Both streams carried `response.completed`; the CLI closed the connections before socket EOF, so client-abort transport counters alone do not imply execution failure. No real bot-chat or terminal handoff is proved by this isolated native CLI run.

The final nested release-style native cohort also passes 8/8 (`089a3ef519f7f23a`, `node_modules/.cache/bot-schema-audit/auth-native-cohort-1796171585108.tap`): pinned synthetic authentication, parent-path replacement, advertised missing-host negative control, corrected Code Mode proof and default-hidden/read-only executable isolation. No real requests were made by this cohort. A separate broader root-checkout run had a private bridge boot failure while new bot-core modules were untracked and extraction was in progress (`ebeee8eb2e5a3740`); it is not represented as a passing bridge check and must be rerun on a stable complete source snapshot.

Candidate `b1566c82` passed exact-commit D101 (`e455edcd7a682062`) but failed D97 first stage at the ended-receiver assignment fixture (`a8041eb5b00255ee`), before any terminal input. Two focused private reruns pass 3/3, but the original cause remains unclassified. Fixture-only diagnostics retain validation stage, elapsed time and presence age without changing clocks, authority, retries or timeouts. TF-244 remains triaged. Candidate `43854d4b` adds only that diagnostic fixture and issue record; it passes D101 (`cee8535c0b18a66a`), with D97 running separately from ongoing bot-core changes.

Source review corrected an overbroad restart prerequisite in the audit: persisted unknown historical deliveries are deliberately retained and never replayed by the existing barrier; they need not be settled before a bridge-only cutover. Required active-work checks remain sealed admission, zero pending effectful handlers, zero active callbacks/replies/sides, cancelled registered timers, successful maintenance persistence and complete retained identities. After restart each identity must survive unchanged or have an exact receiver-backed settlement. The audit now separates historical obligations from active execution. Fresh authenticated metadata at `2026-12-02T00:20:52.834Z` still shows the original bridge PID1673230, no active handlers/callbacks/replies/sides, three retained deliveries, 18 timers, and canonical keeper PID36201 with eight live sessions. No seal, signal, restart, settlement or replay has been performed. Keeper replacement remains a separate zero-live-session gate.

## Deployed recovery increment and real private bot lifecycle

Frozen `43854d4bde` passed D97 (`0f222c659b631f2c`): 1039 initial checks, 4225 whole-suite tests with exactly the existing 61 failures, both private bot moves, 25 private terminal-send steps, and no rehearsal failures. D101 passed on that same commit (`cee8535c0b18a66a`). Immutable release build and packaged smoke passed (`76e4a341f43cd584`). Existing failures remain coverage gaps, not evidence of reliability.

The supported bridge-only cutover was performed on 2 December. The loaded old hash was independently reconstructed from Git and matched the authenticated runtime before SIGUSR2. Admission sealed, original queues were saved, active handlers/replies/sides/callbacks reached zero, registered timers stopped, and the new maintenance marker was recorded by identity. The service switched from `unify-a2a10216eb` to `unify-43854d4bde`; new PID **1823825**, loaded `2026-12-02T00:51:00.252Z`, source hash `7d5e9fd697c84f0c7b95807ed9898131c3fd25483832fbfb112769e32c9a79b1`.

The first post-restart HTTP connection reset; a fresh authenticated read established the new process. Unhandled Playwright errors can include request headers, so the operator procedure now suppresses raw transport exceptions. Read-back verified all **eight** exact terminal IDs, PIDs and runtime-run IDs under unchanged keeper **36201**, plus the same three uncertain delivery IDs, states and source/receiver references. No replay or manual settlement occurred. Only this operation's unchanged maintenance marker was removed. Final proof `8b8793332c12b9c5` records resumed automatic activity; follow-up `3783066a74fe352d` reports no pause. Phase receipts are under `node_modules/.cache/bot-schema-audit/cutover-43854d4b/`. The native keeper was not stopped, signalled, replaced, or unlinked. This deploy does not solve its unsupported launch fields.

The next fixed real-model pilot exercised **Bots.send → normal protected owner flow → runBrain → actual Codex app-server → advertised tool execution → committed canonical answer → fresh-process read-back**. It passed with two outbound calls, cumulative **10/10000**, receipt `aa2193c1-68cf-4881-94b2-e020181e434c.json`, archive `1c84fe34fbff2e23`. Exact nonce file matched; one owner row and one answer were committed; restart preserved canonical IDs/content, session, generation and owner claim, with zero redispatch or additional calls. Model/effort remained `gpt-6.1-terra/high`; the host caller was issued, bound and revoked once. The claim correctly remains `produced-unverified`.

The pilot strengthens the native permission profile and refuses any one-shot fallback outside its boundary. It gives the native tool no live bridge capability. Therefore it proves a private native file-tool lifecycle and completed-record restart only: **not** terminal creation, native caller authorization, mid-turn crash recovery, real chat delivery, notification delivery, or owner acceptance. Synthetic lifecycle6/6 and authenticated15/15 checks pass; no campaign reset occurred.

The unshipped TF-243 launch-intent slice preserves full ordinary task input, exact native launch identity, source/settings/requirement authority and reconstruction. Acknowledgment regressions exposed four false acceptances and now require exact start and launch IDs. Historical clients/routes reject unsupported preparation without duplicate requests. Integrated intent/door/compatibility checks55/55 and final compatibility13/13 pass. Protected launch continuation and typed native refusal/recovery remain unimplemented; the deliberately failing capability-recovery test is excluded from commits/releases.

Independent review classifies the 61 existing full-suite failures as 35 browser/chat, 24 bot/runtime and 2 issue-system failures; 20 are timeouts. Ten runtime cases have concrete fixture/source-policy drift explanations requiring repair and behavior reruns. An unresolved functional candidate is result reporting while an approval remains open: reporting must remain immediate, but prompt-only instructions do not prove an approval-dependent tool action is prevented. Next proof should use an adversarial isolated provider and require one delivered report, unchanged question, and a blocked dependent action. No unauthorized effect has yet been demonstrated.

The stable complete source export passes private boundary checks9/9 (`5a302d2a92275a85`), clearing the earlier missing-helper private bridge boot failure. Ordinary intent is committed as `a5f7d0c2`; the metered lifecycle harness is `7837955d`. These newer commits are local, while production remains frozen438.

With the now-installed scorecard, the same historical 24-hour baseline shows **three failed starts** (two story-bot, one Income-Zen), in addition to the previously observed slow response, two errors and unmet promise (`0b5f02a08039d7f6`). This exposes failures previously unmeasured; it does not demonstrate a behavioral improvement. Equal five-minute windows02:46–02:51 and02:51–02:56 Jerusalem time contain zero owner traffic and therefore cannot prove real-use success. The latter was re-read after its window closed.

The installed native target was rechecked: `530ef53bcec1-f5ad24c09b4b-af4b3677f148-eea2fd87a10a`, binary SHA256 `f5ad24c09b4b13bf08bb2b1345cd6a1d14c9fbbfaa310d237db1e6aa88e5f5ea`, unchanged from the prior exact native probe. Native source ownership remains assigned to Antigravity, with no explicit handback or verified reachable owner; absence of a claim does not release the lane. The concrete remaining repair and bounded transfer question are recorded in `2026-12-02-protected-launch-recovery-plan.md`. Existing caller permissions cannot be refreshed to recover work: a prospective one-launch admission and durable native consumption fence are required.

## Full-goal evidence boundaries after fdee1c9853

This is a completion checklist, not a claim that unlisted cases cannot fail.
Every row needs evidence at the requested real-chat surface before the full
goal can close. Earlier chronological counts above are not current counters.

| Requirement | Strongest evidence held | Remaining gap |
| --- | --- | --- |
| Intended agent, exact model/effort starts | Exact old/native-target binary probes reproduce rejection and preserve requested arguments on the target with inert providers | Old keeper still owns8 live sessions; supported activation and real-chat launch are unproved; protected prospective recovery remains open |
| No duplicate execution after lost start ACK | Deployed d050 ordering repair; recovery69/69; actual-provider fault pilot retains one execution, matching history turn, complete tool evidence and identical canonical restart readback | No original real-chat reproduction or terminal creation proof |
| Concurrent requests and caller isolation | Synthetic engine lifecycle serialization and authority-correlation regressions | Representative concurrent real-provider bot/chat journeys remain unproved |
| Startup prompts and owner approvals | Synthetic startup policy/input/UI guards; TF245 native adversarial reproduction and172 focused checks; post-transfer/grouped queue admission; original parent approval case now passes | Native interactive input and real-chat approval/result delivery remain unproved |
| Slow/unavailable providers and unknown outcomes | Bounded correlated history lookup, ambiguity/cursor/timeout refusals, no repeat on uncertain submission | Broader actual-provider outage/backoff/reconnect stress remains incomplete |
| Interruptions, shutdown, cancellation and restart | Synthetic engine/recovery guards; actual-provider completed-answer reconstruction issues zero additional calls | Actual mid-work process death, protected work resumption and cancellation journeys in real chats remain open |
| Missing, late, duplicate or wrong-chat results | Exact canonical owner/reply/session/generation readback; receipt-bound helper reporting; historical-result and stale-authority negative cases | Multiple real owner chats and live helper-return delivery are not yet demonstrated |
| Notifications reach the intended destination | Crash-before-queue-acceptance reproduced on FileChat and RecordChat; immutable acceptance repair deployed in fdee1c9853 after focused89/89, exact old/new and release gates | TF-246 latest-only worker misrouting reproduced; local recipient-pickup repair, unknown presentation outcomes and real-phone proof remain open |
| Safe deployment preserves live work | Supported bridge-only fdee1c9853 cutover and fresh authenticated readback preserve8 exact sessions and3 uncertain deliveries | Native keeper cannot be replaced while preserving existing PTY processes; no real-chat completion proof |
| Hard cumulative model-call ceiling | Durable admission ledger, per-attempt reservation and native boundary; current actual count12/10000, including retries | Every future actual run must use the same registered campaign; synthetic calls are separate and never misreported as live evidence |
| Earlier fixed claims and full-suite cleanliness | Original failure exposed by scorecard; suite gate rejected stale tests instead of shipping; exact fdee release has58 known failures after proven fixture repairs | Remaining58 known failures still need diagnosis/repair; zero-traffic real-use windows provide no success evidence |

See the linked sibling reports for the lost-ACK ordering proof, approval-report
isolation release evidence and notification-recovery candidate. No live owner
request has been replayed merely to fill this checklist.

## Followup: canonical backup-provider fixtures

A bounded diagnostic reproduced2/4 failures in owner-assignment-review-process
and owner-helper-return-process: primary Codex cases passed; both configured
Claude/Codex-backup cases failed before ownerTaskReturn existed. Their setup
wrote `active:codex` into legacy bot.json while Bots.read correctly overlays
canonical provider-state. The fixtures now call that existing provider-state
writer, preserve all original fields, and assert the private path and actual
readback before owner intake. All existing authority, scope, restart and
single-return assertions remain unchanged; no production code changed.

The builder's corrected cohort passes4/4; root independently confirms4/4 in
archive `ce0acbb0516a00d8` with:

```sh
node --test termcontrol/test/owner-assignment-review-process.test.mjs termcontrol/test/owner-helper-return-process.test.mjs
```

Only those two exact resolved rows leave the MAIN failure baseline (60 to58).
The notification release candidateb810aaa3ff remains frozen separately, with
its original60-row baseline and its own full-suite gate. Focused fixture proof
is not a new full-suite run or evidence of delivered behavior.

## Queued owner request admission: TF-247

The new fixed queued-owner scenario sends B through Bots.send only after A's
actual native turn/start acknowledgment while A is active. It proves A's exact
claim is unchanged at enqueue, and requires two independently bound owner rows,
callers, claims, native turns, tool effects and canonical results. A completed
restart must cause zero further calls, processes or tools and preserve both replies.

Original native synthetic focused checks were9/10 (`5148acf39a6d5aac`); the new queued case
was the only RED. B's signed/canonical/handed request identities match, but queue
drain binds B to A's blocked claim/grant with no owner scope, so only A starts a
native turn. The production builder independently reproduced this before editing.
The candidate extracts the existing owner-admission logic and mints B's distinct
claim only after exact durable queued-intent and current authority validation.
Latest-owner, Stop, cancellation, generation and approval protections remain.

Independent harness review found no weakening of identity or budget checks.
The same fixed campaign10000-call ledger and per-run6-call cap cover both requests,
retries and compaction; the native boundary and descendant confinement remain.
No actual calls were spent on the synthetic checks. Independent review corrected
one invalid predicate: protected turns intentionally do not create the generic
enginePublication receipt. The replacement proves exact canonical waiting-ID/
turnAt to reply.answered correlation, retains all independently observed claim,
caller, provider/generation, native ACK/tool and restart assertions, and rejects
18 swapped/missing/unrelated/duplicate evidence mutations. Current predicate RED
was captured before correction (`cdbf56e35a2f2310`). It proves completed protected
publication plus restart, not protected crash-before-publication recovery.

Final production candidate is frozen and independently reviewed. Exact queued
intent creates a distinct claim; missing/mutated/foreign authority stays owed.
All consumed duplicate rows are revalidated after preflight. Last-gate refusal
was reproduced losing B, then fixed to retain its exact debt rather than publish
an answer. Durable dispatch fences precede caller creation. Restart before
issuing reuses only the same confirmed accepted claim and original rows;
issued/ambiguous attempts are held without generic prefixed replacement work.
Fresh signed input during a protected return or after an idle legacy hold still
gets prospective intent. Ordinary answer/reply, Claude, supported correction and
coordination behavior remain covered.

Final focused38/38 (`e03865b2f33f8612`), adjacent353/353 (`c33674587795b7f8`),
coordination36/36 (`8703be9f60cd685e`) and explicit zero-caller durable-write
fault2/2 (`46432333ca14cbfb`) pass, with five syntax checks and scoped diff clean.
Fresh unchanged private native lifecycle11/11 (`8278eea8c22fb1bc`) passes against
the frozen source: two exact claims/callers/native turns/tools/results and
fresh-process unchanged canonical identities/digest with zero additional calls.
The first attempted rerun ended with tool watchdog exit124, not valid proof;
the completed rerun and final absence of its private runners were verified.
Production and harness hashes match before/after. The actual-provider
queued-owner pilot on committed960e4a68 now passes (`405e145e3118a8a3`): two
distinct owner claims/callers/native turns and tool effects, exact matched
canonical replies, first claim unchanged at second enqueue, no overlap and
previous caller refused. Fresh-process readback retains the exact owner/reply
IDs and canonical digest with zero dispatches, processes, native turns, tools
or model calls. Fixed gpt-6.1-terra/high made4 admitted requests, all HTTP200 and
response.completed, taking cumulative usage12 to16 under the existing10000
ceiling and per-run6 cap. Direct protected receipt-file access was refused;
the original permitted tool output was reread in full, without alternate file
access. Private canonical completion is not real-chat/phone delivery proof.
Exact D101 (`b0f2e5bcf350d3d6`) fails the self-contained nudge guard on deployed
05e7 and passes960e4. TF-247 is verifying, not deployed.
Legacy unscoped debt, issued-ambiguous
recovery, protected result recovery and TF-248 multiple-request completion
remain open; none is resolved merely by retaining work.

## Restoring the two Stop checks

Frozen05e7 Stop fixtures failed0/2 (`32027519b9eff692`). A safe diagnostic
assertion confirmed preflight `signed-out` before the fake provider started
(`2f13697cfa369260`). Disposable login metadata and a private daemon socket
restored actual startup; the original hidden `.bot-stop` selector then failed
against the already-approved empty-composer send-button Stop presentation
(`caa03020df13cb6c`). Only the test fixture changed. It now targets the visible
accessible Stop control and strengthens proof with one started process, same-PID
SIGTERM, observed exit and no late result, retaining tap size/timing checks.
Builder2/2 (`b0bf56962480aa55`) and independent root2/2
(`ece90b9c971871f1`) pass in the private boundary, with no real model/live/visible
browser actions. Only these two exact rows leave the local baseline,57 to55;
the currently deployed05e7 gate still has its recorded57-row baseline.

## Release withheld: queued debt changes later restart behavior

The combined TF247/Stop candidate d6dd03235d passes exact D101
`b3cd8cd78a9a2c95` and builds (`538638e63a4b12ca`), but its D97 initial
1039-test cohort fails one unchanged restart case (`d3ee580dcf601e6d`).
The private bridge accepts a long job; after interruption it never produces
the expected resumed result. This failure is not added to the baseline.
Deployment is withheld; the live bridge remains05e7cf196c/PID1233591.

The same isolated restart test passes1/1 on05e7 (`26e3705e8ca347f5`) and
fails0/1 on d6dd (`6fa99e4d2f4febf6`). A temporary, content-limited private
diagnostic (`015d5d88a5b7d885`) confirms the causal chain: phase1 leaves B's
original waiting row open with changed-identity hold, while C is answered.
The later long job consequently enters queued protected admission. Its third
provider invocation starts with a durable queue/claim/issuing-turn identity;
restart retains that exact issued state and correctly refuses blind replay.
The count remains3, so this is not a failure to start the stand-in provider.
The diagnostic copy was removed and the frozen tree is clean again at d6dd.

TF248 therefore must be repaired before this candidate can ship. Its new
business-work baseline fails because B.sha256 is missing while C completes
(`c8eb79b1e41f7426`). The local candidate reuses existing strict ownerBatch
admission; preliminary38/38 (`a4f6e10c2d370e01`) is not release or native proof.
It must perform both original tasks once, preserve exact batch authority and
all invalidation guards, and restore the unchanged ordinary restart case.
The issued/ambiguous protected recovery guard must remain intact.

Direct archive search was refused by the privacy guard. The original job
output was retrievable but truncated before the failure; explicit approved
read-only escalation retrieved only the failing synthetic-test assertion and
stack. No protected transcript or credential was accessed. A fresh budget
read still shows16/10000; these diagnostic runs made no actual model calls.

The completed local TF248 candidate now passes68/68 focused checks
(`045348168b458ad1`) and166/166 adjacent authority/continuation checks
(`23870ffb3e231969`). Root independently reran the unchanged private restart
case:1/1 GREEN (`91b752c249484bed`) with all source hashes unchanged, including
owner-request-admission `4dc3517029f1f47bf1663c36b0c08e0efa90df5daca6b6885614c74221e7e8ae`.
Independent source review found no scoped blocker. The existing latest-owner,
signature, request ledger, Stop, earliest expiry and uncertain-dispatch guards
remain. Two actual private file hashes and a matching shared result prove B/C
work; partially persisted leaders reuse only the same admitted claim.

New native three-request guard fails on frozen d6dd, exactly0/1
(`6aa4d62ccbedb570`), with A completed and the B+C boundary refusing a standalone
second request. It does not claim C would fail outside the strict batch guard.
The new main native result, independent harness review, final committed release
gates and deployment are pending. Late D after batch admission can still leave
earlier work owed; issued protected recovery and native batch launch remain open.

The first local native queued cohort passes4/4 (`de47ed1e826592a5`), preserving
the existing A/B case and proving three original owners, two exact protected
replies, one B+C claim, two native turns and three once-only nonce effects.
Completed restart preserves canonical digest
`055bac3c981029518ff64378865b75eac12b2e53f354e9d4e53d2eade924d9ca`
and identities, with zero additional native/caller/tool/model work. Production
and harness hashes were unchanged; all private descendants ended. This used
synthetic responses and spent no actual model calls.

A follow-up read-boundary review withdrew the production freeze: the new
canonical ordering read can throw into generic drain failure handling, which
moves original typed queue rows into generic blocked strings. The builder is
reproducing and repairing this exact loss of identity. Prior GREEN results
remain tied to4dc35170, not proof of any later repair. No commit, actual-provider
batch pilot or deployment has proceeded past this newly discovered blocker.

Canonical-sort read loss was reproduced (`7356883a7a6ec4f7`) and repaired with
four targeted preservation/recovery checks (`69f5eb1231e5a5de`). That source
ff4704d2 passes73/73 focused (`9b23963923e3352a`) and full private native14/14
(`0799f11c53dc5d14`), with exact normal/lost-ACK/A+B/A+B+C identities and zero
completed-restart work. A further retention-read fault reproduces the original
typed-row loss (`49961cf48ba93c94`). Its partial-write case can leave all rows
open but an unissued inflight marker uncleared, causing normal kick to stall.
This related same-process recovery defect is being fixed before final freeze;
restart-only recovery does not establish automatic recovery in the live process.

Final candidate module28ffd5a5 preserves exact durable rows and the unissued
claim/marker on uncertain retention, releasing only those IDs' local ownership
to prevent false settlement. Normal admission reconciles that same unissued
claim without nested dispatch. The actual normal-kick RED
`8403c88290c45cec` is repaired;17 targeted fault checks pass
(`6cd3af2ad2b69905`) and final focused/adjacent253/253 pass
(`cb426aad671c51a6`). Independent review clears both storage-recovery blockers.

The unchanged full private native lifecycle passes14/14 on final28ffd5a5
(`8952fd6a4267ff52`), with all eight source/test/harness hashes unchanged and
no descendants remaining. Normal, lost-ACK, A+B and A+B+C preserve exact
work/results and perform no additional work after completed restart. Root
independently read its actual14/14/no-skip summary through approved read-only
archive access, and verified the six changed source/test/harness hashes.
Root also independently reran the unchanged interrupted bridge test:1/1
(`28e44b9de89e2444`), all production and test hashes unchanged. Final syntax,
issue/plan consistency and diff checks precede commit. Actual-provider batch,
final committed D101/D97, deployment and real-chat proof remain pending.
