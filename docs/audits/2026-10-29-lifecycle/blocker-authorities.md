# Continuation blocker authority map

State: **in_progress**, bounded read-only investigation after `7d1a5e4`.
This map does not authorize a retry, restart, approval answer or terminal close.

## Demonstrated mechanism

The current recovery decision needs fresh completion identity, current assignments,
the latest owner message, known pending questions and current-turn state. The
production host supplies no `continuationObservation`: its default is `null`, and
permission defaults to false. Thus the new continuation path cannot currently
advance work in the installed product. This is an intentional source guard, not
proof that an arbitrary old request stalled for this reason.

Simply wiring identity and setting permission true is unsafe. A `partial` record
may describe a real external approval gate, but the ledger contains only prose.
The pure evaluator deliberately ignores prose and returns `owed` when no known
question exists. A `waiting` record without an observed question returns `unknown`.
The missing part is complete blocker coverage, not another retry timer.

## Existing sources and exact bindings

| Source | What is actually bound | What it establishes | Missing binding or limit |
| --- | --- | --- | --- |
| Request ledger, `requirements.mjs:240–269,629–666` | Request ID, bot source, latest assignment pane/delivery/time; status time and separately recorded time | A recorded assignment or worker-declared disposition | `waiting` requires four characters of explanation; `partial` requires open prose. Neither contains a typed blocker ID, approval scope, blocker resolution or status-revision digest. An agent-written note cannot authorize execution. |
| Bot question projection, `interactive-questions.mjs:5–7`, `bot-questions.mjs:211–230` | Bot chat/message ID, durable answer target or owner dismissal; full history before pagination | A pending or resolved question in this bot conversation | No exact request assignment, helper incarnation, session/turn or ledger revision. A question being answered or dismissed does not grant an arbitrary shell action. |
| Terminal question card, `bot-events.mjs:120–167`, `asks.mjs:130–148` | Card ID, pane and ask ID; provider/session/source are encoded into ask ID | A historically recorded terminal question; a fresh prompt observation can settle its exact card | No request assignment/status revision. A stale card alone cannot prove the prompt is current. Unsupported provider or screen observations remain unknown. |
| Choice receipt, `choice-receipts.mjs:18–45` | Pane, ask ID, answer hash, dispatching/sent/not-sent/uncertain | Duplicate prevention and answer-delivery state | No approval semantics, operation scope, request assignment or completion proof. `sent` is not permission for a later action. |
| Helper enrollment/completion, `helper-completions.mjs:15–69`, `helper-continuation.mjs:33–55` | Bot, pane, incarnation, provider, session, completed turn; captured request assignments and owner message | A specific turn ended and its associated review obligation | Historical enrollment is not current liveness or blocker coverage. Completion is not product success or close authority. |
| Maintenance barrier, `automation-pause.mjs`, `server.mjs:105–114,470–510` | Host maintenance marker, registered operation references and delivery states | Global automatic work admission is paused; known uncertain work is retained | Not a per-request blocker record or owner approval. Callback settlement does not establish all child effects. The pause also stops receipt reconciliation/recovery polling. |
| Automatic review rejection | An execution-environment decision for the exact attempted operation | The reported signal/restart attempt was rejected before execution | Not represented as a typed request-linked blocker in any source above. This investigation has worker evidence and a sanitized report, not the original rejection event or a current approval grant. |

## Evidence and falsifiable boundary

Fresh baseline diagnosis, **not acceptance evidence**:

```sh
node --test --test-reporter=dot termcontrol/test/helper-continuation.test.mjs termcontrol/test/helper-continuation-integration.test.mjs termcontrol/test/helper-continuation-e2e.test.mjs
node docs/audits/2026-10-29-lifecycle/blocker-boundary.mjs
```

The 49 existing continuation checks pass. The second command uses only synthetic
records and the production pure evaluator: plain partial work and partial work
whose note mentions approval both classify `owed`; canonical waiting is `unknown`;
an observed pending question is `blocked`; absent current identity is `unknown`.
No provider, runtime ledger, queue, transcript, process or network is accessed.

## Next candidate, before implementation or acceptance

Keep automatic permission false. The integration owner retains `bots.mjs`,
`server.mjs` and `release-installation.mjs`; this investigator owns only this map
and its content-free reproduction. The owner must define supported blocker
coverage before an adapter is introduced. A safe contract must bind each blocker
to its owning bot, exact pane/incarnation/provider/session/turn, request/latest
assignment and disposition revision, plus its source, current observation and
resolution. Unsupported external gates remain explicitly unknown, not absent.

Falsifiable prediction for any future candidate: after a helper finishes with
unfinished work, an exact supported pending blocker prevents continuation; its
authoritative resolution permits at most the already bounded parent review;
changed identity, assignment, revision, unavailable source or external gate
prevents it. Genuine approval and anti-loop protections remain intact. This is a
proposed contract, not an implemented authority or a runtime acceptance result.

Production activation remains a distinct gate: the documented automatic-review
rejection concerned live SIGUSR2/drain plus restarting `termcontrol.service`.
The later bounded lookup found no pending approval card, so the earlier claim
that a card existed is withdrawn. This map does not retry or bypass the rejected
operation. No desktop window or daemon transition is authorized here.

## Bounded diagnostic implementation

The integration owner agreed to a diagnostic-only projection. New
`helper-continuation-diagnostics.mjs` returns a fixed authority-unverified summary,
whitelisted recorded decision/disposition and observation recency. It has no
imports, input delivery, storage, authority or notification output. The caller
must supply time; a fixed 30-second bound describes metadata recency only.
Missing, malformed, future or stale metadata never becomes current authority;
even a fresh recorded `resolved` decision keeps authority explicitly unverified.

Six focused tests failed first because this interface was absent, then passed.
The combined diagnostics/continuation suites pass 55 checks; syntax and diff
checks pass. Tests exclude private note/transcript text and preserve inputs.
Shared integration and display inside deliberately opened diagnostics remain
with the integration owner. This new source module is not installed-product
acceptance and does not repair the unsupported blocker authority itself.
