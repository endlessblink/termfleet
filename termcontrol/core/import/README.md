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

## Retaining an approved trial import

The default `workspace()` stays temporary. For a separately authorized trial,
create its workspace directly in its final private storage location:

```sh
install -d -m 700 "$HOME/.local/share/termfleet/termcontrol-trials"
node --input-type=module -e 'import {workspace} from "./termcontrol/core/import/snapshot.mjs"; import {homedir} from "node:os"; import {join} from "node:path"; console.log(workspace({parent:join(homedir(),".local/share/termfleet/termcontrol-trials")}));'
```

Run from the checkout. The second command prints the newly allocated final
directory; set `TC_TRIAL_DIR` to that exact path for provisioning and the gateway.
It creates no import and starts no service. The supplied parent must already
exist, belong to the current user, have mode 0700 and resolve without symlinks.
Its generated child keeps the `termcontrol-import-` prefix and private marker.
Provisioning refuses paths exceeding Linux's Unix-socket limit, including the
runner control socket; choose a shorter final parent if it reports
`PRIVATE_IMPORT_PATH_TOO_LONG`.
The marker records the exact parent and workspace paths, device, inode and owner;
copying a marker, moving the directory or replacing its parent fails closed.
Unmarked arbitrary locations remain refused. Version-1 markers remain valid only
inside the configured system temporary directory.

The planner then uses the existing functions **at that returned directory**:
`capture({directory,botDirectory,ledgerFile,ownerWordsFile})`, followed by
`prepare({directory,backup,botId})`, `importItems(directory,manifest)` and
`verify(directory,manifest)` against its supervised private core. Capture and
importing live history still require the trial's separate identity/ownership
and authorization gates. This option does not authorize those operations.

Do not move a completed workspace or copy its database elsewhere. Attachment
entries intentionally retain absolute locations inside the original workspace.
Keep the complete workspace, backup, manifest and blobs together at the final
path, including after trial-off. Its generated capabilities remain private.

`node --test --test-concurrency=1 termcontrol/core/import/import.test.mjs`
also tests explicit durable storage outside the configured temporary directory,
unsafe-parent/marker refusals, and a synthetic import with actual picture bytes,
idempotent replay, core restart and unchanged attachment readback at the final
path. It does not copy live data or start the live trial.
