# Repair completion evidence

Canonical owner intake records the request's conversation, repository, message ID
and source. `termfleet-plan cause` registers a repair against that intake. When
several requests are open, name the exact request:

```sh
termfleet-plan cause "<failed structural rule, at least 30 characters>" "<replacement structural rule, at least 30 characters>" --req R-123 --test tests/example.test.mjs
```

Desktop sessions can omit provider identity variables. In that case, explicit
`--req` permits recovery only from the canonical request's existing Codex source.
The command reads only the first bounded `session_meta` record, verifies the
session ID and actual repository, and retains the original owner message binding.
It does not infer identity from the filename or read conversation bodies.
Missing or inconsistent metadata leaves registration unverified.

The shared gate evaluates every outstanding repair belonging to the exact session
and repository before overall goal completion. Individual task completion is gated
only when its task ID matches the registered repair task. Investigation, child task
progress, partial replies and stopping remain available. Provider task IDs without
a binding to the registered task are progress, not evidence of repair completion.

Canonical request writers and bot done markers use the same evidence evaluator.
Unsupported completion leaves the request open and retains a factual progress
report. `done` and `ready` require the registered evidence chain. `answered`,
`dropped` and `context` do not retire the repair scope. A genuine, request-bound
owner confirmation verified by the canonical writer can retire it; typed approval
strings cannot. A fresh cause or changed revision, artifact or environment reopens
the affected scope. Unrelated repository changes do not reopen owner confirmation.

The regression command binds exactly one test to committed old/new revisions and
the changed content. It rejects extra test arguments, setup failures, skips and
timeouts. Its receipt proves regression behavior, not delivery:

```sh
TF_LIVE_SHA=<exact-old-commit> node scripts/verify-fix.mjs tests/example.test.mjs
```

Delivered proof additionally needs an application-owned producer that independently
rereads the real result. The deployed-reply producer supports its named TermControl
reply-integrity contract only; other contracts remain unverified. Evidence JSON,
test fixtures and private fake-provider checks do not establish delivered success.
Evidence updates use the existing registered cause and identity:

```sh
node scripts/termfleet-reliability-gate.mjs --register < exact-repair-evidence.json
node scripts/termfleet-connect-agents.mjs --check --json
```

The installer audits exact adapter/dependency bytes. Installation, provider reload,
live hook execution and delivered observations are separate verification stages.
OpenCode's existing user-message callback reuses the installed canonical intake CLI;
an unavailable CLI is reported as an intake gap. Generic repositories without the
canonical intake/cause lifecycle, free-text claims, and stop events have no universal
completion enforcement. Local files are not a security boundary against arbitrary
direct filesystem edits.

Completed helper-owned branches also need a disposition before their terminal
closes. Successful integration records the exact source, target and resulting
commit and rechecks refreshed main. When integration must remain separate, a
current reason, owner and next action can be recorded with the existing close
command's `--reason`, `--owner` and `--next-action` options. This does not grant
merge authority. Main, ordinary shared-folder answers and unowned feature
branches are not silently attributed to the helper; unowned coverage is
unverified. No branch is deleted.
