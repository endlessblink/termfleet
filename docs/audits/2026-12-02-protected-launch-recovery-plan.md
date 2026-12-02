# Keep an approved agent launch alive until it can start

Status: in progress. This is the remaining launch repair, not a claim that bots are fixed.

## Why the current request is lost

The running terminal service rejects the requested effort setting. The installed newer binary accepts the exact model and effort in isolated native tests, but eight live terminals still belong to the older service. Replacing it now would end those live processes.

There is a second gap: ordinary launch details can now be retained, but the current protected launch path requires the original live caller permission, which ends with its bot turn. Arbitrarily renewing that caller would expand its authority. A separately admitted, exact launch-only intent can instead preserve the original authorized work; it must exist prospectively, not be invented from an old failed row. Existing native launch reservations also do not survive a terminal-service restart.

## The proposed repair

- While the original caller, request and applicable approval policy are valid, record permission for exactly one launch, tied to its full task, original request/source/receipt digests, claim/assignment, generation, Stop and authority revision, model, effort, project and fixed terminal identity. Preserve every genuine task/approval deadline; do not substitute an internal credential TTL for the request lifetime.
- Ask the terminal service what it supports before submitting work. An unsupported service leaves this same request waiting without creating a terminal or losing the task.
- When support becomes available, recheck cancellation, source words, ownership, settings, approvals and any genuine policy expiry. Mint a fresh short-lived native envelope from that same current launch intent, bound to the same launch/pane identity and current keeper. Do not revive the old caller or helper-return grant.
- Record native consumption durably before process creation. After a timeout or crash, look up the original outcome; never start a duplicate merely because an acknowledgment is missing.
- Verify that execution finishes and the result reaches the original chat. Maintain the existing restrictions on unanswered approvals and changed requests.

The full goal includes ordinary requests, protected owner requests, batches and approval continuations. The common first-owner path is the first implementation step; its success will not close the other cases.

## Ownership decision needed

The repository's AGENTS.md assigns `src/` and `src-tauri/` terminal reliability work to Antigravity. The 29 November native-requests handoff explicitly repeats that assignment. A fresh ownership audit found no handback and no verified reachable Antigravity teammate.

The requested transfer is limited to this launch-recovery interface and its tests: native capability/outcome lookup, exact launch consumption and its desktop request transport. It does not transfer general map, layout or renderer work. Codex already has approval for bot-core repairs; that approval is not being requested again.

Relevant files: `src-tauri/src/daemon.rs`, `owner_exclusive_launch.rs`, `pty.rs` and a cohesive durable-receipt helper; `src/lib/exclusiveOwnerChild.ts` and `childRequestLoop.ts`; existing native command wiring only if required. Bot-core admission/recovery will reuse the existing conversation record, owner-source readers, cancellation guards and result observations.

## Proof before activation

First reproduce a protected request waiting on an unsupported service, then complete it once after turn retirement and process reconstruction, preserving its exact identity and authorization. Cover concurrent recovery, changed or expired permission, cancellation, crashes before and after consumption, lost acknowledgments, and both conversation stores. Require actual native-process evidence after model-free fixtures.

No ownership decision authorizes closing live terminals. Native activation remains a separate maintenance step after work is saved, each affected session is safe to end, and the canonical keeper reports zero live sessions. No socket unlink, model downgrade, shell fallback or guessed conversation restore is permitted.

## Credential lifetime is not owner-intent lifetime

Read-only followup corrected an overly restrictive earlier recommendation to
take the minimum of all original expiries. The current native envelope lasts
at most30seconds (`owner-exclusive-launch.mjs`), and the existing protected
path requires the original live slot/caller. Neither fact establishes that an
otherwise valid signed owner request expires after30seconds.

There is a source-backed pattern to reuse, not existing launch permission:
`owner-report-recovery.mjs` prospectively reserves a separate fixed receiver;
`Bots.ownerReportReceiverState` checks its immutable intent and current signed
owner/source ledger, generation, Stop, profile and blockers independently of
the retired caller. `owner-report-recovery.test.mjs` proves that receiver can
survive ended execution and expired helperReturn while the old caller stays
refused. Signed owner words and open canonical requirements have no intrinsic
caller-TTL expiry. Conversely `question-task-binding.mjs` has a real canonical
approval-budget expiry, which remains binding and cannot be refreshed.

The new launch-only admission therefore remains pending until consumption,
revocation/cancellation, changed source/ownership/profile, closed request, or a
genuine policy deadline. A fresh effect envelope is short-lived and grants
only consumption of that same admission. Typed proven-not-dispatched outcomes
may recover; consumed or uncertain outcomes remain readback-only. Historical
failed rows without prospective admission do not gain authority from their
text or an open requirement alone. This contract is proposed, not implemented.

Required private falsification: admit launch L while valid, prove capability
refusal with zero dispatch, retire/revoke the old caller, reconstruct and
advance90seconds before restoring capability. The old envelope must fail;
the new envelope from the same L must start exactly once and deliver the
original result with unchanged task/model/effort/pane/source. Also cover a
36-hour outage where the original intent has no genuine deadline, while old
execution/return grants remain refused. Independently expiring a real approval
budget must still produce zero starts. Stop/cancel, source edits, reassignment,
generation/profile changes, historical unadmitted rows and concurrent sweeps
remain mandatory negative controls. None of these cases has run yet.

Closure means completion or cancellation of the canonical work, not an
acknowledgment or settled message-delivery debt. `RESOLVED_FOR_STOP` includes
assigned/answered/waiting/partial and is not a launch-completion predicate.
Existing source digests deliberately include requirement lifecycle events;
do not weaken them globally. Message waiting-row `answered` settles delivery
debt; canonical requirement `answered` instead validates actual answer
fulfillment and is not a generic acknowledgment. The90-second case must include
the original bot turn ending, its acknowledgment arriving and waiting-row debt
becoming answered while the canonical task remains pending/assigned. Canonical
work fulfillment/cancellation must separately hold or revoke that admission;
ready/locked states and approval changes cannot be normalized away.

## Bounded native interface to agree

Read-only source analysis confirms there is no useful bot-only startup repair:
the existing exclusive native path freezes the30-second envelope in report
intent, re-reads the original caller, fixes a model/effort-less profile and
keeps consumption only in memory. Persisting a new pending admission by itself
would still produce zero recovered starts. Do not claim it solves the incident.

1. Capability lookup must identify versioned admission support, explicit
   provider/model/effort and durable outcome lookup. Unknown/old schema means
   unsupported; error text is not proof of safe retry.
2. Consume one fixed start-entry/launch/admission digest with exact pane/tab,
   profile/task and fresh effect envelope bound to the keeper. Validate current
   source/Stop/policy under locks, then fence consumption durably before spawn.
3. Lookup that same identity returns typed never-consumed/known-not-dispatched,
   consumed-unknown or created with exact pane/runtime/profile. Keeper restart
   must not convert consumed work into absence.
4. Desktop transport preserves the same launch and pane identities; uncertain
   creation admits readback/attachment only.

After agreement, extend the existing `role:start-request` and `launchIntent` as
the single prospective admission owner. Assignment/report records reference it;
no new queue or duplicated immutable task is needed. `prepareStart` already
has exact task/why/model/effort/project and durable readback, but protected turns
currently return retained:false. The common first-owner path is the bounded
initial case; ordinary intents and historical failures remain unchanged.

States are admitted-pending, consumption-unknown, created/observed and
revoked/fulfilled; pause is reversible. Native ownership and zero-live-session
activation gates above remain unresolved. No admission-only test is live
startup proof, and no additional live trial is justified before this contract.
