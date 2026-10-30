# Scoped bridge activation and containment

Status: in_progress. Artifact03 is installed; the complete request-to-result workflow is not accepted. Shared task status remains in agent-ops TASK-98. This page records a scoped bridge deployment, evidence and future containment checks.

## Reviewed artifact and prior attempts

Installed artifact: `/home/endlessblink/.cache/termfleet/releases/request-workflow-20261030-03`. Manifest SHA256: `56115c703a7d44a205e21a15028aecb6d82bfc3ec0c19680b26a5e84d54ac6f6`. Source digest: `bd272a2742d7f8ca257ca0b0a2e943694e31cd56a8ac0478257baee2b761266f`.

This is a frozen snapshot of the isolated candidate, including its tracked changes and validated static relative-import closure. It excludes unrelated unsafe canonical dirty runtime changes. Its database directory links to the exact canonical live database inode, rather than being copied or recreated. Shared canonical node_modules remain external and mutable: source, package-manifest and native-binding hashes were independently verified, and must be checked again before future activation. Current served UI is retained explicitly through canonical `TC_APP_DIR`; artifact03's baseline index.html differs. Root UI visual review remains pending.

Artifact01 failed offline boot because shared helpers were omitted and was never deployed. Artifact02 fixed the import closure, passed the actual private-server test at its unaccelerated 30-second cadence, then ran as PID 276181 with source digest `c614d4ae76eeae7599398f55bfd582ea5fc2715a38cc6123e6c6b09cf197a79e`. A later audit found that its waiting notifier was outside the automatic admission barrier. We cannot assert that no notifications occurred during artifact02.

Artifact03 adds waiting notifier/server scheduling protections and explicitly sets `TC_NO_WAITING_NOTIFY=1`. It passes independent source/dependency/native/database verification and the actual frozen private-process test: 1/1 pass, no provider/subprocess/unexpected-socket effect attempted, retained fixture authority files unchanged. This is supporting evidence, not production receipt arrival or full request execution proof.

## Actual second corrective activation

1. The existing authenticated before03 read-back at 2026-10-30T06:31:02.359Z identified artifact02/PID 276181 and the retained automatic pause. Separate protected-state capture preceded maintenance. Durable queue entries were retained obligations, never evidence of non-delivery or candidates for replay.
2. The exact loaded protocol and PID supported SIGUSR2. Its cooperative maintenance handler persisted the existing pause, closed registered admission and cancelled registered timers. Drained read-back at 06:31:34.358Z reports active/retained empty, zero timers and bot replies/sides, registered callbacks finished and delivery receipts settled. `registered_work_settled`, `quiescence_verified` and `restart_boundary_proven` remain false because effect coverage is partial.
3. Only the exact task-owned override was replaced: old SHA256 `d9245b038b11898fca7e1bf6dd81d2fbdea6bd56d89e29a395e12bb1f7b86be2`, new SHA256 `0e6f8cdb959a3ba3201c16eb0dc7075d1476c53ad262f2af26a1b004bb678e11`. It selects artifact03 while retaining `TC_PAUSE_AUTOMATIC_ACTIONS=1`, adds `TC_NO_WAITING_NOTIFY=1`, preserves canonical app routing, and keeps `TC_NO_DOCK_ICON=1`. Effective `TimeoutStopSec=infinity` and `SendSIGKILL=no` were verified after daemon-reload; these settings avoid a timed forced kill, not establish drain completeness.
4. Graceful restart affected the bridge only. Authenticated after03 read-back at 06:32:11.012Z observes PID 463428, loaded at 06:32:08.861Z, exact artifact03 digest, pause retained, zero retained operations and 11 bots. Protected before/drained/after comparisons match all 30 original files, including waiting-seen state, two queue entries and 11 bots, and all nine session PID/run triples. Terminal daemon PID 2068834/build `1:1792765418313` stayed unchanged.
5. Automatic execution remains paused. Neither retained deliveries nor requests were declared complete; no uncertain effect was replayed, helper closed or desktop/terminal daemon restarted. Broad continuation authority and complete workflow acceptance remain open.

Installed evidence is `/tmp/termfleet-e2e-installed-{before03,drained03,after03}.json` with matching PNG captures. Protected-state evidence is `/tmp/termfleet-e2e-preservation-{before03,drained03,after03}.json`. Read-back uses the existing authenticated loopback iframe flow and no credential files.

## Containment and rollback procedure

There is no automatic rollback to an older operational source. Artifact02 has a known notifier gap; removing the override could reactivate unrelated dirty canonical code. Restoring old queue/database files could erase new arrivals or duplicate effects. Preserve all current durable data and the pause.

Before another activation, verify artifact03's existing snapshot and the current protected state using the installed project's approved host context:

```bash
node docs/audits/2026-10-30-e2e/verify-release.mjs /home/endlessblink/.cache/termfleet/releases/request-workflow-20261030-03 56115c703a7d44a205e21a15028aecb6d82bfc3ec0c19680b26a5e84d54ac6f6
systemctl --user show termcontrol.service --property=MainPID --property=ExecStart --property=TimeoutStopUSec --property=SendSIGKILL
```

First capture fresh authenticated runtime metadata and protected-state fingerprints with the existing read/preservation tools. If the bridge fails required read-back, use reviewed graceful bridge-only containment:

```bash
systemctl --user stop termcontrol.service
```

This deliberately makes the control bridge unavailable; it leaves the separate terminal daemon running. With the verified infinite timeout/no forced kill settings, an unsettled stop can remain pending and must be investigated rather than escalated automatically. Do not send signals to an unverified PID, remove the pause/override, call `stop:all`, force-kill a reply or restore an old queue backup.

Prepare a corrected immutable artifact at a new destination, verify its source/dependencies/database mapping and private process test, review a replacement against the exact currently installed override SHA256, and repeat authenticated protocol/drain/preservation/loaded-digest checks. Restarting any replacement is a separately scoped activation, never an implicit fallback. Failed automatic approval review remains binding and must be reported rather than bypassed. These documentation changes perform no containment, service or configuration action.
