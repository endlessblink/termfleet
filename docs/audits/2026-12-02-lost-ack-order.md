# Lost acknowledgment recovery: completed tool left pending

State: in_progress. Reference: termcontrol; issue TF-241; plan S2.39.

The actual pinned native Codex process, using an isolated synthetic provider,
completed one tool and returned its answer after its first turn/start response
was suppressed. History recovered the exact original turn. However, Bots saw
one tool start and no completion, so the owner claim became blocked. Baseline
archive `5c93d7a349814459` records the counters; no real model calls were used.

The engine replayed saved completions before buffered live start events.
runBrain intentionally correlates outcomes with previously observed starts;
it discarded the early completion. Engine deduplication then discarded the
buffered duplicate completion, leaving the later start pending.

The repair merges buffered nonterminal events first, then saved completed
items, then terminal notifications. Turn filtering and completion deduplication
remain unchanged. Holding terminal notifications until the merge also prevents
an early terminal event with empty items from dropping the saved answer.

The focused regression failed with `['started']` instead of
`['started', 'completed']` before the production edit. It now passes along with
the engine/history cohort (18/18). The broader recovery cohort passes 69/69,
archive `d42307c5242059fd`:

```sh
node --test termcontrol/test/engine-restart-correlation.test.mjs termcontrol/test/codex-engine.test.mjs termcontrol/test/engine-lifecycle.test.mjs termcontrol/test/engine-turn-recovery.test.mjs termcontrol/test/waiting-list.test.mjs termcontrol/test/bot-storage-isolation.test.mjs
node --test --test-name-pattern='lost start acknowledgement' tests/bot-model-lifecycle.test.mjs
node --test tests/bot-model-lifecycle.test.mjs
```

Native lost-ACK proof `97a7d0de60c706b8` passes: one process, turn, dispatch,
tool execution and start/completion pair; zero pending tools; exactly one
suppressed ACK and one history read with the matching turn ID. The owner claim
is produced-unverified, not blocked or falsely verified. One canonical owner
row and matching reply survive fresh-process readback with unchanged record
digest, session, generation and claim, and zero replay. Full lifecycle7/7 passes
in `e681905343ad87b3`. These runs used two synthetic Responses requests per
scenario and zero actual model calls; the cumulative actual campaign remains
10/10000 at this checkpoint.

The bounded actual-provider fault pilot subsequently passed:
`node scripts/run-bot-model-lifecycle.mjs lost-start-ack`, archive
`c8adb4763c448dc9`, receipt `a37b4a1e-6977-45fa-bad3-3c9d6c0de0d2.json`.
The cumulative ledger advanced from10 to12/10000. It observed one suppressed
start response, one matching history read, one native execution and one tool
start/completion, zero pending tools, a matching nonce file and unchanged
canonical reply/session/generation/claim after restart. Restart issued no model
calls. The fixed normal/lost-start-ack argument guard and synthetic lifecycle
cohort pass8/8 (`71933f7c23e0f3cb`); arbitrary scenario/configuration overrides
remain refused and the six-call per-run cap is unchanged.

This ordering repair is local. Production still runs the earlier438 recovery
increment. Exact release checks, deployment and real-chat observation remain
required. The private actual-provider pilot does not prove real chat delivery,
terminal creation, native bridge-caller authorization or notification delivery.
It does not repair the older keeper's native launch compatibility or authorize
stopping any live terminal.
