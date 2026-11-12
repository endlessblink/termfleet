# Terminal assignment and result continuity

## Owner-driven end-to-end breakdown — 2026-11-12

R-27905/R-27906/R-27908/R-27909: agents and terminals are disconnected in both directions; requests sometimes produce no action, and actions sometimes produce no reciprocal update. Overall state: in_progress.

| Order | Boundary | Required observable proof | Failure must show |
| --- | --- | --- | --- |
| 1 | Request received | Saved request ID and original conversation | Save failed or receipt unknown |
| 2 | Agent owns request | Exact assigned agent and acceptance receipt | Unassigned, rejected or waiting with reason |
| 3 | Agent reaches terminal | Exact live pane, provider and session; accepted dispatch receipt | Disconnected, wrong identity or dispatch uncertain |
| 4 | Terminal reports progress | Fresh progress tied to the assignment, separate from process liveness | Last observation and known stalled/disconnected state |
| 5 | Result reaches agent and user | Captured result, checked outcome and read-back of original-chat reply | Result owed, check failed or delivery pending |
| 6 | Recovery preserves ownership | Request and result survive restart and duplicate events without repeating effects | Explicit unresolved state; no silent replay |

Prioritize one affected request across boundaries 1–5 before broader recovery work. Reuse TF-178 for assignment/result continuity and TF-181 for desktop attachment. Extend the existing identity-bound assignment and owed-report lifecycle rather than adding another registry or polling loop. Establish the exact missing transition and installed implementation before selecting a code change.

Read-only baseline: issue validation passes (176 records); doctor reports healthy wiring and release alignment, but latest pane status is 5h old and no active terminal status in 30 minutes. Terminal controller reports a reachable daemon and four live sessions. Different inventory agent counts are not comparable without tracing their definitions. No request acceptance or actual result delivery was demonstrated. No production code, terminal process, live input, or release was changed.

Trace completed for R-27776 / D-821b43cd: completion was durably captured but the parent wake/checked-return receipt was absent while automation was globally paused. The recovery preflight refusal bug is reproduced and source-fixed; exact historical anonymous-marker attribution remains uncertain. See `audits/2026-11-12-request-return-boundary.md` for six-step evidence, regression results and installed verification gates. No live repair is claimed.

Status: **in_progress — source investigation and execution scope; not an implemented or live-proven fix**.

R-23905 adds recurring disconnections, agents failing to recognize dead terminals, and false promises of a future wake as explicit required failure surfaces. The executable goal now requires causal tracing across PTY, provider, assignment and parent-wake delivery; bounded liveness detection; verified wake capability; and adversarial private exit/outage/recovery cases. This is an expansion of the investigation and acceptance contract, not a diagnosis from the screenshot or an implemented correction. The earlier HIGH snapshot does not cover this expansion.

Request R-23893 asks to add an architectural solution for the agent losing connection to its terminals. R-23896/R-23897 ask for actual end-to-end structural delivery and one complete runnable goal. The screenshot shows a delegated context question with no returned answer and a promise of a future wake. It does not establish transport failure, a dead terminal, lost assignment, failed capture or failed report delivery as the incident's cause.

## Existing protection and concrete gaps to investigate

- `termcontrol/bridge/helper-link.mjs:8–28` links an exact latest assigned request and live session; an observation follow does not grant assignment/spawn authority (`:5–6`). Preserve that distinction.
- `termcontrol/bridge/assignment-contract.mjs` separates send, queue, acceptance, owner transfer and reply assignment. `scripts/lib/contract-send.mjs` scopes enforcement through rollout configuration. Source presence is not proof of active coverage for the affected bot.
- `termcontrol/bridge/helper-completions.mjs:57–111` enrolls Codex cursor/result identity, persists completion acceptance and retires the exact follow. The typed event acceptance path is Codex-specific (`bots.mjs:1581`). The idle fallback (`bot-events.mjs:306–315`) retires a follow and uses ordinary wake. These unequal paths must be investigated and covered, without asserting which one the screenshot used.
- `bots.mjs:1602–1639` records typed completion event identity and parent/Stop state. `:1337–1354` protects cleanup with exact unchanged follow identity. Preserve these protections; follow retirement is not the end of the outstanding report obligation.
- `bots.mjs:4177–4231` refuses automatic replay of interrupted explicit assignments/returns. `:1979–1999` checks current parent, provider, Stop, blockers and observation. Do not bypass these to make reconnection look successful.
- `server.mjs:688–692` skips the normal event sweep while automation is globally paused. Existing S2.35 retains unknown legacy aggregate scope. Safely reconcile only outcomes supported by exact receiver/effect records; do not erase a hold or replay pending work to manufacture proof.
- Completion projection and notices deliberately distinguish an ended turn from a checked result (`helper-completions.mjs:30–54,125–131`). The plan gate must consume appropriate delivery evidence, never merely a status notice.

Independent source investigation: `/root/recovery_analysis`; no live actions, tests/trials, private transcripts or credentials inspected. These anchors describe the reviewed source, not a runtime attribution of the screenshot.

## Architectural candidate and proof

Extend existing assignment/event/follow/recovery modules to retain one identity-bound assignment and owed-report obligation through request, safe dispatch, acceptance, execution, disconnection/reconciliation, exact result capture, checked report and saved owning-chat receipt. Avoid a parallel task system, terminal registry, extra polling loop or a notification-only patch. Persist state and observation cursors, use idempotent reconciliation, distinguish transport liveness from task progress, and refuse ambiguous identity or authority. Keep task completion/owner acceptance separate from event delivery.

The prediction is falsifiable: injected transport loss, late/duplicate events and restart at each state transition preserve the exact owner/request/result obligation; actual-code scenarios recover safe observations without repeating side effects or losing/reporting another assignment, and save the checked answer once in the correct chat. Unknown identities, Stop/denial, wrong parent/session and unsupported providers must fail safely with named gaps. Zero observed conflicts or an empty scorecard window does not prove this behavior.

The complete architecture requirements and rejection/recovery scenarios are in the **Architectural terminal continuity** section of [completion-evidence-execution-goal.md](completion-evidence-execution-goal.md). Integration is explicitly linked to S2.14, S2.15, S2.25, S2.31, S2.35, S2.38 and existing unfinished-helper recovery. S2.39 tracks this combined continuity obligation without replacing those items or closing them based on source review.

## Confidence and completion limits

The HIGH review at commit `feb3f8de` covered the earlier frozen completion-authority plan, not this newly added continuity scope. Running the expanded goal requires a fresh five-point Sure assessment for a concrete candidate, independently checked inputs, failing regressions, private real-code end-to-end scenarios, exact clean release admission and source-specific activation authority where required. Its completion criterion requires actual installed behavior and real-use outcomes, not this design document.

No provider migration, terminal restart/resume, new grant for an old completion, retained-delivery replay, keeper/daemon stop, Desk activity, cross-project mutation or GitHub push is authorized by this addition.

## Execution investigation: prospective return ownership

R-23952 repeats the missing usable parent answer in Freelance Desk after a finished-agent card. The owner asks that the agent receive the result and update accordingly. Track this independently from pc-helper through exact result consumption, checking and original-chat save; preserve the owed answer when authority is unavailable. Neither an expandable source report nor an unverified notice closes it. No Desk resume or retained-delivery replay is authorized.

R-23951 explicitly reports a finished terminal with no parent update in pc-helper. Its finished card/unverified-turn notice is a receipt of observation, not the requested checked report. The execution plan now requires tracing that separate boundary, retaining the owed answer while the parent is ineligible, and proving one actual saved checked report after eligible recovery. This extends existing S2.39/S2.15/S2.14 coverage; it is not a new notification-only fix or a claim that the screenshot identifies the cause.

The source review on November 4 found two distinct dispatch races. `termfleet-team send` records its exact owner-follow receipt after `delegate` has already had an effect; `start` launches a child before recording helper ownership. A fast completion or sender crash can therefore precede durable return ownership. An observational follow also prints a wake promise without establishing a functioning receiver. This is source evidence, not attribution of the attached incident.

The implementation candidate must reserve and read back the owed report **before** interrupt, input, held enqueue or launch. Extend the existing admitted assignment rather than creating a second task tracker. Bind the reservation to the original request/message digests, parent bot/generation/provider/session/turn/Stop epoch, target pane/provider/session/incarnation (or exclusive launch reservation), exact delivery/prompt digest and lifecycle checkpoint. Keep dispatch preparation/effect uncertainty, source observations and reporting debt separate. A queue receipt is not task acceptance, an ended turn is not checked success, and an expired execution grant must not erase the debt.

Receipt collection must survive the worker's exit and parent execution ineligibility. Only exact persisted session/checkpoint evidence can supply a result; missing adapters or identities remain named gaps. Historical session-only follows cannot be upgraded into assignment authority. Never recover by selecting the latest chat, matching a folder or replaying an uncertain send.

Checking/report delivery needs enforceable report-only capability. Preserve Stop, generation, owner, pending-question, denial, queue and pause/drain guards. If the model path cannot structurally exclude terminal input, spawn, resume, close and task completion, do not call it report-only: a bounded host-generated factual interruption notice may be recorded while checked findings remain owed. Retire reporting debt only after read-back of the exact saved owning-chat row, bound to assignment and output digest. A deterministic delivery key must recover a crash after save without appending a duplicate or dispatching work again.

Required counterexamples include crashes around every dispatch/save boundary, completion immediately before exit, a live shell with dead provider child, unavailable inventory, two assignments in one session, old/out-of-order completion, parent/worker replacement, Stop or owner change between transitions, and receiver-save uncertainty. Positive private scenarios must exercise actual supported provider adapters and prove the checked answer reaches the original chat once. A provider with no exact adapter is an explicit implementation gap.

These are required design constraints for the next bounded candidate review. They are not an implementation verdict, deployment approval or live proof.
