# S2.24: a bot's saved state in separate stores

## What is true today (10 Nov 2026)

- Everything about a bot except its provider facts sits in one file, `bots/<id>/bot.json`: settings, the Work Order,
  the waiting messages and the reply in progress, and every helper event. On the busiest bots that file is 350-500 KB,
  almost all of it helper events, and it is rewritten in full on every save, even one that only changes a setting.
- `Bots.read()` and `Bots.write()` in `termcontrol/bridge/bots.mjs` are the bridge's only doors to it. The provider
  facts already moved to their own home in S2.12 (`provider-state.json`).
- Two commands write the same file from outside the bridge without its lock: `termfleet-memory profile` and
  `termfleet-team watch`. Each reads the whole file, changes one field and writes it all back. If the bridge saved a
  helper event or a waiting message in between, that save is erased. This is a second writer and a real way to lose one.
- Four readers take helper events or waiting messages straight from `bot.json`: `eta.mjs`,
  `scripts/classify-helper-events.mjs`, `scripts/real-use-scorecard.py` and the chat import snapshot
  (`termcontrol/core/import/snapshot.mjs`).

## The split

| Store | File in the bot's folder | Holds |
| --- | --- | --- |
| Settings | `bot.json` | name, job, rules, folder, flags, claims, and anything not listed below |
| Conversation | `queue.json` (plus `provider-state.json` from S2.12) | the messages that wait for an answer (`queued`) |
| Work Order | `work-order.json` | `workOrder`; the file name and fields are owned by `work-order.mjs` |
| Helper events | `helper-events.json` | `helperEvents`, `helperEnrollments`, `unresolvedHelperTurns` |

Rules:

1. **One writer.** `termcontrol/bridge/bot-stores.mjs` is the only code that writes these files, always under the
   bot's existing write lock. The two outside commands go through it too (`updateBotState`).
2. **Atomic saves.** Every file is written to a temporary name and renamed. A save that touches more than one file
   first writes one small commit file with the new content of all of them; a crash at any point leaves either the
   whole old state or the whole new state, and the next read or save finishes it.
3. **Whole snapshots for readers.** `bot.json` records the revision of each store file it belongs with. A reader that
   catches a save in progress sees a mismatch and reads again, so nobody acts on half of one save.
4. **Only what changed is written.** A setting change no longer rewrites 500 KB of helper events.
5. **Old files still load.** A `bot.json` without the revision record is the old format and is complete by itself.
   Nothing is migrated at start; a bot moves to the new layout the first time it is saved.
6. **Callers do not change.** `read()` still returns one object with every field and `write()` still takes one, so the
   roughly 300 places in `bots.mjs` that use `bot.queued`, `bot.helperEvents` and so on stay as they are.
7. **Undo stays safe.** An older release reads only `bot.json`. `tf-release` folds the stores back into `bot.json`
   (service stopped) before it switches to a release that does not know them.

## Order of work

1. Proof test first (`termcontrol/test/bot-state-stores.test.mjs`): fails by assertion on the live version.
2. `bot-stores.mjs`, the Work Order store in `work-order.mjs`, `read()`/`write()`/`writeHelperState()` through it.
3. Outside writers and direct readers moved to the one door.
4. Fold-back on undo in `tf-release.mjs`.
5. Restart tests, full private check, ship, live check, scorecard on real chats.

## Not in this step

- The reply in progress (`inflight`) stays in `bot.json`. The desktop app (Rust, `src-tauri/src/helper_owner.rs`) reads it
  there for its launch checks and is released separately from the chat service; moving it needs both released together.
  The same file had a 64 KB read limit in that code, which busy bots exceeded; the smaller `bot.json` now fits.

- The owner claims (`ownerTaskReturn`, `ownerAssignments`, budgets) stay with the settings: the authority revision is
  computed over them together with pause and stop. Moving them is a later, separate change.
