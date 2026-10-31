# TermControl record core — Slice 1, S1.1 / S1.2

This is an isolated base for the rebuild, with no bridge, app, terminal, provider,
or live-service wiring. Run only on a private data directory until S1.3 integrates
it. No release or real-use claim is made here.

SQLite choice: Node v22.19.0 loads built-in `node:sqlite` without a flag, so this
core uses it and adds no dependency (Node still emits its experimental warning).

## Run and check

```sh
node --test termcontrol/core/test/record.test.mjs
node termcontrol/core/service.mjs /absolute/private/test-data
```

The data directory must contain a private `config.json`, provisioned by the
caller, before startup:

```json
{
  "sources": [
    {
      "id": "<preallocated source UUID>",
      "conversation": "<conversation UUID>",
      "run": "<run UUID>",
      "sender": "helper-name",
      "role": "agent",
      "token": "<random private capability>"
    }
  ],
  "reserveBytes": 16777216
}
```

Roles are `owner`, `bot`, `agent`, and `importer`. The signed-in gateway alone
receives an `owner` capability; never pass that capability to a helper. Gateway
authentication is S1.3's responsibility. Provision a separate source/capability
per conversation/run. Add sources by updating configuration and restarting the
private core; existing identities cannot be silently rebound. All paths are
local to this host; the core listens only on its mode-0600 Unix socket.

Linux `flock` owns the writer lock until kernel process exit, including SIGKILL.
The locked child verifies the lock before opening SQLite. Do not launch
`writer.mjs` or import `database.mjs` as an alternate writer. R44 explicitly defers
defending against hostile programs that open SQLite themselves; the append-only
triggers protect existing entries from accidental SQL updates/deletes. A trusted
caller detecting a forbidden write reports a `guard` event once with the same id.
Arbitrary local SQLite inserts and automatic detection of hostile writes are not
claimed.

## Client contract

`client.mjs` exports `call(directory, token, method, path, body)`. Every socket
request carries `x-core-protocol: 1`; older incompatible clients receive 426.
The helper sets it automatically. Endpoints:

- `POST /entries`: submit one envelope; 200 accepted, 202 waiting for a missing
  source event, 409 rejected state/action, 400 invalid envelope or identity conflict.
- `GET /reports/<id>`: the caller's durable acceptance/rejection receipt.
- `GET /view`: the caller's conversation, paged by `limit` (1–500) and exclusive
  `before` ordinal. Includes revision, as-of time, the core's state and queue
  position/reason for each item, pending ordering gaps, rejected reports and the
  latest reported task text (otherwise `not reported`). Two views at the same
  `viewVersion` agree; consumers must refresh when `viewVersion` changes (it also
  tracks pending/rejected receipts, while `revision` is for owner actions).
- `GET /health`: owner gateway only; retained failed inbox filenames and pending
  report count. These are storage/transport faults, not guessed agent states.

### Conversation-wide projection (R41 / R42)

Every `/view` page also carries `projection`, computed by the core from the
whole conversation, independently of `limit` and `before`:

- `version: 1`, `viewVersion`, and `asOf` identify the projection contract and
  the same freshness as the enclosing page.
- `openItems` contains current entry shapes with payload, reason, queue position,
  `state_revision` and `state_changed`. Closed, dismissed and proven items are
  excluded; claimed results, failures and stopped holds remain visible.
- `counts` contains `open`, owner-visible `requests`, `questions`, `active` and
  `waiting`. Internal wake requests remain internal and do not count as owner
  requests. Counts include the old open requests/questions retained below.
- `activity.active` contains new owner messages, requests and hand-offs in
  waiting/delivered/received/working states. `running` contains only explicitly
  working items; `waiting` contains only queued items. Active never implies
  running. `latestReport` is the latest progress or received/working report
  linked to a still-active item, otherwise null. Consumers check report age;
  the core never fabricates freshness or running status.
- `imported` preserves the pure importer's old `requests`, `openRequests`,
  `questions`, `terminalQuestions`, and `queued` views, with the recorded `botId`.
  It is present only when imported ledger captures identify exactly one bot.
  Unscoped/mixed legacy history remains unknown. Generic legacy entries never
  become executable new work or inflate `openItems` merely because their
  transport state says waiting. Imported open items stay separate originals.

Current states remain derived once on write. SQLite returns current open items
and bounded history pages; closed history payloads are not decoded per poll.
The immutable imported view is cached by the last legacy ordinal and invalidated
when another legacy entry arrives. Schema 4 adds indexes for these reads and
uses the existing checked migration backup procedure. The gateway must sanitize
projection entries as well as paged entries before exposing a public response.

`node --test termcontrol/core/test/projection.test.mjs` covers off-page active
work, stale claims, dismissal, Stop, queue positions, 3,601 synthetic new-history
entries, and 3,667 synthetic imported entries with 160 open requests. Its speed
and heap limits are private synthetic acceptance only; no real-phone latency,
live trial, or real-history performance claim is made.

An envelope looks like:

```js
{
  protocol: 1,
  id: newId(), // import from report.mjs; retain BEFORE send
  source: source.id, token: source.token,
  conversation: source.conversation, run: source.run,
  sequence: 1, // increasing, contiguous, per source; retain before send
  created: new Date().toISOString(),
  action: 'request', recipient: 'helper-name',
  relatesTo: null, expected: null,
  payload: { text: 'Exact owner words', reason: 'Awaiting recipient' }
}
```

Each source owns its sequence allocation. Serialize its reports, retain envelopes
until their receipts settle, and resume numbering across restarts. Different
sources can run concurrently. A missing sequence waits visibly; it is never
skipped based on time. A valid but refused action consumes its sequence, allowing
the next action to proceed. Invalid authentication/envelopes do not consume it.
An id or sequence reused for different content is an error. Equivalent retries
with reordered JSON keys are harmless.

For changes relating to an item, pass `relatesTo: item.id` and
`expected: { state: item.state, revision: item.state_revision }` from a fresh view.
A stale second action is refused. New items expect `null`. Stop expects the
conversation revision; policy updates expect their policy's previous version.
An agent can relate only to its own run's item, or to a task explicitly assigned
to its sender with `payload.assignedRun` equal to its run. Owner capabilities are
conversation-scoped and may act on any item in that conversation.

Actions stamped by the core:

| Action | Record / effect |
|---|---|
| `message`, `request`, `question`, `handoff` | Owner message or bot answer, request, question, bot hand-off. Exact text retained. Only the owner path stamps verified owner words. |
| `legacy` | Importer-only `legacy-unknown`, original time, imported marker. No text classification. |
| `state` | Delivery event; payload `state` and nonempty `reason`. No regressions after finish/Stop. |
| `progress` | Progress entry with reported `text`; does not guess running state. |
| `result` | Linked helper result; task becomes `finished-claimed`, never proven automatically. |
| `answer`, `dismiss` | Append answer or dismissal; preserve original history. |
| `attempt` | Separate preallocated UUID in payload `id`, plus `result`, linked to the same logical message. |
| `attachment` | Its entry id equals payload `id`; `digest` is SHA-256. Supply a shared local `file` (regular file, up to 32 MiB) or small base64 `data`. Core verifies/stores bytes once by digest, substitutes shared `location`, and excludes encoded bytes/source paths from history. |
| `receipt` | Per-recipient attachment receipt, distinct from text receipt. |
| `proof` | `request`, `acceptance`, `build`, `type`, `evidence` must match the request's acceptance/build and follow its completion time. Links also require an owner-gateway check from `owner-surface`. |
| `approve` | Owner-only exact payload `version`, matching the target's version. Versioned items carry `content` and a `sha256:<hex>` version that the core checks against those exact bytes. |
| `change` | Refuses changing locked work and records an owner question. To authorize the proposed exact version, owner approves that question; retry change with that approval's id in `authorization`. Old content stays append-only. |
| `stop` | Owner-only record cut-off; active/queued items become `held-after-stop`; stale running/results cannot undo it. Actual process cancellation/resume is S1.4. |
| `policy` | Owner-only versioned `name`, `version`, `body`, who/when and original event; stale versions refused. |
| `guard` | Explicit guard notice, deduplicated by event identity. |

The core checks proof linkage, time, declared acceptance/build and evidence shape.
It does not execute arbitrary evidence or determine whether a screenshot proves
the work; the caller must supply checked receipts. The gateway attests actual
owner-surface link checks. No live approval or AI call happens in this slice.

## Outage inbox

`report(directory + '/inbox', envelope, { budgetMs: 1000 })` saves a small (64 KiB
maximum) report using a worker, exclusive temporary file, fsync, atomic hard link
and directory fsync. It never opens SQLite and works while the core is down.
`{ saved: true, id }` means durable holding, **not** accepted or agent-received.
Save failure rejects visibly as `REPORT_SAVE_FAILED`; callers must show that
failure rather than silently swallow it. A timeout means outcome uncertain:
retry the **same** envelope/id, never create a replacement logical message.
The budget includes worker startup; choose it for the hook's measured latency.

The core polls every 100 ms, records the envelope in SQLite, and applies contiguous
events in true source order. Every event, its derived state, attempts/receipts and
acceptance receipt commit together. Files are removed only after database commit;
a crash before removal safely replays. Invalid files are retained as `.failed`,
logged, and listed in owner health; storage-low files remain retryable. Ordering
gaps and rejected events are visible in the conversation view. Trace logs carry
entry, source, conversation, run and sequence ids without capabilities or text.

Attachment writes precede the record transaction: a crash can leave an unused
content-addressed blob, but never an accepted attachment with missing bytes.
Do not remove blobs while references or backups may exist.

## Schema and recovery

Numbered SQL migrations run transactionally. Upgrading an existing schema first
takes a SQLite-consistent `VACUUM INTO` backup and opens it read-only for
`integrity_check`. Existing backup filenames cause a clear refusal rather than
overwrite; inspect/reconcile that backup before retrying a failed upgrade.
An unknown future schema is refused. WAL + FULL synchronous commits and database
uniqueness protect accepted history. The service refuses new submissions below
the reserved free-space threshold; previously saved inbox reports remain on disk.

## Behavioral coverage / handoff

Run `node --test termcontrol/core/test/record.test.mjs`. The tests create real
SQLite databases, launch the real locked core as a child process, use fake
reporters, put fake Claude/Codex first in PATH, and set both `TC_*_BIN` variables.
There are no AI calls. They cover each applicable conversation-record scenario:
append-only corrections; shared views; CLI/single writer; direct update refusal
(R44 boundary above); retry attempts; duplicates; kind attribution; legacy kind;
agent approval impersonation; queue position and duplicate routines; unproven
finish; locked versions; attachment receipts; outage/restart; reported task text.
Additional cases deliberately reorder events across crashes, race answers,
exercise Stop/late events, test scope refusals, report-save failure, pagination,
schema backup and versioned policy conflicts.

The full importer/39-request manifest scenario is explicitly skipped: S1.6 owns
it. This is **not the completion of Slice 1**. S1.3–S1.7 must still connect the
private chat, stop real helpers, build the chosen screen, import history and prove
improvement in Noam's real chats. No live service, running terminal, app or bridge
is touched by these commands. Only this folder is part of the scoped commit.

Verification on 2026-10-31, Node v22.19.0: 26 behavioral tests passed, 0 failed;
1 S1.6 importer scenario explicitly skipped. `node --check` passed for every
module and the test file; `git diff --cached --check -- termcontrol/core` passed.
No frontend, Rust, installed-app or real-chat behavior changed or was claimed.
