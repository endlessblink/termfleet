# Controlled maintenance interruption — decision preview

**Awaiting exact permission. Not executed. The original workflow is not complete.**

This operation would switch only TermControl's background service into inspection
mode. Bot chats on the phone and Agents panel would be unavailable until a
separately approved return to normal operation. Existing terminal conversations,
the desktop window and terminal keeper would not be restarted or closed.

The old server cannot certify that every operation it previously accepted has
finished. Stopping it may interrupt an unobservable operation whose result would
remain unknown. This proposal does not claim a clean drain or mark such work
complete. It requires explicit acceptance of that interruption risk.

## What is prepared and tested

- Maintenance source is saved at `830c81496118de405f763ae436af7788b3f0c775`.
  Eight startup checks independently pass; its owner reports one additional
  session-idle check and 15 adjacent checks passing.
- The [exact artifact manifest](maintenance-artifact.json) identifies a separate
  three-file package with graph SHA256
  `a56c0d23e122440e1c260a85480fdd004dfc64c15beb6087ca335af024dad22c`.
  It contains no operational server, auth state, chats, queue or daemon code.
- An [isolated trial of this actual frozen package](frozen-maintenance-proof.json)
  authenticated with synthetic state, refused sends/login/unlock, retained all
  fixture bytes and matched the exact graph digest. Without the flag it fails
  closed. No live service or configuration changed.

## Exact authorized scope if approved

1. Recheck live PID/source identity, service command/options and pause marker.
   Also recheck effective ExecStartPre/Post, ExecStop/Post and OnFailure hooks;
   an unexpected hook refuses activation until separately reviewed.
   Record content-free fingerprints of durable bot/queue/uncertainty state and
   current terminal/conversation identities. Two queued messages were observed
   in the last scoped preflight; changed or unavailable state requires fresh
   review. No transcript text or credential file is exposed or copied.
2. Keep a legitimate session in memory through the existing local sign-in route,
   before interruption. No cookie export, login bypass or new auth route.
3. Create only this new persistent service drop-in, refusing to replace an existing
   file:
   `/home/endlessblink/.config/systemd/user/termcontrol.service.d/zz-audit-maintenance-20261029.conf`.
   Its exact contents are the [prepared override](maintenance-override.conf).
   It replaces only ExecStart, preserves the observed `/usr/bin/env node` command
   and 1024 MB heap option, and pins maintenance mode in that command. Other unit
   settings/environment remain untouched. The original unit is not edited.
4. Run `systemctl --user daemon-reload`; inspect the effective command before
   stopping anything. A mismatch refuses the restart.
5. Run `systemctl --user restart termcontrol.service` **once**. This requests the
   old service's normal SIGTERM shutdown; its existing stop timeout is 5 min 30 s
   and may terminate remaining service work. No SIGUSR2 probe, provider trial,
   queue replay, pause release or daemon/window restart is included.
   "Once" means one manual restart command. The existing `Restart=always` policy
   may retry a failed maintenance process automatically; its frozen package still
   cannot load the operational server. This proposal does not change that policy.
6. With the same memory session, read authenticated
   `GET /api/maintenance/identity`. Require a new PID, exact graph digest,
   maintenance mode, operational-server-not-loaded and dispatch/recovery disabled.
   Recheck saved-state fingerprints, queue order, pause and terminal identities.
   Any difference is failed acceptance, not permission to repair by replay.

## Refusal and return to normal

Before the restart, refuse on a missing session, changed artifact, changed queues
or identity, unexpected active recorded work, missing pause or effective-command
mismatch. Unknown old outcomes remain explicitly unknown; only the stated risk
of interrupting unobservable old work is the subject of this permission.

After a failed readback, retain maintenance/pause and records; do not repeat the
restart or fall back automatically. No in-process unlock exists. The persistent
drop-in keeps maintenance across restarts; missing flag cannot load operational
code because the frozen package does not contain it.

Removing this exact drop-in and restarting normal operation is a **separate
explicit action requiring approval**, not included here. Nothing in this proposal
resolves continuation authority, enables automatic continuation/closure, proves
token savings or completes the original stalled requests.

An earlier automatic-review rejection of the live signal/restart operation was
reported and documented by the integration owner. It cited disruption of paused
work without exact authorization. This new proposal does not retry that operation
or treat permission as evidence that old work settled.
