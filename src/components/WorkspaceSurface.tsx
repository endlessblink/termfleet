import { CSSProperties, Suspense, lazy } from "react";
import type { Tab } from "../lib/types";
import { useWorkspaceStore } from "../stores/workspace";
import { CanvasSidebar } from "./CanvasSidebar";
import { usePluginEnabled, usePluginStore } from "../plugins/pluginStore";

const MagicCanvas = lazy(() => import("./MagicCanvas").then((module) => ({ default: module.MagicCanvas })));
const SplitPaneLayout = lazy(() => import("./SplitPane").then((module) => ({ default: module.SplitPaneLayout })));
const AgentOperationsBoard = lazy(() =>
  import("./AgentOperationsBoard").then((module) => ({ default: module.AgentOperationsBoard })),
);
const FactoryFloorView = lazy(() => import("./FactoryFloorView").then((module) => ({ default: module.FactoryFloorView })));
const GitMonitoringView = lazy(() =>
  import("./GitMonitoringView").then((module) => ({ default: module.GitMonitoringView })),
);
const AgentsView = lazy(() =>
  import("./AgentsView").then((module) => ({ default: module.AgentsView })),
);

const styles: Record<string, CSSProperties> = {
  shell: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    background: "var(--surface-floor)",
  },
  stage: {
    flex: 1,
    minHeight: 0,
    position: "relative",
    overflow: "hidden",
    borderLeft: "1px solid var(--border-strong)",
    background:
      "#1b1f21" /* TF-015: solid, gradients repaint slowly in software */,
  },
  surfacePane: {
    position: "absolute",
    inset: 0,
    minWidth: 0,
    minHeight: 0,
  },
  canvasShell: {
    width: "100%",
    height: "100%",
    minWidth: 0,
    minHeight: 0,
    display: "flex",
  },
  canvasStage: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    position: "relative",
  },
  terminalFrame: {
    position: "absolute",
    inset: 6,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    border: "1px solid transparent",
    background: "var(--surface-sunken)",
    boxShadow: "var(--shadow-active-pane)",
    animation: "workbench-surface-in var(--motion-med)",
  },
  terminalFrameChrome: {
    height: "var(--pane-chrome-height)",
    minHeight: "var(--pane-chrome-height)",
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "0 8px",
    borderBottom: "1px solid var(--border-subtle)",
    background: "var(--surface-raised)" /* TF-015: solid, gradients repaint slowly in software */,
  },
  terminalFrameDot: {
    width: 7,
    height: 7,
    borderRadius: "50%",
    background: "var(--accent-warning)",
    boxShadow: "0 0 0 3px rgba(212, 164, 79, 0.12)",
  },
  terminalFrameTitle: {
    width: 132,
    height: 9,
    borderRadius: "var(--radius-sm)",
    background: "var(--surface-hover)",
  },
  terminalFrameBody: {
    flex: 1,
    display: "grid",
    alignContent: "start",
    gap: 9,
    padding: "12px 10px",
    background:
      "var(--surface-sunken)",
  },
  terminalLine: {
    height: 10,
    borderRadius: "var(--radius-sm)",
    background: "linear-gradient(90deg, rgba(216, 222, 231, 0.42), rgba(216, 222, 231, 0.08))",
    opacity: 0.7,
  },
  graph: {
    width: "100%",
    height: "100%",
    minWidth: 0,
    minHeight: 0,
    color: "var(--text-secondary)",
    fontSize: 13,
    background: "var(--surface-sunken)",
  },
};

function TerminalSurfaceFallback() {
  return (
    <div style={styles.terminalFrame} aria-hidden="true">
      <div style={styles.terminalFrameChrome}>
        <span style={styles.terminalFrameDot} />
        <span style={styles.terminalFrameTitle} />
      </div>
      <div style={styles.terminalFrameBody}>
        <span style={{ ...styles.terminalLine, width: "42%" }} />
        <span style={{ ...styles.terminalLine, width: "64%" }} />
        <span style={{ ...styles.terminalLine, width: "28%" }} />
      </div>
    </div>
  );
}

function MapSurfaceFallback() {
  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        background:
          "linear-gradient(var(--canvas-grid-soft) 1px, transparent 1px), linear-gradient(90deg, var(--canvas-grid-soft) 1px, transparent 1px), linear-gradient(180deg, var(--surface-rail), var(--surface-sunken))",
        backgroundSize: "56px 56px",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 14,
          left: 14,
          width: 170,
          height: 42,
          border: "1px solid transparent",
          borderRadius: "var(--radius-lg)",
          background: "var(--surface-raised)",
          boxShadow: "var(--shadow-card)",
        }}
      />
      <TerminalSurfaceFallback />
    </div>
  );
}

function SplitWorkspace({
  activeTab,
  activeTabIndex,
}: {
  activeTab?: Tab;
  activeTabIndex: number;
}) {
  if (!activeTab) return null;

  return (
    <div className="terminal-area" style={{ width: "100%", height: "100%" }}>
      <div
        key={activeTab.id}
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 1,
        }}
      >
        <Suspense fallback={<TerminalSurfaceFallback />}>
          <SplitPaneLayout
            tab={activeTab}
            sessionLabel={`${activeTab.title} ${activeTabIndex + 1}`}
          />
        </Suspense>
      </div>
    </div>
  );
}

export function WorkspaceSurface() {
  const mapEnabled = usePluginEnabled("map");
  const gitMonitorEnabled = usePluginEnabled("git-monitor");
  const masterPlanEnabled = usePluginEnabled("master-plan");
  const termControlEnabled = usePluginEnabled("termcontrol");
  const setPluginEnabled = usePluginStore((state) => state.setPluginEnabled);
  const activeTab = useWorkspaceStore((state) =>
    state.tabs.find((tab) => tab.id === state.activeTabId),
  );
  const activeTabIndex = useWorkspaceStore((state) =>
    state.tabs.findIndex((tab) => tab.id === state.activeTabId),
  );
  const workspaceMode = useWorkspaceStore((state) => state.workspaceUiState.workspaceMode);
  const primarySidebarPanel = useWorkspaceStore((state) => state.workspaceUiState.primarySidebarPanel);
  const primarySidebarCollapsed = useWorkspaceStore((state) => state.workspaceUiState.primarySidebarCollapsed);
  const fileExplorerCollapsed = useWorkspaceStore((state) => state.workspaceUiState.fileExplorerCollapsed);
  const immersiveTerminal = useWorkspaceStore((state) => state.workspaceUiState.immersiveTerminal);
  const hydrating = useWorkspaceStore((state) => state.hydrating);
  // Files also takes the side slot: one side panel at a time, never a third column.
  const sidebarMapPanelOpen =
    (!primarySidebarCollapsed && primarySidebarPanel === "map") || !fileExplorerCollapsed;
  // A saved sidebar selection can outlive the mode it opened. Reconcile that
  // stale pair so relaunching on Map never leaves an empty stage.
  const restoredPanelMode =
    !primarySidebarCollapsed && workspaceMode === "split" && primarySidebarPanel === "map"
      ? "canvas"
      : !primarySidebarCollapsed && workspaceMode === "split" && primarySidebarPanel === "tasks"
        ? "tasks"
        : workspaceMode;
  // An explicit task-board selection must remain visible even when immersive
  // terminal mode was persisted from the previous session.
  const effectiveWorkspaceMode = restoredPanelMode === "factory" ? "factory" : restoredPanelMode === "tasks"
    ? "tasks"
    : restoredPanelMode === "agents"
      ? "agents"
    : immersiveTerminal.enabled
      ? "split"
      : restoredPanelMode;

  const fallbackMode = mapEnabled ? "canvas" : "split";
  const renderedWorkspaceMode =
    effectiveWorkspaceMode === "canvas" && !mapEnabled
      ? "split"
      : effectiveWorkspaceMode === "graph" && !gitMonitorEnabled
        ? fallbackMode
        : effectiveWorkspaceMode === "tasks" && !masterPlanEnabled
          ? fallbackMode
          : effectiveWorkspaceMode === "agents" && !termControlEnabled
            ? fallbackMode
            : effectiveWorkspaceMode;

  // Hold terminals from mounting until the durable layout is loaded, so they
  // spawn against the restored tab/pane ids (not the default tab's) — otherwise
  // a session would be created and then orphaned when the real tabs swap in.
  if (hydrating) {
    return (
      <main className="workspace-surface" style={styles.shell}>
        <div style={styles.stage}>
          <div style={{ ...styles.surfacePane, zIndex: 1 }}>
            <TerminalSurfaceFallback />
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="workspace-surface" style={styles.shell}>
      <div style={styles.stage}>
        {renderedWorkspaceMode === "canvas" && (
          <div style={{ ...styles.surfacePane, zIndex: 1 }}>
            <div style={styles.canvasShell}>
              {/* The left sidebar's Map panel already lists every card (and more);
                  drawing this list too showed the map list twice side by side (TF-052). */}
              {!immersiveTerminal.enabled && !sidebarMapPanelOpen && <CanvasSidebar />}
              <div style={styles.canvasStage}>
                <Suspense fallback={<MapSurfaceFallback />}>
                  <MagicCanvas />
                </Suspense>
              </div>
            </div>
          </div>
        )}
        {renderedWorkspaceMode === "split" && (
          <div style={{ ...styles.surfacePane, zIndex: 1 }}>
            <SplitWorkspace
              activeTab={activeTab}
              activeTabIndex={activeTabIndex}
            />
          </div>
        )}
        {renderedWorkspaceMode === "graph" && (
          <div style={{ ...styles.surfacePane, zIndex: 1 }}>
            <div style={styles.graph}>
              <Suspense fallback={<MapSurfaceFallback />}>
                <GitMonitoringView />
              </Suspense>
            </div>
          </div>
        )}
        {renderedWorkspaceMode === "agents" && (
          <div style={{ ...styles.surfacePane, zIndex: 1 }}>
            {termControlEnabled ? (
              <Suspense fallback={<MapSurfaceFallback />}>
                <AgentsView />
              </Suspense>
            ) : (
              <div
                dir="rtl"
                style={{
                  height: "100%",
                  display: "grid",
                  placeItems: "center",
                  padding: 24,
                  color: "var(--text-secondary, #9a9aa2)",
                  textAlign: "center",
                }}
              >
                <div style={{ display: "grid", gap: 12, justifyItems: "center" }}>
                  <div style={{ fontSize: 15, color: "var(--text-primary, #ececee)" }}>
                    תוסף השלט הסלולרי והבוטים (`termcontrol`) כבוי כרגע.
                  </div>
                  <button
                    type="button"
                    onClick={() => setPluginEnabled("termcontrol", true)}
                    style={{
                      padding: "8px 16px",
                      borderRadius: 10,
                      border: "1px solid var(--btn-primary-border, rgba(232, 162, 131, 0.52))",
                      background: "var(--btn-primary-bg, #1a1917)",
                      color: "var(--btn-primary-fg, #f0b49a)",
                      fontWeight: 500,
                      cursor: "pointer",
                    }}
                  >
                    הפעל תוסף TermControl
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {renderedWorkspaceMode === "factory" && (
          <div style={{ ...styles.surfacePane, zIndex: 1 }}>
            <Suspense fallback={<MapSurfaceFallback />}>
              <FactoryFloorView />
            </Suspense>
          </div>
        )}
        {renderedWorkspaceMode === "tasks" && (
          <div style={{ ...styles.surfacePane, zIndex: 1 }}>
            <Suspense fallback={<MapSurfaceFallback />}>
              <AgentOperationsBoard />
            </Suspense>
          </div>
        )}
      </div>
    </main>
  );
}
