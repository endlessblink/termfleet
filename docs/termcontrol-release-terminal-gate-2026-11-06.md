# TermControl release and terminal attachment continuation

State: manual_action_required for the current installed-card inspection.
Action: approve the pending app-button request for read-only window capture;
then inspect the exact attachment failure and original live cards.
Owner requests: R-24798, R-24830, R-24847, R-24850.
Registry reference: `termcontrol`; validated registry SHA256
`db3697ccf2a79c4bff48d40aaf679a30bc183f90bfe0a41e7bd23b8181213834`.

## Release readback

The handoff's release blocker is already shipped by another concurrent session.
Readback of the service PID1180195 command path identified immutable release
`83175a65ff812b785a8db9338e5590e161b7cd5f`, containing TF-180 fix `3af6d6b6`.
Its private-check receipt validated: 957 tests passed, zero failed, 107 files,
two synthetic moves exited0. Its revision-bound regression receipt validated
against `c6da2480` using `reserved-follow-inert.test.mjs`.

A subsequent concurrent promotion occurred at23:28:06IST. Fresh service readback
identified PID1334695 and release `dca380ac4c869649f225303b9b82ff6c92bb3961`.
That exact release's private-check receipt also validated: 957/957 tests,
two synthetic moves exit0, receipt21:28:04.775Z. Its revision-bound regression
receipt validated against83175a65 using `termcontrol/test/asks.test.mjs`.
The configured bridge login endpoint on loopback7810 returned200.
This continuation performed no deployment, service restart, provider launch,
terminal input, or daemon restart.

Equal scorecard windows23:16:51–23:21:51 and23:21:51–23:26:51IST returned no chat
activity and no observed failures in the default configuration, which contains
10 bot records and10 chat files. The additional shared-data-path probe contains
no bot records and supplies no chat coverage. Empty windows do not establish natural-use success.
TF-180 remains verifying: shipped, not yet proven in real chats.

## Structural issue TF-181: unreachable cards

Owner report: all terminal cards showed “Can't reach this terminal right now.
Reopen it or reconnect to try again.”, Failed2, and Waiting for current activity.
The source screenshot was not included in the handoff.

Fresh backend observations23:24–23:29IST:

- Canonical daemon PID50339 answers; build ID `1:1793996971548`.
- Live inventory contains three sessions, with PTY PIDs50729,1179864,1164521.
  All three remained present through the readbacks.
- Installed desktop PID1049755 uses release90f2aa7b; the daemon uses5380e43e.
  Different releases alone are not proof of incompatibility.
- The cockpit snapshot contains zero terminal entries. The health monitor marks
  two expected panes dead because their snapshot entries are missing/stale.
  This does not prove those live PTYs stopped.
- Disk and installed-origin browser checkpoint contain two descriptors marked
  starting, no saved lastError, and no scoped runtime binding. Neither checkpoint
  is live attachment truth.
- Historical grid stream parse errors concern a different pane. They do not
  establish this report's cause.
- Current source catches ensure, resize, grid attachment, subscription, snapshot,
  and diff failures into the same attachError overlay. The generic visible text
  does not identify which stage failed.
- A concurrent presentation change (`ec0eb047`) changes the error card wording.
  It does not demonstrate connection recovery; a live process must not be
  declared stopped merely because attachment failed.

No repair candidate or root cause has yet been established. No acceptance trial
was run as a search for one. Next diagnosis requires the current rendered card
state and exact attachment error, correlated with its canonical live session ID.
An isolated visual reviewer attempted read-only window enumeration, but
termfleet-screen-gate blocked `wmctrl -lp`. No bypass or image capture occurred.
An app-button question requesting read-only capture approval is pending.

Required structural acceptance: preserve the original pane/provider identity and
PTY PID; distinguish daemon/session existence from output-feed attachment and
provider activity; lock the discovered cause with a failing focused regression;
verify repair in the installed desktop and all affected original cards; keep the
daemon running. A changed label, empty scorecard, healthy service, or green source
tests cannot close this issue.
