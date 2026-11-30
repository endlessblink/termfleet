# TermFleet Built-In Plugin Architecture — Complete Handoff & Blueprint

Date: 2026-11-30
Owner: Noam
Status: Phase 0 (Plugin Registry + Settings UI) and Phase 1 (`quests` pilot) BUILT & VERIFIED; ready for Phase 2 (`master-plan`) -> Phase 3 (`agent-providers`) -> Phase 4 (`termcontrol`).

---

## 1. Current Baseline (Live & Verified as of 30 Nov 2026)

- **Repo**: `/media/endlessblink/data/my-projects/ai-development/devops/termfleet`
  - Branch `codex/reliable-request-boundaries` & `main`: **`bb803017`**
  - `.worktrees/coach-record` (`codex/coach-single-record`): **`bb803017`** (clean, synced)
- **Live Installed Releases**:
  - Desktop app: `ccb93427047f-c5144310120b-e1ffc558aa61-eea2fd87a10a` (`/home/endlessblink/.local/bin/termfleet`)
  - TermControl bridge: `unify-bb803017a4` (`private-check` 1,039/1,039 passed, 4,095 whole suite, 66 known failures)
- **MASTER_PLAN.md & Watchpost**: **172 / 172 Done** (`0` open, `0` in progress, `0` review).
- **Standalone `master-plan` Plugin Repo**: `/media/endlessblink/data/my-projects/ai-development/productivity/master-plan`
  - Pushed to `https://github.com/endlessblink/master-plan` (`master` at **`92bf62d`**, v2.0.0)
  - Contains `board/` (zero-dep SQLite multi-agent coordination board), `skills/board/SKILL.md`, 100/100 passing standalone tests, and full install guide.
  - **Single Source of Truth Rule**: Do NOT fork or diverge `tools/master-plan-board/` inside TermFleet; `endlessblink/master-plan` is the canonical source for the board code.

---

## 2. Owner-Approved Architecture Decisions (Locked via `/grill-me`)

### Decision 1 — Plugin Model: Built-In Core Plugins (Obsidian Core Plugins Model)
- All plugins live **inside the `termfleet` monorepo** under `src/plugins/<plugin-id>/` (no third-party untrusted runtime loading, no multi-repo version hell).
- Plugins are **lazy-loaded** (`React.lazy` / dynamic `import()`) so disabled plugins render zero UI and register zero background timers/listeners.
- Users toggle plugins ON/OFF from a dedicated **Plugins** section in TermFleet Settings.

### Decision 2 — Core vs. 4 Built-In Plugins Boundary

**Core (Always ON — small, fast, rock-solid):**
- PTY Daemon & VT Grid (`src-tauri/src/daemon.rs`, `pty.rs`, `vt_grid.rs`, `grid_commands.rs`)
- Terminal rendering & splits (`TerminalCanvas.tsx`, `Terminal.tsx`, `SplitPane.tsx`)
- Spatial terminal map (`MagicCanvas.tsx`, `CanvasNodeView.tsx`, `MapMinimap.tsx`)
- Workspace / project basics & command palette (`Ctrl+K`)

**4 Built-In Toggleable Plugins (`src/plugins/`):**
1. **`quests`** *(Pilot #1 — smallest & cleanest)*
   - Owns: `GamificationPanel.tsx`, quest timer/beam/store hooks, header quest button.
2. **`master-plan`** *(Pilot #2 — includes per-project toggle)*
   - Owns: `ProjectPlansBoard.tsx`, `ProjectPlansBoardCard.tsx`, `WhoWorksOnWhatPanel.tsx`, `CanvasNodeTaskBindingModal.tsx`, `TerminalBodyTaskSidebar.tsx`, and project-level activation of `master-plan-board` (`floor on/off`, `agent codex|antigravity|claude on/off`).
3. **`agent-providers`** *(Phase 3)*
   - Owns: Claude / Codex / OpenCode integration layer, `NewAgentTerminalDialog.tsx`, `CanvasNodeAgentCockpit.tsx`, `AgentProviderIdentity.tsx`, `AgentSleepPanel.tsx`, `TokenBudgetIndicator`, `model`/`effort` launch controls.
4. **`termcontrol`** *(Phase 4)*
   - Owns: Remote phone & bots UI (`BotsSidebarSection.tsx`, `AgentsView.tsx`, `AgentOperationsBoard.tsx`), startup questions UI, and optional connection to the `termcontrol/` bridge.

### Decision 3 — Control Scope & Defaults
- **Global toggle** for all 4 plugins in TermFleet Settings (`enabledPlugins` persisted in user settings).
- **Per-project toggle ONLY for `master-plan`** (controls whether `master-plan-board` git floor & agent hooks are enabled for a specific repository — never silently installs git hooks on repos Noam did not opt into).
- **Migration-safe defaults**:
  - Existing users (detected via existing workspace state) default to **all 4 plugins ON** so nothing disappears unexpectedly.
  - Fresh installs default to **`agent-providers` ON** and the other 3 opt-in (clean terminal map first).

---

## 3. Recommended Plugin Contract (`src/plugins/`)

Keep the contract intentionally minimal and typed (no over-engineering):

```ts
// src/plugins/types.ts
export type BuiltInPluginId = "quests" | "master-plan" | "agent-providers" | "termcontrol";

export interface TermFleetPluginManifest {
  id: BuiltInPluginId;
  name: string;
  description: string;
  defaultEnabledForNewUsers: boolean;
  supportsPerProjectToggle?: boolean;
}

export interface TermFleetPlugin extends TermFleetPluginManifest {
  /** Optional lazy-loaded UI contributions by slot */
  slots?: {
    headerActions?: () => Promise<{ default: React.ComponentType }>;
    sidebarSection?: () => Promise<{ default: React.ComponentType }>;
    fullView?: () => Promise<{ default: React.ComponentType }>;
    mapCardFooter?: () => Promise<{ default: React.ComponentType<{ nodeId: string }> }>;
    settingsPanel?: () => Promise<{ default: React.ComponentType }>;
  };
  /** Optional lifecycle hooks called only when enabled/disabled */
  onEnable?: () => void | Promise<void>;
  onDisable?: () => void | Promise<void>;
}
```

Create:
- `src/plugins/types.ts` — contract above
- `src/plugins/pluginStore.ts` — persisted enable/disable state (`localStorage` + migration-safe defaults + per-project map for `master-plan`)
- `src/plugins/registry.ts` — static registry of the 4 built-in plugins + `usePluginEnabled(id)` hook
- `src/plugins/PluginSlot.tsx` — `<PluginSlot slot="..." />` wrapper using `React.Suspense` that renders nothing when disabled
- `src/components/PluginsSettingsPanel.tsx` — clean Settings UI listing all 4 built-in plugins with toggle switches (plus per-project toggle for `master-plan`)

---

## 4. Phased Strangler-Fig Execution Plan (Never Break the Live App)

Work one vertical slice at a time; commit and verify after every phase:

### Phase 0 — Plugin Infrastructure (No behavior change yet)
- Add `src/plugins/{types.ts,pluginStore.ts,registry.ts,PluginSlot.tsx}` and `PluginsSettingsPanel.tsx`.
- Unit tests in `tests/plugin-registry.test.mjs` verifying defaults (existing user vs fresh user), toggle persistence, per-project `master-plan` toggle, and zero-render when disabled.

### Phase 1 — Pilot Plugin: `quests` (`src/plugins/quests/`)
- Wrap `GamificationPanel` & quest header trigger behind `usePluginEnabled("quests")` / `<PluginSlot>`.
- Verify: toggling `quests` OFF removes quest UI cleanly and stops quest timers; toggling ON restores it immediately.
- Verify `npm run verify:map-terminals`, `npx tsc --noEmit`, `npm run build`, Playwright smoke.

### Phase 2 — `master-plan` Plugin (`src/plugins/master-plan/`)
- Wrap `ProjectPlansBoard`, `WhoWorksOnWhatPanel`, `CanvasNodeTaskBindingModal`, and `TerminalBodyTaskSidebar` behind the `master-plan` plugin.
- Add per-project toggle in `ProjectPlansBoard` / Settings that invokes Tauri command (or CLI bridge) to check/toggle `master-plan-board floor on|off` and `agent codex|antigravity on|off` for the selected project root.
- Ensure `src/lib/masterPlanTasks.ts` stays cleanly decoupled.

### Phase 3 — `agent-providers` Plugin (`src/plugins/agent-providers/`)
- Extract provider-specific chrome (`CanvasNodeAgentCockpit`, `NewAgentTerminalDialog`, `AgentSleepPanel`, `TokenBudgetIndicator`) behind the `agent-providers` plugin.
- Core terminal map remains 100% functional as a pure terminal multiplexer when `agent-providers` is OFF.

### Phase 4 — `termcontrol` Plugin (`src/plugins/termcontrol/`)
- Wrap `BotsSidebarSection`, `AgentsView`, and `AgentOperationsBoard` behind the `termcontrol` plugin.
- Add bridge status indicator + enable/disable control in its plugin settings panel.

---

## 5. Hard Safety Rules & Verification Gates (MUST FOLLOW)

1. **NEVER kill or restart live terminals, the PTY daemon, or the running TermFleet desktop app.**
2. **NEVER hand-edit `MASTER_PLAN.md` or `openspec/changes/rebuild-termcontrol-message-core/tasks.md`** — use `node scripts/plan-door.mjs add|status|note|check` only.
3. **NEVER push to `origin` or run `npm run release:install` / `tf-release.mjs ship`** without Noam's explicit approval.
4. **Always sync `main` and `.worktrees/coach-record`** if shipping bridge changes (`private-check.mjs` runs from a clean checkout).
5. **Required checks after each phase**:
   - `npx tsc --noEmit`
   - `npm run build`
   - `npm run verify:map-terminals`
   - `CARGO_BUILD_JOBS=2 cargo check --manifest-path src-tauri/Cargo.toml --lib` (if Rust touched)
   - `node --test tests/plugin-registry.test.mjs ...`
   - `npx playwright test tests/map-terminal-rendering.spec.ts` (for map/UI changes)
   - `node scripts/plan-door.mjs check`

---

## 6. Ready-to-Paste Prompt for the Next Agent

```text
Read docs/handoffs/2026-11-30-plugin-architecture-dropoff.md in full first.
Implement the TermFleet Built-In Core Plugins architecture (Phase 0 -> Phase 1 quests -> Phase 2 master-plan -> Phase 3 agent-providers -> Phase 4 termcontrol) one verified phase at a time.
Follow all safety rules in Section 5 strictly: never kill/restart live terminals or daemons, never hand-edit MASTER_PLAN.md (use scripts/plan-door.mjs), never push or run release:install without my explicit OK.
Start by adding the phase tasks via scripts/plan-door.mjs, then implement and verify Phase 0 and Phase 1 first and report results.
```
