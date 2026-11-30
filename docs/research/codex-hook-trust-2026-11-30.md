# Research: Codex Hook Trust & Safe Startup Approval (`S2.101`)

Date: 2026-11-30

## How Codex Hook Trust Works
- When Codex starts in a folder with new or changed hooks (e.g., `.codex/` or workspace hooks), Codex pauses **before** opening a conversation session file and displays an interactive TUI menu (`Hooks need review — N hooks are new or changed`) with numbered options:
  1. `Review hooks`
  2. `Trust all and continue`
  3. `Continue without trusting (hooks won't run)`
- Because no conversation UUID exists yet during this pre-conversation window, ordinary `WriteAgentSession` input is refused by the session-identity boundary (`agent-input.mjs`).

## Safe Way to Handle It in TermFleet
1. **Never bypass the post-conversation input boundary**: `agentInputRequest` stays fail-closed for any pane without a verified conversation UUID (`termcontrol/test/startup-input-boundary.test.mjs`).
2. **Narrow pre-conversation startup boundary (`S2.106`)**: `WriteStartupMenuInput` in `src-tauri/src/startup_menu_input.rs` + `startupMenuInputRequest` in `termcontrol/bridge/agent-input.mjs` accept ONLY single navigation/choice keys (`1`–`9`, `\r`, `\n`, arrows, `y`/`n`) and ONLY when:
   - The terminal was launched by TermFleet (`launchProvenance.termfleetStarted`),
   - The provider process has NOT opened a conversation file yet, and
   - The live VT screen currently matches a recognised startup menu (`hooks-review` or `folder-trust`).
3. **Owner-controlled auto-approval policy**: `termcontrol/bridge/startup-policy.mjs` defaults to **OFF** and can only be enabled by Noam via `/api/startup-policy` (either for a single canonical project or all projects). When OFF, the menu is surfaced as an actionable question card (`startup-questions.mjs`) with stale-answer rejection (`startup-answer-freshness.test.mjs`).
