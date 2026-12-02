# Keep an approved agent launch alive until it can start

Status: in progress. This is the remaining launch repair, not a claim that bots are fixed.

## Why the current request is lost

The running terminal service rejects the requested effort setting. The installed newer binary accepts the exact model and effort in isolated native tests, but eight live terminals still belong to the older service. Replacing it now would end those live processes.

There is a second gap: ordinary launch details can now be retained, but an approved owner request loses its live caller permission when its originating bot turn ends. Retrying that request later with a fresh permission would silently expand the original authorization. Existing native launch reservations also do not survive a terminal-service restart.

## The proposed repair

- While the original request is still authorized, record permission for exactly one launch, tied to its full task, original request, model, effort, project, fixed terminal identity and original deadline.
- Ask the terminal service what it supports before submitting work. An unsupported service leaves this same request waiting without creating a terminal or losing the task.
- When support becomes available, recheck cancellation, source words, ownership, settings, approvals and expiry before starting the same launch.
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
