# Narrow site-consent connection — 3 November 2026

Status: in_progress. Canonical owner approval b8db5750e8c9 was verified Genuine;
its scope is the additional connection proposed in RULE-ONLY-REVIEW.md and
recorded as the pending question against the original repair requests.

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
The marker is written before any subprocess/network I/O; errors cannot retry it.
No real request has yet been triggered at this checkpoint.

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
