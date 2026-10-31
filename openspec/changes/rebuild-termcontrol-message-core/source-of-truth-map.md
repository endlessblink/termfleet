# One source of truth: where the same fact lives in several places today (31 Oct, from the code)

Noam: "The several places is a total fail. The entire decision session was about consolidating everything into one source of truth. So this is happening across more domains." He is right. The rebuild (D1, D4, D6) already says: one record, one writer, every screen a view. Slice 2 work tonight patched the OLD stores instead (D85 said not to), so the Claude problem got fixed in seven places and was still broken in the eighth.

## Domain 1 — Claude / provider (the one that hurt tonight)
| Fact | Where it lives now | Writers |
|---|---|---|
| Plan usage (5-hour, weekly) | ONE home: provider-state.json (`usage.claude`); usage/claude.json is only the terminal status line's INBOX, ingested by the bridge when it reads (1 Nov); Codex rollout files read separately | the bridge only (ingests the inbox, writes each bot run's reading) |
| "Claude is limited / refused" | provider-health.json | bot runs, the launch guard |
| May Claude launch? | claude-latch.json, provider-policy audit.jsonl, owner-grant.json | launch policy, owner button |
| Which provider a bot uses now | bot.json: provider, active, fallback, sessions, providerSwitch, lastProviderSwitch, blocked | switch code, retry, update API, me by hand tonight |
| Which model | bot.json model + Codex models_cache.json + a list in code | picker, settings |
| Told at 80%/85% | usage-alerts.json | alert timer |
| What the meter shows | computed in usage-limits.mjs from the first and the Codex files | read only |
Seven stores, at least five writers, no one owner. Each tonight's bug was two of these disagreeing.

## Domain 2 — Noam's requests and their state
ledger.jsonl, one Obsidian note per request, the asks CLI state, dismissed list, owner-words.jsonl, sent.log, waiting-seen.json, the phone's own copy. (Plan: Slice 1 record + Slice 4 views.)

## Domain 3 — Helpers and what they are doing
helpers.json (per bot), helper-closures.jsonl, agent-status sidecar files (referenced in 55 source files), the daemon's live list, pane records, the bot's chat. (Plan: Slice 3.)

## Domain 4 — Bot settings and identity
One 98 KB bot.json with about 40 mixed fields (settings, switching state, held work, helper events, routines), plus groups, routines and folders in separate files. (Plan: Slice 1/2.)

## What changes in the plan (D96)
1. Provider state becomes ONE table in the record with ONE writer (the core) and one view that every screen, the launch decision, the alerts and the bot's switching read. The seven files above stop being sources; they are removed or become read-only exports.
2. No further fix to Domain 1 is made in the old files. The patches shipped tonight stay only until the table replaces them, and each is listed in S2.12 as something to delete.
3. Each domain above gets the same map row in its slice before its slice starts, so "several places" is found by reading, not by an outage.
