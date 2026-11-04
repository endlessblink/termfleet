# Legacy generation durability — TF-174

Status: source verified, production unverified. Bot workflow reference: `termcontrol`.

Explicitly seeding a synthetic pre-generation `bot.json` made the legacy migration tests reach their intended behavior. Ordinary `Bots.write` correctly refuses implicit record creation, so that old fixture setup had caused 21 unrelated null-record failures. No existing assertions were removed. The corrected fixture exposed four meaningful failures: valid migration and fresh owner admission were refused, while throwing/lost durable writers had already changed the persisted generation.

Cause: `initializeLegacyGeneration` performed a preliminary write before calling its durable writer, then compared JSON strings. Provider-state separation changes object key order during readback without changing logical fields. The preliminary write bypassed durable-writer failure admission.

The migration now makes exactly one canonical `writeHelperState(next, {previousGeneration: oldGeneration})` call, requires its true result and compares the complete readback with `isDeepStrictEqual`. `writeHelperState` forwards write options to the existing lifecycle compare-and-swap guard. It does not restore removed records or roll back newer state. A failure after persistence/fsync remains an unacknowledged migration, rather than a success claim or unsafe rollback.

RED: corrected legacy fixtures initially passed 17/21 with four meaningful failures. Added explicit false-return, generation-drift and removed-record admission tests. Restoring the old double-write/order implementation fails the guarded cases; generation drift remains a protection control. The removal fixture models an independent process moving the synthetic record to the archive, avoiding recursion through the intercepted durable writer.

GREEN: 108/108 focused and adjacent tests:

```sh
node --test termcontrol/test/bot-generation.test.mjs termcontrol/test/bot-lifecycle-admission.test.mjs termcontrol/test/bot-caller-generation.test.mjs termcontrol/test/owner-helper-return.test.mjs termcontrol/test/helper-completion-observer.test.mjs
node --check termcontrol/bridge/bots.mjs
git diff --check
```

All original legacy owner/provider/CAS, malformed identity, busy state, storage throw/loss, durability confirmation and fresh owner context assertions remain. No live chat was migrated, no provider was invoked, and no production process was restarted. TF-174 remains verifying pending real affected-path proof.
