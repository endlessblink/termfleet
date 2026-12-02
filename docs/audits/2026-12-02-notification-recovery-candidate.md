# Recovering notifications before queue acceptance

State: in_progress; local candidate frozen2026-12-02T03:02:16Z, not deployed.
Reference: termcontrol / termcontrol-web; issue TF-241; project task S2.39.
No real notification, subscription or live queue was changed during the private
implementation and verification below.

## Confirmed failure

`claimExecutionNotice` in `termcontrol/bridge/engine-execution.mjs` persists
publication.notice as attempted before `completeTurnPublication` in
`bot-result-publication.mjs` invokes notify. A crash between those operations
leaves the canonical chat answer durable but no notification queued; restart
permanently suppresses the notice.

There is already a queue in `Push.notify` (`termcontrol/bridge/push.mjs`). It
appends a random-ID notice to push.json, retains only the last50, and POSTs to
subscriptions. The server discards its promise and does not preserve per-send
receipts. This is the queue to repair, not a reason to create another outbox.

The service worker fetches the globally newest `/api/push/latest` notice and
always calls showNotification with its ID as tag. It has no notification-ID
acknowledgment, durable seen ledger or recipient-specific readback. The push
report route contains signup/error diagnostics, not delivery proof. Tag
replacement and a successful provider POST do not prove recipient deduplication
or human delivery. Unknown network attempts cannot presently be replayed safely.

## Candidate and falsifiable claim

Move the publication handoff boundary to durable, idempotent acceptance by the
existing queue. A deterministic notice ID from the publication key identifies
one immutable plan: title/body/url, source generation/publication and exact
recipient snapshot. Persist that plan before enqueue. Strictly locked atomic
queue write, fsync and exact readback produce the acceptance receipt; only then
mark the execution notice queued. Enqueue itself performs no network effect.

A crash before enqueue must recover the same plan; a crash after enqueue but
before the execution receipt must find exactly the same queue entry, without
creating another random ID or posting again. Those two assertions falsify the
candidate directly.

Recipients require stable opaque subscription identities and exact endpoint
binding. Re-registering the same endpoint should preserve identity; rotation
must not inherit an old delivery. Existing endpoint plus registration time
proves only transport destination, not authenticated human ownership. Bind
currentUser at subscription registration if account identity is required; never
infer it from the notice title or URL.

Within that same queue, distinguish not-submitted, submitting, provider-accepted,
revoked, suppressed and unknown per recipient. Persist submitting before fetch;
on reconstruction an inconclusive attempt remains unknown/readback-only.
Retain all outstanding entries instead of truncating them. A stale failed-send
snapshot must never overwrite concurrently registered subscriptions. Quiet
dispatch of known not-submitted entries must participate in existing automatic
admission/drain and recheck pause/mute policy.

## Verification contract

- Isolated process deaths at both queue acceptance boundaries; unchanged chat
  answer and notice identity after restart; no duplicate network submission.
- Concurrent enqueue and subscription registration; rotation/revocation cannot
  redirect an earlier obligation or delete an unrelated recipient.
- A provider request with lost response remains unknown and is not resent.
- Pending notices survive retention pressure and registered bridge drain.
- Exact immutable release, authenticated runtime readback and real-chat notice
  observation. Provider acceptance remains distinct from client display/read.

This design does not yet solve latest-only service-worker misrouting or prove
exactly-once external delivery. Those remain explicit parts of the full goal,
not claims made by the narrower queue-acceptance repair.

## Frozen candidate evidence

The original private FileChat and RecordChat crash cases exited81 before queue
acceptance, retaining one canonical answer but zero queued notices (assertion
0 versus1). That RED was inline, without an archived identifier. The repaired
cohort passes89/89 (`95d804ddc9329186`), including durable immutable acceptance,
strict adapter refusal, legacy-attempt non-replay, exact authenticated recipient
identity, concurrent writers, empty recipients, retention pressure, unknown
network outcomes and registered drain. Syntax11 files and scoped whitespace
checks pass. No actual provider calls or external notifications were used.

Independent review found two additional liveness gaps and verified their source
repairs: a crash after pre-submit suppression/revocation needs exact no-attempt
readback to settle the drain marker; a transient publication-policy read failure
must remain retryable before submission instead of creating an uncertain marker.
The latter had a focused RED then GREEN; storage or post-submission uncertainty
continues to prohibit blind resend. Review found no remaining concrete blocker
within queue acceptance, and made no phone-delivery claim.

The root independently ran the self-contained publication-crash guard2/2
(`1a323f9cd58adf1a`). Its imports all exist in deployedeca51c44b3; the old/new
gate must fail the old implementation at missing queue acceptance, not an import
error. The test exercises both conversation stores, one unchanged answer, one
original synthetic provider execution and one synthetic notification submission.

```sh
node --test termcontrol/test/notification-acceptance-boundary.test.mjs
node scripts/verify-fix.mjs termcontrol/test/notification-acceptance-boundary.test.mjs
node --test termcontrol/test/notification-recovery.test.mjs termcontrol/test/push-delivery.test.mjs termcontrol/test/push.test.mjs termcontrol/test/engine-restart-correlation.test.mjs termcontrol/test/engine-recovery-order.test.mjs termcontrol/test/engine-lifecycle.test.mjs termcontrol/test/stuck-reaches-chat.test.mjs termcontrol/test/startup-maintenance.test.mjs termcontrol/test/automation-drain-server.test.mjs
```

Committed candidateb810aaa3ff passes exact D101 (`167893cd8e0da098`): the
self-contained acceptance guard asserts the missing queue on deployedeca51c44b3
and passes on the candidate. Immutable build passes (`3c81d285b195e4e1`). D97
is running on the frozen revision; packaged smoke, deployment, client-specific
display/readback and representative real-chat proof remain pending. Current
actual model-call campaign remains12/10000.
