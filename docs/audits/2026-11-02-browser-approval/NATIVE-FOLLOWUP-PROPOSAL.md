# Separate native site-consent gap — review only

No code in this folder proposal has been activated or changed outside TermFleet.
The host button connection cannot grant native access and must never report it
as granted. Noam's next host click would only allow the record-only MCP request.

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
