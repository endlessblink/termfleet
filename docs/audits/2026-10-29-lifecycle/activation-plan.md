# Prepared background-server maintenance check

Status: **in_progress**. Both preservation evidence and exact permission for the
previously rejected live maintenance operation remain missing. Permission alone
would not satisfy the technical gate below.

## What is ready

The coordination-assignment repair is verified through the installed command.
The reminder-count repair is saved in `4cce13b`; 48 checks and an installed-hook
trial pass. The quiet diagnostic integration is saved in `6b03695`; its owner
reports 105 checks and headless phone/desktop fixture checks passing. These
changes do not establish that all original requests are completed.

The background server still runs an older version. Loading the prepared server
changes requires a controlled server interruption. Two messages are retained in
its queue. The desktop window and terminal keeper are separate processes and
remain outside this operation.

## Scope of any later permission request

Permit the integration owner to attempt the existing pause-and-drain operation
and load the prepared background server **only if the preservation checks pass**.
This is permission for a bounded maintenance attempt, not permission to dismiss
unknown work, replay a request or grant an agent a missing approval.

Do not request this permission merely to discover whether the checks are
observable. First establish a feasible preservation proof using read-only
inspection. The loaded handler always reports full restart safety as unproven;
its acknowledgement alone cannot meet step 3.

The pause-and-drain handler stops new bot replies and saves their queues; it can
leave new replies waiting if later checks refuse a reload. The phone interface
can briefly disconnect during an approved reload. No provider trial or queued
request execution is included. Automatic continuation and automatic terminal
closure remain disabled, even after the code loads.

## Evidence before any action

Read-only preflight: PID 85549 is active; the server reports maintenance paused;
two durable queue entries are present. No bot inflight/retry/provider-switch flag
is recorded, but HTTP/side work and old untracked outcomes are not yet certified.
These unknowns are not treated as zero or completed work.

The reported loaded fingerprint matches the source of `d541d905` and `c54089b8`
across 28 fingerprinted files. This investigator directly read the process's
registered SIGUSR2 bit, and the integration owner independently recomputed the
source match. That source includes the pause-and-drain handler. This supports
handler identity; it does not establish that a drain has run or that all work is
settled. The old code deliberately reports full restart safety as unproven.
See [handler baseline](loaded-handler-baseline.json) and the integration owner's
[qualified preflight](../../termfleet-end-to-end-audit-2026-10-28.md).

## Execution and refusal conditions

1. Recheck exact process/source identity, prepared source digest, pause marker,
   both queue entries/order/hashes and terminal/conversation identities. A changed
   candidate requires fresh review; unavailable state refuses the attempt.
2. Only after exact permission, request the existing pause-and-drain handler.
   Read its actual acknowledgement. A protocol label or quiet-looking list is
   not an acknowledgement.
3. Refuse reload if registered work has not drained, any relevant activity is
   active or unknown, admission races cannot be contained, preservation checks
   differ, or old uncertain effects would be replayed. Keep unknown outcomes
   explicitly retained. Approval does not override these conditions.
4. Only after those checks, gracefully reload `termcontrol.service` alone.
   Read back the loaded source fingerprint through the authenticated headless
   surface. Verify queue contents/order, retained uncertainty, pause marker,
   daemon and all terminal/conversation identities again.
5. Any mismatch is failed acceptance with the pause retained. Do not automatically
   replay, retry another restart, restart the terminal keeper, relaunch a visible
   window or claim the original requests complete.

The integration owner documented an earlier automatic-review rejection of this
live signal/restart operation. A later lookup found zero pending approval cards;
the earlier claim that an approval card existed was not verified. This document
therefore makes the intended operation reviewable; it is not itself approval.
