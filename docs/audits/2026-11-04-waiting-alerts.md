# Waiting elapsed-work alert correction — in_progress

Canonical shared task BUG-99, owner codex-consent-alerts; local issue TF-167.
Registry reference termcontrol verified; existing Noam owner, private web
identity, service and credential references unchanged. No browser consent,
screen, page-read, request replay, global policy or approval changes.

## Actual recorded failure and inputs

The original helper entry for pane ending c91f8af7 is still unended, at
1793641615509. Later followed entries have ended. Per-pane live helper selection
therefore falls back to that original entry. The timer measures assignment age,
not continuous active execution. Actual bot event records:

| Event | UTC | Elapsed minutes |
| --- | --- | --- |
| 376a92a54e4a | 2026-11-03T22:36:39Z | 1730 |
| 60edd18b73e8 | 2026-11-03T22:39:07Z | 1732 |
| 6f105057b9ee | 2026-11-03T22:41:07Z | 1734 |
| 37a2c02f150a | 2026-11-03T23:17:22Z | 1770 |
| 71eba8c5cffe | 2026-11-03T23:19:15Z | 1772 |
| 88221e81c2c0 | 2026-11-03T23:32:15Z | 1785 |
| 2232ad0bb770 | 2026-11-03T23:47:43Z | 1801 |

Read only system event rows and helper metadata, not owner conversations or
credentials. Latest notification before investigation:2232ad0bb770. Assignment
time and1734-minute event replay exactly produce the reported integer duration.

Runtime before change: PID365570, immutable unify-163f13077c since
2026-11-03T22:35:05.633Z, confirmed by actual systemd ExecStart. Its lifetime
contains the repeated events above. Source helperSeen is one process-local Map.
Saved trace1793745486925 and1793745818668 records turn idle, producing true,
state working. stateOf treats producing as working even on idle turns. The
elapsed-work branch does not consult requirements waiting state. The overlong
flag resets on non-working state; exact intermediate non-followed pane state
was not retained, so the specific re-arm transition for every repeat is unknown.
These bounded gaps do not negate the reproduced false elapsed alert.

Waiting inputs: all six current original consent requirements are waiting with
their specific manual gates. The one request allowance was consumed and its
lifecycle ended. Installed popup recovery is separate from unproved native
popup/owner-click acceptance. No new approval has been supplied or requested.

## Candidate and falsification, before any trial

Suppress only progress tick elapsed text and overlong wake when the pane turn
is explicitly idle/waiting, pendingTools is not true, and a non-empty inventory
of open work assigned to this exact pane consists entirely of waiting items.
Unknown/failed/empty inventory never suppresses. Active turns, pending tools,
mixed actionable work and unknown turns retain existing alerts. Normal finish,
permission-card, crash and error reporting are untouched.

Failure-first proof:8 cases; original code6PASS/2FAIL. Exact1734-minute snapshot
emits an erroneous progress row and wake; repeated fresh sweep memory repeats
it. After guard,8/8 pass; plus17 existing progress/bot-event cases =25/25.
Tests exercise resumed real work as well as the idle gate, without any live
provider, browser, consent request or owner answer. Source diff check passes.
Production installation and natural-sweep evidence remain separate gates.

## Installed result and bounded continuation

Source saved as0d3cf76627 on the isolated release branch and3075ac13 on canonical
main. Required private check passed230/230 plus both copied-data move checks.
The first private release smoke failed without retained child diagnostics;
an isolated diagnostic start then returned HTTP200, and the next normal smoke
passed. No claim is made about the exact transient cause. Initial promotion
hit the sandbox read-only service drop-in; the authorized normal workflow with
required filesystem access completed, without any alternate activation path.

Installed immutable release unify-0d3cf76627: PID1043335, active23:57:34Z.
Authenticated loopback API returned200; source/frozen bot-events SHA256 both
9c495a6dd2ba5cc17cf0f626c17a7014d0d2b918c4c4410d2c398e8b95bd72bb.
Read-back recorded this agent working/producing with pendingTools true, so it
does not establish natural idle suppression. No browser was launched, and the
public HTTPS link was not opened. Exact receipts are adjacent installed.json,
ship.txt and promotion.txt files prefixed2026-11-04-waiting-alerts-.

Equal one-minute real-use scorecards bracket23:57:34Z. They were extracted
after installation, and are too short to establish the reported failure gone;
passing tests and live HTTP are not owner-chat acceptance.

State remains in_progress, TF-167 verifying and shared BUG-99 IN PROGRESS.
A bounded read-only observer is running as exec session92083, using the saved
idle-watch.mjs diagnostic. It waits at most15minutes for an actual idle/no-tool,
all-waiting interval, observes3minutes, records only pane/request metadata and
system alert IDs in idle.json, then sends this same terminal one coordination
wake to review/save that result. It launches no browser/provider/consent and
does not answer any request. If no qualifying interval exists it records that
missing proof rather than success. This is executor continuation, not another
owner question or consumption of the used consent allowance.

All six original consent requests were read back as waiting. Their current
per-item manual gates remain unchanged; actual native popup/owner click and any
subsequent permitted read-only result remain unverified. The alert correction
does not grant, retry, delete or complete those obligations. Registry reference
termcontrol current snapshot c7ccf34a documents this scoped installation while
retaining existing purpose, owner, channel, service, secret and access boundaries.

## Undo and boundaries

Normal immutable ship workflow is required. Rollback uses
node scripts/tf-release.mjs rollback --yes, restoring the preceding recorded
release. Source rollback reverts only the narrow elapsed guard/test commit.
Do not end or delete the original requirement/helper obligation to silence it;
do not change global wake settings or reset consent receipts.
