# Rule-only repair review — 2 November 2026

Disposition: **manual_action_required** for the additional connection described
below. The narrower permission is genuine; this is not a request to repeat it.
No browser call or popup attempt was consumed. No production rule was changed.

## Decision

The current owner-approval UI cannot deliver an exact Codex bot host approval
through a rule-only change. The button components exist, but they answer either
a live terminal prompt or a completed bot reply. This bot runs noninteractive
`codex exec --json`; it has no route for sending a button answer back to a
pending host request. Allowing a prompt category does not create that route.

The installed-version implementation makes this incompatibility explicit:
Codex 0.164 `exec` automatically cancels every MCP elicitation and rejects
`ToolRequestUserInput` as unsupported in exec mode. The cancellation helper
marks host approvals as noninteractive. See the exact release's
[exec implementation](https://github.com/openai/codex/blob/rust-v0.164.0/codex-rs/exec/src/lib.rs#L2093)
(cancellation helper2010–2025, elicitation2093 onward, user-input refusal2134–2147).
The offline source copy is `/tmp/termfleet-codex-exec-0.164.rs`, SHA-256
`cb9a1eb6239ece15d0f761fbf64369013469ccf7850408c40b54b9cf0b576eba`.
Thus merely letting the consent tool past `never` cannot make the current
executor hold a request open for the existing owner buttons.

This conclusion concerns the actual bot runtime. It is not a claim that Codex
app-server, an interactive terminal, or the native In-Control product can never
support consent.

There is a second distinction: In-Control `browser_request_site_access` only
records a site request. It does not itself open a native access popup or grant
access. An owner-visible **host approval for invoking that tool** can be built,
but must be labeled accordingly. After that genuine owner click the tool can
record its request; no native browser/kernel grant follows from the host click.
Creating a native site-access popup would additionally require changing the
In-Control implementation, which the rule-only authorization does not cover.

## Current rule text saved before any possible edit

Exact explicit launcher overrides in source and the invoked frozen release:

```text
approval_policy="never"
mcp_servers.browser.default_tools_approval_mode="approve"
mcp_servers.browser.disabled_tools=["browser_run_code_unsafe"]
```

The `browser` server here is the separately configured TermFleet browser service;
it is not `in-control-browser-brave`. The active bot's reported In-Control
failure is the host refusal under `never`. The read-only CLI server API exposes
`in-control-browser-brave` enabled with no explicit tool list or approval
override fields in its returned configuration; omitted API fields are not proof
of every effective inherited rule. Do not change that other browser server in
an attempt to repair In-Control.

Source and invoked release `bots.mjs` SHA-256, rechecked in this review:
`8080118246cdfa374ad984ffba0c264387e7eb269887e703a571a7b86329e755`.
Service read-back still shows PID1559354, started19:48:27 IST, running
`/home/endlessblink/.cache/termfleet/releases/unify-e6b503145a/termcontrol/bridge/server.mjs`.
No signal, restart, rule edit or launcher change was performed.

Rollback for this review: **none required**, because those live/source rules
remain unchanged. A future approved implementation must snapshot its exact
scoped configuration and restore that snapshot; do not copy these generic
launcher lines over an entire user configuration.

## Source trace of the missing connection

| Surface | Current behavior | Evidence |
| --- | --- | --- |
| Bot launch | `exec`/`exec resume --json`, approval never | `termcontrol/bridge/bots.mjs:359,369-370` |
| Child input | ignored or initial prompt followed by stdin close | `bots.mjs:581-585` |
| Bot output | activities, replies, errors; no host callback | `bots.mjs:473-487` |
| Bot question button | reconciles an existing chat question; never grants host approval | `termcontrol/bridge/interactive-questions.mjs:22-40`; reply parsed in `bots.mjs:3406` |
| Terminal approval button | requires a live pane and a fresh matching ask, then writes a key to its daemon-owned PTY | `termcontrol/bridge/server.mjs:1827-1930`; `termcontrol/bridge/send.mjs:293-307` |
| Codex terminal ask parser | parses model question calls and escalated shell calls, not the bot's pending MCP host RPC | `termcontrol/bridge/adapters/codex.mjs:124-195`; `termcontrol/bridge/asks.mjs:22-35` |
| Native site request | writes pending site-request file and returns owner CLI approval hint | In-Control `controller_adapter/browser_dynamic_policy.py:149-180`; kernel delegate335-338 |

In-Control tool metadata at `controller_adapter/browser_gateway.py:122-128`
explicitly says it only records a request and grants nothing. Dynamic-policy
source SHA-256:
`591518c25d90db9a6af977cea8b7ede0df2567c59d3f7501ad8a42e477951600`.

Installed Codex0.164 protocol and exact official release source support a
different transport: a private app-server connection with trusted MCP
`item/started` followed by an exact `item/tool/requestUserInput` approval.
The MCP item is emitted before approval. The `tool_call_mcp_elicitation=false`
feature selects this itemId-bound request instead of the default elicitation
form that lacks itemId/tool_name in0.164. Literal policy `never` refuses before
either callback. See the existing `HANDOFF.md` for local offline schema paths and
line references, and the [official approval code](https://github.com/openai/codex/blob/rust-v0.164.0/codex-rs/core/src/mcp_tool_call.rs)
and [policy definitions](https://github.com/openai/codex/blob/rust-v0.164.0/codex-rs/protocol/src/protocol.rs).

## Smallest additional change proposed for review — NOT ACTIVATED

Add one typed, exact-request host-consent connection for the owning bot's
In-Control site-access request, reusing the existing authenticated owner button
presentation. This requires code beyond the rule-only limit:

1. An opt-in bidirectional host transport for the selected bot/session, with
   the current default bot runner untouched. Resume only after the original
   executor is stopped/idle; never run the same conversation in two processes.
   The transport must expose real pending host RPC identifiers. Do not invoke
   `mcpServer/tool/call` as a shortcut: that endpoint skips host approval.
2. A typed card whose source is the trusted host stream, with an authenticated
   same-origin owner answer returning to that exact RPC. Reuse the existing
   button view, but do not reuse chat text or PTY keystrokes as a host grant.
3. Admission limited to actual server `in-control-browser-brave`, actual tool
   `browser_request_site_access`, arguments `{host:"reddit.com",reason:<fixed
   reviewed test reason>}`. All other In-Control tools remain unavailable and
   refused, including status, snapshots, reads, proposal and commit. Preserve
   native/kernel consent separately. No broader bridge activation is proposed.
4. An isolated runner-specific manual prompt policy, never global trust:
   `mcp_elicitations:true` and `sandbox_approval:false`, `rules:false`,
   `skill_approval:false`, `request_permissions:false`, reviewer `user`, original
   sandbox unchanged, feature `tool_call_mcp_elicitation:false`. Explicit tool
   admission is still necessary; the prompt category alone is too broad.
5. Exact once-only Allow or Cancel, no remembered/persistent grant; refusal
   on wrong owner, stale context, another tool/host, duplicate, timeout,
   disconnect, changed arguments or replay. Uncertain delivery must not retry.

This exceeds the rule-only authorization because it changes execution
transport and connects a new trusted host callback/answer path. It is not
merely changing the rule that rejects a tool. No amount of changing that rule
can make a nonexistent callback channel carry an owner answer.

If the requested popup must be the **native In-Control site-approval dialog**,
the smallest additional scope is different: a native consent entrypoint for
the existing site-request operation, still requiring a real owner click and
keeping the current pending request unapproved until then. That changes the
kernel-owned product outside this TermFleet rule-only permission. Do not
silently substitute a host card and claim native approval.

## Review and acceptance

The parent should present one linked English decision card describing the
host-approval connection above, or resolve that a native site dialog is the
required outcome. This report is the reviewable proposal, not a request to run
the old broader bridge. No activation is authorized by this report.

If additional scope is granted, isolated fake-host/tool proof must show zero
tool calls before exact authenticated Allow, one after Allow, zero after all
refusal cases, and every other tool denied. Then, with exact old-rule snapshot,
rollback verification and current runtime read-back, use the one authorized
reddit.com consent request and stop for the genuine owner click. Never read a
page. Do not spend the request while the required route is known to be absent.

Existing paused bridge tests passed15/15; they concern the old status/rules-read
filter and do not prove the new site-consent route. Source syntax and diff checks
passed. No production behavior, popup appearance or owner click is proven.

## Saved work and closure

The paused source and focused test are saved on disk, **untracked/uncommitted**,
with their evidence and handoff. They are not safely committed for terminal
closure yet. The review bundle's hashes preserve their exact content. This
terminal retains ownership pending the parent's review; do not close it or
start a successor. Unrelated dirty work is preserved. No push, deployment,
provider trial, browser request, native action, page read or service change was
performed for this review.
