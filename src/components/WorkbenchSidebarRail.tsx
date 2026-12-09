import {
  Browser,
  CaretDoubleLeft,
  CaretDoubleRight,
  Factory,
  FolderOpen,
  GitBranch,
  Kanban,
  ListBullets,
  MapTrifold,
  Palette,
  Robot,
  TerminalWindow,
} from "@phosphor-icons/react";
import { BOARD_DEFAULT_SIZE } from "../lib/boardStore";
import {
  MAP_IS_HOME,
  splitActivePreviewPane,
  useWorkspaceStore,
} from "../stores/workspace";
import type { Tab } from "../lib/types";
import { usePluginEnabled } from "../plugins/pluginStore";
import { styles } from "./workbenchSidebarStyles";

export type OperationsPanel = "sessions" | "map" | "tasks";

const panelIcons: Record<OperationsPanel, typeof TerminalWindow> = {
  sessions: ListBullets,
  map: MapTrifold,
  tasks: Kanban,
};

const panelTitles: Record<OperationsPanel, string> = {
  sessions: "Sessions list",
  map: "Operations map",
  tasks: "Canonical task board",
};


export function PanelButton({ panel }: { panel: OperationsPanel }) {
  const ui = useWorkspaceStore((state) => state.workspaceUiState);
  const workspaceMode = useWorkspaceStore((state) => state.workspaceUiState.workspaceMode);
  const updateUi = useWorkspaceStore((state) => state.updateWorkspaceUiState);
  const setWorkspaceMode = useWorkspaceStore((state) => state.setWorkspaceMode);
  const active =
    (panel === "tasks" && workspaceMode === "tasks") ||
    (ui.primarySidebarPanel === panel && !ui.primarySidebarCollapsed && ui.fileExplorerCollapsed && workspaceMode !== "graph" && workspaceMode !== "factory");
  const Icon = panelIcons[panel];
  const title = panelTitles[panel];
  const label = panel === "sessions" ? "Sessions" : panel === "map" ? "Map" : "Tasks";

  return (
    <button
      className="workspace-rail-button"
      data-active={active ? "true" : "false"}
      style={{
        ...styles.railButton,
        background: "transparent",
        borderColor: "transparent",
        color: active ? "var(--text-primary)" : "var(--text-secondary)",
      }}
      title={title}
      aria-label={label}
      aria-pressed={active}
      onClick={() => {
        if (panel === "map") setWorkspaceMode("canvas");
        // Map is home: the sessions list sits beside the map; opening a session focuses it full-window.
        if (panel === "sessions") setWorkspaceMode(MAP_IS_HOME ? "canvas" : "split");
        if (panel === "tasks") setWorkspaceMode("tasks");
        updateUi({
          primarySidebarCollapsed: panel === "tasks",
          primarySidebarPanel: panel,
          // One side panel at a time: the map or sessions list takes the slot back from Files.
          ...(panel === "tasks" ? null : { fileExplorerCollapsed: true }),
        });
      }}
    >
      <Icon size={15} weight="duotone" />
    </button>
  );
}

export function FileTreeButton() {
  const ui = useWorkspaceStore((state) => state.workspaceUiState);
  const updateUi = useWorkspaceStore((state) => state.updateWorkspaceUiState);
  const active = !ui.fileExplorerCollapsed;

  return (
    <button
      className="workspace-rail-button"
      data-active={active ? "true" : "false"}
      style={{
        ...styles.railButton,
        background: "transparent",
        borderColor: "transparent",
        color: active ? "var(--text-primary)" : "var(--text-secondary)",
      }}
      title={active ? "Hide files panel" : "Show files panel"}
      aria-label="Files"
      aria-pressed={active}
      onClick={() =>
        updateUi({ fileExplorerCollapsed: !ui.fileExplorerCollapsed })
      }
    >
      <FolderOpen size={15} weight="duotone" />
    </button>
  );
}

export function PreviewButton() {
  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const activeTab = useWorkspaceStore((state) =>
    state.tabs.find((tab) => tab.id === activeTabId),
  );
  const workspaceMode = useWorkspaceStore(
    (state) => state.workspaceUiState.workspaceMode,
  );
  const mapPreviewActive = useWorkspaceStore((state) =>
    state.canvasState.nodes.some(
      (node) => node.type === "preview" && node.terminalTabId === activeTabId,
    ),
  );
  const active =
    workspaceMode === "canvas"
      ? mapPreviewActive
      : activeTab
        ? JSON.stringify(activeTab.splitLayout).includes('"type":"preview"')
        : false;
  const activePanePreviewUrl = activeTab?.terminals.find(
    (terminal) => terminal.paneId === activeTab.activePaneId,
  )?.previewUrl;
  const hasPreviewUrl = Boolean(
    activePanePreviewUrl ??
    activeTab?.terminals.find((terminal) => terminal.previewUrl)?.previewUrl,
  );

  return (
    <button
      className="workspace-rail-button"
      data-active={active ? "true" : "false"}
      style={{
        ...styles.railButton,
        background: "transparent",
        borderColor: "transparent",
        color: active ? "var(--text-primary)" : "var(--text-secondary)",
        cursor: hasPreviewUrl ? "pointer" : "not-allowed",
        opacity: hasPreviewUrl ? 1 : 0.44,
      }}
      title={
        hasPreviewUrl
          ? workspaceMode === "canvas"
            ? "Open preview on map for active terminal"
            : "Open preview pane for active terminal"
          : "Preview unavailable until the active terminal prints a localhost URL"
      }
      aria-label="Preview"
      aria-pressed={active}
      onClick={() => splitActivePreviewPane()}
      disabled={!hasPreviewUrl}
    >
      <Browser size={15} weight="duotone" />
    </button>
  );
}

export function DrawingBoardButton() {
  const workspaceMode = useWorkspaceStore(
    (state) => state.workspaceUiState.workspaceMode,
  );
  const updateUi = useWorkspaceStore((state) => state.updateWorkspaceUiState);
  const setWorkspaceMode = useWorkspaceStore((state) => state.setWorkspaceMode);
  const addCanvasNode = useWorkspaceStore((state) => state.addCanvasNode);
  const selectCanvasNode = useWorkspaceStore((state) => state.selectCanvasNode);
  const updateCanvasViewport = useWorkspaceStore(
    (state) => state.updateCanvasViewport,
  );
  const existingBoardId = useWorkspaceStore(
    (state) =>
      state.canvasState.nodes.find((node) => node.type === "board")?.id ?? null,
  );
  const active = workspaceMode === "canvas" && existingBoardId !== null;

  return (
    <button
      className="workspace-rail-button"
      data-active={active ? "true" : "false"}
      style={{
        ...styles.railButton,
        background: "transparent",
        borderColor: "transparent",
        color: active ? "var(--text-primary)" : "var(--text-secondary)",
      }}
      title={
        existingBoardId ? "Show the drawing board" : "Open a drawing board"
      }
      aria-label="Drawing board"
      aria-pressed={active}
      onClick={() => {
        const { viewport, nodes } = useWorkspaceStore.getState().canvasState;
        // A board is only drawable at 100% or closer — below that the map shows
        // a still picture of it, which reads as a dead panel to anyone who just
        // asked for a drawing board.
        const zoom = Math.max(1, viewport.zoom);
        setWorkspaceMode("canvas");
        updateUi({
          primarySidebarCollapsed: false,
          primarySidebarPanel: "map",
        });

        const existing = existingBoardId
          ? nodes.find((node) => node.id === existingBoardId)
          : undefined;
        if (existing) {
          // Frame the board near the top-left of the map view so it is on
          // screen wherever the map happened to be scrolled to.
          updateCanvasViewport({
            x: -existing.x * zoom + 80,
            y: -existing.y * zoom + 80,
            zoom,
          }, "board-open");
          selectCanvasNode(existing.id);
          return;
        }

        updateCanvasViewport({ zoom }, "board-open");
        addCanvasNode({
          type: "board",
          title: "Drawing board",
          x: Math.round((-viewport.x + 80) / zoom),
          y: Math.round((-viewport.y + 80) / zoom),
          width: BOARD_DEFAULT_SIZE.width,
          height: BOARD_DEFAULT_SIZE.height,
        });
      }}
    >
      <Palette size={15} weight="duotone" />
    </button>
  );
}

export function SidebarRail({ collapsed }: { collapsed: boolean }) {
  const updateUi = useWorkspaceStore((state) => state.updateWorkspaceUiState);
  const mapEnabled = usePluginEnabled("map");
  const gitMonitorEnabled = usePluginEnabled("git-monitor");
  const termControlEnabled = usePluginEnabled("termcontrol");
  const masterPlanEnabled = usePluginEnabled("master-plan");

  return (
    <nav
      style={{
        ...styles.rail,
        borderRight: collapsed ? "none" : styles.rail.borderRight,
      }}
      aria-label="Operations rail"
    >
      <span className="workspace-rail-mark" role="img" aria-label="TermFleet" title="TermFleet">
        tf<span className="workspace-rail-mark-cursor" aria-hidden="true" />
      </span>
      <FileTreeButton />
      <div style={styles.railSeparator} aria-hidden="true" />
      <PanelButton panel="sessions" />
      {mapEnabled && <PanelButton panel="map" />}
      {gitMonitorEnabled && <GitMonitorButton />}
      {termControlEnabled && <AgentsButton />}
      {masterPlanEnabled && <PanelButton panel="tasks" />}
      <FactoryButton />
      <PreviewButton />
      <div style={styles.railSpacer} aria-hidden="true" />
      <button
        className="workspace-rail-button"
        style={styles.railButton}
        title={collapsed ? "Open sidebar" : "Collapse sidebar"}
        aria-label={collapsed ? "Open sidebar" : "Collapse sidebar"}
        onClick={() => updateUi({ primarySidebarCollapsed: !collapsed })}
      >
        {collapsed ? (
          <CaretDoubleRight size={15} weight="bold" />
        ) : (
          <CaretDoubleLeft size={15} weight="bold" />
        )}
      </button>
    </nav>
  );
}

function FactoryButton() {
  const active = useWorkspaceStore((state) => state.workspaceUiState.workspaceMode === "factory");
  const setWorkspaceMode = useWorkspaceStore((state) => state.setWorkspaceMode);
  return (
    <button type="button" className="workspace-rail-button"
      style={{ ...styles.railButton, background: "transparent", borderColor: "transparent",
        color: active ? "var(--text-primary)" : "var(--text-secondary)" }}
      title="מפעל · Factory" aria-label="מפעל" aria-pressed={active}
      data-active={active ? "true" : "false"}
      onClick={() => setWorkspaceMode("factory")}>
      <Factory size={15} weight="duotone" aria-hidden="true" />
    </button>
  );
}

export function AgentsButton() {
  const workspaceMode = useWorkspaceStore((state) => state.workspaceUiState.workspaceMode);
  const updateUi = useWorkspaceStore((state) => state.updateWorkspaceUiState);
  const setWorkspaceMode = useWorkspaceStore((state) => state.setWorkspaceMode);
  const active = workspaceMode === "agents";
  return (
    <button
      className="workspace-rail-button"
      data-active={active ? "true" : "false"}
      style={{
        ...styles.railButton,
        background: "transparent",
        borderColor: "transparent",
        color: active ? "var(--text-primary)" : "var(--text-secondary)",
      }}
      title="Agents"
      aria-label="Agents"
      aria-pressed={active}
      onClick={() => {
        setWorkspaceMode("agents");
        updateUi({ primarySidebarCollapsed: true });
      }}
    >
      <Robot size={15} weight="duotone" />
    </button>
  );
}

export function GitMonitorButton() {
  const workspaceMode = useWorkspaceStore((state) => state.workspaceUiState.workspaceMode);
  const updateUi = useWorkspaceStore((state) => state.updateWorkspaceUiState);
  const setWorkspaceMode = useWorkspaceStore((state) => state.setWorkspaceMode);
  const active = workspaceMode === "graph";
  return (
    <button
      className="workspace-rail-button"
      data-active={active ? "true" : "false"}
      style={{
        ...styles.railButton,
        background: "transparent",
        borderColor: "transparent",
        color: active ? "var(--text-primary)" : "var(--text-secondary)",
      }}
      title="Git work monitor"
      aria-label="Git work monitor"
      aria-pressed={active}
      onClick={() => {
        setWorkspaceMode("graph");
        updateUi({ primarySidebarCollapsed: false });
      }}
    >
      <GitBranch size={15} weight="duotone" />
    </button>
  );
}

export function TerminalAvatar({ tab, active }: { tab: Tab; active: boolean }) {
  const hasEmoji = tab.emoji && tab.emoji !== "⬛";

  return (
    <span
      style={{
        ...styles.iconCell,
        color: active ? "var(--accent-live)" : "var(--text-primary)",
        border: "1px solid transparent",
      }}
    >
      {hasEmoji ? tab.emoji : <TerminalWindow size={13} weight="duotone" />}
    </span>
  );
}

