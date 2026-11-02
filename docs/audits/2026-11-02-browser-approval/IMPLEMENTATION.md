# Narrow site-consent connection — 3 November 2026

Status: manual_action_required. Canonical owner approval b8db5750e8c9 was verified Genuine;
its scope is the additional connection proposed in RULE-ONLY-REVIEW.md and
recorded as the pending question against the original repair requests.

## Current acceptance result — popup NOT delivered

The corrected startup release595a3186b4 was installed through the unchanged
release workflow; its real PID3952105 and source digest
bb3eab05ec4739ab1ebb4ecd5ef20f68904589be43695bc265658bc83dcaff3c
matched authenticated product read-back. D101 proved the full-inventory startup
regression fails on bc40e63838 and passes on595a3186b4.

One actual turn was submitted, permanently consuming the actual-turn marker.
The host produced an MCP item but no owner card; the adapter classified item
completion as `host-request-cancelled`. That label was misleading: it proves no
host Allow was sent, not that the tool was cancelled. The record-only native
site request may have run without a host click. No page tool was available,
no page read was requested, and the native request cannot grant access. Exact
sanitized read-back and marker hash are in LIVE-REQUEST-RESULT.json. Do not
reset either receipt or send another actual request under this approval.

Independent exact-release source review found the policy error: AppToolApproval
`Approve` returns false from requires_mcp_tool_approval_for_mode, while `Prompt`
returns true. Both runner-local default/per-tool settings must be `prompt`.
Earlier fake-host tests forced an approval event regardless of that enum and
therefore missed this integration error. Those earlier test passes do NOT
prove a real host gate. The correction includes an actual installed-host fake
provider/MCP regression and truthful bounded completion diagnostics. Neither
the ordinary bot rule nor any global/user/native configuration is changed.

After the corrected source is verified and loaded, a new explicitly authorized
single consent test is required. There is currently no button for Noam to click.
Host approval still cannot stand in for native/kernel consent. No external
In-Control source, Desk source, real browser or screen was changed.

The corrected six-file focused suite passed33/33, zero skips,5.104s, with
TERMFLEET_CODEX_SCHEMA_SMOKE=1. This includes7 installed-host checks against a
local fake Responses provider and fake MCP server under isolated CODEX_HOME.
Production SiteConsentHost configuration now produces the real item-bound RPC
and holds at zero fake tool calls until exact authenticated Allow; Allow gives
one call, Deny zero, wrong owner401, stale/replay409. A separate negative fixture
proves the old approve mode executes without asking. No real account, browser,
native tool or additional live consent request is involved in these checks.

Final running read-back: normal immutable ship installed ed37ad5943,
PID4015351 since01:21:44IST. Consent digest
9b0906fc6f36c6fd1769da133b6092d1509da76b7ceea471cfd6b50176078bbb
matches the frozen source and authenticated API. Both default/per-tool modes
are prompt. Unauthenticated API401; existing local embedded-app session200.
No card, no new request and no owner answer. The consumed marker still hashes
44139d2a440c7f81891dff1aec765266fa01e5f2edb9acab8c841b3ac975e0f5.
LIVE-CORRECTED-RELEASE.json records this separately from the earlier failed test.

D101 installed-host regression fails on actual earlier live595a3186b4 and
passes on ed37ad5943. Independent review found no source bypass but requested
stronger forbidden-tool discovery proof: the fake MCP now advertises read,
status, propose and commit too; actual provider catalog excludes all four.
Those7 installed-host checks pass again, zero skips,1.966s. This is a test-only
strengthening after shipping; no production source differs from the loaded
release. No simulated check is evidence of a popup on Noam's screen.

Equal two-minute real-use scorecards around the final01:21:44IST activation
both report zero silent/slow/not-delivered/stuck/error harms. Before had zero
owner messages/answers; after had zero owner messages and one answer. This tiny
sample cannot establish improvement, owner-visible popup delivery or native
approval. The issue remains verifying, not resolved.

Owned implementation is saved in bc40e63838,595a3186b4,ed37ad5943; final evidence
and the additional forbidden-catalog regression are saved separately without
changing the deployed production modules. Unrelated dirty files were preserved.
No successor, screen takeover or native/Desk modification occurred. The
mid-task termfleet-say save attempt returned no unique live terminal and saved
nothing; status is recorded here and in the actual request ledger instead.
The configured project-note helper path is absent; that update was not made.
The matching shared registry runtime observation was updated and checker passed
at registry SHA6fcf76c23a91ffdb704348b23b3359172151b1e560bc72d6a7491fc95d74dd32.
That separate checkout already has1,186 changed lines; do not commit others'
work. REGISTRY-OWNED-UPDATE.yaml saves only this observation as recoverable
evidence, while the actual shared registry retains its authoritative entry.

## Behavior and exact limits

The usual bot launcher is unchanged. Its explicit old rules remain:

```text
approval_policy="never"
mcp_servers.browser.default_tools_approval_mode="approve"
mcp_servers.browser.disabled_tools=["browser_run_code_unsafe"]
```

New code uses a separate, opt-in, fresh ephemeral Codex app-server thread;
no existing conversation is resumed. Its empty temporary working directory has
read-only sandboxing with network access disabled. Every inventoried MCP server
except in-control-browser-brave is disabled. That server admits only
browser_request_site_access, with host reddit.com and the fixed reason in
SITE_CONSENT. No page/status/read/propose/commit tool is admitted. Shell, image,
web search, apps, plugins, code execution, multi-agent and patch features are
disabled. Granular policy permits only manual MCP prompts, with every other
approval category false and reviewer user. Effective sandbox/policy is read
back before any model turn; mismatch fails closed.

Host item/started identity binds the exact requestUserInput callback. An opaque
card carries that exact RPC binding to the existing authenticated owner UI.
Only an authenticated canonical owner, exact HTTPS Origin, JSON POST and the
current binding can send Allow once or Cancel. No persisted grants; no retry
after uncertain delivery. Denial, stale/duplicate/changed request, wrong owner,
disconnect, expiry, completion and shutdown refuse/revoke. Owner click permits
the tool to record a site request only; it is not native/kernel browser consent.

The existing app imports an additive popup module. Signed-in visible pages poll
for this metadata; GET never launches or approves anything. The direct tester
link is https://control.in-theflow.com/browser-consent . Preparing the single
request is separately gated by the genuine signed approval, exact bot,
loopback-only non-browser admission and a persistent fsynced consumed marker.
The corrected turn marker is written immediately before turn/start; any possibly
submitted model turn permanently consumes it. Proven pre-turn setup failure is
separate from a submitted request. No site request has yet been triggered.

The old manual-consent status/read bridge stays dormant and unimported. No Desk
or native In-Control source was changed. Native popup implementation, if needed,
requires a separately reviewed change in the kernel folder; no host answer can
stand in for its approval.

## Fresh checks before release

- Four site-consent test files: 20/20 passed, no skips, 4.926s. Includes actual
  installed Codex0.164 initialization/thread policy smoke with an isolated fake
  CODEX_HOME/provider/MCP server and no turn, model or browser request.
- Fake-host tests: zero fake tool calls before exact authenticated Allow; one
  after; zero for deny, stale, replay, wrong owner/target/tool, changed binding,
  and uncertain duplicate sends.
- Actual disposable bridge routes: signed-in synthetic owner gets page/client/
  pending route; GETs leave runner idle, invalid answer cannot create a request.
- Headless disposable UI: dialog visible, focus survives polls, no request before
  test-only click, one answer after click and disabled controls/no retry.
- Existing mobile suite:31/31 passed. Frontend typecheck/build passed.
- Independent code review found marker durability and shutdown-admission gaps;
  both fixed before activation (fsync marker+directory+parent, busy on drain).
- Baseline live scorecard since 2 November23:00+02:00: 2 owner messages, 3 answers,
  zero reported silent/slow/not-delivered/stuck/error harms. This is not proof of
  popup delivery or post-release improvement.

## Preservation, activation and rollback

Before release, actual service read-back was PID1559354 since 2 November19:48:27
IST, immutable unify-e6b503145a. No old launcher/config rule is edited. The
approved release workflow archives committed source, records its exact former
service drop-in/CLI links, runs private fake-provider smoke and read-backs the
new running service. Runtime metadata on the consent API includes loaded PID
and a startup source digest of all consent modules/server/client.

Exact deployment rollback is `node scripts/tf-release.mjs rollback --yes` using
the workflow's saved preceding release record. It restores the previous frozen
release and links; no user policy file needs restoration. Do NOT delete/reset
the one-attempt marker, replay the consent request or restore old mutable chat
state. Rollback/shutdown cancels the pending host; native access remains denied.

Production shipment, actual authenticated delivery, the single preparation
request and Noam's own click remain outstanding at this checkpoint. Do not mark
the repair complete from these tests. The paused older source has a separate
local backup receipt in FINAL-CHECKS.md; unrelated work is preserved.

## First activation and proven pre-turn startup failure

Implementation commit bc40e63838 was frozen and privately smoke-checked. Initial
release switching saved rollback and updated the target, then stopped because
the shell lacked the user service bus. Completing those same daemon-reload and
TermControl-only restart steps with the existing bus environment succeeded.
Actual service PID3816498 at 01:03:14 IST runs unify-bc40e63838; authenticated
local app API source digest7e2cb7733ea3fd379cb0845a001dc1588ec523e50c8187fc7b7ed3e4992030f0
matches the frozen files. Unauthenticated API access401, local embedded app200.
This is product read-back, not proof Noam saw a screen or authenticated himself.
No native browser surface was opened or driven.

The explicit preparation returned503 before any thread/model turn. Its exact
live closed/null-thread/null-turn state and original receipt hash are preserved
in LIVE-SETUP-FAILURE.json. Canonical [ThreadId is a nonempty UUID](https://github.com/openai/codex/blob/rust-v0.164.0/codex-rs/protocol/src/thread_id.rs#L14)
and [thread/start serializes that ID](https://github.com/openai/codex/blob/rust-v0.164.0/codex-rs/app-server/src/request_processors/thread_processor.rs#L6712).
The exact loaded host sets its thread immediately before turn/start and never
clears it. Thus this failure sent no turn or site-consent tool request; the
owner's one authorized site request remains unused. No approval/card existed.

Offline full-inventory reproduction exposed invalid partial transport entries
that the initial one-server smoke missed. Startup correction passes 25/25 checks
(zero skips), including installed Codex with the complete 13-server inventory
and fake transports. Disabled transports retain their HTTP/stdio type with inert
destinations; selected private transport reaches thread/start over stdin only,
never process arguments or evidence. No actual retry occurred. The earlier
generic setup receipt remains untouched. Recovery is pinned to its exact saved
hash, rather than assuming a fresh process proves no previous work. The corrected
host must claim a separate fsynced immutable turn-attempt marker immediately
before turn/start; any potentially sent turn permanently consumes it. Explicitly
correcting a proven pre-turn setup error does not add a new site request or grant.
No automatic retry is added, and neither receipt is reset or deleted.

Automatic approval review rejected one proposed ship command because it disabled
the advisory review step. The standard unchanged workflow was used instead;
the review command was subsequently invoked enabled. No successful second-model
verdict is claimed. Independent source review and all isolated check results
above remain separate evidence. Doctor reports one existing keeper-code-age
warning; the terminal daemon was not restarted.
