# Private health-coach chat runner — S1.3 / S1.4

Registry reference: **termcontrol**, runtime surface **termcontrol-web**.
The chosen trial chat is **health-coach_dev**, id `92e6640f5c55`; it is a
TermControl persona, not a new bot identity. This directory is a private client
of `termcontrol/core`. It does not import the old bridge, load live bot secrets,
publish a service, expose an HTTP route, or touch operator terminals.

## Checks (no AI calls)

```sh
node --test termcontrol/runner/test/runner.test.mjs
node --test termcontrol/core/test/record.test.mjs
node --check termcontrol/runner/runner.mjs
node --check termcontrol/runner/provider.mjs
node --check termcontrol/runner/ownership.mjs
node --check termcontrol/runner/test/runner.test.mjs
git diff --check -- termcontrol/runner
```

The fixture puts executable fake `claude` and `codex` first in PATH and sets
`TC_CLAUDE_BIN` / `TC_CODEX_BIN` to those exact paths. It launches the real core,
SQLite and kernel lock, then drives direct subprocesses and their structured
stdout. SIGKILL tests kill only the fixture's own core writer; Stop kills only
process groups created by this runner. No real AI process or live bot is invoked.

## Client contract

Import `ChatRunner` from `runner.mjs`. Provide a private core directory, the
preallocated `sources` from its configuration, provider/model, private working
directory, environment, and optionally `sendReply` / `verifyProof` callbacks.
Call `open()`, `message(exactWords)`, then `drain()`. The gateway must authenticate
Noam **before** allowing `message`, `stop`, policy edits or recovery. The owner
capability stays in that gateway; no capability is included in provider input.
This is a trusted local library, not a replacement for gateway authentication.

`open()` records the slice's initial versioned wake policy if none exists.
`setWakeRules(rules, previousVersion)` edits it through the core owner path.
The policy supports owner messages and helper outcomes; show-only events cost
no turns. Progress has no wake rule. Each helper wake links its event, rule and
version. A unique core scheduled key plus an expected-state claim prevents
duplicate wakes. A kernel `flock` allows only one draining worker per chat,
including across processes. A mode-0600 Unix control socket lets another
authorized client stop that worker. No timer initiates a bot turn.

Provider calls use Claude `-p --output-format stream-json` or Codex
`exec --json`. Both get fresh, measured record context and a structured event
contract. Events echo conversation, request, run, turn and attempt ids; mismatched
events never become receipts. Received requires the explicit matching provider
event. A process exit alone cannot claim receipt or completed work. Helper
results are applied after observing process exit; progress/exit preserve ids.
The private adapters are read-only (Claude tools disabled; Codex read-only),
appropriate for this health-plan slice. General workspace-editing helpers,
permission policies and fallback providers are not enabled here.

The model allowlist is Sonnet/Opus or GPT 6.1; it never downgrades. Context pins
the trigger, exact linked owner words, standing policies, and helper result/proof,
then fills remaining bytes with open items and recent history. Oversized required
context fails visibly rather than truncating owner words. A bot may request up
to five older entry ids; one bounded lookup turn is allowed. History remains in
the core. The current client pages the full record to select context; large-chat
latency/memory acceptance remains future live-trial work, not a claim here.

Provision **one agent source/capability per helper run** in private core config
before startup. Sources are never rebound or reused for a later helper. A used
pool or active helper refuses another launch visibly. The tests provision one
helper, which is the requested slice. More runs need fresh preallocated sources
and a controlled core restart; automatic source provisioning is not implemented.

`verifyProof(proof, task, resultEnvelope)` is a trusted receipt checker supplied by
the gateway. It must verify evidence against that exact request, acceptance and
build; an AI's evidence string is not verification. The default refuses all proof.
The fake test checker recognizes only its fixture receipt. Links are left claimed:
the runner cannot attest a phone-side link check. Claim without proof stays
`finished-claimed`, and a wake carries that fact to the bot.

Replies are first saved to the record. An optional external send is durably
claimed as `unsure` before invoking `sendReply(entry)`. Only `delivered` or
`recorded` confirms it. Exceptions or ambiguous outcomes remain held; draining
or reopening never resends them. When the UI reads the record directly, omit
the external sender. No mirror is written to old chat files.

`stop()` immediately aborts owned direct process groups, records the core cut-off,
and waits for their actual exit. Queued entries become `held-after-stop` in the
core. Late provider output is ignored; even a late proof check cannot promote
work after Stop. A stopped instance starts nothing by itself. His next
message continues the chat (`resume`, owner only); items held by Stop stay held.
Per-item resume is not offered by this slice.

The durable inbox retains envelopes before submission. During a core outage the
live worker waits and resumes reading receipts when the core returns. No provider
action starts until its claim is accepted. An unknown send is never retried.
After a worker crash the supervisor must confirm its exit and reconcile owned
child processes, then call
`recoverInterrupted({previousWorkerExited:true})`. That operation takes the kernel
chat lock and marks interrupted claims failed/held for review, never launches
them again. A completed helper without a wake is discovered from the record.
A claimed wake is not replayed. Simultaneous worker death during a core outage
can leave stdout not yet submitted; it is unknown work, not a claimed durable
result. This does not claim lossless persistence of unsubmitted provider output.

## Trial ownership switch — automated privately, NOT performed live

The [integration controller](../trial-control/README.md) now automates this
procedure with default-off admission, exclusive old/new checks, persistent
phases, exact settings restoration and private fake-provider E2E coverage.
The following remains the operational contract; no live transfer is claimed.

Source inspection found the old bridge defaults to
`~/.config/termcontrol/bots`. Its configured immutable service override points at
`~/.cache/termfleet/releases/unify-0d5a6a4f78/termcontrol/bridge/server.mjs`.
The workflow checker accepts this checkout for reference `termcontrol`.
Current service PID/provenance could not be read from this helper's user bus
(`Failed to connect to bus: No medium found`), so the release path is configuration
evidence, not a current-process claim.

**Pause and Stop do not exclude the old bridge.** `Bots.send` has no general
paused guard, and a new message can restart a stopped bot. Never turn on this
runner while the old active bot folder remains loaded.

Before a later authorized live trial:

1. Verify the loaded old release and authenticated gateway, save the bot's exact
   enabled routine/watch settings, and verify this bot has no running turn,
   queued work or owned helper terminal. Refuse transfer if any terminal would
   be closed. Keep every other bot and the PTY daemon running.
2. Provision a private core and enough fresh run capabilities. Connect the new
   signed-in chat route exclusively to this runner. Keep its message ingress
   disabled until old ownership is excluded.
3. The existing authenticated `POST /api/bot-remove` with
   `{"bot":"92e6640f5c55"}` archives the bot directory. **This route also closes
   helpers and pauses routines/watches**, so it is permissible only after the
   idle/no-helper preflight above. Verify its old active directory is absent,
   archived directory exists, and all old send/routine paths refuse this id.
   If those assertions fail, keep new ingress disabled; do not guess ownership.
4. Enable the new route for this id only; its runner lock prevents two new
   workers. The old app may show this bot archived during the trial; an old-view
   adapter is separate work. Read back the new source identity on the trial
   chat. Only then run the approved real-chat acceptance and equal-window
   scorecards, including Stop. No live trial is authorized by this document.

Undo, in this order: disable new ingress; stop/reconcile new direct runs and keep
the entire new record; authenticated `POST /api/bot/restore` with
`{"id":"92e6640f5c55"}`; restore only previously enabled routines/watches; verify
the old folder and old runner alone own this bot. New history stays retained in
the core and is not silently copied into old files. Returning the old screen to
the new record requires the planned read adapter; no lossless screen rollback
is claimed until that adapter is built.

## Scope and proof boundary

The private tests cover message/reply for both providers, helper proof and a
single wake after core restart/reopen, unproven claims, SIGKILL core outage,
Stop during a helper or bot, queued holds, late results, cross-client Stop,
concurrent workers, identity refusal, interrupted claim recovery, editable wake
rules and bounded exact-word context. Regression candidate: durable claims and
exclusive direct-run ownership replace terminal typing and guessed receipts.
The falsifier is any duplicate launch/wake/send, promoted unproven result, or
owned direct process surviving Stop in those behavior tests.

Only the new files in this directory belong to this implementation. Shared
plans, issue registry, bot registry and other dirty files belong to other work
and were not edited. S1.3/S1.4 remain open for the parent owner: gateway wiring,
trial ownership transfer, UI, real provider behavior, real-chat scorecard and
Noam's trial have **not** been proved. This is not a release or completion of
Slice 1. No ship, live switch, push, screen use or operator-terminal action occurs.

Private verification on 2026-10-31, Node v22.19.0: the combined core/runner
command passed **44 tests**, failed none, and skipped the existing S1.6 importer
scenario. After the final context selection adjustment, the runner's **18 tests
passed again**, with no skips. All four JavaScript modules passed `node --check`.
The Stop/exit observation race was reproduced during expansion and corrected;
the focused Stop cases and subsequent full runner suite passed. No installed-app
or real-chat proof is asserted. The parent owner should retain S1.3/S1.4 as open
until the separate live gates above are met.
