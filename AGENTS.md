# AGENTS.md — termfleet

termfleet is a terminal cockpit / multi-terminal operations workspace: a single
keyboard-first developer operations center. Terminals are the tactical work
surface; files, sessions, the canvas/operations map, and (planned) agents are
supporting instruments. Linux is the first release gate.

## COMPASS — read first (Noam, 14 Dec 2026)

`docs/COMPASS.md` (Hebrew) is the project's compass: the goal, the bot-reliability rules with how each is measured, the trust path before any real work moves to bots, and what is deliberately left flexible. It states *what must be true*, not how to build it. If a plan, task or older file (including `GOAL.md`) contradicts it, the compass wins and you ask Noam. Only Noam approves changes to it; propose, don't edit.

## FREEZE — in force since 24 Nov 2026 (Noam, button answer R-32404)

Noam approved a full freeze until the bot foundation is proven on ONE bot in his real chats.

- **No new features and no patches** outside the approved scope below. General terminal and map reliability fixes ARE allowed (D107).
- **Primary work:** Slice 1 of `openspec/changes/rebuild-termcontrol-message-core/tasks.md` (one bot, health-coach, living on the single conversation record) up to real-chat proof (S1.7).
- **The bots and the phone chat are the core product; terminals are the support layer under them** (Noam, 24 Nov).
- **One builder at a time** on the bot core. Builders are Opus sessions directed by the manager session; the manager does not build.
- **Design & updates (updated 28 Nov, D108/D110/D112):** Broader chat-screen design may advance in parallel with the foundation, but every visible screen change still requires Noam's approval of a specific design he was shown; his button press on a question card naming that design is that approval, never ask him to type one (D106/D110, R-35696, R-36453). Desktop app updates may promote automatically once all safety checks pass (D112).
- The freeze ends only by Noam's own words.

## Active Work Track — approved by Noam (28 Nov 2026)

Check `MASTER_PLAN.md` (or run `node scripts/plan-door.mjs status`) for live task status, active items, and owner claims—never assume status from this file. Follow this standing sequence:

1. **Plan & decisions:** Consolidated decisions live in `openspec/changes/rebuild-termcontrol-message-core/decisions.md` (`D107`–`D120`).
2. **Slice 1 (`S1.7`) before new features:** Prove `health-coach` end-to-end on the single conversation record in Noam's real chats (check `MASTER_PLAN.md` / `openspec/changes/rebuild-termcontrol-message-core/tasks.md` for live status).
3. **Reconcile Git branches and clean worktrees:** Merge/sync `codex/coach-single-record` and `codex/reliable-request-boundaries` with `main`, and prune stale worktrees from `.worktrees/`.
4. **Safe remote backup (explicit approval only):** Back up `main` to a private remote only after Noam's explicit confirmation (never push publicly).
5. **Staged refactoring of oversized files (after Slice 1 is closed):**
   - **Immediate rule (stop-the-bloat):** Do not add new features or logic into oversized files; any change touching one extracts one whole cohesive piece and deletes its old counterpart in the same change (no duplication).
   - **Order:** Core bot/chat layer first (`termcontrol/bridge/bots.mjs`, `termcontrol/app/index.html`, `termcontrol/bridge/server.mjs` — per the 16-piece map in `docs/handoffs/coach-slice1-report-2026-11-24.md`), then desktop support layer (`src/components/MagicCanvas.tsx`, `src/components/WorkbenchSidebar.tsx`, `src-tauri/src/pty.rs`, `src/stores/workspace.ts`, `src-tauri/src/commands.rs`).

### Parallel Lane Ownership (Noam, 28 Nov 2026 — DO NOT COLLIDE)
- **Antigravity owns:** (1) Pruning stale, clean, merged worktrees in `.worktrees/` (never touching `coach-record`), and (2) Desktop map & terminal reliability fixes in `src/` and `src-tauri/` (under D107).
- **Bot-core builder owns:** `termcontrol/` and `.worktrees/coach-record/` (Slice 1 / `S1.7`). Do not edit `src/` / `src-tauri/` map/terminal reliability or prune `.worktrees/` while Antigravity holds this lane.
- **Cross-agent coordination via `MASTER_PLAN.md` (Noam, 28 Nov 2026):** Before starting a task and right after shipping/finishing, check `MASTER_PLAN.md` and record your owner claim + progress note via `node scripts/plan-door.mjs note <id> "<agent>: ..."` / `status` (never hand-edit `MASTER_PLAN.md`) so agents never duplicate or overwrite each other's work.

## Task names are cockpit-visible — write them for non-developers

TermFleet's TASKS panel + header title show your task `subject`/`activeForm` (or
plan steps) to whoever is watching the cockpit — often non-technical. Write them in
**plain, everyday language**: no file names, code, flags, or jargon. Put the friendly
phrasing in a short present-continuous form (the title prefers it), e.g. "Cleaning up
messy terminal text" rather than "Suppress scrollback garbage (neutral floor)". This
costs no extra tokens — it's the same task you already record, just human-readable.

**Record plans/checklists as tasks, not just prose.** When you produce a plan,
checklist, or list of steps, create them with your task tool (Claude: `TaskCreate`) and
mark the active one `in_progress` — don't only write them in the chat. The cockpit's
TASKS panel mirrors the task tool, so a prose-only list does NOT show up there.

**Always keep exactly one task `in_progress` while you work.** The header title is
driven by your current task's present-continuous form. With no `in_progress` task, the
cockpit falls back to a guessed line from your last sentence — vaguer, sometimes a terse
status fragment ("All 71 pass."). So at the start of any non-trivial work, create a task
and set it `in_progress`; when you move on, complete it and start the next one. One plain,
present-continuous task active at all times keeps the title specific — for free.

Stack: **Tauri 2 + React 19 + TypeScript + Rust**, with a **headless-VT
(`alacritty_terminal`) grid rendered to an HTML canvas** as the desktop terminal,
and a **user-local Rust PTY daemon** (Unix-socket IPC) that owns PTYs
independently of the UI lifecycle.

Planning lives in `MASTER_PLAN.md` (the source of truth for task status). TC-017
(headless-VT + Canvas2D renderer replacing xterm.js) is DONE: the canvas renderer
is the production desktop default. The retired native GTK/VTE path (TC-014) has
been removed from the build — there is no `--features native-vte` anymore;
its source is preserved at git tag `native-vte-snapshot`. TC-018 (BiDi/Hebrew
nikud) and TC-015/TC-016 are TODO backlog.

## Starting another agent instance — use TermFleet, never tmux (FEATURE-64)

Any instance or helper terminal an agent starts for the operator must be a real,
visible terminal on the TermFleet map. Hidden tmux sessions and loose Konsole
windows are forbidden (they are invisible and die with uncommitted work).

```bash
termfleet-child spawn --provider <your own agent: codex|claude> --cwd <dir> --dropoff <abs path/HANDOFF.md>
termfleet-child spawn --provider claude --cwd <dir> --task-file prompt.md --title "card name"
termfleet-child status        # app running + listening?
```

Helper (caller keeps running, a new card is added) = `--task` / `--task-file`.
Handover (the caller's own card is replaced) = `--dropoff` of the caller's own
HANDOFF.md only; a file that does not read like a handoff starts a helper instead.
A handover always continues in the same agent you are (Codex stays Codex, Claude stays
Claude); the command enforces it.

- Works inside a pane (linked as that pane's child) and outside (top-level instance).
- Long text goes through `--task-file`, never argv. Prints JSON with `childPaneId`.
- Fails fast (exit 3) and says why; starts the app via the approved launcher if closed.
  `--help`/`--version` never start the app.
- Limits: 8 children per parent, 6 spawns/minute. Do not spawn recursively unasked.
- The app polls `child-requests/` every 1.5 s and writes a `.listener` heartbeat the CLI
  checks; the poller is ON by default (opt out: localStorage
  `termfleet.experimental.helperTerminals` = "0"). It was previously opt-in, which made
  spawns time out silently.
- lean-ctx shell allowlist: `lean-ctx allow termfleet-child` once. Skill: `/spawn-on-termfleet`.
- Context handover advice is OFF by default (Noam's rule, 7 and 23 Oct 2026: no handover or successor unless he asks); `TERMFLEET_CONTEXT_HANDOFF=ask|auto` turns it on (threshold 25%).

## The agent is the manager and the gate to all work — ALWAYS (Noam, 7 Nov 2026)

Noam talks to the bot agent; it routes the work and answers for it. It must never leave him guessing. Rules (research: Nielsen response-time limits, Anthropic multi-agent research system, agent-waiting UX; each is testable):

1. **Acknowledge fast.** Every message gets a visible reply or "working" signal within ~1 s.
2. **Over ~10 s, show real progress.** A bare spinner is only fine under 10 s; longer waits show a step, a count, or a time range.
3. **Say the plan before delegating.** One plain line: what is handed to whom, and what "done" looks like.
4. **Update on every state change** (started, blocked, finished, failed), plus a quiet heartbeat only if nothing changed for a while. Never two identical updates; never one per tool call.
5. **Waiting always says three things:** what we wait for, whether it is the machine or Noam, and about how long (a range, e.g. "about 2-4 min"). When the estimate slips, say so and give the new one. Never show a time you cannot back.
6. **"Where we stand" is always answerable instantly,** from state the system holds (done / running / waiting / blocked and the one next step), without waiting on any helper.
7. **Escalate only what needs Noam, as one concrete question** with the options, the default, and what happens if he does not answer. His wait is shown first.
8. **Outcome first.** A finish message leads with the result (done / not done / what changed), then evidence, then open items. The agent's real answer is in plain view in the chat, never behind a fold or a placeholder.
9. **Status matches reality.** Never say "working" unless a process is live; prefer an honest "stalled" over fake progress. Never say "done" from a helper's claim without checking.
10. **Quiet by default.** Calm one-line replies; colour only for "needs you". Noise buries the one message that matters.

Failure modes to guard: silence after delegating; noise; fake progress; buried or vague questions; stale or optimistic summaries. Tasks S2.58-S2.66 in MASTER_PLAN.md build this from the ground up.

## Cross-agent board authority

TermFleet's repository-local `MASTER_PLAN.md` remains the implementation backlog for the TermFleet codebase. It is **not** the canonical list rendered by the cross-agent Kanban feature.

For `FEATURE-12` and every TermFleet surface described as the canonical agent board, canonical list, shared queue, agent task list, or cross-agent Kanban, the sole authority is:

the `MASTER_PLAN.md` inside the `agent-ops` checkout the operator configured as
`agentOpsRoot` (see the Configuration section of `README.md`). The absolute
location is machine-specific and must never be hardcoded.

Mutations must use the `agent_ops.py` beside that plan file. FlowState is a separate personal task/planning system; the Life-Boat release matrix and repository-local plans are project backlogs. Never substitute any of them for the `agent-ops` queue, and expose the active source identity in runtime verification so an incorrect backend cannot look successful.

Keep `agent-ops` as an independent project and service boundary. TermFleet may contain a thin typed client, UI, dispatch logic, and execution metadata, but must not vendor, fork, copy, or reimplement the canonical queue. The initial transport may be the versioned JSON CLI behind typed Tauri commands; keep it replaceable by a local daemon and prove the installed app is using the external authority.

## Build & run

First Rust build compiles from scratch and can OOM-`Killed` under memory pressure.
Normal operator use and acceptance testing are dock-only. Never ask the operator
to run a development launcher or a terminal command to pick up a fix. Build and
promote the immutable release, then verify the actual dock-launched app.

```bash
npm install
npm run release:install        # build and atomically promote the dock release
npm run verify:installed-release
npm run build                  # frontend only: tsc && vite build
npm run review                 # browser-only preview on http://127.0.0.1:5177
```

Development launchers are internal troubleshooting tools only; they are never
the user handoff or acceptance surface. The desktop terminal is always the
Canvas2D renderer.

Rust-only compile check (non-interactive, no display needed):
```bash
cd src-tauri && CARGO_BUILD_JOBS=1 cargo check
```

Reset persisted layout/theme from the command bar with `Reset layout`.

## Automatic regression protection

- Every agent must review the unified issue control system before starting work
  on a bug, repeated failure, behavior correction, or risky fix:
  `npm run issues -- check`, then `npm run issues -- list` and `show` the
  matching record. Create a record with `npm run issues -- create` when no
  matching issue exists; link it to the regression matrix when applicable.
- Every agent must update the issue record while working: move its lifecycle
  state with `transition`, record fresh proof with `evidence`, and leave the
  next action current. Do not resolve an issue until the required evidence for
  its failure surface is recorded; partial or source-only proof remains
  `verifying`.
- For every bug report, behavior correction, repeated failure, or risky fix,
  automatically apply `.agents/skills/termfleet-regression-planner/SKILL.md`
  before changing production code. The user never needs to name the skill.
- For every cockpit screenshot or audit that calls a Task label vague, meta-process,
  or unusable, also apply `.agents/skills/termfleet-task-label-quality/SKILL.md` and
  add the reviewed example to the quality matrix and a focused regression.
- Before declaring changed behavior complete, committing, pushing, or merging,
  automatically continue with
  `.agents/skills/termfleet-regression-verifier/SKILL.md`. Do not ask the user to
  invoke it or start a new session.
- If repo-local skill discovery is unavailable on an agent surface, read and
  follow those two files directly. Missing discovery must not make regression
  protection manual or optional.

The issue control system is documented in `docs/issue-system.md`; it is the
required operational layer for bugs, while `MASTER_PLAN.md` remains the project
backlog and the external `agent-ops` queue remains the shared cross-agent task
authority.

## Verification scripts

Verifiers force the canvas renderer + split mode via `VITE_*` env overrides
(`VITE_TERMINAL_RENDERER_MODE=canvas2d`, `VITE_WORKSPACE_MODE=split`,
`VITE_WORKSPACE_RESET_STATE=1`) so persisted localStorage can't silently turn
release evidence into an xterm/map smoke. Prefer these over ad-hoc checks.

- `npm run verify:canvas-live` — live desktop canvas attach/input/reflow + real TUIs (vim/htop/tmux), strongest end-to-end proof
- `npm run verify:canvas-all` — Playwright pixel checks (renderer, grid-diff, keymap, resize, selection, box-glyph)
- `npm run verify:daemon-latency` — backend-only daemon/PTY latency (p95 ~1ms)
- `npm run verify:standalone-daemon` — daemon-owned PTY restart/reattach smoke
- `npm run verify:map-terminals`, `verify:terminal-rendering`, `verify:typography` — source-contract checks
- `cargo test` (in `src-tauri/`) — Rust PTY/daemon unit tests

## Architecture

Frontend (`src/`):
- `components/Terminal.tsx` — terminal pane; routes to `TerminalCanvas` (headless-VT + Canvas2D) on desktop, xterm.js fallback in browser
- `components/TerminalCanvas.tsx` — production desktop terminal: Canvas2D renderer over the Rust grid (`grid_*` commands), hidden-textarea input
- `lib/gridSnapshot|gridDiff|gridBuffer|fontAtlas|gridRenderer|keymap|selection|boxGlyph.ts` — the canvas renderer pipeline (decode/apply/draw/input)
- `components/MagicCanvas.tsx` — strategic operations map (canvas of live terminal nodes)
- `components/WorkbenchHeader.tsx` — top command/context bar + command menu
- `components/SplitPane.tsx`, `WorkbenchSidebar.tsx`, `DockRail.tsx`, `StatusBar.tsx`, `FileExplorer.tsx`
- `hooks/usePty.ts` — PTY transport (browser | tauri | daemon); input via one-way event → Rust worker → persistent Unix stream
- `stores/workspace.ts` — Zustand store; tabs, splits, canvas nodes, persistence, renderer/workspace mode
- `lib/types.ts`, `lib/terminalLatencyTrace.ts`

Backend (`src-tauri/src/`):
- `pty.rs` — `PtyManager`, bounded scrollback with monotonic byte offsets
- `daemon.rs` — user-local Unix-socket daemon: owns detached PTYs, stdio bridge, input streams
- `commands.rs` — Tauri command surface (daemon_*, pty_*, fs_*) + daemon input worker
- `vt_grid.rs` — `GridManager`: alacritty-backed grid, binary dirty-diff wire format
- `native_terminal.rs` — legacy capability probe; always reports the native pane as unavailable (retired)

Key docs in `docs/`: `terminal-cockpit-design-contract.md`,
`recoverable-terminal-architecture.md`, `terminal-transport-failure-recovery.md`, `visual-qa-review.md`.

## Design work

Future UI redesigns must use the `design-taste-frontend` skill before editing.
Treat screenshots that feel crowded, horizontally scrolling, chip-heavy, or
noisy as product-quality failures, not cosmetic polish. Preserve existing
behavior with focused regressions, but redesign the control surface with the
skill's dashboard constraints: restrained density, no generic card overuse,
clear icon/action hierarchy, and no hidden horizontal scrolling for primary
controls.

## Hard constraints (learned — do not relitigate)

- **No optimistic local echo and no PTY echo suppression.** Explicitly rejected in
  TC-014. It breaks password prompts, SSH, readline, bracketed paste,
  alternate-screen TUIs, and control keys. Latency is solved with measured
  key-to-render instrumentation + the headless-VT/canvas renderer, not by faking echo.
- **The headless-VT + Canvas2D renderer is the production desktop terminal**
  (TC-017): Rust owns the grid via `alacritty_terminal` (fed by the daemon),
  emits binary dirty-diffs, React draws to an HTML `<canvas>`. It is the default
  on desktop (`auto`/`canvas2d`). xterm.js is ONLY the browser-preview fallback;
  `web-xterm` forces it on desktop as an escape hatch. Native GTK/VTE (TC-014)
  is a retired, removed dead end — do not reintroduce it; snapshot at git tag
  `native-vte-snapshot`.
- **Renderer is Canvas2D, NOT WebGL** (WebKitGTK DMA-BUF/WebGL is unstable). Font
  atlas + `drawImage`; box-drawing via `fillRect`; HiDPI via `devicePixelRatio`.
- **The daemon owns PTYs**, not React mounts or Tauri window state. React unmount
  must detach, never kill — only explicit close (`closeTerminalSession`) destroys.
- **Never write transport errors into the terminal buffer.** `[pty write failed]`
  / `[pty read failed]` are runtime state → `failed` status + console, not terminal
  output. `verify:map-terminals` enforces this.
- **The canvas terminal is a plain DOM `<canvas>`**, so it pans/zooms with CSS
  transforms — it works identically in split panes and on the zoom/pan map.
- Typography: non-terminal UI uses Rubik via `--font-ui`, weights 300/400/500
  only; monospace is reserved for the terminal buffer. `verify:typography` enforces.

## Agent session recovery is PER-PANE, not per-folder (learned)

- Every map terminal node is its OWN distinct agent conversation. Users routinely
  run several separate codex/claude chats in the SAME project folder (e.g. three
  different `bina-ve-ze` conversations). Never collapse nodes by cwd.
- The durable key is the pane's `runtimeSessionId = terminal-<tabId>-<paneId>`
  (`Terminal.tsx`). It is stable across reopen, daemon recycle, and reboot.
- Each pane's live conversation id is captured per-pane in
  `~/.local/share/terminal-workspace/agent-status/pane-*.json` (`paneId` field ==
  runtimeSessionId, `sessionId` == provider conversation uuid) by the codex/claude
  status hooks — for HAND-STARTED agents too, not only agent-button launches.
- To restore/resume a node, use ITS pane's `sessionId`: `codex resume <id>` or
  `claude --resume <id>`. NEVER use agent-fleet's cwd-keyed "last" snapshot for
  per-node restore — `pin="last"` keeps only the newest chat per folder and
  silently loses the others.
- Daemon cold-restore (`pty.rs plan_agent_restore`) only resumes sessions tagged
  `recovery_kind = AgentTerminal`; a session with no manifest cold-restores as a
  plain shell (scrollback replay only, no resume). TC-054 gap: hand-started agents
  are not tagged yet — see `docs/tc-054-agent-autoresume-design.md`.
- Never run the SAME conversation id in two live panes at once — it corrupts the
  rollout/session file. One live pane per conversation.

## Build / commit hygiene

- Each completed task records build/test commands + screenshot evidence in
  `MASTER_PLAN.md` before being marked DONE.
- Update `MASTER_PLAN.md` status when finishing a task (this repo uses it as the
  task board, integrated with Watchpost).
- The repo has its own fresh git history; full prior history and the retired
  predecessors live in the `cc-linux-enhancments` monorepo / claude-mem.

## Runtime truth — READ FIRST

`docs/runtime-truth.md` is the canonical page on how TermFleet actually runs:
the authoritative state source (the daemon, not the saved session files), why a
promoted release does not reach the terminals until the daemon is stopped, where
every log lives, and the agent resume rules. Read it before diagnosing a
restore, freeze, or "the fix didn't take" report.

## "Fixed" means fixed in Noam's real chats — ALWAYS (2026-10-31)

Tests passing never makes a TermControl fix "done". Noam: "how can we make sure that it will never be based on only tests passing". Before and after every ship, run `python3 scripts/real-use-scorecard.py --since <time>` on the live bot chats (read-only) and compare equal windows. Report the change in what Noam would have hit (silent bots, slow answers, results that never reached him, failed hand-offs, errors). A fix is "done" only when the scorecard shows that failure gone in real chats after the ship; until then say "shipped, not yet proven".

