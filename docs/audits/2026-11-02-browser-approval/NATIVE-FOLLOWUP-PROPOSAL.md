# Separate native site-consent gap — review only

## Superseding native implementation checkpoint (3 November)

Owner record 791faae330a6 was verified Genuine and authorizes the native folder
implementation below. It is now implemented with request-only local confirmation,
no browser/page grant, 92 passing selected regressions and two private-display
checks. Exact changes, original bytes, guarded rollback and isolated loaded-code
provenance are saved in
`/media/endlessblink/data/my-projects/ai-development/devops/in-control-kernel/docs/native-site-consent-20261103/RESULT.md`.
Production native processes were not restarted; actual owner-visible delivery
and click are unproven. The consumed one-request allowance remains intact and
requires fresh explicit live-test authority. The historical proposal below does
not describe current folder permission or implementation status.

No code in this folder proposal has been activated or changed outside TermFleet.
The host button connection cannot grant native access and must never report it
as granted. Noam's next host click would only allow the record-only MCP request.

## Reconciliation with the existing approval

The Genuine record b8db5750e8c9 authorizes the additional connection described
in RULE-ONLY-REVIEW.md: TermFleet's exact host RPC to its authenticated owner
buttons. That approval has been used for the TermFleet implementation and is
not being requested again. The delivered scope explicitly requires a concrete
proposal before writing outside that folder. Native code below is in the
separate in-control-kernel checkout, so it needs that additional folder/change
authority. The consumed one-request allowance is a separate gate: no new live
request, page read or approval replay is authorized by this proposal.

Source evidence in the existing kernel checkout:

- `controller_adapter/browser_kernel_host.py:335-338` delegates site access to
  `DynamicPolicy.request_site_access` without any popup path.
- `controller_adapter/browser_dynamic_policy.py:149-179` validates host/reason,
  writes `site-requests.json`, and returns a manual owner CLI hint. It grants
  nothing and does not call the existing native approval UI.
- `controller_adapter/browser_session_approval.py:183-241` uses the existing
  native popup for document/action-bound proposals. Invoking that path would
  require a document observation and an action proposal, outside this no-page
  site-consent task; the host bridge must not fabricate either.
- `controller_adapter/desktop_approval.py:24-76` is the native UI boundary.

Smallest additional implementation candidate, requiring separate scope:
in `/media/endlessblink/data/my-projects/ai-development/devops/in-control-kernel`,
add a dedicated owner-facing **site-consent** dialog adapter alongside the
existing desktop approval UI, and connect it to the validated site-request path.
Bind it to the exact client/request, normalized origin, read-only class, short
expiry and single-use nonce; denial, replay, disconnect, expiry and scope change
must refuse. A host Allow must never count as this native decision. No page
observation, browser driving or action proposal should be needed just to show
the request. Native access changes, if separately approved, must require that
native owner click and remain in the kernel's own validation boundary.

Expected owned files: the dedicated adapter (new), `desktop_approval.py` only
for shared UI infrastructure if needed, `browser_kernel_host.py` for routing,
and focused fake UI/guard tests. Do not silently repurpose the existing
action/session approval contract or call `owner_change_site` from TermFleet.
Exact patch and native acceptance remain unbuilt and outside the present
TermFleet-only authorization; no deployment or native browser trial is implied.

Rollback now: none for native code, because no native file was changed.
For a separately approved implementation, preserve SHA-256 and exact original
bytes of each touched file before editing; restore only the owned hunks and
remove the new adapter/test files, then reverify source and the running native
version. Preserve pre-existing owner permissions and unrelated work; do not
restore or broaden a whole guard configuration. A native rollback must revoke
any approval created by that implementation rather than replaying it.

Current TermFleet rollback is the recorded release workflow:
`DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus XDG_RUNTIME_DIR=/run/user/1000 node scripts/tf-release.mjs rollback --yes`.
At ed37ad5943 this restores595a3186b4, which contained the incorrect approve
enum, so it is an emergency release rollback, not a recommended consent fix.
Keep the consumed request marker intact; neither release may send another
request with that approval. Ordinary launcher/user/native rules were never
changed and therefore have no configuration rollback.
