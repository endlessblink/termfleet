# Slice 1 integration

**Source integration implemented; live Slice 1 remains in_progress.** Nothing in
this change ships a release, starts a live trial, or changes a terminal. Registry
reference: `termcontrol`, runtime surface: `termcontrol-web`. Only the fixed
`92e6640f5c55` / `health-coach_dev` identity can transfer.

## What is wired

The bridge mounts the authenticated `/app/trial/` screen and
`/api/trial-chat/` routes after its existing identity check. The normal same-site
write guard still applies. With no saved `on` switch, construction starts no
core or provider and message writes refuse. The immutable release builder
builds the screen from the archived commit before freezing the release.

`TC_TRIAL_DIR` selects one private, provisioned record; without it the gateway
uses its configuration directory's `trial-health-coach` child. Never place a
production record inside an immutable release. The core listens only on its
private Unix socket; only the signed-in gateway exposes the conversation.

The runtime verifies the imported history and exact owner/source identities
before opening its one runner. It supervises its own core child, bounds its
heap, and restarts that child after an observed exit. It refuses a borrowed
writer, an unclean worker marker, or a changed import identity. It preallocates
16 distinct helper identities; exhaustion refuses another helper rather than
reusing an identity. The default proof checker refuses unverified evidence.

The switch persists each transfer phase under a kernel lock. `on` refuses busy
work, queues, pending admissions/steers, enrolled unclosed helpers, or
unverifiable identity. Start takes a fresh consistent history copy, imports and
checks its manifest before and after a private core restart, and retains earlier
trial records. Historical helper results stuck in `observed` are visible imported
items with their recorded attribution. Only after verification are their old
rows marked `moved`, with the new item id and retained record location. Unrelated
pending handoffs remain blockers. It saves exact old bot settings, archives
through the existing removal procedure, verifies exclusion, and only then admits
new messages. Copy progress and every refusal reason appear beside Start. The old store blocks this id while transfer is in
progress; every other bot remains available. The adapter never closes a terminal.

`off` first blocks ingress, drains/stops owned direct processes, reconciles
interrupted work as held/failed, observes the private writer's exit, restores
the old directory and exact bot/routine/watch settings, then verifies exclusive
old ownership. New trial history stays retained in the private record. It is
not copied into the old chat: returning the old screen to the new record is
separate read-adapter work. Known archive audit entries remain in old history.
Only exact audit rows written by the trusted transfer are excluded from an
individual copy's history boundary. A change during copying refuses; a change
since an earlier trial is included in the next fresh copy. Before mutating old
storage a synced private backup is retained. Failed Start stops and reconciles
its private worker, stages and verifies the old directory, then restores it and
this bot's routine rows. If reconciliation cannot be proved, both paths stay
closed for explicit recovery. Returning after a successful Start preserves the
old `moved` dispositions; it never silently reopens those results. Repeated
on/off and interrupted return are tested. The owner's chat Stop remains a durable conversation
stop, distinct from switching ownership off.

An unclean gateway/worker exit is deliberately a recovery gate: a dead gateway
PID alone cannot prove that all detached provider children exited. Reconcile
the exact owned children using trusted evidence before clearing the marker.
Do not delete a marker merely to make `on` or `off` pass.

## Planner procedure — not executed here

First reconcile other agents' work and obtain a clean, reviewed release commit.
Do not build from this shared dirty checkout. Read `docs/runtime-truth.md`,
verify the actual loaded service and gateway identity, and establish equal
before/after scorecard windows. The commands below are for the planner after
the relevant release/trial authorization, not evidence of a live trial.

1. With the old bot idle and all its helpers verifiably closed, record the
   pre-ship scorecard (substitute the agreed local timestamp):

   ```sh
   python3 scripts/real-use-scorecard.py --since <window-start> --until <window-end>
   ```

2. Create a private, durable parent, then import directly into its final
   location. Resolve the old paths from the loaded gateway configuration;
   defaults are shown, but are not current-runtime proof. The command prints
   only a verification receipt and final directory, not chat contents. It
   checks exact replay after core restart and starts no AI provider.

   ```sh
   mkdir -p -m 700 "$HOME/.local/share/termfleet/termcontrol-trials"
   node termcontrol/trial-control/prepare-history.mjs \
     "$HOME/.local/share/termfleet/termcontrol-trials" \
     "$HOME/.config/termcontrol/bots/92e6640f5c55" \
     "$HOME/.local/share/termfleet/requirements/ledger.jsonl" \
     "$HOME/.config/termcontrol/owner-words.jsonl"
   node termcontrol/trial-control/provision.mjs <receipt-directory> <verified-bot-working-directory> claude sonnet
   ```

   Do not copy/move the finished SQLite record: attachment paths and the
   private workspace's inode-bound provenance refer to this final directory.
   Long Unix-socket paths refuse explicitly. Start creates a fresh verified sibling record when the old chat has changed;
   the initial record supplies the reviewed runtime settings and private parent.
   No history boundary is refreshed by hand. Provision is journaled, excludes a live writer, and
   can resume only the same pending transaction.

3. Configure the existing gateway service's `TC_TRIAL_DIR` to the exact receipt
   directory, preserving its other settings and secret references. Then use
   the reviewed release command (requires a clean tree):

   ```sh
   node scripts/tf-release.mjs ship --yes
   node scripts/tf-release.mjs status
   ```

   Read back the actual service/release identity and the authenticated
   `https://<gateway-host>/app/trial/`. The screen assets must load, and writes
   must still refuse while off. A health response alone is insufficient.

4. The signed-in caller supplies `TC_TRIAL_COOKIE` through the approved private
   channel; this command never reads auth storage or prints the cookie. Set
   `TC_TRIAL_GATEWAY_URL` to the same HTTPS gateway origin. Before Noam's
   explicit trial approval, run only `status`. After approval:

   ```sh
   node termcontrol/trial-control/cli.mjs status
   node termcontrol/trial-control/cli.mjs on
   node termcontrol/trial-control/cli.mjs status
   ```

   Require `mode:on`, `enabled:true`, `source:record-core/1`, old-folder absence,
   archived-folder presence and old-send refusal. Check the real signed-in
   phone URL, exact imported history/pictures, one new message/reply, helper
   behavior and Stop. Repeat the real-use scorecard with an equal observation
   window. Until those pass, report **shipped, not yet proven**. D44's genuine
   reversible dismissal/Undo is still open and must not be silently waived.

5. Undo the trial before undoing the release:

   ```sh
   node termcontrol/trial-control/cli.mjs off
   node termcontrol/trial-control/cli.mjs status
   # Only if release rollback is also needed, after verified mode:off:
   node scripts/tf-release.mjs rollback --yes
   ```

   Require `mode:off`, `enabled:false`, no private owned processes, restored
   old directory and exact settings, old-only admission, and retained new
   record. A switch refusal leaves ingress closed and needs inspection; do
   not improvise by restoring old ownership while a new worker may exist.

## Verification

See [EVIDENCE.md](EVIDENCE.md) for the parent comparison and final focused run.
Private tests use synthetic accounts/history and fake providers, never Noam's
running chats or terminals. Headless browser checks do not constitute phone,
production, real-provider or real-use scorecard proof.
