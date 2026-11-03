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

## Undo and boundaries

Normal immutable ship workflow is required. Rollback uses
node scripts/tf-release.mjs rollback --yes, restoring the preceding recorded
release. Source rollback reverts only the narrow elapsed guard/test commit.
Do not end or delete the original requirement/helper obligation to silence it;
do not change global wake settings or reset consent receipts.
