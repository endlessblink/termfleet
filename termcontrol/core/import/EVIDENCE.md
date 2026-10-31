# S1.6 — private health-coach_dev import, 2026-10-31

Complete for the assigned private-import scope; no live switch or service change.

- Registry reference `termcontrol`; workflow checker passed for this checkout.
- `node --test termcontrol/core/import/import.test.mjs termcontrol/core/test/record.test.mjs`: 29 passed, none skipped, including replacement of test 27.
- `node termcontrol/core/import/verify-live.mjs`: copied actual old stores before importing through the private core writer. 3,517 original records, 3 stored attachment blobs, 160 open requests, zero pending bot questions, zero unsettled terminal questions, zero queued rows. Exact original objects, source locators, sender metadata, times, statuses and attachment descriptors compared item by item. Old request view independently reads the full backed-up ledger; question view independently reads full backed-up chat.
- Private writer restart and second import: zero additional rows, same views.
- Flags: all 3,517 are explicitly unclassified historical kinds; 644 have no recorded sender; 37 retain image counts without original files; 5 media references have unavailable bytes; 1 shared ledger context event. Flags can overlap. No wording or status is guessed or repaired.
- Final private proof: `/media/endlessblink/data/.dev-tmp/endlessblink/termcontrol-import-OcYdjO/verification.json`. Per-item ids and flags: `manifest.json` beside it. These private files contain history and must never be committed.
- Tests also cover exactly 39 synthetic open requests, exact whitespace/Hebrew, pending and answered questions, old closed statuses, queued/blocked records, duplicate original ids, absent times, byte-identical attachment recovery without source files, missing config after a simulated interrupted preparation, malformed JSON, wrong bot identity, and unsafe/symlink destinations. Fake provider paths are used; no AI calls.
- `node --check` for importer modules and `git diff --check` pass. No frontend/Rust changes, so no app build or visible browser run is needed for this private tool.

Integration boundary: S1.5 must use `readImportedView`, which reads the new record
only, to display old request/question statuses. Raw core envelopes retain
`legacy-unknown` and generic archival bookkeeping; that is not a live delivery
claim or permission to execute old work. S1.7 real-use acceptance remains open.

Original five stores are opened read-only. Backup capture uses a stable double
read, because the old stores offer no common transaction. Missing original media
cannot be reconstructed. No running terminal, live database, service, queue,
owner-signing key, provider or GitHub operation was touched.
