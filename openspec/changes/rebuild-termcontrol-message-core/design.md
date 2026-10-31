# Design

## Context

See proposal.md (why) and decisions.md (Noam's decisions D1–D37). Today the TermControl bridge (`termcontrol/bridge/server.mjs`, `bots.mjs`, `delivery.mjs`, ledger and sidecar readers) and several CLIs write chat, request, question and helper state into separate files; the phone app (`termcontrol/app/index.html`, ~6,000 lines) and the desktop (`src/`) each derive state from those files and from screen text. Agent status hooks (`scripts/termfleet-claude-status-hook.mjs`, `termfleet-codex-status-hook.mjs`) already fire on SessionStart, UserPromptSubmit, PostToolUse, Notification and Stop, but write per-pane sidecar files that readers interpret.

## Goals / Non-Goals

**Goals:** one record and one writer; events from agents instead of inference; screens as pure views; token cost only where judgment is needed; a side-by-side trial judged on real chats.

**Non-Goals:** changing the terminal engine (daemon, PTYs, canvas drawing) — it is checked under D9 and fixed separately at its root; changing the visual style beyond the approved targeted areas.

## Decisions

1. **Record storage: one SQLite database (D48), changed only by the writer.** Entries, attachments, approvals, policy lists and derived states are tables; ids are unique keys, so duplicates are refused by the database; every change is one transaction (all or nothing); WAL mode lets every view and agent read a consistent state while the writer writes. Backup is a copy of one file. *Rejected:* append-only JSON files per conversation (the first draft) — no transactions or uniqueness, and it repeats the many-files problem that caused drift.
2. **The writer lives in the TermControl service as its own module with a single-process lock.** CLIs and hooks never open record files; they submit to the writer (local socket/HTTP) or, when it is down, to the outbox. *Alternative:* a separate daemon. Rejected: one more process to supervise; the service already owns the phone and bots.
3. **Outbox: one small append-only file per reporting process, drained in order by the writer**, with source+event id making redelivery idempotent (D6). Hooks only append and exit (D25).
4. **Message id marker:** a short, fixed-format marker appended to delivered text; the prompt-submit hook extracts it. No instruction blocks are injected (D12).
5. **Wake rules, guard rules, prompt policy, launch policy are four data files** validated at load; a bad file is refused as a whole and the previous version stays active (D8, D22, D24, D33).
6. **Side-by-side trial:** the new screens are served at a second path by the same service, reading the live record; the old screens keep reading the old stores until switch-over. During the trial the writer also mirrors entries the old screens need, so both stay usable; the mirror is deleted at switch-over.
7. **Import:** a one-time importer turns old stores into entries (kind legacy-unknown where the source cannot tell), with a backup and a count check against the old views (same open requests, same unanswered questions).

## Risks / Trade-offs

- [Two apps during the trial can confuse Noam] → the new link is clearly named; the scorecard runs on both.
- [The mirror for old screens is itself a second writer] → it is one-way from the record, owned by the writer, and removed at switch-over.
- [Hooks missing on some agents] → they show "unknown", and hook health is visible (D25), never guessed.
- [A big rebuild takes time while the old app stays broken] → old app gets emergency fixes only (Noam's rule); each piece ships to the trial link as soon as it works on real chats.
- [Plan coverage on paper is not proof] → every requirement scenario becomes a test, and each piece is judged by the real-use scorecard before switch-over.

## Migration Plan

1. Build the record, writer and outbox; run the importer on a copy; compare counts.
2. Connect hooks and CLIs to the writer (old files still written by the mirror).
3. Ship the new chat and views at the trial link.
4. Run both for several days; compare scorecards.
5. With Noam's approval, switch the default link, stop the mirror, keep old stores read-only as backup.
Rollback at any step: switch the link back; the old stores are untouched until step 5.

## Open Questions

- Exact memory ceiling for the service (D35) — set from a measured baseline during step 1.
- Specs still to write for bot behaviour (D16, D17, D21, D26, D28, D29) and for service/release/phone extras (D27, D35, D36, D37); they build on the approved record and do not change it.
