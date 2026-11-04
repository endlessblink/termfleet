# Exact automatic bot-chat recovery — TF143

Status: source verified; production recovery unverified. Bot workflow reference: `termcontrol` (workflow checker passed before this bot slice).

The concrete candidate replaces unknown-after-restart bot-chat accounting only when the named receiver already contains exact acceptance evidence. Previously the server supplied no startup settlement resolver and its automatic bot send carried no durable send identifier. A crash after saving an operator message therefore left the pending operation uncertain despite the saved message.

RED before source changes: the actual server startup initializer supplied `settleDelivery: undefined`; a subprocess executing the actual server adapter and real `Bots.send` exited immediately after the receiver append was fsynced, and the saved row had no `sendId`. These assertions failed before implementation.

Review exposed a second concrete failure in an intermediate text-hashed send identifier: changing only the payload for the same occurrence created a new send ID. With that implementation restored, both the identity regression and actual-adapter retry regression failed; the latter reached the forbidden provider-drain trap after a second append. The corrected identity excludes payload text, while strict receipt validation still requires the separately recorded text hash.

The adapter now prepares a deterministic identifier from source kind, occurrence identity, pane, bot identity and current generation, with a separate SHA-256 of the exact text in the pending reference. Changing a payload cannot acquire another receiver identity for the same occurrence. That reference reaches the existing pending operation store before sending. `Bots.send` uses its existing saved-ID de-duplication. The startup resolver is installed before constructing Bots and reads only the named receiver's `bot.json` and `chat.jsonl` beneath the configured bot-record directory. It accepts one unambiguous operator/system row with the exact send ID, text digest and still-current generation. It never sends, scans other chats, restores a directory, or infers a receipt by matching text alone.

Missing, legacy, terminal, removed, changed-generation, held/scope, deleted, malformed and ambiguous evidence remains UNKNOWN. The resolver never returns false (absence cannot authorize replay). A receipt proves saved-chat acceptance only; model reading, execution and resulting work remain unverified. Existing terminal uncertainty is unchanged.

Verification command:

```sh
node --test termcontrol/test/automatic-bot-delivery.test.mjs termcontrol/test/automatic-delivery-receipts.test.mjs termcontrol/test/automation-pause.test.mjs
node --check termcontrol/bridge/automatic-bot-delivery.mjs
node --check termcontrol/bridge/server.mjs
git diff --check
```

Focused coverage includes the real adapter/real Bots subprocess interruption, actual startup initializer, accepted-ID retry without a second append or provider dispatch, deterministic identity dimensions, exact fail-closed receiver checks, pre-effect missing-bot refusal, and byte-preserved legacy/terminal pending records. The startup initializer is executed in an isolated VM; this is source-path regression evidence, not deployment or real-chat proof. No live server was restarted, no live pending record was edited, and no live message was sent.

Next production check after an authorized deployment: inspect only a newly generated exact bot-chat pending reference and its named receiver acceptance; confirm settlement without replay. Old references without this identity remain uncertain and require independent evidence. Do not mark TF143 resolved from these tests.
