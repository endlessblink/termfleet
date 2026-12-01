# Bot reliability: failed launch and full lifecycle audit

Status: in_progress. Owner requests R-38817 through R-38825; related issue TF-178 and task S2.39.

## Authority and scope

Noam requested systematic bot stress testing and authorized up to 10,000 GPT model calls, including retries and descendants. The limit is a ceiling, not a target. No GPT stress calls have been launched. CLI turns cannot be used as a substitute for counting actual model requests. Real-model tests remain gated on enforceable request admission/accounting.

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
