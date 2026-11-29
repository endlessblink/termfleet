import {
Browser,
FileText,
Note,
PushPin,
TerminalWindow
} from "@phosphor-icons/react";
import {
linkedTerminalForMapNode
} from "../lib/mapNodeFilters";
import {
type MasterPlanTask
} from "../lib/masterPlanTasks";
import {
workspaceLabelFor
} from "../lib/projectDisplay";
import {
type ProjectSidebarItem
} from "../lib/projectSidebarModel";
import {
buildTerminalHeaderState,
type TerminalHeaderState,
} from "../lib/terminalHeaderState";
import type {
CanvasNode,
Group,
Tab,
TerminalState,
} from "../lib/types";
import {
useWorkspaceStore
} from "../stores/workspace";
import './MapUtilities.css';
import {
boundTaskLineup,
countLabel,
workstreamLabel
} from "./workbenchSidebarHelpers";
import { styles } from "./workbenchSidebarStyles";
// The "Agent runs" counter panels were removed as noise (owner, 2026-10-10).

export const SHOW_AGENT_RUN_COUNTERS = false;

// Swatch hues are the six muted identity colours (--identity-1..6).

export function terminalForNode(node: CanvasNode, tab?: Tab) {
  // The node's OWN pane, same rule as the map card (TF-044).
  return linkedTerminalForMapNode(node, tab);
}

export function sidebarHeaderForTerminal(input: {
  tab: Tab;
  nodeTitle?: string | null;
  terminal?: TerminalState;
  project?: Group | null;
  liveCwd?: string | null;
  liveGitRoot?: string | null;
  spawnCwd?: string | null;
  boundTask?: MasterPlanTask;
}): TerminalHeaderState {
  const { tab, terminal, project, liveCwd, liveGitRoot, spawnCwd, boundTask } =
    input;
  const paneName = input.nodeTitle?.trim() || tab.title?.trim() || null;
  const workstream = tab.workstream;
  const taskLineup =
    boundTaskLineup(boundTask) ??
    workstream?.taskLineup ??
    terminal?.taskLineup;
  const mainUserAskApplies = Boolean(
    terminal?.mainUserAsk &&
    (!terminal.mainUserAsk.runId ||
      !terminal.activeRunId ||
      terminal.mainUserAsk.runId === terminal.activeRunId),
  );
  const statusSummary = terminal?.statusSummary ?? workstream?.statusSummary;
  const liveActivity =
    terminal?.durableActivity?.title ??
    terminal?.currentActivity ??
    workstream?.currentActivity ??
    workstream?.lastSummary;
  const terminalOutput =
    terminal?.terminalVisibleText ??
    terminal?.terminalOutput ??
    workstream?.terminalOutput ??
    "";

  return buildTerminalHeaderState({
    paneName,
    sessionStateV2:terminal?.sessionStateV2,
    providerSessionId:terminal?.providerSessionId,
    paneId: terminal?.paneId ?? tab.activePaneId,
    terminalId: terminal?.id ?? tab.activePaneId,
    runId:
      terminal?.activeRunId ?? workstream?.activeRunId ?? workstream?.runId,
    project,
    liveCwd: liveCwd ?? spawnCwd ?? tab.initialCwd,
    spawnCwd: spawnCwd ?? tab.initialCwd,
    liveGitRoot: liveGitRoot ?? workstream?.gitRoot,
    terminalStatus: terminal?.status,
    taskLineup,
    activeRunId: terminal?.activeRunId ?? workstream?.activeRunId,
    mainUserAsk: mainUserAskApplies ? terminal?.mainUserAsk : undefined,
    statusSummary,
    taskLine: terminal?.taskLine ?? workstream?.taskLine,
    summary: statusSummary,
    neutralTitle: liveActivity ?? null,
    workstreamTitle: workstream?.mission ?? workstream?.prompt,
    activelyWorking:
      terminal?.durableActivity?.status === "running" ||
      workstream?.status === "running" ||
      workstream?.phase === "active" ||
      /\bWorking\s+\(|esc to interrupt\b/i.test(terminalOutput),
    trustedActivitySummary: terminal?.durableActivity?.status === "running",
  });
}

export function summarizeMapNodes(
  nodes: CanvasNode[],
  tabs: Tab[],
  groups: Group[],
  liveCwds: Record<string, string>,
) {
  const workspaceValues: string[] = [];
  const branchValues: string[] = [];
  const roleValues: string[] = [];
  const serviceValues: string[] = [];

  for (const node of nodes) {
    const linkedTab = node.terminalTabId
      ? tabs.find((tab) => tab.id === node.terminalTabId)
      : undefined;
    const linkedProject = linkedTab?.groupId
      ? groups.find((group) => group.id === linkedTab.groupId)
      : null;
    const terminal = terminalForNode(node, linkedTab);
    const liveCwd = terminal?.id ? liveCwds[terminal.id] : undefined;
    workspaceValues.push(
      workspaceLabelFor({
        project: linkedProject,
        cwd: liveCwd ?? node.terminalCwd ?? linkedTab?.initialCwd,
        tabTitle: linkedTab?.title,
        nodeTitle: node.title,
      }),
    );

    if (linkedTab?.workstream?.gitBranch)
      branchValues.push(linkedTab.workstream.gitBranch);
    if (node.type === "preview" || node.previewUrl || terminal?.previewUrl)
      serviceValues.push("preview");

    if (node.type === "preview") {
      roleValues.push("preview");
    } else if (linkedTab?.workstream?.kind === "agent") {
      roleValues.push(
        linkedTab.workstream.role ??
          `${workstreamLabel(linkedTab.workstream.provider)} agent`,
      );
    } else if (node.type === "terminal") {
      roleValues.push("shell");
    } else {
      roleValues.push(node.type);
    }
  }

  const workspaces = countLabel(workspaceValues);
  const branches = countLabel(branchValues);
  const roles = countLabel(roleValues);
  const services = countLabel(serviceValues);
  const headline = [
    `${workspaces.length} workspace${workspaces.length === 1 ? "" : "s"}`,
    `${roles.length} role${roles.length === 1 ? "" : "s"}`,
    branches.length > 0
      ? `${branches.length} branch${branches.length === 1 ? "" : "es"}`
      : null,
    services.length > 0
      ? `${services.length} service${services.length === 1 ? "" : "s"}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return { workspaces, branches, roles, services, headline };
}

export function nodeIcon(node: CanvasNode) {
  if (node.type === "terminal")
    return <TerminalWindow size={13} weight="duotone" />;
  if (node.type === "preview") return <Browser size={13} weight="duotone" />;
  if (node.type === "file") return <FileText size={13} />;
  return <Note size={13} />;
}

export function ProjectRailRow({
  project,
  onSwitch,
  onContextMenu,
  onTogglePin,
}: {
  project: ProjectSidebarItem;
  onSwitch: () => void;
  onContextMenu: (event: React.MouseEvent) => void;
  onTogglePin: () => void;
}) {
  return (
    <div
      className="workspace-sidebar-row project-rail-row"
      data-testid="project-row"
      data-active={project.current ? "true" : "false"}
      style={styles.projectRailRow}
    >
      <button
        type="button"
        className="project-rail-main"
        style={styles.projectRow}
        title={`Switch to ${project.name}${project.projectRoot ? ` · ${project.projectRoot}` : ""}`}
        aria-label={`Switch to ${project.name}`}
        aria-current={project.current ? "page" : undefined}
        onClick={onSwitch}
        onContextMenu={onContextMenu}
      >
        <span style={styles.projectDot}>
          <span data-testid="project-row-emoji" aria-hidden="true">
            {project.emoji ?? "💻"}
          </span>
        </span>
        <span
          style={{
            ...styles.rowTitle,
            color: project.current
              ? "var(--text-primary)"
              : "var(--text-secondary)",
          }}
        >
          {project.name}
        </span>
        {project.count > 0 && (
          <span style={{ ...styles.rowMeta, marginTop: 0 }} aria-hidden="true">
            {project.count}
          </span>
        )}
      </button>
      <span style={styles.projectRowTrailing}>
        <span
          className="workspace-sidebar-actions"
          style={{
            ...styles.rowActions,
            opacity: project.pinned ? 1 : 0,
            transform: "translateX(0)",
            pointerEvents: project.pinned ? "auto" : "none",
          }}
        >
          <button
            type="button"
            className="workspace-sidebar-action"
            data-testid="project-pin"
            style={{
              ...styles.rowActionButton,
              width: 24,
              height: 24,
              background: "transparent",
            }}
            title={
              project.pinned ? `Unpin ${project.name}` : `Pin ${project.name}`
            }
            aria-label={
              project.pinned ? `Unpin ${project.name}` : `Pin ${project.name}`
            }
            aria-pressed={project.pinned}
            onClick={(event) => {
              event.stopPropagation();
              onTogglePin();
            }}
          >
            <PushPin size={12} weight={project.pinned ? "fill" : "regular"} />
          </button>
        </span>
      </span>
    </div>
  );
}


export function recordSidebarClick(nodeId: string, nodeTabId?: string, linkedTabId?: string) {
  window.setTimeout(() => {
    const state = useWorkspaceStore.getState();
    const line = {
      t: Date.now(),
      kind: "sidebar-click",
      clickedNode: nodeId,
      nodeTabId,
      linkedTabId,
      activeTabId: state.activeTabId,
      selectedNodeId: state.canvasState.selectedNodeId,
      viewport: state.canvasState.viewport,
    };
    void import("@tauri-apps/api/core")
      .then(({ invoke }) => invoke("terminal_geometry_log", { line: JSON.stringify(line) }))
      .catch(() => undefined);
  }, 400);
}

