# Browser approval investigation — 2 November 2026

## Latest verified owner limit and paused implementation

This section supersedes the historical diagnosis-only status below.
Owner record `99cc456f2057` was independently verified **Genuine** in this
terminal. Its exact words are preserved in `HANDOFF.md`. The owner now permits
only changing the rule that rejects the site-access consent request, keeping
the popup and real owner click, no other browser tools or page reads, saving the
old rule before editing and providing exact rollback. One consent request for
reddit.com is authorized. Its sixth limit ends at `Do not touch Desk code or`;
the missing remainder is unknown. Do not infer broader authority from it.

The prior broader implementation is paused, unactivated and uncommitted:
`termcontrol/bridge/manual-consent.mjs` and its focused test file. It implements
an authenticated owner answer for an exact trusted host request, no remembered
grants, and deny/stale/replay/wrong-owner/transport-uncertainty refusal. Synthetic
checks passed **15/15**. The old filter allows status/rules reads, which are now
outside the newer limits: it MUST NOT be mounted against the real host. There
is no production runner, HTTP route, policy or service change.

Exact installed Codex0.164 source establishes a supported host path using
`item/tool/requestUserInput` with the original MCP `itemId`, when
`tool_call_mcp_elicitation=false`. A trusted canonical MCP item is emitted before
the approval request. This is the identity source used by the dormant bridge;
no message parsing or server-provided approval metadata is used. Source artifacts
and exact references are in `HANDOFF.md`. These are bounded source/protocol and
fake-tool checks, not an installed-host or owner-visible acceptance result.

NEW BOUNDED PRODUCT MISMATCH: the actual In-Control tool description says
`browser_request_site_access` only records a request, grants nothing, and the
owner approves it outside the session. Source:
`controller_adapter/browser_dynamic_policy.py:149-180` writes `site-requests.json`
and returns `pending_owner_approval` with an `in-control-guard allow-site` hint.
The kernel-host method at335-338 delegates directly to that policy. It contains
no popup call. Source SHA256 of dynamic policy:
`591518c25d90db9a6af977cea8b7ede0df2567c59d3f7501ad8a42e477951600`;
gateway source SHA256:
`bf57bfe001ec621c44a709ce36f8c0239215a92261a11a8746a5e4043a58cd51`.
The current tool catalog repeats this exact record-only contract. A permission
rule change alone cannot make this downstream method create a native popup.
Do not consume the single authorized attempt to discover this known mismatch.

Read-only CLI configuration lookup confirms actual server names are
`in-control-browser-brave` and `in-control` (tool names normalize punctuation).
Selected non-secret CLI fields show both enabled, with no explicit enabled/disabled
tool list or approval overrides in that API output; this does not establish all
effective inherited policy. No credentials or raw transport configuration printed.
No old-rule edit has occurred, so no rollback action has been necessary yet.

Current disposition: **in_progress**; exact newer approval received and old
broader work stopped. Owning bot must resolve the record-only/native-popup
mismatch before a permissions-only edit can honestly promise the requested
popup. No tool request, popup, owner click or page read was performed here.
Historical timing supplied by platform: usually8minutes over35runs, most within19;
this is historical, not a remaining-time promise.

Mandatory handover was attempted once using spawn-on-termfleet and failed exit2
because this caller's card could not be identified. No successor started; no
`--separate` retry. This terminal retains responsibility. Full preserved context
and exact next checks are in `HANDOFF.md`.

## Historical diagnosis (before the narrower owner permission)

State: manual_action_required. Diagnosis is established; the requested visible
button, genuine owner click and read-only result are not delivered.

## What was checked

- Registry reference `termcontrol` passes the checkout checker, with registry
  SHA-256 `598de98f80149432a27b19ca13df4ff58e0db78f9ae538532840c18984fc2a30`.
- Native user-bus read-back at approximately 19:52 IST identifies the running
  `termcontrol.service` as PID 1559354, started 19:48:27 IST, loading
  `/home/endlessblink/.cache/termfleet/releases/unify-e6b503145a/termcontrol/bridge/server.mjs`.
  An earlier observation was PID 1475725. This investigator did not restart it.
- Source and frozen-release `termcontrol/bridge/bots.mjs` have identical SHA-256
  `8080118246cdfa374ad984ffba0c264387e7eb269887e703a571a7b86329e755`.
  This verifies the invoked release's file identity, not an owner-visible popup.
- The supplied prior failure is `MCP tool call requires approval, but approval
  policy is never`. No new browser request was made to reproduce it.
- Installed Codex is 0.164.0. A read-only investigator generated its app-server
  JSON schemas offline into `/tmp/termfleet-host-consent-schema-20261102`.
  No model, browser or paid call was needed.

## Where the request stops

There are three different gates, with different owners:

1. **Codex host consent.** `bots.mjs:359` specifies `approval_policy="never"`;
   line 363 requires approval for the separately configured `browser` MCP.
   Lines 369–370 run noninteractive `codex exec --json`. Lines 581–585 supply
   either no stdin or the initial prompt followed by EOF. `parseBrainLine`
   handles activities, replies and failures, with no approval-response channel.
   Under the reported failure, host denial precedes the downstream tool call.
   A native In-Control popup is therefore not created by that failed call.
   The exact current bot-specific inherited MCP configuration was not read;
   the generic `browser` override alone does not establish the separate
   `in_control_browser_brave` server's settings.
2. **TermFleet screen consent.** `scripts/termfleet-screen-gate.mjs` returns
   exit 2 for Codex and instructs the agent to ask through a button question.
   It does not create a Codex question card itself. The previous helper used
   an asynchronous question tool that the documented TermFleet adapter did
   not recognize; its accepted response did not prove a saved or visible card.
   Bot `[question]` cards are parsed after a reply in `bots.mjs:3406`.
   `interactive-questions.mjs` explicitly does not grant host approval.
3. **In-Control kernel consent.** Its `docs/SESSION-STATUS.md` says status
   reads approval state; native consent is requested through propose/commit.
   Site-access request recording is also distinct from granting approval.
   Grants are bound to the agent session. A TermFleet button cannot mint a
   kernel grant, and status alone cannot be used to trigger that native dialog.

There is no evidence that a notifier, phone channel or expired native request
caused this incident. Those possibilities must not replace the observed
upstream refusal. Native display and notifier behavior were not exercised.

## Concrete candidate and falsifiable proof

The candidate is a bidirectional, product-owned host consent bridge. It must
bind an authenticated owner answer to the exact request, bot, provider thread,
tool and arguments; deny on stale answers, disconnect, timeout and replay;
preserve the sandbox and separate screen/native consent; and never automatically
approve tools. The generated schema exposes `mcpServer/elicitation/request` and
a granular policy with `mcp_elicitations`, `rules`, and `sandbox_approval` fields.
Their presence is a design lead, not proof that they cover this exact host tool
approval. Changing transport alone cannot make policy `never` prompt.

The current task explicitly forbids weakening `approval_policy`. Consequently
there is no authorized configuration-only repair. A bridge implementation
needs explicit authority to replace `never` with manual, request-bound host
consent for the selected In-Control tool before activation. Keep every other
approval category and the existing sandbox restricted. No such policy or
transport change has been made. The proposed first release permits only the
single session-status request; no navigation, snapshot, native propose/commit,
or reusable approval grant. The host must expose the actual pending request
identifier before the card can be offered; a model-authored card cannot stand
in for that identifier. If the installed host protocol cannot represent this
request, refuse activation and retain the existing denial.

Falsification for the candidate, after that authority exists: an isolated fake
tool must receive zero calls before the authenticated exact-request answer;
one call after Allow; zero after Deny, expiry, replay or another bot's answer.
Then the actual owner must see the button, click it, and receive one permitted
status result. A status result is allowed to report native approval unavailable;
it must never be relabeled approved because a chat button was pressed.
Native propose/commit is outside this status-only assignment and needs its own
explicit scope before testing a native approval popup.

## Changes, checks and next gate

Only issue TF-165 and documentation were changed. No production code, approval
policy, trust setting, service, browser, tab, native host or registry was changed.
No browser calls, screen touches, provider trials, navigation, typing or posts.
No real-chat improvement is claimed and no before/after ship scorecard applies,
because there was no ship. Builds and behavioral tests would not prove this
diagnosis or substitute for the missing owner-visible acceptance.

Checks: registry checker PASS; issue registry validation PASS before the
documentation changes; installed/source hashes match; service identity read-back
succeeded via the native user bus. The initial unconfigured systemctl invocation
failed `Failed to connect to bus: No medium found`; explicit standard user-bus
address resolved the read without changing service state.

Timing: no existing `Timing` lines were found in the supplied task, saved
handoff, or investigation report. A supported estimate in minutes is unavailable;
do not invent one or make another browser call to produce it.

Next manual action: the owning bot presents an English question card describing
and linking this report, asking whether to authorize replacing the blanket
`never` policy for this single manually approved In-Control status route.
This changes the explicit restriction in the current task and therefore needs
owner authority. Keep the current policy unchanged
until that scope is explicitly granted. If the intended goal is specifically a
native In-Control dialog, separately reconcile the request with the status-only
restriction before any propose/commit. After approval, continue the owned repair;
do not claim this investigation fixed the browser.

Proposed registry update for its owner (not applied): append this diagnosis and
TF-165 evidence to `termcontrol-web`; preserve purpose, Noam ownership, channel,
service, secret references and boundary, with native popup/owner click/status
acceptance explicitly unverified.
