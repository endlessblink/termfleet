# Slice 1 history import

Private, read-only import. Registry reference: `termcontrol`.

Plan: capture all stores twice with stable fingerprints; sync the backup before
importing; allocate random ids in a durable manifest; submit each original row
through the isolated core writer; compare every stored row and both old views.
Keep unknown kinds and old statuses verbatim, without new delivery claims.
Original rows remain inside `payload.legacy.original`. The import view reads
only the new record and uses the existing pure request/question projections.
Screen integration must call `readImportedView(directory, manifest)` (or apply
`importedView` to the saved legacy rows). Raw core `/view` exposes the archival
envelopes, whose generic `waiting` bookkeeping is not the old delivery status or
an executable queue. No imported item grants owner approval or creates new work.
This adapter is part of the import contract; wiring the screen is S1.5's scope.

```sh
node --test termcontrol/core/import/import.test.mjs termcontrol/core/test/record.test.mjs
node termcontrol/core/import/verify-live.mjs
```

The live-copy check prints counts and a private manifest path, never chat text.
It creates a workspace under the system temporary directory, copies the old
health-coach_dev stores, imports into a private database, checks every row,
restarts the private core and repeats the import. No real AI calls or live
service changes. Never commit the copies, manifest or database.

The old stores have no shared transaction. Stable double reads prove an
overlapping quiet snapshot, not a transaction that never existed. Unknown kinds,
missing times/senders, duplicate old ids and unavailable attachment bytes are
flagged by source locator. Image counts cannot recover original pictures.
Malformed JSON fails closed. Re-runs use only the frozen snapshot; new activity
requires a separate reviewed import. Slice 1.7 and live switching are separate.
