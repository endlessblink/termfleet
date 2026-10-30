# Request workflow repair — 2026-10-30

Status: in_progress. Shared delivery authority is agent-ops TASK-98, owned by codex-termfleet-e2e. This document records engineering evidence, not another task queue.

## Baseline and incident

The historical helper `0ec1c920-5c5` ended its turn around 2026-10-29T13:58:50Z with a failing test and unfinished safe work; its parent resumed it around 14:04:19Z. The available sanitized evidence does not correlate every follow tick and request/session revision, so it does not establish a single scheduler cause. Current source has several separate broken boundaries: a partial status is an accepted Stop disposition; the one-reminder escape precedes current assignment checks; delivered helper events cannot spend a newly available review budget later; and receipt reconciliation shares outbound admission fences.

Earlier fixes preserve important protections but do not close those transitions. Default-null continuation observations prevent invented authority. A delivered transport receipt does not prove execution or product acceptance. Diagnostics and reminders have no execution ownership. Removing pause or retry limits would lose protections rather than repair these boundaries.

Canonical source baseline: f9395058ddb9d143e38014adda2615166406e24e, with substantial unrelated dirty work preserved. Work is isolated on repair/request-workflow-20261030. The three historical terminal owners were contacted read-only; their replies and saved commits remain inputs, not completion proof. Token-context worker supplied 82d996feb343cbfedfa81bc8103283a120377586, which has not been activated by this repair.

Authenticated headless baseline at 2026-10-30T05:42:10.315Z observes bridge PID1446976, loaded digest 72fdaeedd02e1c2b5682fa4a68299ba7bcf85308814e03574f933afd5b5b39c7, registered-automatic-drain-v1, maintenance pause retained, no active or retained registered operations, and 11 bots. Artifact: /tmp/termfleet-e2e-installed-baseline.json. This is a changing baseline, not global quiescence or repair acceptance. Installed desktop doctor separately passes its release/dock checks with one warning. No terminal daemon restart or real-screen interaction occurred.

## Concrete candidates

1. TF-161: observe already consumed exact delivery markers independently of new outbound action admission. The passive callback has no send/retry/wake/close capability, clears inherited automatic admission, participates in drain, and is cancelled when draining. Falsifiable result: a queued delivery gains its exact later receipt while paused; original pending-operation bytes and outward action guards remain unchanged.
2. Delivered-event continuation: expose an explicit late reconciliation transition which freshly evaluates the existing exact assignment/identity permission contract and atomically spends the existing one-review budget with its durable outbox entry. Stop cancels an unspent delivered obligation. Falsifiable result: a later supported authority queues once across restart; cancellation, questions, newer ownership, uncertain turns and spent budgets queue nothing. This interface does not supply the missing host authority and is not enabled by tests.
3. Current Stop accountability is being implemented separately. Its bounded reminder protection must remain; partial status alone cannot establish a real manual blocker or live executor.

## Evidence and limits

Passive candidate: initial RED on missing interface, then 36/36 focused pause/reconciliation/receipt checks pass. Tests include retained pending-file bytes, unknown outcomes, nested admission, discovery races, drain, overlap, SQLite reopen and exact receipt deduplication. Process-level acceptance is separate and pending.

Late continuation candidate: 73/73 helper continuation and diagnostics checks pass independently in the parent, including actual Stop-after-delivery and durable queue recovery. No supported host permission adapter was fabricated or activated. Broad automatic continuation remains fail-closed.

Wider tests revealed four unchanged-baseline failures, reproduced separately on clean f939505: caller-context setup for unfollow; global instruction wording for self-close; a stale skills-picker assertion plus an actual preexisting asynchronous reopen race; and a read-only Claude-tool assertion inconsistent with the baseline's allowed editing tools. Baseline artifacts: /tmp/termfleet-e2e-unchanged-baseline.txt and /tmp/termfleet-adjacent-baseline.txt. These are neither new regressions nor a passing broad suite.

## Delivery and rollback boundary

The owner subsequently authorized necessary scoped deployment and controlled E2E while away. This does not authorize replay of uncertain deliveries, blanket closure, paid model trials or interruption of unrelated agents. Keep the existing pause marker. Before bridge-only reload, verify the current authenticated PID, exact loaded protocol, cooperative drain result and preserved queue/session metadata; preserve all unknowns. The desktop daemon and its PTYs remain independent. Rollback retains new durable receipts/arrivals and the pause; never overwrite queue files from an older backup or restart an unpaused old process automatically.

Full installed request-to-result execution, supported general continuation authority, reviewed finished-helper closure and aligned token savings have not yet been demonstrated by this repair. Do not promote source/test evidence to those claims.
