# Review preview: restore chats with automatic work paused

Status: **approved and executed at 2026-10-29 17:09 UTC**. Noam replied `approved`
to the linked return question. Exact override/source/state checks passed before
the single service restart. Authenticated normal readback reports PID **88127**,
expected source digest
`b1d898d7743620aa1dac019c028068b2c2ac783f645a76766bd0264b086ffc9d`,
automatic work paused, exact reviewed frontend HTML, and a successful bot list
with 11 entries. No private chat, provider or visual trial was performed.
Before/after authority fingerprints match the original maintenance baseline:
`083ecc0d1a27b67522c8c7ed8188f790d518e9b77cce645ffbbba915e33769ce`.
Both queued messages, saved conversation identities, the pause and all nine
terminal/daemon identities remain unchanged. See
[effective command](normal-return-effective-command-proof.json),
[authenticated normal readback](normal-return-live-proof.json),
[before](normal-return-preservation-before.json) and
[after](normal-return-preservation-after.json).
Chat access is **ready** for Noam to refresh and open a bot chat; visual/manual
chat use has not been confirmed. Broader original requests remain unfinished.
The scope below records the reviewed operation; it does not grant unpause,
provider-testing, queued replay, desktop/daemon restart or closure authority.

Candidate: replace the exact approved maintenance service override with the
[prepared paused normal override](normal-return-override.conf), then restart only
the bridge once. This restores the normal interface and authenticated chat APIs.
Automatic sends, startup bot resumption, helper recovery, scheduled work and
waiting notifications remain disabled. The dock icon is also disabled to avoid
desktop changes. The terminal daemon and desktop window are outside this action.

Normal chat controls are active. A manual message or other action Noam chooses
can launch a normal provider and use its normal allowance or cost. This approval
would permit restoring those controls; it would not authorize an investigator to
send a message, invoke a provider, release the pause or replay retained requests.

Falsifiable prediction: with the explicit pause present, ordinary startup past
the 3-second bot resume, 90-second health and 120-second canary deadlines serves
the interface and authenticated list/chat reads without launching a process,
making an outbound provider/notification request, mutating a terminal, changing
retained queued duplicates/order, interrupted turns, provider switches, retry or
uncertain records. The synthetic fixture checks this prediction with trapped
process/network access and a fake daemon. That is bounded offline evidence,
not proof of every future action or of completion of the original requests.

## Exact identity and state boundary

The reviewed runtime candidate is committed revision
`a15a4d38f8599d1b7bba643b7bdc514cc4adaa1a` in the existing checkout. Its source,
assets and installed runtime dependency hashes are enumerated in
[the manifest](normal-return-manifest.json). The isolated snapshot is a test
artifact only; it does not freeze external bot state/rules or dynamically selected
skill/policy documents and is not a full replacement release.
Running from the existing checkout preserves its existing
code-relative event database path; relocating normal code would silently change
that path. This candidate is consequently subject to later checkout edits.
A fresh hash check immediately before activation is mandatory, and any mismatch
requires a new review rather than substituting new code into this approval.
The safe path-setting environment checks are recorded separately in
[the routing proof](normal-return-routing-proof.json); no route override was
observed. The expected loaded source and exact frontend HTML digests are in
[the source check](normal-return-source-check.json).

Retained bot configuration, both original queued messages and their ordering,
saved conversations, interrupted/uncertain operation records, pause marker and
terminal session identities must be fingerprinted without printing their text.
They must match the existing approved maintenance baseline before and after.
Normal observation can update diagnostic event history and sidecars; those are
not authority-state preservation claims. Reading a bot list can create a missing
read marker, so avoid list reads unless existing markers have first been
confirmed. A chat GET without `read=1` can still retire terminal question cards
after observing a live prompt; it is not universally read-only. Initial acceptance
therefore excludes chat GET. The fixture's chat read has no helpers/question cards
and proves only that bounded case. Noam's later normal chat opening can update
normal read markers and observed question-card state.

## Proposed approved operation, after successful offline checks

1. Obtain explicit approval for this linked preview and its exact override.
2. Verify the live maintenance PID/command/graph against the recorded approved
   maintenance identity, and verify the currently installed override has exactly
   the previously approved contents. Refuse a changed target or source artifact.
3. Recheck the candidate manifest against the existing checkout and dependencies;
   verify required state fingerprints, the original two queues and the nine
   terminal identities are unchanged. Coordinate with source owners so no runtime
   file changes during the operation. Do not edit production source or state.
4. Replace only that exact approved override with the exact prepared contents;
   keep the previous contents as the reviewed maintenance fallback. Reload the
   user service manager, read back the effective command, and restart only
   `termcontrol.service` once. Do not restart the daemon/window or remove pause.
5. Read back the new PID, effective command and authenticated loaded source hash
   and automatic-action status. Use the existing normal product `/embed` local
   sign-in in an API-only memory context; never persist/export a cookie, open a
   browser profile or read credentials. Prove authenticated metadata, interface
   assets and bot metadata respond. Do not fetch individual chats during this
   preservation check. No test message/provider call.
6. Recheck authority-state and terminal fingerprints. Report chats restored only
   after readback succeeds; original request completion remains unproved.

The service has Restart=always and KillMode=mixed, with a 5m30s stop timeout.
The bridge interruption can drop in-memory state; durable fingerprints cannot
prove that every prior in-memory effect was captured. No universal drain or
replay-safety claim is made. A failed readback leaves the service paused; it does
not authorize repairs, automatic normal retries or request replay. A switch back
to the exact maintenance artifact must be separately and explicitly included in
the eventual approval if wanted; preparation alone does not authorize it.

## Evidence gates

- Existing focused pause/drain regressions: eight passed; see
  [the regression proof](normal-return-regression-proof.json).
- Offline full-server trial: two cases passed after 125 seconds each, including
  delayed startup deadlines; see [the startup proof](normal-return-startup-proof.json).
  There were no process/provider/network attempts and only fake-daemon reads.
  Protected fixture files remained byte-identical, including duplicate queue
  entries/order and retained interruption/uncertainty metadata.
- Fresh live candidate/state/hash checks: passed immediately before activation.
- Explicit return approval: received in this conversation, `approved`.
- Actual loaded normal service and authenticated metadata/frontend/list readback:
  passed. Individual private chats excluded; manual/visual use awaits Noam.

Do not interpret this preview or successful assignment/build/tool execution as
an activated service or a completed user request.
