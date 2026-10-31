# Where the plan was fitted to what already exists (self-review, 31 Oct)

Noam: "how do I know that you haven't followed that habit anywhere else?" He can't from my word. This is my own pass with one question per decision: is this the right base, or was it shaped around today's code to keep the change small? An independent reviewer repeats it (see end).

| # | Plan item | Fitted to existing? | The base alternative |
|---|---|---|---|
| F1 | Messages reach terminal agents by typing text into the terminal, with an id marker added (agent-events spec) | YES — today's way; it is why messages sit in input boxes, need markers, and come back "NOT delivered" | Bot-started helpers run through the agents' own programmatic interfaces (Claude Agent SDK / `claude -p` stream, `codex exec` / app-server), which return structured events with ids; typing into a terminal stays only for terminals Noam drives by hand |
| F2 | Wake rules, prompt policy, launch policy, guards are "four data files" (design #5) | YES — files again, after deciding on SQLite | Tables in the same SQLite database, changed through the writer, with history |
| F3 | Hooks write to a local outbox of files (D6, design #3) | PARTLY — files because today's hooks write files | Hooks write straight into a small SQLite outbox table (SQLite handles several processes safely); the writer drains it |
| F4 | The writer lives inside today's TermControl service (design #2) | YES — the service is one of the three overloaded files that broke most | A small separate core service that only owns the record; the phone/bot service becomes a client of it |
| F5 | During the trial the writer mirrors entries into the old files (design #6) | YES — keeps a second copy so the old app keeps working | Old app reads through a thin adapter from the record, or old app is frozen read-only during the trial; no mirror |
| F6 | New chat app technology not chosen | RISK — would default to today's single 6,000-line page | Build the new screens as components (React, as the desktop already uses), shared by phone and desktop |
| F7 | Usage readings come from the status-line file (D11) | YES — the file that went stale for 3 days | Read usage from a source that does not depend on a status line being on screen (provider's own usage reporting in each run's output), recorded with its time |
| F8 | Agent state from hooks only (D2) | OK — vendor-supported events; combined with F1, hooks matter only for hand-driven terminals | — |
| F9 | Keep the terminal engine (D9) | OK — decided by Noam, checked for real first | — |
| F10 | Obsidian copies of requests and complaints (D49, D50) | OK — one-way copies from the record | — |

Next: an independent reviewer (fresh agent, not me) applies the same question to all decisions D1–D61 and the design, and lists anything I missed.
