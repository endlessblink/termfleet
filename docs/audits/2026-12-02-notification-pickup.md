# Exact notification pickup

State: in_progress; full candidate05e7cf196c is deployed and read back04:42:15Z.
Compatibility prerequisite de1e1a92eb is the compatible rollback target.
Reference: termcontrol / termcontrol-web; TF-246; S2.39.

## Failure and candidate

The actual private activated service worker and authenticated routes reproduced
two failures before production changes: two wakes displayed B,B instead of A,B,
and a subscription received a notice outside its immutable recipient snapshot.
The former global-latest route had no exact subscription or notice identity.

The candidate reuses the existing notification queue. New registrations opt in
to a versioned pickup epoch; only new immutable plans snapshot it. Old plans,
digests and pending transport references remain unchanged. Authenticated account,
endpoint, subscription, store, plan, notice and epoch must all match before one
durable display claim is granted. Concurrent processes cannot obtain two grants.

Browser display resolution and exact positive browser readback have separate,
truthful receipts. Missing receipts remain uncertain across elapsed time and
restart; neither a timer nor absent browser notifications grants another display.
The legacy identity-free route returns generic content only, and the new worker
never falls back to that route. Mute, pause, drain and publication policy protect
new display claims. Existing share and notification-click behavior is retained.

## Causal and focused evidence

- Original actual-worker causal RED:0/2, B,B and wrong recipient observed.
- Review found generic alerts after typed pause/mute holds; actual-worker RED0/2,
  then GREEN2/2, with completed push waitUntil and zero display calls/claims.
- Builder private cohort:80 cases,79 pass,0 fail,1 intentional share-to-terminal
  skip;14.87seconds, archive7775d2a31f406814. Includes18 pickup state checks,
  one self-contained legacy-route privacy check,11 actual worker cases, durable
  transport/acceptance/recovery, existing share/click/tap and question notices.
- Root independently passes22/22 state/privacy/push checks,
  archivea7ceb0090eccd1b3. The formerly failing push fixture now supplies explicit
  private preflight inputs and asserts preflight succeeds before exercising its
  original reply/mute assertions. No production authentication gate is bypassed.
  Only that exact proven row is removed from the suite baseline,58 to57.
- Builder syntax13/13 and new-file whitespace7/7; root scoped diff check passes.

The actual worker tests use a private mounted home/network and headless Chromium,
with the notification API intercepted. They exercise real worker events and
authenticated routes, but do not prove OS display, a physical phone, real push
provider transport or human reading. Each push event completion is observed
before checking display counts, avoiding a false pass after only its first show.

## Remaining proof

Independent review found two concrete rollback blockers before freeze:

1. The old dispatcher compares the entire recipient with its three transport
   identity fields. A new plan containing pickupEpoch is falsely marked revoked
   after rollback, before any POST, and cannot recover on a later upgrade.
2. Old same-account subscription registration drops the pickup epoch. Returning
   to the new version then creates a different epoch, stranding the original
   pending/claimed presentation and its exact positive-readback receipt.

The sole builder reproduced both and prepared a prerequisite compatibility
release. It projects only transport identity for dispatch, preserves existing
pickup metadata for the exact same account/endpoint, and never transfers it to a
different account or makes revoked work retryable. The full pickup release has
that compatible version as its rollback target. No release gate was bypassed.

Independent review cleared the exact prerequisite patch and shared-contract/test
hashes. It is committed as de1e1a92eb: five files, no pickup route, worker, UI,
epoch creation or baseline change. Root's exact frozen prerequisite passes28/28
compatibility/transport/acceptance checks (`c2992c50316227f9`), D101 fails the
same five assertions on fdee and passes de1e (`18cb2f487d9b70d5`), and immutable
build passes (`fe43bfa8f1e88715`). Full release gate passes
(`1863c38133643b20`):1039 initial checks,4411 whole-suite cases with exactly58
known failures, both private moves,25 private sends and no rehearsal failures.
Packaged smoke passed (`7047f85a90dd4ff2`). The first operator preflight rejected
the working checkout's newer baseline; no restart occurred. Binding both gate
imports to the frozen tested checkout corrected the reference without weakening
checks. Independent review cleared operator SHA256
`6c66f708b8f55fef3eb6cdece0e2815eb8e5462607b9c4cd57b77b9805af41e7`;
fresh preflight passed (`3beb4c257782be4e`). Supported bridge-only cutover passed
(`2e1d5ad014d11cea`), loading de1e1a92eb in PID844967 at04:25:20.494Z.
Authenticated source fingerprint is
`e7120e2b11866df28e04f97bb8fde29852565507c41a14889fd74e762be112a0`.
Readback confirms normal admission, no pause, keeper36201 with all eight exact
session ID/PID/run identities unchanged, and three unchanged uncertain delivery
references. No replay, keeper lifecycle action or model call occurred. This
establishes the compatible rollback target, not phone delivery or launch success.

Read-only scorecards collected after04:30:32Z compare closed300-second windows
06:11:00-06:16:00 and06:25:25-06:30:25 Jerusalem. Both return no active-chat
rows; zero traffic supplies no real-use success evidence. Fresh durable model
ledger read remains12/10000. The full05e7 immutable build passes
(`bb2d761d158171a3`); dry ship correctly refused until its running D97 gate
finishes (`032a797d8a19cdf0`), without changing production.

Final full-candidate review also exposed generic fallback for already uncertain
or suppressed notices. Actual-worker RED0/2 became GREEN; a supported pickup
response now prevents generic alerts even for empty/held/uncertain/suppressed
states. Every display call is asserted, and known unknown outcomes remain
positive-readback-only. Final private cohort87 total,86 pass,0 fail,1 intentional
skip in15.08seconds (`a84253c48cc81db9`); syntax15/15 and scoped whitespace pass.
The independent reviewer found no remaining source blocker, conditional on
deploying the compatibility prerequisite as the full release's rollback target.
Root frontend typecheck/build also passes (`dbfbffa6436698ee`); existing bundle
size and mixed-import warnings remain advisory, with no build failure.

Full pickup is committed as05e7cf196c. The bounded actual source-module
05e7→de1→05e7 round trip passes2/2 (initial claimed and acknowledged).
Nine source modules match their exact Git blobs before/after; the de1 side
re-registers the same account and exercises key/problem/enqueue/reconciliation
and dispatch writes before05e7 settles the original observed-present receipt.
Original plan/reference/claim/epoch survives, with3 unique fake POSTs for3 plans,
one presentation grant and no repeat across repeated dispatch. A foreign owner
inherits neither identity nor epoch and cannot settle the original claim.
Command: `node node_modules/.cache/bot-schema-audit/push-cross-version-proof.mjs`.
Receipt JSON SHA256:
`8b2f6b456b44bc980fb1fc346a1f9d1999de6671070a8507989077e7cee292aa`.
This is committed-source proof only; protected packaged bytes were not accessed
by that reviewer, and no OS display or actual provider traffic was exercised.

Exact full-candidate old/new privacy regression passes on05e7 against de1e
(`8d9c0a97964655e2`): the same assertion fails on the old release and passes on
the candidate. Full release gate passed (`b744b34b314d36cb`):1039 initial checks,
4443 whole-suite cases with exactly57 known failures, both private moves,
25 private send steps and no rehearsal failures. Packaged smoke passed
(`1c2988b6d84762ab`). Independently reviewed operator SHA256
`7bc4241400e00e2d4a3c8fe4608cda660b94998e2aefc95b3eb95d420266658f`
passed fresh preflight (`ed02d19592ef6720`) and supported bridge-only cutover
(`b452d61e02a9994c`). Bridge1233591 loaded05e7 at04:41:36.991Z, fingerprint
`2355728b46c040d8f8fd22dd1925375a64ce8cc6e80ed7b198b8a8b7fda0a3c7`.
Readback04:42:15Z confirms normal admission/no pause, unchanged keeper36201 and
eight exact session ID/PID/run identities, and unchanged three uncertain
delivery references/states. No replay or model calls. Authenticated served
index, worker and registration bytes match exact05e7 Git blobs, each served
with no-store (`2da3c0c4dffdf108`). This does not establish physical-phone worker
activation, OS display or human reading. Representative real-chat/phone
observation remains open. Closed equal300-second scorecard windows
06:34:00-06:39:00 and06:41:40-06:46:40 Jerusalem both return no active-chat rows;
the post window was read after04:47:07Z. Zero traffic is not success evidence.
Fresh durable cumulative model usage remains12/10000.
Unknown presentation debt is preserved, not declared delivered or automatically
re-shown. This repair does not solve the old keeper's agent-launch incompatibility.
No actual model calls, live messages, real OS notifications or keeper lifecycle
actions were performed for these private checks.
