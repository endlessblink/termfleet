# Popup recovery — in_progress

Registry reference termcontrol checked against registered canonical checkout.
Scope: view dismissal only, no answer replay, browser access, page read, receipt
reset, policy change, or additional live consent test.

Both screenshots have SHA256 d62f13341dce9c6768f442dc89150f1248578148a3432c4c05d725f446b5b161.
Independent text-only visual review confirms generic refusal/uncertainty,
disabled answer buttons and no Close. No address/status/request/time is visible;
historical answer failure cannot be narrowed beyond refusal or uncertainty.

Concrete cause of apparent application lock: index.html loads site-consent.js
into the main chat; showModal makes the underlying document inert. After the
one-shot answer buttons disable, non-OK/catch changes only status, leaving the
modal open with no visible dismissal. This is distinct from server starvation:
GET login200 took .001022s, health401 .000570s during recovery.

Cancellation/recovery: unrelated concurrent normal release replaced old
PID4189160 with PID173094 / unify-d115a19e21. Existing graceful shutdown calls
siteConsentHost.close(), revoking pending RPC and terminating its child. Exact
old PID absent; no matching native site-consent processes; authenticated readback
reports cards empty, idle, started false, nativeAccessGranted false. No kill,
answer, additional request, real browser or screen action performed by recovery.
The one-test request was consumed at 22:11:30Z and remains consumed.

Fix: always-enabled Close outside disabled answer group; local dismissal memory
prevents the same card reopening on polls. Escape uses the same path. Closing
sends no answer; answer remains consumed and cannot retry. Ten-second network
timeout remains explicitly uncertain. A409 says request no longer current.
No new diagnostic data or sensitive server response is exposed.

Regression: four headless cases RED before fix (Close missing), GREEN after
for refusal, network uncertainty, success and untouched pending dismissal;
underlying Chat button usable after dismissal; zero answers for dismissal,
one answer only for attempted choices, no reopen on poll. Existing six HTTP/UI
checks pass unchanged. No actual owner click or future popup success claimed.

Repair branch starts from actual newly installed d115a19e21 and preserves peer
changes; earlier broader/native bridge is not reactivated. Safe undo: standard
node scripts/tf-release.mjs rollback --yes, restoring preceding release; never
reset consumed receipts. Installed source proof and workflow output to follow.

Owner workaround: Escape on the old popup dismisses presentation only. Refresh
https://control.in-theflow.com/ after installation; a remaining popup has Close.
Do not retry the uncertain answer. Acceptance stays open pending owner recovery
confirmation; original consent/native acceptance remains unverified.
