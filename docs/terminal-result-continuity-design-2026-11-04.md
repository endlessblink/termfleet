# Terminal assignment and result continuity

Status: **in_progress — source investigation and execution scope; not an implemented or live-proven fix**.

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
