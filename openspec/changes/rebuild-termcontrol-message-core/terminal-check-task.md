Goal: Prove, on Noam's real setup, which parts of the terminal engine work and which are broken.
Task: Read-only reliability check of the TermFleet terminal engine (decision D9).

You are one agent on one piece of the TermControl rebuild. The plan is the single source of truth: read
/media/endlessblink/data/my-projects/ai-development/devops/termfleet/openspec/changes/rebuild-termcontrol-message-core/decisions.md
and coverage.md in the same folder first.

Scope: only the terminal engine (running shells, drawing their text, saving and restoring them, the desktop app around it). Not the chat, bots or status labels (other pieces).

Do:
1. For each issue listed under "D9 — terminal/desktop reliability check" in coverage.md, read the full issue in docs/issue-registry.json and decide: FIXED (with real proof), BROKEN (with a reproduction), or UNKNOWN (what would prove it).
2. Use the existing checks: npm run doctor, npm run verify:reboot-rehearsal, npm run verify:canvas-live, npm run verify:canvas-all, npm run verify:standalone-daemon, cargo test in src-tauri. Run them headless / under xvfb-run only.
3. Write the result to openspec/changes/rebuild-termcontrol-message-core/terminal-check.md: one row per issue (id, verdict, proof or reproduction, root cause if known). Commit only that file.

Hard rules:
- Never touch Noam's running terminals: no killing the daemon, no typing into panes, no closing terminals, no restarting the app. Copies and private virtual screens only.
- No headed browsers or windows on his screen. No real AI calls. Never push to GitHub.
- Do not fix anything in this task. Report only; fixes are planned from your report.
- When done, close your own terminal with: termfleet-team close self
