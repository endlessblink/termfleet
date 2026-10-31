# Proposal

## Why

TermControl keeps the same facts (messages, requests, questions, hand-offs, helper results, agent state) in many separate stores written by many parts, and decides delivery and agent state by guessing from screen text and text matching. Those copies drift apart, so the same failures returned 4–5 times in a week (silent bots, messages never recognized, lost helper results, stale questions, noise). Noam decided on 31 Oct to rebuild the base rather than patch it further. All decisions are in `decisions.md` (D1–D37); `coverage.md` maps every known problem to them.

## What Changes

- **BREAKING (internal):** one record in a SQLite database (append-only entries per conversation), written by one writer, replaces the separate chat, request, owner-word, question, hand-off and helper stores (D1). Old history is imported once, read-only.
- Agents report received / working / waiting / finished for each message id through their own hooks into a local outbox; nothing is inferred from screen or log text (D2, D6, D25).
- Every item carries a kind stamped at write time (D4); every waiting item has a visible state and reason (D7).
- Bots wake only on rows of an editable wake-rule list; everything else is shown to Noam at no token cost (D5, D8, D12).
- Every screen — phone chats, request list, desktop map cards, sidebar, Quest — is a view of the record (D3, D32, D34).
- Policy lists for prompts, launches and guards (D22, D24, D33); one terminal supervisor (D23).
- New chat app ships as a second link beside the old one; becomes default only after the real-use scorecard improves and Noam approves.

## Capabilities

### New Capabilities
- `conversation-record`: the single record of everything that happens in a conversation — items, ids, kinds, states, events, one writer, outbox, import of old history. Specified first (D10); all other capabilities build on it.
- `agent-events`: how terminal agents report message receipt and turn state into the record without guessing. (Spec follows after `conversation-record` is approved.)
- `bot-wake-rules`: the editable list deciding which record events wake a bot. (Follows.)
- `record-views`: every screen as a view of the record, keeping the Grok Bot look. (Follows.)
- `terminal-supervisor`: helper terminal lifetime, limits and launch policy. (Follows.)

### Modified Capabilities
- none (no capabilities are specified in `openspec/specs/` yet)

## Impact

TermControl bridge (`termcontrol/bridge/` — server, bots, delivery, ledger, sidecar readers), phone app (`termcontrol/app/`), agent status hooks (`scripts/termfleet-*-status-hook.mjs`), TermFleet CLIs that write chat or request files (`termfleet-team`, `termfleet-asks`), desktop status readers (`src/`). The terminal engine (daemon, PTYs, canvas drawing) is not changed; it is checked separately (D9, `terminal-check.md`).
