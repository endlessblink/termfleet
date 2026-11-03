# Popup recovery — manual_action_required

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

## Installed read-back

Normal ship-safe completed on e4f247ea0b: old-live RED/new GREEN,230 private
checks, both copied-data bot phone/desktop moves, frozen build and private smoke.
Actual service PID298798 loads unify-e4f247ea0b since22:29:22.990Z. Authenticated
GET pending200 at22:30:17.870Z returns idle/no cards/no grant in9ms. GET client200
matches saved bytes exactly, SHA256
98ee8329fa348440f2417f1a9cd5287e8aa474a691d2069c42823b0f4dc5f53e.
Loaded source digest c57326f55cec6e0061b8bb14aad722af206a09eea70f04039b583eda85cbc500.
Details: adjacent popup-recovery-installed.json and popup-recovery-ship.log.
tsc/vite build passes; existing large-chunk warning retained.

Canonical source integrated as62bf5e89 on top of newer peer commits, preserving
unrelated dirty exceptions.md. No previous native bridge reactivated. Rollback
confirmed by ship log: standard rollback restores unify-d115a19e21. No receipt
reset permitted. One fresh consent request remains consumed; recovery issued0.

Equal15-minute aggregate scorecards saved adjacent:00:05–00:20 and00:15–00:30.
They overlap and the latter contains less than one minute after ship, so they
cannot prove a causal real-chat improvement. No physical-screen success claimed.

Manual action: owner refreshes the existing chat and confirms responsiveness;
use Close/Escape on an old modal. This is recovery confirmation, not another
consent trial. Original native-popup/read-only acceptance stays open. Request
ledger recovery items ready for owner check; Obsidian mirror reported EROFS and
was not retried or bypassed. Historical answer HTTP cause remains unobservable
from the supplied screenshot; no answer replay was used to infer it.
