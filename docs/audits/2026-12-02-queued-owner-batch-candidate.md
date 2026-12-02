# Completing independent waiting owner requests

State: in_progress; TF-248 / S2.39; reference termcontrol / termcontrol-web.
Local implementation and verification are in progress; no deployment or
actual-provider three-request result is established.

## Observed limitation

The strict two-request lifecycle covers A running and B waiting. Current
ownerReturnScope requires a claim's source to be the latest operator row unless
an existing assignment is acknowledged. When independent C arrives before B
starts, B becomes inadmissible without explicit cancellation or supersession.
The local admission case can run C and keep B owed; that is not B fulfillment.

## Existing authority and proposed repair

Independent review found an existing strict ownerBatch reader in bot-caller and
ownerReturnScope. It accepts ordered, exact, signed source origins and request
IDs over a contiguous operator span, with the newest origin as the fence. The
historical producer before5d055101 used B+C this way. That commit removed a
separate session-bound ownerTaskIntake receipt/admission/settlement mechanism
because it duplicated the waiting list and stranded work after fresh starts.
Do not restore that store or introduce another queue.

After TF-247 is frozen and verified, the concrete candidate is to construct one
existing ownerBatch claim from prospectively retained exact B+C waiting intents.
Validate each source, payload, signature, generation, provider, Stop identity,
original expiry and ledger independently; then validate the assembled claim
through the unchanged latest-owner/batch fence. Bind the exact ordered waiting
IDs, duplicate IDs and intent digests; use the minimum original expiry. Persist
and read back the claim before marking its exact waiting leaders. A retry may
reuse only that identical accepted claim, never enlarge or reissue an attempt.
Revalidate all consumed rows after awaited preflight. Helper, foreign, routine
and correction debt stays separate and cannot contribute authority.

The falsifiable prediction is that A-active/B-queued/C-queued completes both B
and C exactly once using an authorized batch, rather than permanently holding B,
while explicit cancellation and conflicting later instructions still prevent
new effects. This does not authorize native exclusive launch for ownerBatch;
the existing native launch boundary rejects that scope.

## Required proof before a completion claim

- Private native A/B/C lifecycle: A remains unchanged at enqueue; exact B+C
  origins and work nonces are included once; delivered result accounts for both;
  captured waiting rows settle; fresh process performs no repeat execution.
- Exact same-origin duplicates settle together; identical foreign text, helper
  notes and correction rows never join the owner grant.
- Missing/corrupt intent, changed source/signature/generation/provider/Stop,
  expired original intent or dropped/context ledger entries grant no effect and
  retain unresolved work.
- Stop, source deletion and explicit request-clear keep their current semantics.
  An intervening answer, reply, correction or approval prevents an invalid batch.
- Crash after claim persistence or individual waiting-leader writes reconciles
  the same immutable claim and original IDs, without duplicate consumption.
- Temporary canonical read, queue-write or unissued-marker-clear failures
  preserve typed waiting identities and recover through the normal same-process
  queue check after storage returns; a manual restart is not sufficient proof.
- Late D before dispatch invalidates the existing fence; after dispatch it
  cannot expand or replay the accepted batch. Preserve factual work/outcomes.

Waiting-row answered and owner-row closed describe delivery settlement, not
business-task completion. Tests must verify the requested work itself. The
current protected lifecycle proof covers completed publication plus restart,
not a crash before protected publication. Free-text supersession semantics,
more than32 origins, historical rows lacking intent, physical phone delivery,
and original terminal-start recovery remain separate gaps. No model calls,
live chat sends or terminal lifecycle actions were made for this design review.

## Causal baseline and release consequence

The private business-work baseline now fails on the original implementation:
B.sha256 is absent while C completes (`c8eb79b1e41f7426`). The first local
candidate passes38 focused checks (`a4f6e10c2d370e01`); negative/recovery and
native coverage are still being extended. This is not completion evidence.

The same limitation also blocks TF247's release. The unchanged ordinary
restart test passes1/1 on deployed05e7 (`26e3705e8ca347f5`) and fails0/1 on
candidate d6dd (`6fa99e4d2f4febf6`), matching its D97 failure. Private metadata
diagnostic `015d5d88a5b7d885` proves B remains held after C finishes; the next
long job then enters queued protected admission, starts its third provider
invocation, and correctly stays held after restart under the issued fence.
The repair must complete B+C before that later job. Do not weaken uncertain
replay protection or modify the test to accept missing work.

Follow-up fault review reproduced canonical-sort read failure moving typed
requests into generic blocked strings (`7356883a7a6ec4f7`), then cleared that
boundary with four preservation/recovery checks (`69f5eb1231e5a5de`). A second
retention-read RED (`49961cf48ba93c94`) exposed the same identity loss during
refusal handling. Its partial-write faults also require same-process recovery
when all waiting rows reopen but an unissued inflight marker remains. These
storage-recovery cases are part of this repair and must pass before release.
