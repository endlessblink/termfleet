# Human waiting state: communication lane, 8 November 2026

Status: in_progress. These source changes are not yet in the live version.

## Runtime and scope

Registry reference `termcontrol` validated against snapshot
`5ba023689fe5ed29f63de90a9c05a9a16281fbb746d5f4b948876292b7dda059`.
Identity is the existing Noam-owned TermControl web platform, source in this
checkout, existing authenticated channel `https://control.in-theflow.com`.
Service metadata reports PID 2794429 running immutable `unify-f9913f03b9`,
started 19:40:29 IST. The keeper answers with PID 704236 and two live sessions.
No provider input, cloud model calls, terminal restart or service deployment
was performed by this change.

The Reliability lane remains outside this work. S2.62 (question presentation),
S2.64 (map/sidebar progress), S2.72 (complete common authority and audit), and
S2.73 (full incident replay acceptance) remain open. A sanitized incident-shape
replay is supporting evidence, not a copy or replay of the private chat.

## Proven causes and changed rules

- A known Node Codex launcher has no rollout descriptor. The process observer
  treated it as the owner and skipped the native child holding the exact session.
  Only a unique direct native child may now provide that binding. Shells,
  branches, nested helper substitution and multiple session identities still
  refuse admission.
- Current `session_meta` headers exceed the old 8 KiB cap. The reader remains
  bounded to the first record, with a 256 KiB cap and shared work/time budget.
  It never reads a later record; inode, ownership, ancestry and exact header
  hashing checks remain required.
- The shared session selector treated unanswered questions like leased machine
  activity. A question now remains visible through expired activity leases and
  transport gaps until its exact answer or a confirmed ending clears it.
- The bridge inspected a Codex question only after a stall. It now checks the
  provider's pending-question record independently of silence. A verified open
  question outranks an unknown connection in the displayed state, without
  changing process health or relaxing input admission.
- The progress route checked `needs-you`, which `stateOf` never returns.
  Progress now consumes the actual `waiting` state.

## Evidence

- `waiting-authority.test.mjs`: three assertion failures before the initial
  changes; six tests now pass, including sanitized question-at-140,
  queued-output, turn-end-at-203, restart and subsequent answer shape.
- New provider-wrapper regressions failed before the observer changes.
  A new 32 KiB metadata regression failed before the header change.
- Final focused bridge, input-boundary, owner-launch, bot-events, status-audit,
  progress and question-card tests: 85 passed, including the final header/resume
  additions. Shared-state and projector checks: 22 passed.
- `npm run build`: passed, including TypeScript compilation.
- Shared-state/consumer/projector checks: 27 passed, one failed in an unchanged
  mobile test harness extracting HTML into a VM (`Unexpected token '<'`).
- `npm run verify:map-terminals`: two source-contract failures in unchanged
  daemon/startup and PTY-hook paths. This is not packaged-app evidence.
- The broader Node suite was stopped after unrelated browser/system-bus
  environment failures; it is not a passing suite receipt.
- Baseline scorecard for 20:30–20:40 local time: four activity records,
  two turns, one error, no silent/slow/missing-result/failed-handoff counts.
  This historical window cannot prove a post-release improvement.

## Open release and acceptance gates

Commit only the communication changes on main; do not push. Obtain immutable
old/new assertion proof with `node scripts/verify-fix.mjs
termcontrol/test/waiting-authority.test.mjs`, using `TF_PRIVATE_TMP=/tmp`.
Use the instructed release pipeline with model review disabled
(`TERMFLEET_FIX_REVIEW=off`), then build the desktop release if needed and
verify installed/running provenance. Never replace the keeper or type into
the real conversation to manufacture evidence.

Native map/sidebar, authenticated phone/chat, equal-window post-release
scorecard and natural unanswered-question observation remain unverified.
The existing 1 MiB provider prompt-tail cutoff can still lose an older question
after enough later activity. Always checking Codex questions also performs two
tail parses per fleet lookup; full shared authority work must address this
without allowing cached answers to resurrect resolved questions.
The tool refused reading the external release helper outside its configured
project root and refused agent-side `lean-ctx allow-path`; its instructions
require the owner to grant that path. Do not silently replace the prescribed
pipeline or weaken that boundary.
The configured project-note update script was absent; the canonical project
plan and this audit carry the current evidence instead.
