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

## Deployed increment

The immutable `d0501710e5` increment passed exact old/new D101 proof
(`ffd85af3277c9549`), D97 (`49bf7d5cc1e037c2`: 1039 initial checks, 4316 whole
suite with the same61 known failures, both private bot moves,25 send steps and
no rehearsal failures), and packaged smoke (`a2d5f59f630cdf2e`). The additional
self-contained D101 test is `termcontrol/test/engine-recovery-order.test.mjs`;
it fails by assertion on deployed438 and passes on the candidate without
copying any new fixture or production dependency into the old revision.

Supported bridge-only drain, ship and resume succeeded at01:51UTC, archive
`d97c17ab16a7e259`. Loaded bridge PID2635443, timestamp
`2026-12-02T01:51:04.617Z`, source fingerprint
`c21c28c964aa003f4266e30eb56d46c7afdefface7564adb93c4e24c607fa2f3`.
Read-back also bound the systemd PID to the immutable source path and compared
the built engine bytes with Git. The current source fingerprint omits the
engine module; the next report-isolation increment adds that dependency to
the fingerprint. No live execution success is inferred from the hash alone.

The keeper remains PID36201 with the same eight exact session IDs, PIDs and
runtime-run IDs. Three uncertain delivery IDs/states/reference digests remain
unchanged, with no replay or manual settlement. Only the newly created,
unchanged maintenance marker was removed. A fresh authenticated audit at
01:52:12UTC confirms normal admission, no pause, zero active replies/sides and
20 registered timers. Phase receipts remain in the private audit cache.

Independent review of the one-off operator procedure found a partial-resume
retry gap before execution. It was corrected to reconcile exact saved loaded
and resumed identities, including marker-present and marker-absent recovery,
without repeating shipment. A second review found no material issue. The
earlier temporary procedure was not reused or rerun.

The equal five-minute pre-ship03:37–03:42 and post-ship03:51:06–03:56:06
Jerusalem scorecards both have zero owner messages, turns, answers and measured
failures. Both closed windows were read back with the deployed scorecard on
December2. This is absence of observation, not real-use success. The private actual-provider pilot
does not prove real chat delivery, terminal creation, native bridge-caller
authorization or notification delivery. The older keeper's native launch
compatibility remains unresolved; no live terminal was stopped.
