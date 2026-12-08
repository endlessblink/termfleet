# agentd

The new agent base (rebuild stage 1, plan task E-33). One small service that runs each agent through the official
Claude Code or Codex program on Noam's own subscription, keeps every conversation in the shared record
(`termcontrol/core`), and never freezes: each agent has its own record writer process and its own engine process,
and all waiting is async.

## Run

```bash
node agentd/server.mjs            # listens on 127.0.0.1:7340
```

- Agents: `~/.config/termfleet-agentd/agents.json` (example: `agents.example.json`, the story bot).
- Owner token: `~/.config/termfleet-agentd/owner-token` (created on first start, mode 0600).
- State and records: `~/.local/share/termfleet-agentd/agents/<id>/`.
- `AGENTD_CLAUDE_BIN` / `AGENTD_CODEX_BIN` override the engine programs (the tests use stand-ins).

## What an agent can do besides answering

Defined tools, not text tags (`tools-mcp.mjs`): `ask_owner` (a question card with options; his answer is the next
turn), `show_progress` (one plain line on the live status), `send_file` (shows a file from the agent's folders in the
chat).

## Kept rules from the old loop

Messages sent while it works go into one numbered next turn (T1). An engine that stops mid-turn runs once more,
told to check what was done (T7). He sees "קיבלתי" at once (T15). A failure is one plain Hebrew line with Retry (T18).
Queued work starts as soon as the turn ends (T19). No event for 10 minutes shows as stalled.

## Test

```bash
node --test --test-concurrency=1 agentd/test/agentd.test.mjs
```

Stand-in engines only: no AI calls and no account use.
