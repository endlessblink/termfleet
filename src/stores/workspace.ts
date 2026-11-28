import { create } from "zustand";
import { providerSessionIdFromCommand, withoutLiveProviderTombstones } from "../lib/providerTombstones";
import { reconcileHydratedPersistedSessions } from "../lib/deadMapCards";
import { projectSessionState } from "../lib/sessionStateAdapter";
import type {
  CanvasNode,
  CanvasState,
  AgentProvider,
  WorkstreamCockpitObjectReviewState,
  WorkstreamEvent,
  WorkstreamEventKind,
  WorkstreamStatus,
  Tab,
  Group,
  OpenFile,
  TerminalState,
  TaskLineupItem,
  WorkspaceMode,
  WorkspaceUiState,
  WorkstreamLaunchProfile,
  SplitNode,
} from "../lib/types";
import { preserveDurablePaneGoal } from "../lib/statusPollProjection";
import { cockpitObjectReviewPatch, mergeCockpitObjectsFromExtractedItems } from "../lib/workstreamExtraction";
import {
  splitNodeInTree,
  removeNodeFromTree,
  updateSizesInTree,
  getAllLeafIds,
  getLeafNode,
  updatePaneCwdInTree,
  updatePanePreviewUrlInTree,
} from "../lib/splitUtils";
import { destroyBrowserPtys, writeBrowserPtys } from "../hooks/usePty";
import type { AgentProviderAvailability } from "../lib/agentProviders";
import { providerDefinition } from "../lib/agentProviders";
import type { WorkstreamOpsContext } from "../lib/workstreamOpsContext";
import { projectEmojiFor } from "../lib/projectEmoji";
import { saveWorkstreamQuestEnabled, workstreamQuestEnabledPreference } from "../lib/gamification";
import { persistedMainUserAsk } from "../lib/terminalMainUserAsk";
import {pendingOwnerProjectionMatches,type ExclusiveOwnerChildRequest} from '../lib/exclusiveOwnerChild';
import {
  planCanvasLanes,
  planCanvasRow,
  resolveCanvasNodeProjects,
} from "../lib/canvasArrange";
import { waitForClosePersistence } from "../lib/closePersistence";
import { registerTaskRun } from "../lib/canonicalTaskRuntime";
import { recordCanvasNodeMovement, recordMapViewportChange } from "../lib/terminalGeometryLog";
import type { MapViewportTrigger } from "../lib/mapViewportTrace";
import { flushStorageWrites } from "../lib/storageGovernor";
import { mergeEarlierSessions } from "../lib/childTerminals";
import { IDENTITY_COLORS } from "../lib/tokens";

// Muted identity palette (--identity-1..6); the hex values live once in lib/tokens.ts.
const GROUP_COLORS = IDENTITY_COLORS;
const DEFAULT_TAB_EMOJI = "\u2B1B";
const DEFAULT_TAB_TITLE = "Terminal";
const DEFAULT_TAB_COLOR = "#7aa2f7";

function startupCommandForAgent(
  provider: AgentProvider,
  command: string | undefined,
  launchProfile: WorkstreamLaunchProfile,
  mission: string
) {
  if (!command) return undefined;
  if (launchProfile === "terminal") return command;
  const quotedMission = shellQuote(mission);
  if (command.includes("agent-provider-adapter.sh")) {
    return `${command} headless ${quotedMission}`;
  }
  if (provider === "codex") return `${command} exec --json ${quotedMission}`;
  if (provider === "claude") return `${command} -p --output-format=stream-json ${quotedMission}`;
  return `${command} ${quotedMission}`;
}

function launchModeForAgent(label: string, fallback: string, launchProfile: WorkstreamLaunchProfile) {
  return launchProfile === "headless"
    ? `${label} headless status stream`
    : fallback;
}

function configuredTerminalRendererMode(): WorkspaceUiState["terminalRendererMode"] | null {
  const mode = import.meta.env.VITE_TERMINAL_RENDERER_MODE;
  return mode === "web-xterm" ||
    mode === "native-vte" ||
    mode === "native-gpu" ||
    mode === "canvas2d"
    ? mode
    : null;
}

function configuredWorkspaceMode(): WorkspaceUiState["workspaceMode"] | null {
  const mode = import.meta.env.VITE_WORKSPACE_MODE;
  return mode === "split" || mode === "canvas" || mode === "graph" ? mode : null;
}

function configuredWorkspaceResetState(): boolean {
  return import.meta.env.VITE_WORKSPACE_RESET_STATE === "1";
}

function configuredTerminalHeaderVerifierFixture(): boolean {
  return import.meta.env.VITE_TERMINAL_HEADER_VERIFIER_FIXTURE === "1";
}

function configuredTerminal100Soak(): boolean {
  return import.meta.env.VITE_TERMINAL_100_SOAK === "1";
}

const FORCED_TERMINAL_RENDERER_MODE = configuredTerminalRendererMode();
const FORCED_WORKSPACE_MODE = configuredWorkspaceMode();
const FORCE_WORKSPACE_RESET_STATE = configuredWorkspaceResetState();
const TERMINAL_HEADER_VERIFIER_FIXTURE = configuredTerminalHeaderVerifierFixture();
const TERMINAL_100_SOAK = configuredTerminal100Soak();
// Map is home (Noam 2026-11-06, "Map only, focus mode"): the old split view is gone from normal use.
// Showing a terminal opens it full-window (immersive focus); leaving focus returns to the map.
// Verifier runs that force a mode or reset state keep the old split behaviour.
export const MAP_IS_HOME = !FORCED_WORKSPACE_MODE && !FORCE_WORKSPACE_RESET_STATE;

// Reset/verify runs (VITE_WORKSPACE_RESET_STATE=1) clear and re-persist the
// workspace on load. They run on the SAME origin as the real app, so if they
// shared this key a verify run would wipe the user's actual tabs/projects.
// Namespace the key under reset mode so test runs only ever touch a throwaway
// key and can never read, clear, or overwrite production state.
export const WORKSPACE_STORAGE_KEY = FORCE_WORKSPACE_RESET_STATE
  ? "terminal-workspace.test"
  : "terminal-workspace.v1";

type WorkstreamEventInput = {
  kind: WorkstreamEventKind;
  label: string;
  detail?: string;
  status?: WorkstreamStatus;
};

type QueueWorkstreamInputOptions = {
  source?: "operator" | "mission-control";
  label?: string;
};

type WorkstreamControlOptions = {
  source?: "operator" | "mission-control";
  label?: string;
};

type RecentlyClosedTerminal = {
  kind: "terminal";
  tab: Tab;
  nodes: CanvasNode[];
  activeTabId: string | null;
  activeTerminalId: string | null;
  selectedNodeId: string | null;
  selectedNodeIds: string[];
};

type CanvasAlignMode = "left" | "center-x" | "right" | "top" | "center-y" | "bottom";
type CanvasDistributeMode = "horizontal" | "vertical";

function createWorkstreamEvent(input: WorkstreamEventInput): WorkstreamEvent {
  return {
    id: crypto.randomUUID(),
    at: Date.now(),
    ...input,
  };
}

function appendWorkstreamEvent(events: WorkstreamEvent[] | undefined, input: WorkstreamEventInput) {
  return [...(events ?? []), createWorkstreamEvent(input)].slice(-12);
}

export function createAgentWorkstreamRunId(provider: AgentProvider, createdAt: number) {
  const suffix = crypto.randomUUID().slice(0, 6);
  return `${provider}-${createdAt.toString(36)}-${suffix}`;
}

const DEFAULT_UI_STATE: WorkspaceUiState = {
  workspaceMode: FORCED_WORKSPACE_MODE ?? (MAP_IS_HOME ? "canvas" : "split"),
  terminalRendererMode: FORCED_TERMINAL_RENDERER_MODE ?? "auto",
  immersiveTerminal: {
    enabled: false,
    tabId: null,
    paneId: null,
  },
  fileExplorerWidth: 260,
  // Explorer is a toggle, not a permanent third column — terminal-first tools
  // keep the file tree hidden until summoned. Distill pass: rail + sessions +
  // the work surface by default; open files from the dock rail when needed.
  fileExplorerCollapsed: true,
  canvasSidebarCollapsed: false,
  canvasSidebarSortMode: "project",
  canvasSidebarManualOrderBy: "custom",
  canvasSidebarManualOrder: [],
  canvasSidebarGroupOrder: [],
  terminalSidebarCollapsed: false,
  primarySidebarCollapsed: false,
  primarySidebarPanel: "sessions",
  projectSidebarExpandedSections: [],
  previewUrl: "http://127.0.0.1:3000",
  workstreamQuestEnabled: false,
};
const DEFAULT_CANVAS_STATE: CanvasState = {
  nodes: [
    {
      id: "welcome-canvas-node",
      type: "note",
      title: "Workspace Map",
      x: 120,
      y: 90,
      width: 320,
      height: 190,
      content: "Map the project, active shells, and files that matter to the current run.",
    },
  ],
  selectedNodeId: "welcome-canvas-node",
  viewport: { x: 0, y: 0, zoom: 1 },
};
const TERMINAL_MAP_NODE_SIZE = { width: 1180, height: 720 };
const CANVAS_PROJECT_LANE_GAP = 48;
const CANVAS_PROJECT_TERMINAL_GAP = 40;
const AUTO_READABLE_TERMINAL_SIZES = new Set(["1180x720", "1180x560"]);
const MAX_RECENTLY_CLOSED_ITEMS = 10;
const CANVAS_NODE_MIN_SIZE: Record<CanvasNode["type"], { width: number; height: number }> = {
  terminal: TERMINAL_MAP_NODE_SIZE,
  preview: { width: 620, height: 420 },
  file: { width: 260, height: 120 },
  note: { width: 220, height: 120 },
  board: { width: 380, height: 280 },
};

function snapCanvasCoordinate(value: number) {
  return Math.round(value);
}

function cloneCanvasNode(node: CanvasNode): CanvasNode {
  return {
    ...node,
    taskBinding: node.taskBinding ? { ...node.taskBinding } : undefined,
  };
}

function normalizedTerminalNodeSize(node: CanvasNode) {
  if (!node.userSized && AUTO_READABLE_TERMINAL_SIZES.has(`${node.width}x${node.height}`)) {
    return TERMINAL_MAP_NODE_SIZE;
  }
  return {
    width: Math.max(node.width, TERMINAL_MAP_NODE_SIZE.width),
    height: Math.max(node.height, TERMINAL_MAP_NODE_SIZE.height),
  };
}

function tabForFreshRestore(tab: Tab): Tab {
  return {
    ...tab,
    terminals: [],
    splitLayout: structuredClone(tab.splitLayout),
    workstream: tab.workstream ? structuredClone(tab.workstream) : undefined,
  };
}

function recentlyClosedTerminalFor(state: WorkspaceState, tab: Tab): RecentlyClosedTerminal {
  return {
    kind: "terminal",
    tab: {
      ...tab,
      splitLayout: structuredClone(tab.splitLayout),
      workstream: tab.workstream ? structuredClone(tab.workstream) : undefined,
      terminals: tab.terminals.map((terminal) => ({ ...terminal })),
    },
    nodes: state.canvasState.nodes
      .filter((node) => node.terminalTabId === tab.id)
      .map(cloneCanvasNode),
    activeTabId: state.activeTabId,
    activeTerminalId: state.activeTerminalId,
    selectedNodeId: state.canvasState.selectedNodeId,
    selectedNodeIds: [...(state.canvasState.selectedNodeIds ?? [])],
  };
}

interface ClosedRestoreTarget {
  cwd: string;
  title?: string;
  providerName?: string;
}

export type TerminalCloseReason = "slash-exit" | "terminal-x" | "sidebar-x" | "operator";

function restoreTargetForTab(
  tab: Tab,
  liveCwds: Record<string, string> = {},
): ClosedRestoreTarget | null {
  const cwd =
    tab.initialCwd?.trim() ||
    tab.terminals
      .map((terminal) => liveCwds[terminal.id]?.trim())
      .find((candidate): candidate is string => Boolean(candidate));
  if (!cwd) return null;
  return {
    cwd,
    title: tab.title?.trim() || undefined,
    providerName: tab.restoreName?.trim() || undefined,
  };
}

function pushRecentlyClosed(
  items: RecentlyClosedTerminal[],
  item: RecentlyClosedTerminal,
): RecentlyClosedTerminal[] {
  return [item, ...items.filter((candidate) => candidate.tab.id !== item.tab.id)]
    .slice(0, MAX_RECENTLY_CLOSED_ITEMS);
}

function cockpitObjectsForReview(tab: Tab, at: number) {
  if (!tab.workstream) return [];
  return mergeCockpitObjectsFromExtractedItems(tab.workstream.cockpitObjects, tab.id, {
    task: tab.workstream.extractedTasks,
    blocker: tab.workstream.extractedBlockers,
    evidence: tab.workstream.extractedEvidence,
    "next-action": tab.workstream.extractedNextActions,
  }, at);
}

/** Reserve a tab identity without publishing a card or starting a terminal. */
export function createDefaultTab(overrides: Partial<Tab> = {}): Tab {
  const paneId = crypto.randomUUID();
  return {
    id: crypto.randomUUID(),
    title: DEFAULT_TAB_TITLE,
    emoji: DEFAULT_TAB_EMOJI,
    color: DEFAULT_TAB_COLOR,
    groupId: null,
    terminals: [],
    splitLayout: { id: paneId, type: "terminal" as const },
    activePaneId: paneId,
    ...overrides,
  };
}

interface WorkspaceState {
  tabs: Tab[];
  groups: Group[];
  terminalGroups: Group[];
  openFiles: OpenFile[];
  activeTabId: string | null;
  activeTerminalId: string | null;
  activeGroupId: string | null;
  activeGroupFilter: string | null;
  projectRoot: string | null;
  pinnedProjects: string[];
  // Live cwd per PTY id (from /proc/<pid>/cwd), polled while a terminal is
  // mounted. Display-only — NOT persisted and NOT the session's project
  // identity, so a `cd`/`z` shows where you are without renaming the project.
  liveCwds: Record<string, string>;
  /** Exact daemon-owned PTY ids from the most recent successful reconciliation. */
  liveSessionIds: string[];
  // Git toplevel per PTY id (`git rev-parse --show-toplevel` of the live cwd),
  // resolved when the cwd changes. Lets the header show the real repo's name as
  // the project even when the stored project root is a shallow category folder.
  // Display-only — NOT persisted. "" means resolved-but-not-a-repo.
  liveGitRoots: Record<string, string>;
  workspaceUiState: WorkspaceUiState;
  canvasState: CanvasState;
  recentlyClosed: RecentlyClosedTerminal[];
  /** All checkpointed sessions, including unknown and operator-closed records. */
  recoverySessions: RecoverySessionRecord[];
  /** Dismissed review rows remain on disk and can still be restored explicitly. */
  dismissedRecoverySessionKeys: string[];
  closedSessionIds: string[];
  /** Provider conversation ids explicitly closed by the operator. */
  closedProviderSessionIds: string[];
  closedRestoreTargets: ClosedRestoreTarget[];
  recoveryTransfers: RecoveryTransfer[];
  agentRecoveryMigrationVersion: number;
  // True while the durable on-disk layout is being loaded (only when
  // localStorage was empty/reset). Terminals must not mount until this clears,
  // or they would spawn against the default tab's id and then be swapped out.
  hydrating: boolean;

  // Tab actions
  addTab: (tab?: Partial<Tab>, placement?: { x: number; y: number }, policy?: {preserveProjectOwnership?: boolean;preserveSelection?:boolean}) => void;
  /** Replace the restored tab set after async disk-hydration + orphan reconcile. */
  hydrateRestoredWorkspace: (payload: {
    tabs: Tab[];
    activeTabId: string | null;
    liveCwds?: Record<string, string>;
    liveSessionIds?: string[];
    liveGitRoots?: Record<string, string>;
    closedSessionIds?: string[];
    closedProviderSessionIds?: string[];
    closedRestoreTargets?: ClosedRestoreTarget[];
    agentRecoveryMigrationVersion?: number;
    recoverySessions?: RecoverySessionRecord[];
    dismissedRecoverySessionKeys?: string[];
    recoveryTransfers?: RecoveryTransfer[];
  }) => void;
  removeTab: (id: string) => void;
  /** Let a blank placeholder card start its shell (the operator clicked Start terminal). */
  startTab: (id: string) => void;
  closeTerminalSession: (id: string, reason?: TerminalCloseReason) => Promise<void>;
  /** Handover: move a finished session off the map and under its successor's card. */
  archivePredecessor: (predecessorTabId: string, successorTabId: string, savedText?: string) => void;
  /** Project a verified host handoff while retaining every earlier native session. */
  archivePredecessorPreservingSessions: (predecessorTabId: string, successorTabId: string, savedText?: string) => boolean;
  clearEarlierSession: (tabId: string, index: number) => Promise<void>;
  clearAllEarlierSessions: (tabId: string) => Promise<void>;
  restoreRecoverySession: (id: string) => Promise<void>;
  dismissRecoverySessions: (keys: string[]) => void;
  restoreLastClosed: () => boolean;
  setActiveTab: (id: string) => void;
  updateTab: (id: string, updates: Partial<Tab>) => void;
  queueWorkstreamInput: (tabId: string, text: string, options?: QueueWorkstreamInputOptions) => string | null;
  markWorkstreamInputSent: (tabId: string, inputId: string) => void;
  recordWorkstreamEvent: (tabId: string, event: WorkstreamEventInput) => void;
  recordWorkstreamMemory: (tabId: string, memory: string) => void;
  reviewCockpitObject: (tabId: string, objectId: string, reviewState: WorkstreamCockpitObjectReviewState) => void;
  interruptWorkstream: (tabId: string) => Promise<void>;
  stopWorkstream: (tabId: string) => Promise<void>;
  restartWorkstream: (tabId: string, options?: WorkstreamControlOptions) => Promise<void>;
  reviewWorkstream: (tabId: string, options?: { source?: "operator" | "mission-control"; label?: string }) => void;
  requestWorktreeCleanup: (tabId: string, options?: WorkstreamControlOptions) => void;
  executeWorktreeCleanup: (tabId: string) => Promise<void>;
  reorderTabs: (fromIndex: number, toIndex: number) => void;

  // Group actions
  addGroup: (name: string, color?: string, projectRoot?: string) => string;
  removeGroup: (id: string) => void;
  updateGroup: (id: string, updates: Partial<Group>) => void;
  setGroupFilter: (groupId: string | null) => void;
  switchProject: (groupId: string | null) => void;
  setProjectRoot: (path: string | null, syncTerminal?: boolean) => void;
  pinProject: (path: string) => void;
  unpinProject: (path: string) => void;
  setActiveTerminal: (id: string | null) => void;
  setLiveCwd: (id: string, cwd: string) => void;
  setLiveGitRoot: (id: string, gitRoot: string) => void;
  refreshLiveCwd: (id: string) => Promise<void>;
  replaceTerminalTaskLineup: (tabId: string, paneId: string, taskLineup: TaskLineupItem[]) => void;
  setTerminalTaskSidebarCollapsed: (tabId: string, paneId: string, collapsed: boolean, nodeId?: string) => void;
  addOpenFile: (file: OpenFile) => void;
  removeOpenFile: (path: string) => void;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  reconcileCanvasState: () => void;
  reconcileProjectGroups: () => void;
  updateWorkspaceUiState: (updates: Partial<WorkspaceUiState>) => void;
  enterImmersiveTerminal: (tabId: string, paneId: string) => void;
  exitImmersiveTerminal: () => void;
  toggleImmersiveTerminal: (tabId: string, paneId: string) => void;
  addCanvasNode: (node: Omit<CanvasNode, "id"> & { id?: string }) => void;
  updateCanvasNode: (id: string, updates: Partial<CanvasNode>, source?: "resize" | "workspace-update") => void;
  renameCanvasNode: (id: string, title: string) => void;
  moveCanvasNodes: (ids: string[], delta: { x: number; y: number }) => void;
  alignCanvasNodes: (ids: string[], mode: CanvasAlignMode) => void;
  distributeCanvasNodes: (ids: string[], mode: CanvasDistributeMode) => void;
  arrangeProjectRow: (groupId: string) => void;
  arrangeCanvasProjectLanes: () => void;
  reorderCanvasSidebarNodes: (draggedId: string, targetId: string, place: "before" | "after") => void;
  reorderSidebarGroups: (draggedId: string, targetId: string, place: "before" | "after", currentOrder: string[]) => void;
  syncSidebarGroupOrder: (visibleOrder: string[]) => void;
  /** Remember each card's slot so closing or opening a terminal never reshuffles the list. */
  syncSidebarCardOrder: (visibleNodeIds: string[]) => void;
  reorderCanvasNodes: (draggedId: string, targetId: string, place: "before" | "after") => void;
  removeCanvasNode: (id: string) => void;
  selectCanvasNode: (id: string | null) => void;
  /** One atomic write for a click on a card: the card's OWN tab and node, never a lookup by folder or pane. */
  selectCard: (nodeId: string) => void;
  selectCanvasNodes: (ids: string[]) => void;
  updateCanvasViewport: (viewport: Partial<CanvasState["viewport"]>, trigger: MapViewportTrigger) => void;

  // Split pane actions
  splitPane: (
    tabId: string,
    paneId: string,
    direction: "horizontal" | "vertical",
    cwd?: string,
    paneType?: "terminal" | "preview",
    previewUrl?: string,
    linkedTerminalPaneId?: string,
  ) => string;
  updatePreviewPaneUrl: (tabId: string, paneId: string, previewUrl: string) => void;
  closePane: (tabId: string, paneId: string) => void;
  setActivePane: (tabId: string, paneId: string) => void;
  updateSplitSizes: (tabId: string, splitNodeId: string, sizes: number[]) => void;

  // Computed
  getFilteredTabs: () => Tab[];
  getActiveTab: () => Tab | undefined;
}

const initialTab = createDefaultTab();

let pendingProjectSwitchFrame: number | null = null;
let pendingProjectSwitchToken = 0;
let workspaceMutationVersion = 0;

function cancelPendingProjectSwitchActivation() {
  pendingProjectSwitchToken += 1;
  if (pendingProjectSwitchFrame !== null && typeof window !== "undefined") {
    window.cancelAnimationFrame(pendingProjectSwitchFrame);
  }
  pendingProjectSwitchFrame = null;
}

function scheduleProjectSwitchActivation(groupId: string | null, tabId: string | null) {
  cancelPendingProjectSwitchActivation();
  if (!tabId) return;
  const token = pendingProjectSwitchToken;
  const activate = () => {
    pendingProjectSwitchFrame = null;
    if (token !== pendingProjectSwitchToken) return;
    const state = useWorkspaceStore.getState();
    if (state.activeGroupFilter !== groupId) return;
    if (!state.tabs.some((tab) => tab.id === tabId)) return;
    useWorkspaceStore.setState({
      activeTabId: tabId,
      activeTerminalId: null,
    });
  };
  if (typeof window === "undefined") {
    activate();
    return;
  }
  pendingProjectSwitchFrame = window.requestAnimationFrame(activate);
}

interface PersistedWorkspace {
  tabs?: Tab[];
  groups?: Group[];
  openFiles?: OpenFile[];
  activeTabId?: string | null;
  activeTerminalId?: string | null;
  activeGroupId?: string | null;
  activeGroupFilter?: string | null;
  projectRoot?: string | null;
  pinnedProjects?: string[];
  workspaceUiState?: Partial<WorkspaceUiState>;
  canvasState?: CanvasState;
  closedSessionIds?: string[];
  closedProviderSessionIds?: string[];
  closedRestoreTargets?: ClosedRestoreTarget[];
  agentRecoveryMigrationVersion?: number;
  dismissedRecoverySessionKeys?: string[];
  recoveryTransfers?: RecoveryTransfer[];
}

interface RecoveryTransfer {
  sourceTabId: string;
  targetTabId: string;
  sourceTerminalId: string;
  replacementTerminalId: string;
  sourcePaneId: string;
  targetPaneId: string;
  provider: "codex" | "claude";
  providerSessionId: string;
}

function applyRecoveryTransfers(tabs: Tab[], transfers: RecoveryTransfer[]): Tab[] {
  let nextTabs = tabs;
  for (const transfer of transfers) {
    const sourceIndex = nextTabs.findIndex((tab) => tab.id === transfer.sourceTabId);
    const targetIndex = nextTabs.findIndex((tab) => tab.id === transfer.targetTabId);
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) continue;
    const source = nextTabs[sourceIndex];
    const target = nextTabs[targetIndex];
    const sourceTemplate = source.terminals.find((terminal) => terminal.id !== transfer.sourceTerminalId) ?? source.terminals[0];
    const targetTemplate = target.terminals.find((terminal) => terminal.id !== transfer.sourceTerminalId) ?? target.terminals[0];
    if (!sourceTemplate || !targetTemplate) continue;
    const moved = {
      ...targetTemplate,
      id: transfer.sourceTerminalId,
      paneId: transfer.sourcePaneId,
      status: "starting" as const,
      reused: true,
      recoveryLifecycle: "alive" as const,
      agentProvider: transfer.provider,
      providerSessionId: transfer.providerSessionId,
      lastError: undefined,
    };
    const replacement = {
      ...sourceTemplate,
      id: transfer.replacementTerminalId,
      paneId: transfer.targetPaneId,
      status: "starting" as const,
      reused: false,
      recoveryLifecycle: "alive" as const,
      agentProvider: "shell" as const,
      providerSessionId: undefined,
      lastError: undefined,
    };
    nextTabs = nextTabs.map((tab, index) => {
      if (index === sourceIndex) return { ...tab, terminals: [replacement], activePaneId: transfer.targetPaneId, splitLayout: { ...tab.splitLayout, id: transfer.targetPaneId } };
      if (index === targetIndex) return { ...tab, terminals: [moved], activePaneId: transfer.sourcePaneId, splitLayout: { ...tab.splitLayout, id: transfer.sourcePaneId } };
      return tab;
    });
  }
  return nextTabs;
}

function persistedTerminalSnapshot(terminal: TerminalState): TerminalState {
  return {
    id: terminal.id,
    paneId: terminal.paneId,
    reviewedCompletionAt: terminal.reviewedCompletionAt,
    reviewedCompletionSessionId: terminal.reviewedCompletionSessionId,
    cols: terminal.cols,
    rows: terminal.rows,
    status: "starting",
    reused: false,
    previewUrl: terminal.previewUrl,
    durableActivity: terminal.durableActivity,
    taskLineup: terminal.taskLineup,
    // TC-060: the last known Task line is persisted so the FIRST paint after a relaunch
    // states what the pane was about. Without it every card started with no line and the
    // header's own factless fallback printed "No task declared" until a poll landed.
    taskLine: terminal.taskLine,
    nowLine: terminal.nowLine,
    agentProvider: terminal.agentProvider,
    providerSessionId: terminal.providerSessionId,
    // Keep the pane's validated Goal across a desktop restart. Live status is
    // refreshed after reattach, but dropping this identity made the first render
    // depend on a timely sidecar read and allowed a shared project purpose to leak in.
    statusSummary: terminal.statusSummary,
    statusSummaryUpdatedAt: terminal.statusSummaryUpdatedAt,
    statusSummarySource: terminal.statusSummarySource,
    purpose: terminal.purpose,
    mainUserAsk: persistedMainUserAsk(terminal.mainUserAsk),
    taskSidebarCollapsed: terminal.taskSidebarCollapsed,
    lastStatusAt: terminal.lastStatusAt,
  };
}

function withRestartableTerminals(tab: Tab): Tab {
  const leafIds = new Set(getAllLeafIds(tab.splitLayout));
  return {
    ...tab,
    terminals: tab.terminals
      .filter((terminal) => leafIds.has(terminal.paneId))
      .map((terminal) => ({
        ...terminal,
        mainUserAsk: persistedMainUserAsk(terminal.mainUserAsk),
        status: "starting",
        recoveryLifecycle: "unknown",
        manualStopRequested: false,
        reused: false,
        previewUrl: terminal.previewUrl,
        lastError: undefined,
      })),
  };
}

function isLegacyAnonymousRecoveredTab(tab: Tab) {
  return (
    tab.id.startsWith("recovered-tab-") ||
    (tab.title === "Recovered" && !tab.initialCwd && !tab.workstream)
  );
}

function withoutLegacyRecoveredTabs(tabs: Tab[]) {
  return tabs.filter((tab) => !isLegacyAnonymousRecoveredTab(tab));
}

function withoutClosedSessionTabs(
  tabs: Tab[],
  closedSessionIds: Set<string>,
  closedProviderSessionIds: Set<string> = new Set(),
) {
  return tabs.flatMap((tab) => {
    if (tab.terminals.length === 0) return [tab];
    const isClosed = (terminal: TerminalState) =>
      closedSessionIds.has(terminal.id) ||
      Boolean(terminal.providerSessionId && closedProviderSessionIds.has(terminal.providerSessionId));
    const closedPanes = tab.terminals
      .filter(isClosed)
      .map((terminal) => terminal.paneId);
    if (closedPanes.length === 0) return [tab];

    let splitLayout = tab.splitLayout;
    for (const paneId of closedPanes) {
      if (getAllLeafIds(splitLayout).length <= 1) break;
      splitLayout = removeNodeFromTree(splitLayout, paneId) ?? splitLayout;
    }
    const leaves = new Set(getAllLeafIds(splitLayout));
    const terminals = tab.terminals.filter(
      (terminal) => !isClosed(terminal) && leaves.has(terminal.paneId),
    );
    if (terminals.length === 0) return [];
    return [{
      ...tab,
      splitLayout,
      terminals,
      activePaneId: tab.activePaneId !== null && leaves.has(tab.activePaneId)
        ? tab.activePaneId
        : getAllLeafIds(splitLayout)[0],
    }];
  });
}

function normalizeWorkspaceUiState(uiState: Partial<WorkspaceUiState> | undefined): WorkspaceUiState {
  const terminalRendererMode =
    FORCED_TERMINAL_RENDERER_MODE ??
    (uiState?.terminalRendererMode === "web-xterm" ||
    uiState?.terminalRendererMode === "native-vte" ||
    uiState?.terminalRendererMode === "native-gpu"
      ? uiState.terminalRendererMode
      : "auto");
  // Immersive (fullscreen) terminal mode hides the sidebar AND header, so the only
  // way out is Escape / Ctrl+Shift+F. Persisting it means an accidental toggle survives
  // a reload with no visible exit — the "sidebar disappeared" report. Always hydrate it
  // OFF so it is a per-session state and a restart always restores the sidebar.
  const immersiveTerminal = DEFAULT_UI_STATE.immersiveTerminal;

  return {
    ...DEFAULT_UI_STATE,
    ...uiState,
    workspaceMode:
      FORCED_WORKSPACE_MODE ??
      (MAP_IS_HOME && uiState?.workspaceMode === "split" ? "canvas" :
      uiState?.workspaceMode === "split" ||
      uiState?.workspaceMode === "canvas" ||
      uiState?.workspaceMode === "graph" ||
      uiState?.workspaceMode === "tasks" ||
      uiState?.workspaceMode === "agents"
        ? uiState.workspaceMode
        : DEFAULT_UI_STATE.workspaceMode),
    terminalRendererMode,
    immersiveTerminal,
    primarySidebarPanel:
      uiState?.primarySidebarPanel === "map"
        ? "map"
        : uiState?.primarySidebarPanel === "tasks"
          ? "tasks"
          : "sessions",
    // A restart always presents the map in its stable project/lane projection;
    // manual drag order remains available as an in-session choice.
    canvasSidebarSortMode: "project",
    canvasSidebarManualOrderBy:
      uiState?.canvasSidebarManualOrderBy === "recent" || uiState?.canvasSidebarManualOrderBy === "name"
        ? uiState.canvasSidebarManualOrderBy
        : "custom",
    canvasSidebarManualOrder: Array.isArray(uiState?.canvasSidebarManualOrder)
      ? uiState.canvasSidebarManualOrder.filter((id): id is string => typeof id === "string")
      : [],
    canvasSidebarGroupOrder: Array.isArray(uiState?.canvasSidebarGroupOrder)
      ? uiState.canvasSidebarGroupOrder.filter((id): id is string => typeof id === "string")
      : [],
    projectSidebarExpandedSections: Array.isArray(uiState?.projectSidebarExpandedSections)
      ? uiState.projectSidebarExpandedSections.filter((section): section is string => typeof section === "string")
      : [],
    previewUrl: typeof uiState?.previewUrl === "string" && uiState.previewUrl.trim()
      ? uiState.previewUrl
      : DEFAULT_UI_STATE.previewUrl,
    // Experimental in the public preview: its own saved preference (see
    // workstreamQuestEnabledPreference), never the layout snapshot.
    workstreamQuestEnabled: workstreamQuestEnabledPreference(),
  };
}

function terminalNodePosition(index: number) {
  return {
    x: 120 + (index % 3) * 1260,
    y: 100 + Math.floor(index / 3) * 800,
  };
}

function terminalNodeForTab(tab: Tab, index: number): CanvasNode {
  const position = terminalNodePosition(index);
  return {
    id: `terminal-map-${tab.id}`,
    type: "terminal",
    title: tab.title,
    x: position.x,
    y: position.y,
    width: TERMINAL_MAP_NODE_SIZE.width,
    height: TERMINAL_MAP_NODE_SIZE.height,
    terminalTabId: tab.id,
    linkedTerminalPaneId: tab.activePaneId,
    terminalCwd: tab.initialCwd,
  };
}

function normalizeProjectPath(path?: string | null) {
  const trimmed = path?.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\/+$/, "") || trimmed;
}

function projectNameFromPath(path: string) {
  return path.split("/").filter(Boolean).pop() || path || "Project";
}

function generatedProjectNameForRoot(projectRoot?: string | null) {
  const normalizedRoot = normalizeProjectPath(projectRoot);
  return normalizedRoot ? projectNameFromPath(normalizedRoot) : null;
}

function isCategoryProjectName(name?: string | null) {
  return /^(?:data|ai-development|content-creation|web-dev|devops|productivity|freelance|misc|bots\+automation|bots-automation)$/i.test(name?.trim() ?? "");
}

function groupLooksAutoNamed(group: Group, projectRoot?: string | null) {
  const root = normalizeProjectPath(projectRoot ?? group.projectRoot);
  const rootTail = root ? projectNameFromPath(root) : undefined;
  return Boolean(
      group.name?.toLocaleLowerCase() === rootTail?.toLocaleLowerCase() ||
      projectNameIsRootAncestor(group.name, root) ||
      isCategoryProjectName(group.name),
  );
}

function projectNameAfterRootChange(group: Group, nextRoot?: string | null) {
  const previousGeneratedName = generatedProjectNameForRoot(group.projectRoot);
  const nextGeneratedName = generatedProjectNameForRoot(nextRoot);
  if (!nextGeneratedName) return group.name;
  return !previousGeneratedName || group.name === previousGeneratedName || groupLooksAutoNamed(group, nextRoot)
    ? nextGeneratedName
    : group.name;
}

function projectIdFromPath(path: string, groups: Group[]) {
  let hash = 0;
  for (let index = 0; index < path.length; index += 1) {
    hash = ((hash << 5) - hash + path.charCodeAt(index)) | 0;
  }
  const base = `project-${Math.abs(hash).toString(36)}`;
  let candidate = base;
  let suffix = 2;
  const groupIds = new Set(groups.map((group) => group.id));
  while (groupIds.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function pathBelongsToProject(path: string, projectRoot?: string | null) {
  const normalizedPath = normalizeProjectPath(path);
  const normalizedRoot = normalizeProjectPath(projectRoot);
  if (!normalizedPath || !normalizedRoot) return false;
  return normalizedPath === normalizedRoot || normalizedPath.startsWith(`${normalizedRoot}/`);
}

function projectNameIsRootAncestor(projectName: string, projectRoot?: string | null) {
  const root = normalizeProjectPath(projectRoot);
  if (!root) return false;
  return root.split("/").filter(Boolean).slice(0, -1).includes(projectName);
}

function projectGroupIsShallowCategory(group: Group, path: string) {
  const root = normalizeProjectPath(group.projectRoot);
  if (!root || root === path || !pathBelongsToProject(path, root)) return false;
  return groupLooksAutoNamed(group, root) && isCategoryProjectName(projectNameFromPath(root));
}

function isCommonNonProjectChild(name?: string) {
  return /^(?:src|source|lib|components|pages|app|tests?|spec|docs?|scripts?|bin|dist|build|target|node_modules|src-tauri|public|assets|static|config|configs?)$/i.test(name ?? "");
}

function projectGroupIsShallowAncestor(group: Group, path: string) {
  const root = normalizeProjectPath(group.projectRoot);
  if (!root || root === path || !pathBelongsToProject(path, root)) return false;
  if (!groupLooksAutoNamed(group, root)) return false;
  const relativeParts = path.slice(root.length + 1).split("/").filter(Boolean);
  if (relativeParts.length !== 1) return false;
  return !isCommonNonProjectChild(relativeParts[0]);
}

function bestProjectGroupForPath(path: string, groups: Group[]) {
  const candidates = groups
    .filter((group) => pathBelongsToProject(path, group.projectRoot))
    .sort((left, right) => {
      const leftRoot = normalizeProjectPath(left.projectRoot) ?? "";
      const rightRoot = normalizeProjectPath(right.projectRoot) ?? "";
      return rightRoot.length - leftRoot.length;
    });
  const best = candidates[0];
  return best && !projectGroupIsShallowCategory(best, path) && !projectGroupIsShallowAncestor(best, path)
    ? best
    : undefined;
}

function shouldDropEmptyGeneratedProjectGroup(group: Group, usedGroupIds: Set<string>) {
  return (
    !usedGroupIds.has(group.id) &&
    group.emojiSource !== "user" &&
    (isCategoryProjectName(group.name) ||
      isCategoryProjectName(projectNameFromPath(group.projectRoot ?? "")) ||
      projectNameIsRootAncestor(group.name, group.projectRoot))
  );
}

function shouldDropEmptyGeneratedAncestorGroup(group: Group, groups: Group[], usedGroupIds: Set<string>) {
  const root = normalizeProjectPath(group.projectRoot);
  if (!root || usedGroupIds.has(group.id) || group.emojiSource === "user" || !groupLooksAutoNamed(group, root)) {
    return false;
  }
  return groups.some((candidate) =>
    candidate.id !== group.id &&
    usedGroupIds.has(candidate.id) &&
    pathBelongsToProject(candidate.projectRoot ?? "", root),
  );
}

function disambiguateGeneratedProjectNames(groups: Group[]) {
  const byName = new Map<string, Group[]>();
  for (const group of groups) {
    const root = normalizeProjectPath(group.projectRoot);
    if (!root || group.emojiSource === "user") continue;
    const generatedName = projectNameFromPath(root);
    if (group.name !== generatedName && !group.name.startsWith(`${generatedName} · `)) continue;
    const key = generatedName.toLocaleLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), group]);
  }

  const duplicateNames = new Set(
    [...byName.values()].filter((candidates) => candidates.length > 1).flat().map((group) => group.id),
  );
  if (duplicateNames.size === 0) return groups;

  return groups.map((group) => {
    if (!duplicateNames.has(group.id)) return group;
    const root = normalizeProjectPath(group.projectRoot) ?? "";
    const parts = root.split("/").filter(Boolean);
    const generatedName = projectNameFromPath(root);
    const parent = parts[parts.length - 2];
    return parent && parent !== generatedName
      ? { ...group, name: `${generatedName} · ${parent}` }
      : group;
  });
}

function terminalLiveCwd(tab: Tab, liveCwds?: Record<string, string>) {
  if (!liveCwds) return undefined;
  const activeTerminal = tab.terminals.find((terminal) => terminal.paneId === tab.activePaneId);
  if (activeTerminal && liveCwds[activeTerminal.id]) return liveCwds[activeTerminal.id];
  return tab.terminals.map((terminal) => liveCwds[terminal.id]).find(Boolean);
}

function terminalProjectPath(
  tab: Tab,
  nodesByTabId: Map<string, CanvasNode>,
  liveCwds?: Record<string, string>,
  liveGitRoots?: Record<string, string>
) {
  const activeTerminal = tab.terminals.find((terminal) => terminal.paneId === tab.activePaneId);
  const terminalIds = [
    ...(activeTerminal ? [activeTerminal.id] : []),
    ...tab.terminals.filter((terminal) => terminal.id !== activeTerminal?.id).map((terminal) => terminal.id),
  ];
  // The remembered working folder (projectCwd) decides, then where the card was
  // opened; the raw live folder is only read into projectCwd by the reconciler.
  // The card node's terminalCwd follows the shell around, so it is only a last resort.
  const startCwd = tab.projectCwd ?? tab.initialCwd ?? nodesByTabId.get(tab.id)?.terminalCwd;
  const currentPath = normalizeProjectPath(startCwd || terminalLiveCwd(tab, liveCwds));
  for (const terminalId of terminalIds) {
    const gitRoot = normalizeProjectPath(liveGitRoots?.[terminalId]);
    if (gitRoot && currentPath && pathBelongsToProject(currentPath, gitRoot)) return gitRoot;
  }
  return currentPath;
}

function isScratchPath(path: string) {
  return /^\/(tmp|var\/tmp)(\/|$)/.test(path) || path.includes("/.dev-tmp/") || path.includes("/scratchpad");
}

function reconcileProjectGroups(
  tabs: Tab[],
  groups: Group[],
  canvasState: CanvasState,
  liveCwds?: Record<string, string>,
  liveGitRoots?: Record<string, string>
) {
  const nodesByTabId = new Map(
    canvasState.nodes
      .filter((node) => node.type === "terminal" && node.terminalTabId)
      .map((node) => [node.terminalTabId as string, node])
  );
  // One canonical group per normalized project path. The first group seen for a
  // root wins; later groups with the SAME root are duplicates (e.g. a folder
  // re-opened, which used to mint a fresh random group id each time) — they are
  // dropped and their tabs remapped onto the canonical group. (TC-034)
  const groupsByRoot = new Map<string, Group>();
  // A group keeps the icon it has: auto-picks happen once, for groups with none,
  // and avoid every icon already in use. Only the user changes it afterwards.
  const generatedEmojis = new Set<string>(
    groups.map((group) => group.emoji).filter((value): value is string => Boolean(value)),
  );
  const remap = new Map<string, string>(); // duplicate group id -> canonical id
  const nextGroups: Group[] = [];
  for (const group of groups) {
    const projectRoot = normalizeProjectPath(group.projectRoot);
    const generatedName = projectRoot ? projectNameFromPath(projectRoot) : group.name;
    const name = projectRoot && groupLooksAutoNamed(group, projectRoot) ? generatedName : group.name;
    const emoji = group.emoji ?? projectEmojiFor(projectRoot ?? group.name, generatedEmojis);
    generatedEmojis.add(emoji);
    const emojiSource: Group["emojiSource"] = group.emojiSource === "user" ? "user" : "generated";
    const normalizedGroup =
      (projectRoot && projectRoot !== group.projectRoot) ||
      group.name !== name ||
      group.emoji !== emoji ||
      group.emojiSource !== emojiSource
      ? { ...group, name, projectRoot: projectRoot ?? group.projectRoot, emoji, emojiSource }
      : group;
    if (projectRoot) {
      const canonical = groupsByRoot.get(projectRoot);
      if (canonical) {
        remap.set(group.id, canonical.id);
        continue; // collapse duplicate project group
      }
      groupsByRoot.set(projectRoot, normalizedGroup);
    }
    nextGroups.push(normalizedGroup);
  }
  const groupIds = new Set(nextGroups.map((group) => group.id));

  const ensureGroupForPath = (path: string) => {
    const existing = groupsByRoot.get(path);
    if (existing) return existing;

    const group: Group = {
      id: projectIdFromPath(path, nextGroups),
      name: projectNameFromPath(path),
      color: GROUP_COLORS[nextGroups.length % GROUP_COLORS.length],
      emoji: projectEmojiFor(path, generatedEmojis),
      emojiSource: "generated",
      projectRoot: path,
    };
    if (group.emoji) generatedEmojis.add(group.emoji);
    nextGroups.push(group);
    groupsByRoot.set(path, group);
    groupIds.add(group.id);
    return group;
  };

  const adoptParentGroupIds = new Set<string>();
  const nextTabsByPath = tabs.map((rawTab) => {
    // A card sits in the project its terminal is working in. The folder it works in
    // is remembered on the card (projectCwd), so a restart or a click that refreshes
    // the live folder never flips it back to where it began; it only moves when the
    // terminal really enters another project folder.
    let tab = rawTab;
    const liveFolder = normalizeProjectPath(terminalLiveCwd(tab, liveCwds));
    const liveGroup = liveFolder ? bestProjectGroupForPath(liveFolder, nextGroups) : undefined;
    const currentGroupId = tab.groupId ? remap.get(tab.groupId) ?? tab.groupId : null;
    const ownedFolder = normalizeProjectPath(tab.projectCwd ?? tab.initialCwd ?? nodesByTabId.get(tab.id)?.terminalCwd);
    // A live terminal entering a separate folder needs its own project even
    // before a group exists. Browsing within/above the owner and scratch work
    // keeps the existing project; remembered ownership still wins without live cwd.
    const separateUnknownFolder = liveFolder && !liveGroup && ownedFolder &&
      !isScratchPath(liveFolder) &&
      !pathBelongsToProject(liveFolder, ownedFolder) &&
      !pathBelongsToProject(ownedFolder, liveFolder);
    if (liveFolder && ((liveGroup && liveGroup.id !== currentGroupId) || separateUnknownFolder) && liveFolder !== tab.projectCwd) {
      tab = { ...tab, projectCwd: liveFolder };
    }
    // Path-based project membership: when nested project roots match the same cwd,
    // the deepest root wins (e.g. parent checkout vs nested app). Otherwise
    // same-path terminals collapse into one canonical project. (TC-034)
    const path = terminalProjectPath(tab, nodesByTabId, liveCwds, liveGitRoots);
    if (!path && tab.groupId && remap.has(tab.groupId)) {
      return { ...tab, groupId: remap.get(tab.groupId) ?? null };
    }
    if (!path) return tab.groupId ? { ...tab, groupId: null } : tab;

    const known = bestProjectGroupForPath(path, nextGroups);
    if (!known && tab.childOf && isScratchPath(path)) {
      // A helper started in a throwaway scratch folder must not mint a project of its
      // own: it follows its parent (below). A helper in any real project folder (even
      // one with no group yet, like botson started from a termfleet card) gets that
      // project's own group.
      adoptParentGroupIds.add(tab.id);
      return tab;
    }
    const group = known ?? ensureGroupForPath(path);
    if (tab.groupId === group.id) return tab;
    return { ...tab, groupId: group.id };
  });

  // A helper terminal an agent started lives in the project of the folder it works
  // in (its link line still shows who started it). Only a helper with no folder of
  // its own falls back to its parent's project.
  const nextTabs = nextTabsByPath.map((tab) => {
    const parentTabId = tab.childOf?.parentTabId;
    if (!parentTabId || terminalProjectPath(tab, nodesByTabId, liveCwds, liveGitRoots)) return tab;
    const parent = nextTabsByPath.find((candidate) => candidate.id === parentTabId);
    return adoptParentGroupIds.has(tab.id) && parent?.groupId && tab.groupId !== parent.groupId
      ? { ...tab, groupId: parent.groupId }
      : tab;
  });

  const usedGroupIds = new Set(nextTabs.map((tab) => tab.groupId).filter((id): id is string => Boolean(id)));
  const finalGroups = disambiguateGeneratedProjectNames(nextGroups.filter((group) =>
    !shouldDropEmptyGeneratedProjectGroup(group, usedGroupIds) &&
    !shouldDropEmptyGeneratedAncestorGroup(group, nextGroups, usedGroupIds)
  ));

  const changed =
    finalGroups.length !== groups.length ||
    finalGroups.some((group, index) => group !== groups[index]) ||
    nextTabs.some((tab, index) => tab !== tabs[index]);

  return changed ? { tabs: nextTabs, groups: finalGroups } : { tabs, groups };
}

function activeProjectContextAfterReconcile(
  state: Pick<WorkspaceState, "tabs" | "activeTabId" | "activeGroupFilter" | "activeGroupId" | "projectRoot">,
  tabs: Tab[],
  groups: Group[]
) {
  const previousActiveTab = state.tabs.find((tab) => tab.id === state.activeTabId);
  const nextActiveTab = tabs.find((tab) => tab.id === state.activeTabId);
  if (!previousActiveTab || !nextActiveTab || previousActiveTab.groupId === nextActiveTab.groupId) {
    return {};
  }
  if (previousActiveTab.groupId === null) return {};
  const wasFollowingPreviousProject =
    state.activeGroupFilter === previousActiveTab.groupId ||
    state.activeGroupId === previousActiveTab.groupId;
  if (!wasFollowingPreviousProject) return {};
  const nextProject = nextActiveTab.groupId
    ? groups.find((group) => group.id === nextActiveTab.groupId)
    : null;
  return {
    activeGroupFilter: nextActiveTab.groupId,
    activeGroupId: nextActiveTab.groupId,
    projectRoot: nextProject?.projectRoot ?? nextActiveTab.initialCwd ?? state.projectRoot,
  };
}

function normalizeCanvasState(canvasState: CanvasState | undefined, tabs: Tab[]): CanvasState {
  const source = canvasState ?? DEFAULT_CANVAS_STATE;
  const tabIds = new Set(tabs.map((tab) => tab.id));
  const liveTerminalIds = new Set(tabs.flatMap((tab) => tab.terminals.map((terminal) => terminal.id)));
  const seenNodeIds = new Set<string>();
  const seenTerminalTabIds = new Set<string>();
  const normalizedNodes: CanvasNode[] = [];

  for (const node of source.nodes) {
    if (seenNodeIds.has(node.id)) continue;
    if (node.id.startsWith("terminal-node-")) continue;
    if ((node.type === "terminal" || node.type === "preview") && node.terminalTabId) {
      if (!tabIds.has(node.terminalTabId)) continue;
      if (node.type === "terminal") {
        if (seenTerminalTabIds.has(node.terminalTabId)) continue;
        seenTerminalTabIds.add(node.terminalTabId);
      }
    }

    const min = CANVAS_NODE_MIN_SIZE[node.type];
    if (node.type === "terminal") {
      const size = normalizedTerminalNodeSize(node);
      const linkedTab = node.terminalTabId
        ? tabs.find((tab) => tab.id === node.terminalTabId)
        : undefined;
      const linkedTerminal =
        linkedTab?.terminals.find((terminal) => terminal.id === node.terminalPtyId) ??
        linkedTab?.terminals.find(
          (terminal) => terminal.paneId === node.linkedTerminalPaneId,
        ) ??
        linkedTab?.terminals.find((terminal) => terminal.paneId === linkedTab.activePaneId);
      normalizedNodes.push({
        ...node,
        // An explicit map-to-pane link is recovery identity, not a view
        // preference. Preserve it even when another split pane was active at
        // shutdown; only fall back to the active pane when the saved link no
        // longer names a terminal owned by this tab.
        linkedTerminalPaneId: linkedTerminal?.paneId ?? node.linkedTerminalPaneId,
        terminalPtyId:
          linkedTerminal?.id ??
          (node.terminalPtyId && liveTerminalIds.has(node.terminalPtyId)
            ? node.terminalPtyId
            : undefined),
        ...size,
      });
    } else if (node.type === "preview") {
      normalizedNodes.push({
        ...node,
        width: Math.max(node.width, min.width),
        height: Math.max(node.height, min.height),
        previewUrl: node.previewUrl ?? DEFAULT_UI_STATE.previewUrl,
      });
    } else {
      normalizedNodes.push({
        ...node,
        width: Math.max(node.width, min.width),
        height: Math.max(node.height, min.height),
      });
    }

    seenNodeIds.add(node.id);
  }

  const missingTerminalNodes = tabs
    .filter((tab) => !seenTerminalTabIds.has(tab.id))
    .map((tab, index) => terminalNodeForTab(tab, seenTerminalTabIds.size + index));
  const nodes = [...normalizedNodes, ...missingTerminalNodes];
  const selectedNodeId =
    nodes.some((node) => node.id === source.selectedNodeId)
      ? source.selectedNodeId
      : nodes[0]?.id ?? null;
  const selectedNodeIds = (source.selectedNodeIds ?? [selectedNodeId].filter(Boolean))
    .filter((id): id is string => nodes.some((node) => node.id === id));

  return {
    ...DEFAULT_CANVAS_STATE,
    ...source,
    nodes,
    selectedNodeId,
    selectedNodeIds: selectedNodeIds.length > 0 ? selectedNodeIds : selectedNodeId ? [selectedNodeId] : [],
    viewport: {
      ...DEFAULT_CANVAS_STATE.viewport,
      ...source.viewport,
    },
  };
}

function terminal100SoakWorkspace(): PersistedWorkspace {
  const now = Date.now();
  const terminals = Array.from({ length: 100 }, (_, index) => {
    const suffix = String(index + 1).padStart(3, "0");
    const paneId = `terminal-100-soak-pane-${suffix}`;
    const terminalId = `terminal-100-soak-pty-${suffix}`;
    return {
      id: terminalId,
        paneId,
        cols: 100,
        rows: 30,
        status: "running" as const,
        currentActivity: "Generating controlled terminal load",
        activityUpdatedAt: now,
        statusSummaryUpdatedAt: now,
        statusSummarySource: "process" as const,
        lastStatusAt: now,
    } satisfies TerminalState;
  });
  const splitLayout = (start: number, count: number): Tab["splitLayout"] => {
    if (count === 1) return { id: terminals[start].paneId, type: "terminal", cwd: "/tmp" };
    const leftCount = Math.floor(count / 2);
    return {
      id: `terminal-100-soak-split-${start}-${count}`,
      type: "split",
      direction: count % 2 === 0 ? "horizontal" : "vertical",
      sizes: [leftCount / count * 100, (count - leftCount) / count * 100],
      children: [splitLayout(start, leftCount), splitLayout(start + leftCount, count - leftCount)],
    };
  };
  const tabId = "terminal-100-soak-tab";
  const tabs = [{
    id: tabId,
    title: "100-terminal soak",
    emoji: "▣",
    color: GROUP_COLORS[0],
    groupId: "terminal-100-soak-group",
    initialCwd: "/tmp",
    workstream: {
      kind: "terminal" as const,
      mission: "Measuring 100 live terminal responsiveness",
      status: "running" as const,
      createdAt: now,
    },
    terminals,
    splitLayout: splitLayout(0, terminals.length),
    activePaneId: terminals[0].paneId,
  } satisfies Tab];

  return {
    tabs,
    groups: [{
      id: "terminal-100-soak-group",
      name: "100-terminal soak",
      color: GROUP_COLORS[0],
      emoji: "▣",
      projectRoot: "/tmp",
      lastActiveTabId: tabs[0].id,
    }],
    activeTabId: tabs[0].id,
    activeGroupId: "terminal-100-soak-group",
    activeGroupFilter: "terminal-100-soak-group",
    projectRoot: "/tmp",
    workspaceUiState: {
      workspaceMode: "canvas",
      terminalRendererMode: "canvas2d",
      primarySidebarCollapsed: true,
      terminalSidebarCollapsed: true,
      canvasSidebarCollapsed: true,
    },
  };
}

function loadPersistedWorkspace(): PersistedWorkspace {
  if (FORCE_WORKSPACE_RESET_STATE) {
    localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    if (TERMINAL_100_SOAK) return terminal100SoakWorkspace();
    if (TERMINAL_HEADER_VERIFIER_FIXTURE) {
      const root = import.meta.env.VITE_TERMINAL_HEADER_VERIFIER_ROOT || "/tmp/tw-terminal-header-live-all";
      const longPath = import.meta.env.VITE_TERMINAL_HEADER_VERIFIER_LONG_PATH || `${root}/deep/workspace/path/for/header/verification`;
      const now = Date.now();
      const verifierTerminal = (
        paneId: string,
        cwd: string,
        task: string,
        goal: string,
        goalSource: "about-what" | "opening-request",
        activity: string,
        status: "working" | "idle" = "working",
      ): TerminalState => ({
        id: paneId,
        paneId,
        cols: 93,
        rows: 26,
        status: status === "idle" ? "reconnected" : "running",
        currentActivity: activity,
        activityUpdatedAt: now,
        activeRunId: `${paneId}-run`,
        mainUserAsk: {
          text: task,
          source: "manual",
          updatedAt: now,
          runId: `${paneId}-run`,
        },
        taskLineup: [{
          id: `${paneId}-task`,
          runId: `${paneId}-run`,
          content: task,
          status: status === "idle" ? "completed" : "in_progress",
          priority: "high",
          source: "operator",
          updatedAt: now,
        }],
        statusSummary: {
          task,
          mainTask: goal,
          mainTaskSource: goalSource,
          path: cwd,
          now: activity,
          status,
          provider: "shell",
          confidence: "high",
          tasksFromTodoWrite: true,
        },
        statusSummaryUpdatedAt: now,
        statusSummarySource: "process",
        lastStatusAt: now,
      });
      const tab: Tab = {
        id: "terminal-header-verifier-tab",
        title: "Header verifier",
        emoji: "\u{1F4CB}",
        color: "#e0af68",
        groupId: "terminal-header-verifier-group",
        initialCwd: root,
        workstream: {
          kind: "terminal",
          mission: "Keeping every terminal header grounded in the user’s work",
          status: "running",
          createdAt: now,
        },
        terminals: [
          verifierTerminal(
            "terminal-header-verifier-prompt",
            root,
            "Choosing the next GI-lightmap step",
            "Help operators choose the next GI-lightmap step without losing the proven pipeline",
            "opening-request",
            "Waiting for the operator decision",
          ),
          verifierTerminal(
            "terminal-header-verifier-stale",
            root,
            "Checking stale transcript protection",
            "Keep completed test evidence separate from the active work",
            "opening-request",
            "Ignoring completed test output",
          ),
          verifierTerminal(
            "terminal-header-verifier-idle",
            root,
            "Keeping the idle verifier pane stable",
            "Keep paused verifier sessions easy to recognize and resume",
            "opening-request",
            "Paused after verifying the terminal identity",
            "idle",
          ),
          verifierTerminal(
            "terminal-header-verifier-long-path",
            longPath,
            "Verifying long path rendering",
            "Keep deep workspace paths identifiable in the terminal cockpit",
            "opening-request",
            "Showing the full structured path",
          ),
        ],
        splitLayout: {
          id: "terminal-header-verifier-root",
          type: "split",
          direction: "vertical",
          sizes: [50, 50],
          children: [
            {
              id: "terminal-header-verifier-top",
              type: "split",
              direction: "horizontal",
              sizes: [50, 50],
              children: [
                { id: "terminal-header-verifier-prompt", type: "terminal", cwd: root },
                { id: "terminal-header-verifier-stale", type: "terminal", cwd: root },
              ],
            },
            {
              id: "terminal-header-verifier-bottom",
              type: "split",
              direction: "horizontal",
              sizes: [50, 50],
              children: [
                { id: "terminal-header-verifier-idle", type: "terminal", cwd: root },
                { id: "terminal-header-verifier-long-path", type: "terminal", cwd: longPath },
              ],
            },
          ],
        },
        activePaneId: "terminal-header-verifier-prompt",
      };
      return {
        tabs: [tab],
        groups: [{
          id: "terminal-header-verifier-group",
          name: "header-verifier",
          color: "#e0af68",
          emoji: "\u{1F4CB}",
          emojiSource: "generated",
          projectRoot: root,
          lastActiveTabId: tab.id,
        }],
        activeTabId: tab.id,
        activeGroupId: "terminal-header-verifier-group",
        activeGroupFilter: "terminal-header-verifier-group",
        projectRoot: root,
        workspaceUiState: {
          workspaceMode: "split",
          terminalRendererMode: "canvas2d",
          primarySidebarCollapsed: true,
          terminalSidebarCollapsed: true,
          canvasSidebarCollapsed: true,
        },
      };
    }
    return {};
  }

  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as PersistedWorkspace;
  } catch (error) {
    console.warn("Could not restore workspace state:", error);
    return {};
  }
}

export function resetPersistedWorkspace() {
  localStorage.removeItem(WORKSPACE_STORAGE_KEY);
}

const persisted = loadPersistedWorkspace();
const restoredTabs =
  Array.isArray(persisted.tabs) && persisted.tabs.length > 0
    ? withoutLegacyRecoveredTabs(persisted.tabs).map(withRestartableTerminals)
    : [initialTab];
const restoredActiveTabId =
  restoredTabs.find((tab) => tab.id === persisted.activeTabId)?.id ?? restoredTabs[0].id;
const restoredCanvasState = normalizeCanvasState(persisted.canvasState, restoredTabs);
const restoredProjects = reconcileProjectGroups(restoredTabs, persisted.groups ?? [], restoredCanvasState);

function isTauriRuntime() {
  if (typeof window === "undefined") return false;
  return import.meta.env.PROD ||
    "__TAURI_INTERNALS__" in window ||
    window.location.protocol === "tauri:" ||
    window.location.hostname === "tauri.localhost" ||
    window.location.hostname === "localhost";
}

async function auditLifecycle(
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>,
  id: string,
  kind: string,
  reason?: string,
) {
  if (!id) return;
  try {
    await invoke("lifecycle_audit", { id, kind, reason: reason ?? null });
  } catch (error) {
    console.warn("Could not write terminal lifecycle audit:", id, kind, error);
  }
}

// Desktop disk is the durable source of truth. Always gate the first render long
// enough to load it; otherwise the initial localStorage cache can be mirrored back
// to disk before hydration and erase a newer recovery checkpoint.
const needsDiskHydration =
  isTauriRuntime() &&
  !FORCE_WORKSPACE_RESET_STATE;

export interface RecoverySessionRecord {
  id: string;
  cwd: string | null;
  scrollbackBytes: number;
  lifecycle?: "unknown" | "recoverable" | "intentional-kill" | "backup-only";
  provenance?: "explicit-user-close" | "legacy-unverified" | "sidecar-only";
  backupOnly?: boolean;
  command?: string;
  provider?: string;
  providerSessionId?: string;
}

export function recoverySessionReviewKey(session: RecoverySessionRecord) {
  const providerSessionId = session.providerSessionId ?? providerSessionIdFromCommand(session.command);
  return providerSessionId ? `provider:${providerSessionId}` : `session:${session.id}`;
}

function recoveryReviewPriority(session: RecoverySessionRecord) {
  switch (session.lifecycle) {
    case "recoverable":
      return 3;
    case "unknown":
      return 2;
    case "backup-only":
      return 1;
    case "intentional-kill":
    default:
      return 0;
  }
}

/** Recovery history is not a terminal inventory. */
export function recoverySessionsForReview(
  sessions: RecoverySessionRecord[],
  tabs: Pick<Tab, "terminals">[],
  dismissedKeys: Iterable<string> = [],
) {
  const dismissed = new Set(dismissedKeys);
  const openProviderSessionIds = new Set(
    tabs.flatMap((tab) =>
      tab.terminals
        .map((terminal) => terminal.providerSessionId)
        .filter((providerSessionId): providerSessionId is string => Boolean(providerSessionId)),
    ),
  );
  const byConversation = new Map<string, RecoverySessionRecord>();

  for (const session of sessions) {
    if (dismissed.has(recoverySessionReviewKey(session))) continue;
    const providerSessionId = session.providerSessionId ?? providerSessionIdFromCommand(session.command);
    if (providerSessionId && openProviderSessionIds.has(providerSessionId)) continue;

    const key = providerSessionId ? `provider:${providerSessionId}` : `session:${session.id}`;
    const current = byConversation.get(key);
    if (
      !current ||
      recoveryReviewPriority(session) > recoveryReviewPriority(current) ||
      (recoveryReviewPriority(session) === recoveryReviewPriority(current) &&
        session.scrollbackBytes > current.scrollbackBytes)
    ) {
      byConversation.set(key, session);
    }
  }

  return [...byConversation.values()];
}

/** The terminal-control list is an operational view, not a saved-layout history. */
export function liveTerminalTabs<T extends Pick<Tab, "terminals">>(
  tabs: T[],
  liveSessionIds: Iterable<string>,
): T[] {
  const liveIds = new Set(liveSessionIds);
  // No live inventory yet (first paint before the daemon answers, or the browser
  // preview with no daemon at all): hiding every row would show an empty list.
  if (liveIds.size === 0) return tabs;
  return tabs.filter((tab) => tab.terminals.some((terminal) => liveIds.has(terminal.id)));
}

interface LiveSessionSummary {
  id: string;
  cwd: string | null;
  initialCwd?: string | null;
  command?: string;
  providerSessionId?: string;
  provider?: string;
}

function externalRestoreName(command?: string): string | undefined {
  const encoded = command?.match(/(?:^|[;\s])TERMFLEET_SESSION_NAME_B64=([A-Za-z0-9_-]+)/)?.[1];
  if (!encoded || typeof atob !== "function") return undefined;
  try {
    const padded = encoded + "=".repeat((4 - (encoded.length % 4)) % 4);
    const binary = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return new TextDecoder().decode(bytes).trim() || undefined;
  } catch {
    return undefined;
  }
}

interface AgentStatusSidecarRecord {
  paneId?: string;
  cwd?: string;
  updatedAt?: number;
  provider?: string;
  sessionId?: string;
  providerSessionId?: string;
}

const AGENT_RECOVERY_MIGRATION_VERSION = 5;

async function listLiveSessionsWithRetry(
  invoke: <T>(command: string) => Promise<T>,
): Promise<LiveSessionSummary[]> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const result = await invoke<LiveSessionSummary[]>("daemon_list_sessions");
      if (Array.isArray(result)) {
        return result.map((session) => ({
          ...session,
          cwd: session.cwd ?? session.initialCwd ?? null,
          providerSessionId: session.providerSessionId ?? providerSessionIdFromCommand(session.command),
        }));
      }
    } catch (error) {
      if (attempt === 2) {
        console.warn("Could not list live daemon sessions after retries:", error);
      }
    }
    await new Promise((resolve) => window.setTimeout(resolve, 150));
  }
  return [];
}

/** Build a single-pane tab whose derived session id (`terminal-<tabId>-<paneId>`)
 *  matches a daemon or on-disk session, so mounting it reattaches that pane. */
function tabFromRecoverableSession(
  session: LiveSessionSummary,
  options: { recovery?: boolean } = {},
): Tab | null {
  const prefix = "terminal-";
  let tabId: string;
  let paneId: string;
  if (session.id.startsWith(prefix)) {
    const body = session.id.slice(prefix.length);
    // Only the canonical terminal-<uuid-tab>-<uuid-pane> form can be
    // losslessly decoded here. Recovered/opaque ids are reconciled by their
    // exact saved identity or sidecar; truncating them manufactures a new tab.
    if (body.length < 73 || body[36] !== "-") return null;
    tabId = body.slice(0, 36);
    paneId = body.slice(37);
    // Skip map-node sessions — the same tab's real pane carries the content.
    if (!paneId || paneId.startsWith("terminal-map-")) return null;
  } else {
    // Opaque ids belong to sessions created outside the normal tab-id scheme
    // (external restore or another surviving UI). Every live PTY is still a
    // real user terminal: recover it unless its exact id is tombstoned.
    tabId = `recovered-tab-${session.id}`;
    paneId = `recovered-pane-${session.id}`;
  }
  const cwd = session.cwd ?? undefined;
  if (!cwd) return null;
  const title = cwd.split("/").filter(Boolean).pop() ?? DEFAULT_TAB_TITLE;
  const tab = createDefaultTab({
    id: tabId,
    title,
    initialCwd: cwd,
      restoreName: externalRestoreName(session.command),
    splitLayout: { id: paneId, type: "terminal" as const },
    activePaneId: paneId,
  });
  return {
    ...tab,
    terminals: [{
      id: session.id,
      paneId,
      cols: 80,
      rows: 24,
      status: options.recovery ? "stale" : "reconnected",
      recoveryLifecycle: options.recovery ? "dead-recoverable" : "alive",
      agentProvider: session.provider === "codex" || session.provider === "claude" ? session.provider : undefined,
      providerSessionId: session.providerSessionId ?? providerSessionIdFromCommand(session.command),
      reused: options.recovery,
      lastError: options.recovery
        ? "Session restored after an interrupted workspace restart."
        : undefined,
    }],
  };
}

/**
 * TF-091: a running agent chat whose card was lost from the saved layout (the film
 * and paper-bot chats on 2026-10-08) kept running with no card at all. A live chat
 * that no card shows, and that the operator did not close, gets its card back.
 */
function adoptRunningChatWithoutCard(tabs: Tab[], session: LiveSessionSummary): Tab[] | null {
  const providerSessionId = session.providerSessionId ?? providerSessionIdFromCommand(session.command);
  if (!providerSessionId) return null;
  const shown = tabs.some((tab) =>
    tab.terminals.some((terminal) => terminal.id === session.id || terminal.providerSessionId === providerSessionId),
  );
  if (shown) return null;
  const tab = tabFromRecoverableSession({ ...session, providerSessionId });
  // Only TermFleet's own panes (terminal-<tab>-<pane>) are adopted; sessions
  // started outside it never become cards by themselves.
  if (!tab || tab.id.startsWith("recovered-tab-") || tabs.some((candidate) => candidate.id === tab.id)) return null;
  return [...tabs, tab];
}

function mergeRecoveredTabIntoSavedStub(savedTab: Tab, recoveredTab: Tab): Tab {
  return {
    ...savedTab,
    initialCwd: recoveredTab.initialCwd,
    restoreName: recoveredTab.restoreName ?? savedTab.restoreName,
    terminals: recoveredTab.terminals.map((terminal, index) => ({
      ...terminal,
      agentProvider: terminal.agentProvider ?? savedTab.terminals[index]?.agentProvider,
      providerSessionId:
        terminal.providerSessionId ?? savedTab.terminals[index]?.providerSessionId,
    })),
    splitLayout: recoveredTab.splitLayout,
    activePaneId: recoveredTab.activePaneId,
  };
}

/** Rebind an externally restored agent to its existing saved or recovered card. */
function bindExternalSessionToSavedTab(
  tabs: Tab[],
  session: LiveSessionSummary,
  liveSessionIds: Set<string>,
): Tab[] | null {
  const sessionCwd = session.cwd ?? session.initialCwd;
  const directMatches = tabs.flatMap((tab, tabIndex) =>
    tab.terminals.flatMap((terminal, terminalIndex) =>
      terminal.id === session.id ? [{ tab, tabIndex, terminalIndex }] : [],
    ),
  );
  if (directMatches.length > 0) {
    const preferred = directMatches.find(
      ({ tab }) => tab.id !== `recovered-tab-${session.id}`,
    ) ?? directMatches[0];
    return tabs.flatMap((tab, tabIndex) => {
      const removedPaneIds = tab.terminals.flatMap((terminal, terminalIndex) =>
        terminal.id === session.id &&
        (tabIndex !== preferred.tabIndex || terminalIndex !== preferred.terminalIndex)
          ? [terminal.paneId]
          : [],
      );
      const hasPreferred = tabIndex === preferred.tabIndex;
      if (!hasPreferred && removedPaneIds.length === 0) return [tab];

      let splitLayout = tab.splitLayout;
      for (const paneId of removedPaneIds) {
        if (getAllLeafIds(splitLayout).length <= 1) break;
        splitLayout = removeNodeFromTree(splitLayout, paneId) ?? splitLayout;
      }
      const leaves = new Set(getAllLeafIds(splitLayout));
      const terminals = tab.terminals
        .filter((terminal, terminalIndex) =>
          terminal.id !== session.id ||
          (tabIndex === preferred.tabIndex && terminalIndex === preferred.terminalIndex),
        )
        .filter((terminal) => leaves.has(terminal.paneId))
        .map((terminal) =>
          terminal.id === session.id
            ? {
                ...terminal,
                recoveryLifecycle: "alive" as const,
                status: "reconnected" as const,
                agentProvider:
                  session.provider === "codex" ||
                  session.provider === "claude" ||
                  session.provider === "opencode"
                    ? session.provider
                    : terminal.agentProvider,
                providerSessionId:
                  session.providerSessionId ??
                  providerSessionIdFromCommand(session.command) ??
                  terminal.providerSessionId,
              }
            : terminal,
        );
      if (terminals.length === 0) return [];
      return [{
        ...tab,
        splitLayout,
        terminals,
        activePaneId: tab.activePaneId !== null && leaves.has(tab.activePaneId)
          ? tab.activePaneId
          : getAllLeafIds(splitLayout)[0],
      }];
    });
  }
  if (session.id.startsWith("terminal-") || !session.command?.includes("TERMFLEET=1") || !sessionCwd) return null;
  const providerSessionId = session.providerSessionId ?? providerSessionIdFromCommand(session.command);
  if (!providerSessionId) return null;
  const restoreName = externalRestoreName(session.command);
  const candidateIndex = tabs.findIndex((tab) =>
    tab.terminals.some(
      (terminal) =>
        !liveSessionIds.has(terminal.id) &&
        terminal.providerSessionId === providerSessionId,
    ),
  );
  if (candidateIndex < 0) return null;
  const tab = tabs[candidateIndex];
  const candidateTerminalIndex = tab.terminals.findIndex(
    (terminal) =>
      !liveSessionIds.has(terminal.id) &&
      terminal.providerSessionId === providerSessionId,
  );
  if (candidateTerminalIndex < 0) return null;
  const nextTabs = tabs.slice();
  nextTabs[candidateIndex] = {
    ...tab,
    restoreName: restoreName ?? tab.restoreName,
    terminals: tab.terminals.map((terminal, index) =>
      index === candidateTerminalIndex
        ? {
            ...terminal,
            id: session.id,
            status: "reconnected",
            recoveryLifecycle: "alive",
            agentProvider:
              session.provider === "codex" ||
              session.provider === "claude" ||
              session.provider === "opencode"
                ? session.provider
                : terminal.agentProvider,
            providerSessionId,
            reused: false,
            lastError: undefined,
          }
        : terminal,
    ),
  };
  return nextTabs;
}

/**
 * Older map builds spawned a second PTY under
 * `terminal-<tab>-terminal-map-<tab>`. When the saved canvas node still points
 * at one exact pane, keep that surviving provider conversation attached to the
 * pane instead of preferring the newer empty shell with the canonical id.
 */
export function bindLegacyMapSessionToSavedPane(
  tabs: Tab[],
  session: LiveSessionSummary,
  canvasState: CanvasState | null | undefined,
): Tab[] | null {
  const match = session.id.match(
    /^terminal-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-terminal-map-\1$/i,
  );
  if (!match || !canvasState) return null;

  const tabId = match[1];
  const node = canvasState.nodes.find(
    (candidate) =>
      candidate.id === `terminal-map-${tabId}` &&
      candidate.type === "terminal" &&
      candidate.terminalTabId === tabId &&
      Boolean(candidate.linkedTerminalPaneId) &&
      Boolean(candidate.terminalPtyId),
  );
  if (!node?.linkedTerminalPaneId || !node.terminalPtyId) return null;

  const tabIndex = tabs.findIndex((tab) => tab.id === tabId);
  if (tabIndex < 0) return null;
  const tab = tabs[tabIndex];
  const terminalIndex = tab.terminals.findIndex(
    (terminal) =>
      terminal.paneId === node.linkedTerminalPaneId &&
      (terminal.id === node.terminalPtyId || terminal.id === session.id),
  );
  if (terminalIndex < 0) return null;

  const provider =
    session.provider === "codex" ||
    session.provider === "claude" ||
    session.provider === "opencode"
      ? session.provider
      : null;
  const providerSessionId =
    session.providerSessionId ?? providerSessionIdFromCommand(session.command);
  if (!provider || !providerSessionId) return null;

  const nextTabs = tabs.slice();
  nextTabs[tabIndex] = {
    ...tab,
    terminals: tab.terminals.map((terminal, index) =>
      index === terminalIndex
        ? {
            ...terminal,
            id: session.id,
            status: "reconnected" as const,
            recoveryLifecycle: "alive" as const,
            agentProvider: provider,
            providerSessionId,
            reused: false,
            lastError: undefined,
          }
        : terminal,
    ),
  };
  return nextTabs;
}

/**
 * Repair a live pane already represented by the saved tab. A tab id alone is
 * not enough: hydration must prove that its pane still points at the daemon's
 * current session before treating the tab as reconciled.
 */
function bindLiveSessionToSavedTab(tabs: Tab[], session: LiveSessionSummary): Tab[] | null {
  const prefix = "terminal-";
  if (!session.id.startsWith(prefix)) return null;
  const body = session.id.slice(prefix.length);
  if (body.length < 73 || body[36] !== "-") return null;
  const tabId = body.slice(0, 36);
  const paneId = body.slice(37);

  // A reviewed provider transfer can leave the daemon PTY id encoded with the
  // old tab identity while the exact provider-owned pane now lives in a new
  // project tab. Prefer that explicit provider pane instead of reconstructing
  // the PTY into its old tab and creating two UI references to one writer.
  const directMatches = tabs.flatMap((tab, index) =>
    tab.terminals
      .map((terminal, terminalIndex) => ({ tab, index, terminal, terminalIndex }))
      .filter((entry) => entry.terminal.id === session.id),
  );
  if (directMatches.length > 0) {
    const preferred = directMatches.find(
      (entry) => entry.terminal.agentProvider && entry.terminal.agentProvider !== "shell",
    ) ?? directMatches[0];
    const nextTabs = tabs.slice();
    nextTabs[preferred.index] = {
      ...nextTabs[preferred.index],
      terminals: nextTabs[preferred.index].terminals.map((terminal, index) =>
        index === preferred.terminalIndex
          ? { ...terminal, recoveryLifecycle: "alive", status: "reconnected" }
          : terminal,
      ),
    };
    return nextTabs;
  }
  const tabIndex = tabs.findIndex((tab) => tab.id === tabId);
  if (tabIndex < 0) return null;
  const tab = tabs[tabIndex];
  const terminalIndex = tab.terminals.findIndex((terminal) => terminal.paneId === paneId);
  if (terminalIndex < 0) {
    const leafIds = getAllLeafIds(tab.splitLayout);
    if (!leafIds.includes(paneId)) {
      // The saved tab survived but its old pane leaf did not. Preserve the
      // tab's group and reinsert the live pane beside the current active leaf
      // instead of silently dropping a still-running PTY.
      const activePaneId = tab.activePaneId;
      const targetPaneId = activePaneId !== null && activePaneId !== undefined && leafIds.includes(activePaneId)
        ? activePaneId
        : leafIds[0];
      if (!targetPaneId) return null;
      const splitLayout = splitNodeInTree(
        tab.splitLayout,
        targetPaneId,
        "horizontal",
        paneId,
        session.cwd ?? undefined,
      );
      const terminals = tab.terminals.filter((terminal) => leafIds.includes(terminal.paneId));
      const nextTabs = tabs.slice();
      nextTabs[tabIndex] = {
        ...tab,
        splitLayout,
        activePaneId: tab.activePaneId && leafIds.includes(tab.activePaneId) ? tab.activePaneId : paneId,
        terminals: [
          ...terminals,
          { id: session.id, paneId, cols: 80, rows: 24, status: "reconnected", recoveryLifecycle: "alive", reused: false },
        ],
      };
      return nextTabs;
    }
    const nextTabs = tabs.slice();
    nextTabs[tabIndex] = {
      ...tab,
      terminals: [
        ...tab.terminals,
        { id: session.id, paneId, cols: 80, rows: 24, status: "reconnected", recoveryLifecycle: "alive", reused: false },
      ],
    };
    return nextTabs;
  }
  if (tab.terminals[terminalIndex].id === session.id) {
    const nextTabs = tabs.slice();
    nextTabs[tabIndex] = {
      ...tab,
      terminals: tab.terminals.map((terminal, index) =>
        index === terminalIndex
          ? { ...terminal, recoveryLifecycle: "alive", status: "reconnected" }
          : terminal,
      ),
    };
    return nextTabs;
  }

  const terminals = tab.terminals.slice();
  terminals[terminalIndex] = {
    ...terminals[terminalIndex],
    id: session.id,
    status: "reconnected",
      recoveryLifecycle: "alive",
      providerSessionId: session.providerSessionId ?? providerSessionIdFromCommand(session.command),
    reused: false,
    lastError: undefined,
  };
  const nextTabs = tabs.slice();
  nextTabs[tabIndex] = { ...tab, terminals };
  return nextTabs;
}

export function preserveLiveHeaderState(nextTabs: Tab[], currentTabs: Tab[]): Tab[] {
  const currentByTabIdentity = new Map<string, Tab>();
  for (const currentTab of currentTabs) {
    currentByTabIdentity.set(currentTab.id, currentTab);
    for (const currentTerminal of currentTab.terminals) {
      currentByTabIdentity.set(currentTerminal.id, currentTab);
      currentByTabIdentity.set(currentTerminal.paneId, currentTab);
    }
  }
  return nextTabs.map((tab) => {
    const currentTab =
      currentByTabIdentity.get(tab.id) ??
      tab.terminals
        .map((terminal) =>
          currentByTabIdentity.get(terminal.id) ??
          currentByTabIdentity.get(terminal.paneId),
        )
        .find((candidate): candidate is Tab => Boolean(candidate));
    if (!currentTab) return tab;
    const currentByTerminalKey = new Map(
      currentTab.terminals.flatMap((terminal) => [
        [terminal.id, terminal] as const,
        [terminal.paneId, terminal] as const,
      ]),
    );
    return {
      ...tab,
      workstream: tab.workstream && currentTab.workstream
        ? {
            ...tab.workstream,
            statusSummary: currentTab.workstream.statusSummary
              ? preserveDurablePaneGoal(
                  tab.workstream.statusSummary,
                  currentTab.workstream.statusSummary,
                )
              : tab.workstream.statusSummary,
            statusSummaryUpdatedAt: currentTab.workstream.statusSummaryUpdatedAt ?? tab.workstream.statusSummaryUpdatedAt,
            statusSummarySource: currentTab.workstream.statusSummarySource ?? tab.workstream.statusSummarySource,
            statusSummaryError: currentTab.workstream.statusSummaryError ?? tab.workstream.statusSummaryError,
            taskLine: currentTab.workstream.taskLine ?? tab.workstream.taskLine,
            taskLineup: currentTab.workstream.taskLineup ?? tab.workstream.taskLineup,
          }
        : tab.workstream,
      terminals: tab.terminals.map((terminal) => {
        const current = currentByTerminalKey.get(terminal.id) ?? currentByTerminalKey.get(terminal.paneId);
        if (!current) return terminal;
        return {
          ...terminal,
          status:
            terminal.status === "reconnected" &&
            (current.status === "starting" ||
              current.status === "stale" ||
              current.status === "exited")
              ? terminal.status
              : current.status ?? terminal.status,
          statusSummary: current.statusSummary
            ? preserveDurablePaneGoal(terminal.statusSummary, current.statusSummary)
            : terminal.statusSummary,
          statusSummaryUpdatedAt: current.statusSummaryUpdatedAt ?? terminal.statusSummaryUpdatedAt,
          statusSummarySource: current.statusSummarySource ?? terminal.statusSummarySource,
          statusSummaryError: current.statusSummaryError ?? terminal.statusSummaryError,
          mainUserAsk: current.mainUserAsk ?? terminal.mainUserAsk,
          taskLine: current.taskLine ?? terminal.taskLine,
          taskLineup: current.taskLineup ?? terminal.taskLineup,
          nowLine: current.nowLine ?? terminal.nowLine,
          agentProvider: current.agentProvider ?? terminal.agentProvider,
          providerSessionId: current.providerSessionId ?? terminal.providerSessionId,
          currentActivity: current.currentActivity ?? terminal.currentActivity,
          activityUpdatedAt: current.activityUpdatedAt ?? terminal.activityUpdatedAt,
          terminalVisibleText: current.terminalVisibleText ?? terminal.terminalVisibleText,
          terminalVisibleTextUpdatedAt:
            current.terminalVisibleTextUpdatedAt ?? terminal.terminalVisibleTextUpdatedAt,
          terminalVisibleTextPaneId: current.terminalVisibleTextPaneId ?? terminal.terminalVisibleTextPaneId,
          terminalVisibleTextSessionId: current.terminalVisibleTextSessionId ?? terminal.terminalVisibleTextSessionId,
          terminalVisibleTextRunId: current.terminalVisibleTextRunId ?? terminal.terminalVisibleTextRunId,
          terminalVisibleTextDisplayOffset: current.terminalVisibleTextDisplayOffset ?? terminal.terminalVisibleTextDisplayOffset,
        };
      }),
    };
  });
}

/**
 * Restore the durable workspace after mount: load the on-disk layout when
 * localStorage was empty/reset, then reconcile any orphaned on-disk session
 * content back into tabs. Runs once from App. Clears the `hydrating` gate.
 */
export async function hydrateWorkspace(options: { background?: boolean } = {}) {
  const store = useWorkspaceStore.getState();
  // The caller decides whether this is the dock readiness pass. A populated
  // localStorage cache clears `hydrating` before App mounts, so deriving this
  // boundary from store state would put history scans back on the normal launch.
  const initialCriticalHydration = !options.background;
  const clearGate = () => {
    const s = useWorkspaceStore.getState();
    if (s.hydrating) s.hydrateRestoredWorkspace({ tabs: s.tabs, activeTabId: s.activeTabId });
  };

  if (!isTauriRuntime() || FORCE_WORKSPACE_RESET_STATE) {
    clearGate();
    return;
  }

  try {
    const { invoke } = await import("@tauri-apps/api/core");

    // 1. The durable disk layout is authoritative in the desktop runtime.
    // localStorage is only a fast cache and may lag after a recovery checkpoint.
    const mutationVersionAtStart = workspaceMutationVersion;
    // Once the first durable load has completed, later retries are
    // reconciliation passes. They must never replace the live graph with an
    // older disk checkpoint while a daemon attach or operator action is active.
    const hydrationWasAlreadyComplete = !store.hydrating;
    const tabIdsAtStart = new Set(store.tabs.map((tab) => tab.id));
    let baseTabs = withoutLegacyRecoveredTabs(store.tabs);
    const removedLegacyRecoveredTabs = baseTabs.length !== store.tabs.length;
    let baseActive = store.activeTabId;
    let closedSessionIds = new Set(store.closedSessionIds);
    // Provider tombstones are durable close decisions and must survive a PTY id
    // change; they are loaded from the saved workspace during disk hydration.
    let closedProviderSessionIds = hydrationWasAlreadyComplete
      ? new Set(store.closedProviderSessionIds)
      : new Set<string>();
    let closedRestoreTargets = [...store.closedRestoreTargets];
    let agentRecoveryMigrationVersion = store.agentRecoveryMigrationVersion;
    let recoveryTransfers: RecoveryTransfer[] = [];
    const dismissedRecoverySessionKeys = new Set(store.dismissedRecoverySessionKeys);
    let savedCanvasState: CanvasState | null = null;
    let durableLayoutLoaded = false;
    // A saved layout (from localStorage OR the disk checkpoint) is authoritative.
    // `!hydrating` means localStorage already restored a layout.
    let hadSavedLayout = !store.hydrating;
    if (isTauriRuntime()) {
      const raw = await invoke<string | null>("workspace_layout_load");
      if (raw) {
          try {
            const disk = JSON.parse(raw) as PersistedWorkspace;
            if (Array.isArray(disk.dismissedRecoverySessionKeys)) {
              for (const key of disk.dismissedRecoverySessionKeys) {
                if (typeof key === "string" && key.length > 0) dismissedRecoverySessionKeys.add(key);
              }
            }
            if (Array.isArray(disk.tabs)) {
              if (disk.tabs.length > 0) {
                const diskTabs = withoutLegacyRecoveredTabs(disk.tabs).map(withRestartableTerminals);
                durableLayoutLoaded = true;
                const diskTabIds = new Set(diskTabs.map((tab) => tab.id));
                // Late reconciliation runs after the UI is already usable. Keep
                // tabs created by the operator after the last checkpoint instead
                // of replacing them with the older disk snapshot.
                const currentState = useWorkspaceStore.getState();
                const mutationOccurredDuringHydration = workspaceMutationVersion > mutationVersionAtStart;
                if (hydrationWasAlreadyComplete) {
                  // Once the UI is live, preserve the complete in-memory tab
                  // graph on every retry, not only when a mutation counter
                  // happened to increment during the retry window.
                  baseTabs = withoutLegacyRecoveredTabs(currentState.tabs);
                  baseActive = currentState.activeTabId ?? baseTabs[0]?.id ?? null;
                } else {
                  const tabsCreatedDuringInitialHydration = mutationOccurredDuringHydration
                    ? currentState.tabs.filter(
                        (tab) => !diskTabIds.has(tab.id) && !tabIdsAtStart.has(tab.id),
                      )
                    : [];
                  baseTabs = [...diskTabs, ...tabsCreatedDuringInitialHydration];
                  const activeTabWasCreatedDuringInitialHydration =
                    currentState.activeTabId &&
                    tabsCreatedDuringInitialHydration.some((tab) => tab.id === currentState.activeTabId);
                  baseActive = activeTabWasCreatedDuringInitialHydration
                    ? currentState.activeTabId
                    : disk.activeTabId ?? baseTabs[0].id;
                }
              }
            if (Array.isArray(disk.closedSessionIds)) {
              closedSessionIds = new Set(
                disk.closedSessionIds.filter((id): id is string => typeof id === "string" && id.length > 0),
              );
            }
            if (Array.isArray(disk.closedProviderSessionIds)) {
              closedProviderSessionIds = new Set(
                disk.closedProviderSessionIds.filter(
                  (id): id is string => typeof id === "string" && id.length > 0,
                ),
              );
            }
            if (Array.isArray(disk.closedRestoreTargets)) {
              closedRestoreTargets = disk.closedRestoreTargets.filter(
                (target): target is ClosedRestoreTarget =>
                  Boolean(
                    target &&
                    typeof target.cwd === "string" &&
                    target.cwd.trim().length > 0 &&
                    (!target.title ||
                      (typeof target.title === "string" && target.title.trim().length > 0)) &&
                    (!target.providerName ||
                      (typeof target.providerName === "string" && target.providerName.trim().length > 0)),
                  ),
              );
            }
            if (typeof disk.agentRecoveryMigrationVersion === "number") {
              agentRecoveryMigrationVersion = disk.agentRecoveryMigrationVersion;
            }
            if (Array.isArray(disk.recoveryTransfers)) {
              recoveryTransfers = disk.recoveryTransfers.filter((transfer): transfer is RecoveryTransfer =>
                Boolean(
                  transfer &&
                  typeof transfer.sourceTabId === "string" &&
                  typeof transfer.targetTabId === "string" &&
                  typeof transfer.sourceTerminalId === "string" &&
                  typeof transfer.replacementTerminalId === "string" &&
                  typeof transfer.sourcePaneId === "string" &&
                  typeof transfer.targetPaneId === "string" &&
                  (transfer.provider === "codex" || transfer.provider === "claude") &&
                  typeof transfer.providerSessionId === "string",
                ),
              );
            }
            if (disk.canvasState) savedCanvasState = disk.canvasState;
            hadSavedLayout = true;
          }
        } catch (error) {
          console.warn("Could not parse on-disk workspace layout:", error);
        }
      }
    }
    if (recoveryTransfers.length > 0) {
      baseTabs = applyRecoveryTransfers(baseTabs, recoveryTransfers);
    }
    // TF-091: chat-id tombstones are applied after the live list is known (below).
    baseTabs = withoutClosedSessionTabs(baseTabs, closedSessionIds);
    let rawLoadedSessions: RecoverySessionRecord[] = [];
    if (!initialCriticalHydration) {
      try {
        const loadedSessions = await invoke<RecoverySessionRecord[] | null>("workspace_persisted_sessions");
        rawLoadedSessions = Array.isArray(loadedSessions) ? loadedSessions : [];
      } catch (error) {
        console.warn("Could not list persisted sessions:", error);
      }
    }
    // Closed restore targets are retained for filtering the external provider
    // manifest, but internal terminal identity is always the exact session id.

    // Reconcile stale checkpoints left by an older canonical daemon. Only ids
    // already recorded as explicitly closed are eligible; crash-lost sessions
    // remain untouched and recoverable.
    // 2. Reconcile every live session against the saved layout. The layout keeps
    // its tabs and grouping, while live daemon sessions fill in panes missed by
    // the last checkpoint; explicit kills remain excluded below.
    let liveSessions: LiveSessionSummary[] = [];
    try {
      liveSessions = await listLiveSessionsWithRetry(invoke);
    } catch (error) {
      console.warn("Could not list live daemon sessions:", error);
    }
    const liveCwds = Object.fromEntries(
      liveSessions
        .filter((session): session is LiveSessionSummary & { cwd: string } => Boolean(session.cwd))
        .map((session) => [session.id, session.cwd]),
    );
    const liveSessionIds = new Set(liveSessions.map((session) => session.id));
    // TF-230: reconcile persisted sessions against the live set so terminals
    // intentionally ended from outside with no resumable conversation leave the
    // map instead of being downgraded to "unknown" ghost cards, while resumable
    // conversations and live terminals are always preserved.
    const { sessions, externallyClosedIds } = reconcileHydratedPersistedSessions(
      rawLoadedSessions,
      closedSessionIds,
      liveSessionIds,
    );
    for (const id of externallyClosedIds) {
      closedSessionIds.add(id);
    }
    if (externallyClosedIds.length > 0) {
      baseTabs = withoutClosedSessionTabs(baseTabs, closedSessionIds);
    }
    if (!initialCriticalHydration) {
      for (const session of sessions) {
        if (closedSessionIds.has(session.id) && session.providerSessionId) {
          closedProviderSessionIds.add(session.providerSessionId);
        }
      }
      // Provider tombstones are only valid when they are backed by an exact
      // closed pane record. Older broad-cleanup runs wrote provider ids without
      // that authority and must not hide an otherwise recoverable conversation.
      closedProviderSessionIds = new Set([
        ...closedProviderSessionIds,
        ...sessions
          .filter((session) => closedSessionIds.has(session.id) && session.providerSessionId)
          .map((session) => session.providerSessionId as string),
      ]);
    }
    closedProviderSessionIds = withoutLiveProviderTombstones(
      closedProviderSessionIds,
      closedSessionIds,
      liveSessions,
    );
    // Listing live sessions is a read-only reconciliation step. Do not append a
    // lifecycle record for every PTY on every retry: a large historical daemon
    // inventory made startup spend most of its time writing no-op audit events.
    const liveGitRoots = initialCriticalHydration
      ? {}
      : Object.fromEntries(
          (await Promise.all(
            liveSessions
              .filter((session): session is LiveSessionSummary & { cwd: string } => Boolean(session.cwd))
              .map(async (session) => {
                try {
                  const context = await invoke<{ gitRoot?: string | null }>("workstream_git_context", { cwd: session.cwd });
                  const gitRoot = context?.gitRoot?.trim();
                  return gitRoot ? [session.id, gitRoot] as const : null;
                } catch {
                  return null;
                }
              }),
          )).filter((entry): entry is readonly [string, string] => Boolean(entry)),
        );
    for (const session of [...liveSessions].sort((a, b) => a.id.localeCompare(b.id))) {
      const providerSessionId = session.providerSessionId ?? providerSessionIdFromCommand(session.command);
      if (closedSessionIds.has(session.id) || (providerSessionId && closedProviderSessionIds.has(providerSessionId))) {
        // Historical close records exclude cards; they do not authorize a new
        // destructive action against a live PTY. Explicit Close owns teardown.
        continue;
      }
      const legacyMapRebound = bindLegacyMapSessionToSavedPane(
        baseTabs,
        session,
        savedCanvasState,
      );
      if (legacyMapRebound) {
        baseTabs = legacyMapRebound;
        await auditLifecycle(
          invoke,
          session.id,
          "agent-reconnect-legacy-map-rebound",
          "exact legacy map conversation rebound to its saved pane",
        );
        continue;
      }
      const externalRebound = bindExternalSessionToSavedTab(baseTabs, session, liveSessionIds);
      if (externalRebound) {
        baseTabs = externalRebound;
        continue;
      }
      const reboundTabs = bindLiveSessionToSavedTab(baseTabs, session);
      if (reboundTabs) {
        baseTabs = reboundTabs;
        continue;
      }
      const adoptedTabs = adoptRunningChatWithoutCard(baseTabs, session);
      if (adoptedTabs) baseTabs = adoptedTabs;
    }
    console.info("[termfleet.hydrate] live reconciliation", {
      liveSessions: liveSessions.length,
      baseTabs: baseTabs.length,
      recoveredTabs: 0,
      closedSessions: closedSessionIds.size,
    });

    // A sidecar proves that a pane existed, not that the operator did not close
    // it. Load the backend lifecycle ledger before considering this legacy path.
    // Sidecars are an identity index, not proof that a session may be restored.
    // Keep every valid sidecar visible for review, but only a backend lifecycle
    // record marked recoverable can authorize automatic restoration.
    let sidecars: Array<AgentStatusSidecarRecord & { paneId: string; cwd: string }> = [];
    if (!initialCriticalHydration) try {
      const rawSidecars = await invoke<string[]>("agent_status_list_sidecars");
      sidecars = (Array.isArray(rawSidecars) ? rawSidecars : []).flatMap((raw) => {
        try {
          const sidecar = JSON.parse(raw) as AgentStatusSidecarRecord;
          const paneId = sidecar.paneId;
          const cwd = sidecar.cwd;
          if (!paneId || !cwd || typeof sidecar.updatedAt !== "number") return [];
          return [{ ...sidecar, paneId, cwd }];
        } catch {
           return [];
        }
      });
      // One provider conversation can leave several historical sidecars after
      // a crash or transfer. Only the newest exact identity may participate in
      // automatic recovery; older copies are review data, not new terminals.
      const newestSidecars = new Map<string, (typeof sidecars)[number]>();
      for (const sidecar of sidecars) {
        const providerSessionId = sidecar.providerSessionId ?? sidecar.sessionId;
        const key = `${sidecar.cwd}\u0000${sidecar.provider ?? "unknown"}\u0000${providerSessionId ?? sidecar.paneId}`;
        const previous = newestSidecars.get(key);
        if (!previous || (sidecar.updatedAt ?? 0) > (previous.updatedAt ?? 0)) newestSidecars.set(key, sidecar);
      }
      sidecars = [...newestSidecars.values()];
      // Rebind provider identity onto the exact durable pane before later live
      // status reconciliation can replace its metadata with a shell-shaped
      // session summary. Sidecars may be keyed by either the pane id or the
      // daemon terminal id, so accept both exact identities only.
      for (const sidecar of sidecars) {
        const providerSessionId = sidecar.providerSessionId ?? sidecar.sessionId;
        if (!providerSessionId || closedSessionIds.has(sidecar.paneId)) continue;
        baseTabs = baseTabs.map((tab) => ({
          ...tab,
          terminals: tab.terminals.map((terminal) =>
            terminal.id === sidecar.paneId || terminal.paneId === sidecar.paneId
              ? {
                  ...terminal,
                  agentProvider:
                    sidecar.provider === "codex" ||
                    sidecar.provider === "claude" ||
                    sidecar.provider === "opencode" ||
                    sidecar.provider === "shell"
                      ? sidecar.provider
                      : terminal.agentProvider,
                  providerSessionId,
                }
              : terminal,
          ),
        }));
      }
      for (const sidecar of sidecars) {
        const providerSessionId = sidecar.providerSessionId ?? sidecar.sessionId;
        const existing = sessions.find((session) => session.id === sidecar.paneId);
        if (existing) {
          if (existing.lifecycle === "unknown" && existing.provenance !== "legacy-unverified") {
            existing.provenance = "sidecar-only";
          }
          existing.provider ??= sidecar.provider;
          existing.providerSessionId ??= providerSessionId;
          existing.cwd ??= sidecar.cwd;
        } else {
          sessions.push({
            id: sidecar.paneId,
            cwd: sidecar.cwd,
            scrollbackBytes: 0,
            lifecycle: "unknown",
            provenance: "sidecar-only",
            backupOnly: false,
            provider: sidecar.provider,
            providerSessionId,
          });
        }
      }
    } catch (error) {
      console.warn("Could not list agent status sidecars:", error);
    }

    // Every hydration pass repairs agent panes using either an explicit
    // recoverable backend record or an exact sidecar with provider identity
    // and no close tombstone. This is intentionally ongoing: a pane can
    // disappear after the first startup pass. Historical unverified close
    // markers stay reviewable until an exact user-close tombstone exists.
    if (!initialCriticalHydration && hadSavedLayout) {
      try {
          for (const sidecar of sidecars) {
            if (
            !sidecar.paneId ||
            typeof sidecar.updatedAt !== "number" ||
            !(() => {
              const session = sessions.find((candidate) => candidate.id === sidecar.paneId);
              return Boolean(
                session &&
                (session.lifecycle === "recoverable" ||
                  (session.lifecycle === "unknown" &&
                    (session.provenance === "sidecar-only" ||
                      session.provenance === "legacy-unverified") &&
                    Boolean(session.provider && session.providerSessionId))) &&
                !closedSessionIds.has(session.id) &&
                !(session.providerSessionId && closedProviderSessionIds.has(session.providerSessionId)),
              );
            })()
            ) {
              continue;
            }
            if (closedSessionIds.has(sidecar.paneId)) continue;
            const session = sessions.find((candidate) => candidate.id === sidecar.paneId);
            if (!session) continue;
            if (session.providerSessionId && closedProviderSessionIds.has(session.providerSessionId)) continue;
            if (
              session.providerSessionId &&
              baseTabs.some((candidate) => candidate.terminals.some((terminal) => terminal.providerSessionId === session.providerSessionId))
            ) {
              continue;
            }
          const tab = tabFromRecoverableSession(session, { recovery: true });
          if (!tab) continue;
          const savedTabIndex = baseTabs.findIndex((candidate) => candidate.id === tab.id);
          if (savedTabIndex >= 0) {
            baseTabs = baseTabs.map((candidate, index) =>
              index === savedTabIndex ? mergeRecoveredTabIntoSavedStub(candidate, tab) : candidate,
            );
            await auditLifecycle(invoke, session.id, "recovery-restored", "sidecar exact identity rebound to saved pane");
            continue;
          }
          // A sidecar is identity evidence for a saved pane, never permission to
          // manufacture a new pane. Unsaved records remain manual recovery data.
          continue;
        }
        agentRecoveryMigrationVersion = AGENT_RECOVERY_MIGRATION_VERSION;
      } catch (error) {
          console.warn("Could not reconcile agent recovery sidecars:", error);
      }
    }
    if (recoveryTransfers.length > 0) {
      baseTabs = applyRecoveryTransfers(baseTabs, recoveryTransfers);
    }
    baseTabs = withoutClosedSessionTabs(baseTabs, closedSessionIds, closedProviderSessionIds);

    // 4. Dead persisted records are recovery metadata, not new visible tabs.
    //    Automatic cold restore is identity-safe only when the saved workspace
    //    still contains the exact tab/pane. Live daemon sessions are reconciled
    //    above; historical records without a saved pane stay available for an
    //    explicit recovery action instead of exploding startup into hundreds of
    //    tabs and serial lifecycle writes.
    for (const session of [...sessions].sort((a, b) => b.scrollbackBytes - a.scrollbackBytes)) {
      // Require a saved cwd: a restored session is a *clean* shell (dead content
      // is not replayed live), so its value is reopening the right directory.
      // Short scrollback is still a valid untouched terminal; lifecycle and the
      // exact close tombstone are the authoritative restore gates.
      if (!session.cwd) {
        continue;
      }
      // Only an explicit backend lifecycle record authorizes automatic
      // recovery; missing historical provenance is not consent to restore.
      if (session.lifecycle !== "recoverable") {
        continue;
      }
      if (
        closedSessionIds.has(session.id) ||
        (session.providerSessionId && closedProviderSessionIds.has(session.providerSessionId))
      ) {
        continue;
      }
      if (
        session.providerSessionId &&
        baseTabs.some((candidate) => candidate.terminals.some((terminal) => terminal.providerSessionId === session.providerSessionId))
      ) {
        continue;
      }
      const legacyMapRebound = bindLegacyMapSessionToSavedPane(
        baseTabs,
        session,
        savedCanvasState,
      );
      if (legacyMapRebound) {
        baseTabs = legacyMapRebound;
        await auditLifecycle(
          invoke,
          session.id,
          "agent-reconnect-legacy-map-rebound",
          "exact legacy map recovery rebound to its saved pane",
        );
        continue;
      }
      const tab = tabFromRecoverableSession(session);
      if (!tab) continue;
      const savedTabIndex = baseTabs.findIndex((candidate) => candidate.id === tab.id);
      if (savedTabIndex >= 0) {
        baseTabs = baseTabs.map((candidate, index) =>
          index === savedTabIndex ? mergeRecoveredTabIntoSavedStub(candidate, tab) : candidate,
        );
        await auditLifecycle(invoke, session.id, "recovery-restored", "persisted exact identity rebound to saved pane");
        continue;
      }
      // Do not reconstruct a dead historical session as a new tab. This keeps
      // restart deterministic and makes restoration staged around saved pane
      // identity rather than the size of the historical session inventory.
      continue;
    }

    if (
      !store.hydrating &&
      !durableLayoutLoaded &&
      !removedLegacyRecoveredTabs &&
      Object.keys(liveCwds).length === 0 &&
      Object.keys(liveGitRoots).length === 0 &&
      store.liveSessionIds.length === liveSessionIds.size &&
      store.liveSessionIds.every((id) => liveSessionIds.has(id))
    ) {
      return; // happy path, nothing to do
    }
    let hydratedTabs = preserveLiveHeaderState(
      baseTabs,
      useWorkspaceStore.getState().tabs,
    );
    // Header/status reconciliation may match a moved PTY by its old identity;
    // the explicit transfer marker remains authoritative for pane ownership,
    // provider, and conversation id.
    if (recoveryTransfers.length > 0) {
      hydratedTabs = applyRecoveryTransfers(hydratedTabs, recoveryTransfers);
    }
    store.hydrateRestoredWorkspace({
      tabs: hydratedTabs,
      activeTabId: baseActive,
      liveCwds,
      liveSessionIds: [...liveSessionIds],
      liveGitRoots,
      closedSessionIds: [...closedSessionIds],
      closedProviderSessionIds: [...closedProviderSessionIds],
      closedRestoreTargets,
      agentRecoveryMigrationVersion,
      recoverySessions: sessions,
      dismissedRecoverySessionKeys: [...dismissedRecoverySessionKeys],
      recoveryTransfers,
    });
    if (initialCriticalHydration) return;
    // Hydration may discover panes and update project identities, but must not
    // move cards the operator already placed. Project lane arrangement remains
    // an explicit map action.
    const hydratedStore = useWorkspaceStore.getState();
    hydratedStore.updateWorkspaceUiState({ canvasSidebarSortMode: "project" });
    // Hydration can add live panes without any user action. Explicitly arm the
    // persistence queue so a close immediately after recovery cannot checkpoint
    // the pre-hydration layout and lose those panes again.
    // Recovery changes are authoritative even when the frontend cache happened
    // to contain the same serialized layout before daemon reconciliation. Force
    // this checkpoint and wait for the disk mirror before startup is considered
    // reconciled, so a later relaunch cannot lose newly discovered live panes.
    scheduleWorkspacePersistence();
    await flushWorkspacePersistence({ force: true });
  } catch (error) {
    console.warn("Workspace hydration failed:", error);
    clearGate();
  }
}

/**
 * Reconcile the already-loaded workspace with the daemon's exact live set.
 * This is safe to retry while the launcher finishes provider restore: it never
 * scans history, sidecars, transcripts, Git, or the lifecycle ledger.
 */
export async function reconcileLiveWorkspace() {
  if (!isTauriRuntime() || FORCE_WORKSPACE_RESET_STATE) return;

  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const store = useWorkspaceStore.getState();
    const closedSessionIds = new Set(store.closedSessionIds);
    const liveSessions = await listLiveSessionsWithRetry(invoke);
    const liveSessionIds = new Set(liveSessions.map((session) => session.id));
    const closedProviderSessionIds = withoutLiveProviderTombstones(
      new Set(store.closedProviderSessionIds),
      closedSessionIds,
      liveSessions,
    );
  let tabs = withoutClosedSessionTabs(
    withoutLegacyRecoveredTabs(store.tabs),
    closedSessionIds,
    closedProviderSessionIds,
  );

    for (const session of [...liveSessions].sort((a, b) => a.id.localeCompare(b.id))) {
      const providerSessionId = session.providerSessionId ?? providerSessionIdFromCommand(session.command);
      if (closedSessionIds.has(session.id) || (providerSessionId && closedProviderSessionIds.has(providerSessionId))) {
        // Reconciliation must not replay historical close records as PTY kills.
        continue;
      }

      const legacyMapRebound = bindLegacyMapSessionToSavedPane(
        tabs,
        session,
        store.canvasState,
      );
      if (legacyMapRebound) {
        tabs = legacyMapRebound;
        continue;
      }
      const externalRebound = bindExternalSessionToSavedTab(tabs, session, liveSessionIds);
      if (externalRebound) {
        tabs = externalRebound;
        continue;
      }
      const exactRebound = bindLiveSessionToSavedTab(tabs, session);
      if (exactRebound) {
        tabs = exactRebound;
        continue;
      }
      const adoptedTabs = adoptRunningChatWithoutCard(tabs, session);
      if (adoptedTabs) tabs = adoptedTabs;
    }

    tabs = withoutClosedSessionTabs(tabs, closedSessionIds, closedProviderSessionIds);
    const liveCwds = Object.fromEntries(
      liveSessions
        .filter((session): session is LiveSessionSummary & { cwd: string } => Boolean(session.cwd))
        .map((session) => [session.id, session.cwd]),
    );
    store.hydrateRestoredWorkspace({
      tabs: preserveLiveHeaderState(tabs, useWorkspaceStore.getState().tabs),
      activeTabId: useWorkspaceStore.getState().activeTabId,
      liveCwds,
      liveSessionIds: [...liveSessionIds],
      closedSessionIds: [...closedSessionIds],
      closedProviderSessionIds: [...closedProviderSessionIds],
      closedRestoreTargets: store.closedRestoreTargets,
      agentRecoveryMigrationVersion: store.agentRecoveryMigrationVersion,
      recoverySessions: store.recoverySessions,
      recoveryTransfers: store.recoveryTransfers,
    });
  } catch (error) {
    console.warn("Live workspace reconciliation failed:", error);
  }
}

/** Create a new tab in the active project, opening at the project root when one is selected. */
export async function createNewTab() {
  const { invoke } = await import("@tauri-apps/api/core");
  const store = useWorkspaceStore.getState();
  const activeTab = store.tabs.find((t) => t.id === store.activeTabId);

  // Prefer the selected terminal's actual project when it disagrees with a stale
  // filter. The filter can lag behind direct session/map selection, and a new
  // terminal must follow what the operator is looking at.
  const groupId = activeTab?.groupId ?? store.activeGroupFilter ?? null;
  const targetGroup = groupId ? store.groups.find((group) => group.id === groupId) : null;

  let cwd: string | undefined;

  if (targetGroup?.projectRoot) {
    // A project is selected: its root is authoritative so the terminal reflects the project.
    cwd = targetGroup.projectRoot;
  } else if (activeTab && activeTab.terminals.length > 0) {
    // No project context: inherit the live cwd of the active terminal (transport-aware).
    const activeTerminal =
      activeTab.terminals.find((terminal) => terminal.paneId === activeTab.activePaneId) ??
      activeTab.terminals[0];
    try {
      cwd = await getPtyCwd(activeTerminal.id, invoke);
    } catch (e) {
      console.warn("Could not get CWD from active terminal:", e);
      cwd = activeTab.initialCwd ?? store.projectRoot ?? undefined;
    }
  } else {
    cwd = activeTab?.initialCwd ?? store.projectRoot ?? undefined;
  }

  store.addTab({ initialCwd: cwd, groupId });
}

export function createTerminalTab(cwd?: string) {
  const store = useWorkspaceStore.getState();
  const groupId = store.activeGroupFilter ?? store.activeGroupId;
  const targetGroup = groupId ? store.groups.find((group) => group.id === groupId) : null;
  const resolvedCwd = cwd ?? targetGroup?.projectRoot ?? store.projectRoot ?? undefined;
  const name = resolvedCwd ? resolvedCwd.split("/").filter(Boolean).pop() ?? resolvedCwd : DEFAULT_TAB_TITLE;
  store.addTab({
    title: name,
    emoji: "\u{1F4C1}",
    initialCwd: resolvedCwd,
    groupId,
  });
}

export function currentAgentWorkstreamCwd() {
  const store = useWorkspaceStore.getState();
  const activeTab = store.tabs.find((tab) => tab.id === store.activeTabId);
  const groupId = store.activeGroupFilter ?? activeTab?.groupId ?? store.activeGroupId;
  const targetGroup = groupId ? store.groups.find((group) => group.id === groupId) : null;
  return targetGroup?.projectRoot ?? activeTab?.initialCwd ?? store.projectRoot ?? undefined;
}

export function createAgentWorkstream(
  provider: AgentProvider = "codex",
  prompt?: string,
  availability?: AgentProviderAvailability,
  opsContext?: WorkstreamOpsContext,
  launchProfile: WorkstreamLaunchProfile = "terminal",
  target?: { groupId: string | null; projectCwd: string; placement: {x: number; y: number} },
): string | undefined {
  const store = useWorkspaceStore.getState();
  const activeTab = store.tabs.find((tab) => tab.id === store.activeTabId);
  const groupId = target ? target.groupId : store.activeGroupFilter ?? activeTab?.groupId ?? store.activeGroupId;
  const targetGroup = groupId ? store.groups.find((group) => group.id === groupId) : null;
  const resolvedCwd = opsContext?.cwd ?? targetGroup?.projectRoot ?? activeTab?.initialCwd ?? store.projectRoot ?? undefined;
  const providerInfo = availability ?? {
    ...providerDefinition(provider),
    available: provider === "shell",
    message: provider === "shell" ? "Built-in shell workstream" : "Provider availability was not checked.",
  };
  const providerLabel = providerInfo.label;
  const mission = prompt?.trim() || "Supervised workstream";
  const startupCommand = providerInfo.available
    ? startupCommandForAgent(provider, providerInfo.command, launchProfile, mission)
    : undefined;
  const launchMode = launchModeForAgent(providerLabel, providerInfo.launchMode, launchProfile);
  const createdAt = opsContext?.createdAt ?? Date.now();
  const runId = opsContext?.runId ?? createAgentWorkstreamRunId(provider, createdAt);
  const initialStatus = providerInfo.available ? "ready" : "failed";
  const initialPhase = providerInfo.available ? "queued" : "blocked";
  const initialActivity = providerInfo.available ? "Launch queued" : "Provider unavailable";
  const initialInput = {
    id: crypto.randomUUID(),
    text: mission,
    createdAt,
  };

  store.addTab({
    title: mission,
    emoji: "\u25C6",
    color: "#7dbac3",
    initialCwd: resolvedCwd,
    groupId,
    ...(target ? { projectCwd: target.projectCwd } : {}),
    workstream: {
      kind: "agent",
      canonicalTaskId: opsContext?.canonicalTaskId,
      provider,
      providerAvailable: providerInfo.available,
      providerAvailabilityMessage: providerInfo.message,
      role: providerLabel,
      mission,
      prompt: mission,
      cwd: resolvedCwd,
      cwdLabel: opsContext?.cwdLabel ?? (resolvedCwd ? resolvedCwd.split("/").filter(Boolean).pop() ?? resolvedCwd : "workspace root unknown"),
      gitRoot: opsContext?.gitRoot,
      gitBranch: opsContext?.gitBranch,
      gitDirty: opsContext?.gitDirty,
      worktreePath: opsContext?.worktreePath ?? resolvedCwd,
      isolationMode: opsContext?.isolationMode ?? "shared-worktree",
      isolationStatus: opsContext?.isolationStatus ?? "shared",
      isolationNote: opsContext?.isolationNote ?? "Agent shares the selected workspace checkout.",
      worktreeCleanupStatus: opsContext?.isolationMode === "dedicated-worktree" && opsContext?.isolationStatus === "ready"
        ? "available"
        : opsContext?.isolationMode === "dedicated-worktree"
          ? "manual"
          : "not-needed",
      worktreeCleanupNote: opsContext?.isolationMode === "dedicated-worktree" && opsContext?.isolationStatus === "ready"
        ? "Dedicated worktree can be removed after the run is reviewed."
        : opsContext?.isolationMode === "dedicated-worktree"
          ? "No provisioned worktree is owned by this run."
          : "Shared workspace runs do not own a cleanup target.",
      startupCommand,
      launchProfile,
      phase: initialPhase,
      launchMode,
      readinessCheck: providerInfo.readinessCheck,
      authCheck: providerInfo.authCheck,
      readiness: providerInfo.available ? "path-checked" : "unknown",
      stopBehavior: providerInfo.stopBehavior,
      controlProtocol: launchProfile === "headless"
        ? "TermFleet adapter runs a non-interactive provider process and streams lifecycle/output into the cockpit."
        : providerInfo.controlProtocol,
      structuredStatus: providerInfo.structuredStatus,
      currentActivity: initialActivity,
      activityKind: providerInfo.available ? "starting" : "blocked",
      activitySource: "system",
      activityUpdatedAt: createdAt,
      lastSummary: providerInfo.available
        ? `${providerLabel} launch queued`
        : `${providerLabel} provider unavailable`,
      nextAction: providerInfo.available
        ? "Watch provider startup"
        : "Install or configure the provider CLI",
      memory: "No agent memory reported yet.",
      promptCount: 1,
      sentCount: 0,
      signalCount: 0,
      controlCount: 0,
      outcome: providerInfo.available ? "Launch queued" : "Provider unavailable",
      runId,
      inputQueue: [initialInput],
      events: [
        {
          id: crypto.randomUUID(),
          kind: "created",
          label: "Mission created",
          detail: mission,
          status: initialStatus,
          at: createdAt,
        },
        {
          id: crypto.randomUUID(),
          kind: "provider",
          label: providerInfo.available ? `${providerLabel} ready` : `${providerLabel} unavailable`,
          detail: `${providerInfo.message} · ${launchMode}`,
          status: initialStatus,
          at: createdAt,
        },
        {
          id: crypto.randomUUID(),
          kind: "control",
          label: opsContext?.isolationMode === "dedicated-worktree" ? "Dedicated worktree requested" : "Shared workspace selected",
          detail: opsContext?.isolationNote ?? "Agent shares the selected workspace checkout.",
          status: initialStatus,
          at: createdAt,
        },
        {
          id: crypto.randomUUID(),
          kind: "prompt",
          label: "Launch prompt queued",
          detail: mission,
          status: initialStatus,
          at: createdAt,
        },
      ],
      generation: 0,
      status: initialStatus,
      createdAt,
    },
  }, target?.placement);
  const newTabId = useWorkspaceStore.getState().activeTabId;
  if (opsContext?.canonicalTaskId) {
    void registerTaskRun({
      runId,
      taskId: opsContext.canonicalTaskId,
      mode: "termfleet",
      agent: provider,
      profile: launchProfile,
      workspace: resolvedCwd,
      startedAt: createdAt,
      heartbeatAt: createdAt,
      phase: initialPhase,
      action: "Launching agent",
      state: providerInfo.available ? "starting" : "failed",
      failureReason: providerInfo.available ? undefined : providerInfo.message,
    }).catch(() => undefined);
  }
  return newTabId ?? undefined;
}

function titleForPreviewUrl(url: string) {
  try {
    const parsed = new URL(url);
    return `Preview ${parsed.host}`;
  } catch {
    return "Local preview";
  }
}

/** Split the active pane, inheriting CWD */
export async function splitActivePane(direction: "horizontal" | "vertical") {
  const { invoke } = await import("@tauri-apps/api/core");
  const store = useWorkspaceStore.getState();
  const tab = store.tabs.find((t) => t.id === store.activeTabId);
  if (!tab) return;

  const paneTerminal = tab.terminals.find((t) => t.paneId === tab.activePaneId);
  let cwd: string | undefined;
  if (paneTerminal) {
    try {
      cwd = await getPtyCwd(paneTerminal.id, invoke);
    } catch (e) {
      console.warn("Could not get CWD for split:", e);
    }
  }

  store.splitPane(tab.id, tab.activePaneId, direction, cwd);
}

export function splitActivePreviewPane(previewUrl?: string) {
  const store = useWorkspaceStore.getState();
  const tab = store.tabs.find((t) => t.id === store.activeTabId);
  if (!tab) return false;
  const activeTerminal =
    tab.terminals.find((terminal) => terminal.paneId === tab.activePaneId) ??
    tab.terminals.find((terminal) => terminal.previewUrl);
  const resolvedPreviewUrl = previewUrl ?? activeTerminal?.previewUrl;
  if (!resolvedPreviewUrl) return false;
  const targetPaneId = activeTerminal?.paneId ?? tab.activePaneId;

  store.updateWorkspaceUiState({ previewUrl: resolvedPreviewUrl });
  if (activeTerminal?.previewUrl !== resolvedPreviewUrl) {
    store.updateTab(tab.id, {
      terminals: tab.terminals.map((terminal) =>
        terminal.paneId === targetPaneId
          ? { ...terminal, previewUrl: resolvedPreviewUrl }
          : terminal
      ),
    });
  }

  const terminalNode = store.canvasState.nodes.find((node) => node.terminalTabId === tab.id && node.type === "terminal");
  if (store.workspaceUiState.workspaceMode === "canvas") {
    const existingPreviewNode = store.canvasState.nodes.find((node) =>
      node.type === "preview" &&
      node.terminalTabId === tab.id &&
      (node.linkedTerminalPaneId === targetPaneId || node.previewUrl === resolvedPreviewUrl)
    );
    if (existingPreviewNode) {
      store.updateCanvasNode(existingPreviewNode.id, {
        title: titleForPreviewUrl(resolvedPreviewUrl),
        previewUrl: resolvedPreviewUrl,
        linkedTerminalPaneId: targetPaneId,
      });
      store.selectCanvasNode(existingPreviewNode.id);
      return true;
    }

    store.addCanvasNode({
      id: `preview-map-${tab.id}-${targetPaneId}`,
      type: "preview",
      title: titleForPreviewUrl(resolvedPreviewUrl),
      x: (terminalNode?.x ?? 120) + (terminalNode?.width ?? TERMINAL_MAP_NODE_SIZE.width) + 36,
      y: terminalNode?.y ?? 90,
      width: 620,
      height: 420,
      terminalTabId: tab.id,
      linkedTerminalPaneId: targetPaneId,
      previewUrl: resolvedPreviewUrl,
    });
    return true;
  }

  const newPaneId = store.splitPane(
    tab.id,
    targetPaneId,
    "horizontal",
    undefined,
    "preview",
    resolvedPreviewUrl,
    targetPaneId,
  );
  store.setWorkspaceMode("split");

  const existingPreviewNode = store.canvasState.nodes.find((node) =>
    node.type === "preview" && node.terminalTabId === tab.id && node.previewPaneId === newPaneId
  );
  if (existingPreviewNode) return true;

  store.addCanvasNode({
    id: `preview-map-${tab.id}-${newPaneId}`,
    type: "preview",
    title: titleForPreviewUrl(resolvedPreviewUrl),
    x: (terminalNode?.x ?? 120) + (terminalNode?.width ?? TERMINAL_MAP_NODE_SIZE.width) + 36,
    y: terminalNode?.y ?? 90,
    width: 620,
    height: 420,
    terminalTabId: tab.id,
    previewPaneId: newPaneId,
    linkedTerminalPaneId: targetPaneId,
    previewUrl: resolvedPreviewUrl,
  });
  return true;
}

/** Close the active pane */
export async function closeActivePane() {
  const { invoke } = await import("@tauri-apps/api/core");
  const store = useWorkspaceStore.getState();
  const tab = store.tabs.find((t) => t.id === store.activeTabId);
  if (!tab) return;

  // If only one pane, close the entire tab instead
  const leaves = getAllLeafIds(tab.splitLayout);
  if (leaves.length <= 1) {
    await store.closeTerminalSession(tab.id, "terminal-x");
    return;
  }

  const activePane = getLeafNode(tab.splitLayout, tab.activePaneId);
  if (activePane?.type === "preview") {
    store.closePane(tab.id, tab.activePaneId);
    return;
  }

  // Kill the PTY for this pane
  const paneTerminal = tab.terminals.find((t) => t.paneId === tab.activePaneId);
  if (paneTerminal) {
    console.info("[termfleet:user-close] requested", {
      reason: "terminal-x",
      tabId: tab.id,
      terminalIds: [paneTerminal.id],
      cwd: tab.initialCwd ?? null,
    });
    // Record and durably flush the operator's close before killing the PTY.
    // Otherwise a restart racing this split-pane close can see the still-live
    // daemon session and recover it before closePane writes its tombstone.
    store.closePane(tab.id, tab.activePaneId);
    scheduleWorkspacePersistence();
    await flushWorkspacePersistence();
    try {
      await killPty(paneTerminal.id, invoke);
    } catch (e) {
      console.warn("Could not kill PTY:", e);
    }
    return;
  }

  store.closePane(tab.id, tab.activePaneId);
}

async function isDaemonReachable(invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>) {
  try {
    const status = await invoke<{ reachable: boolean; mode: string; message?: string }>("daemon_status");
    if (isTauriRuntime() && (!status.reachable || status.mode !== "externalDaemon")) {
      throw new Error(status.message ?? "Canonical terminal daemon is unavailable; refusing a second PTY owner.");
    }
    return status.reachable && status.mode === "externalDaemon";
  } catch {
    if (isTauriRuntime()) {
      throw new Error("Canonical terminal daemon could not be verified; refusing a second PTY owner.");
    }
    return false;
  }
}

async function getPtyCwd(
  id: string,
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>
) {
  if (await isDaemonReachable(invoke)) {
    return invoke<string>("daemon_get_session_cwd", { id });
  }
  return invoke<string>("pty_get_cwd", { id });
}

async function killPty(
  id: string,
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>
) {
  if (await isDaemonReachable(invoke)) {
      let lastError: unknown = null;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          await invoke("daemon_kill_session", { id, userRequested: true });
          const sessions = await invoke<Array<{ id?: string }>>("daemon_list_sessions");
          if (!Array.isArray(sessions) || !sessions.some((session) => session?.id === id)) {
            return;
          }
        } catch (error) {
          lastError = error;
          const sessions = await invoke<Array<{ id?: string }>>("daemon_list_sessions").catch(() => null);
          if (!sessions?.some((session) => session?.id === id)) return;
        }
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      throw lastError ?? new Error(`Daemon retained explicitly closed session ${id}`);
  }
}

function shellQuote(value: string) {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

async function writePty(
  id: string,
  data: string,
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>
) {
  if (await isDaemonReachable(invoke)) {
    return invoke("daemon_write_session", { id, data });
  }
  return invoke("pty_write", { id, data });
}

async function syncActiveTerminalCwd(path: string) {
  const state = useWorkspaceStore.getState();
  const activeTab = state.tabs.find((tab) => tab.id === state.activeTabId);
  const activeTerminal = activeTab?.terminals.find((terminal) =>
    terminal.paneId === activeTab.activePaneId
  );
  if (!activeTerminal) return;

  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const current = await getPtyCwd(activeTerminal.id, invoke).catch(() => null);
    if (current === path) return;
    await writePty(activeTerminal.id, `cd -- ${shellQuote(path)}\r`, invoke);
  } catch (error) {
    console.warn("Could not sync terminal CWD to project root:", error);
  }
}

export async function refreshProjectRootFromActiveTerminal() {
  const state = useWorkspaceStore.getState();
  const activeTab = state.tabs.find((tab) => tab.id === state.activeTabId);
  const activeTerminal = activeTab?.terminals.find((terminal) =>
    terminal.paneId === activeTab.activePaneId
  );
  if (!activeTerminal) return;

  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const cwd = await getPtyCwd(activeTerminal.id, invoke);
    if (!cwd || cwd === state.projectRoot) return;
    // Only the displayed folder follows the terminal. Going through setProjectRoot here
    // renamed and re-rooted the active project and rewrote a card's start folder
    // whenever the operator clicked a card from another project (TF-069).
    useWorkspaceStore.setState({ projectRoot: cwd });
  } catch (error) {
    console.warn("Could not refresh project root from terminal CWD:", error);
  }
}

async function killPtys(ptyIds: string[]) {
  if (ptyIds.length === 0) return;
  destroyBrowserPtys(ptyIds);
  if (
    typeof window === "undefined" ||
    !("__TAURI_INTERNALS__" in window)
  ) {
    return;
  }

  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await Promise.all(
      ptyIds.map(async (id) => {
        try {
          await killPty(id, invoke);
        } catch (error) {
          console.warn("Could not kill PTY:", id, error);
        }
      })
    );
  } catch (error) {
    console.warn("Could not reach Tauri PTY bridge:", error);
  }
}

async function writePtys(ptyIds: string[], data: string) {
  if (ptyIds.length === 0) return;
  writeBrowserPtys(ptyIds, data);

  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await Promise.all(
      ptyIds.map(async (id) => {
        try {
          await writePty(id, data, invoke);
        } catch (error) {
          console.warn("Could not write PTY:", id, error);
        }
      })
    );
  } catch (error) {
    console.warn("Could not reach Tauri PTY bridge:", error);
  }
}

function selectNodeAfterRemovingTerminalTab({
  state,
  remainingNodes,
  removedTabId,
  nextTabId,
  followNextTab,
}: {
  state: WorkspaceState;
  remainingNodes: CanvasNode[];
  removedTabId: string;
  nextTabId: string | null;
  followNextTab: boolean;
}) {
  if (followNextTab && nextTabId) {
    return remainingNodes.find((node) => node.terminalTabId === nextTabId)?.id ?? null;
  }

  const selectedNode = state.canvasState.selectedNodeId
    ? state.canvasState.nodes.find((node) => node.id === state.canvasState.selectedNodeId)
    : undefined;

  if (selectedNode?.terminalTabId !== removedTabId) {
    return state.canvasState.selectedNodeId;
  }

  if (!nextTabId) return null;

  return remainingNodes.find((node) => node.terminalTabId === nextTabId)?.id ?? null;
}

function recordCanvasLayoutMovement(
  before: CanvasNode[],
  after: CanvasNode[],
) {
  const previousById = new Map(before.map((node) => [node.id, node]));
  let movedNodes = 0;
  let maxDeltaX = 0;
  let maxDeltaY = 0;
  const movedNodeIds: string[] = [];
  for (const node of after) {
    const previous = previousById.get(node.id);
    if (!previous) continue;
    const deltaX = node.x - previous.x;
    const deltaY = node.y - previous.y;
    if (deltaX === 0 && deltaY === 0) continue;
    movedNodes += 1;
    movedNodeIds.push(node.id);
    maxDeltaX = Math.max(maxDeltaX, Math.abs(deltaX));
    maxDeltaY = Math.max(maxDeltaY, Math.abs(deltaY));
  }
  if (movedNodes > 0) {
    recordCanvasNodeMovement("auto-layout", maxDeltaX, maxDeltaY, movedNodes, movedNodeIds);
  }
}

/** The ids of the terminal panes in a card's split layout (preview panes are not terminals). */
export function terminalPaneIdsOf(node: SplitNode | undefined): string[] {
  if (!node) return [];
  if (node.type === "terminal") return [node.id];
  return (node.children ?? []).flatMap((child: SplitNode) => terminalPaneIdsOf(child));
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  tabs: restoredProjects.tabs,
  groups: restoredProjects.groups,
  terminalGroups: restoredProjects.groups,
  openFiles: persisted.openFiles ?? [],
  activeTabId: restoredActiveTabId,
  activeTerminalId: null,
  activeGroupId: persisted.activeGroupId ?? persisted.activeGroupFilter ?? null,
  activeGroupFilter: persisted.activeGroupFilter ?? persisted.activeGroupId ?? null,
  projectRoot: persisted.projectRoot ?? null,
  pinnedProjects: (persisted.pinnedProjects ?? []).filter(
    (path): path is string => typeof path === "string" && path.trim().length > 0
  ),
  liveCwds: {},
  liveSessionIds: [],
  liveGitRoots: {},
  workspaceUiState: normalizeWorkspaceUiState(persisted.workspaceUiState),
  canvasState: restoredCanvasState,
  recentlyClosed: [],
  recoverySessions: [],
  dismissedRecoverySessionKeys: Array.isArray(persisted.dismissedRecoverySessionKeys)
    ? persisted.dismissedRecoverySessionKeys.filter((key): key is string => typeof key === "string" && key.length > 0)
    : [],
  closedSessionIds: Array.isArray(persisted.closedSessionIds)
    ? persisted.closedSessionIds.filter((id): id is string => typeof id === "string" && id.length > 0)
    : [],
  closedProviderSessionIds: Array.isArray(persisted.closedProviderSessionIds)
    ? persisted.closedProviderSessionIds.filter((id): id is string => typeof id === "string" && id.length > 0)
    : [],
  closedRestoreTargets: Array.isArray(persisted.closedRestoreTargets)
    ? persisted.closedRestoreTargets.filter(
        (target): target is ClosedRestoreTarget =>
          Boolean(
            target &&
              typeof target.cwd === "string" &&
              target.cwd.trim().length > 0 &&
              (!target.title || typeof target.title === "string") &&
              (!target.providerName || typeof target.providerName === "string"),
          ),
      )
    : [],
  agentRecoveryMigrationVersion: persisted.agentRecoveryMigrationVersion ?? 0,
  recoveryTransfers: Array.isArray(persisted.recoveryTransfers) ? persisted.recoveryTransfers : [],
  hydrating: needsDiskHydration,

  // --- Tab actions ---

  hydrateRestoredWorkspace: ({ tabs, activeTabId, liveCwds = {}, liveSessionIds, liveGitRoots = {}, closedSessionIds, closedProviderSessionIds, closedRestoreTargets, agentRecoveryMigrationVersion, recoverySessions, dismissedRecoverySessionKeys, recoveryTransfers }) => {
    set((state) => {
      if (tabs.length === 0) {
        return {
          hydrating: false,
          closedSessionIds: closedSessionIds ?? state.closedSessionIds,
          closedProviderSessionIds: closedProviderSessionIds ?? state.closedProviderSessionIds,
          closedRestoreTargets: closedRestoreTargets ?? state.closedRestoreTargets,
          agentRecoveryMigrationVersion: agentRecoveryMigrationVersion ?? state.agentRecoveryMigrationVersion,
          recoverySessions: recoverySessions ?? state.recoverySessions,
          dismissedRecoverySessionKeys: dismissedRecoverySessionKeys ?? state.dismissedRecoverySessionKeys,
          recoveryTransfers: recoveryTransfers ?? state.recoveryTransfers,
          liveSessionIds: liveSessionIds ?? state.liveSessionIds,
        };
      }
      const canvasState = normalizeCanvasState(state.canvasState, tabs);
      // The daemon's session list only knows where a terminal STARTED; the 2s
      // live-cwd poll knows where it is now, so the poll's reading wins.
      const nextLiveCwds = { ...liveCwds, ...state.liveCwds };
      const nextLiveGitRoots = { ...state.liveGitRoots, ...liveGitRoots };
      const projects = reconcileProjectGroups(tabs, state.groups, canvasState, nextLiveCwds, nextLiveGitRoots);
      const nextActive =
        projects.tabs.find((tab) => tab.id === activeTabId)?.id ?? projects.tabs[0].id;
      return {
        tabs: projects.tabs,
        groups: projects.groups,
        terminalGroups: projects.groups,
        activeTabId: nextActive,
        canvasState,
        workspaceUiState: {
          ...state.workspaceUiState,
          canvasSidebarSortMode: "project",
        },
        closedSessionIds: closedSessionIds ?? state.closedSessionIds,
        closedProviderSessionIds: closedProviderSessionIds ?? state.closedProviderSessionIds,
        closedRestoreTargets: closedRestoreTargets ?? state.closedRestoreTargets,
        agentRecoveryMigrationVersion: agentRecoveryMigrationVersion ?? state.agentRecoveryMigrationVersion,
        recoverySessions: recoverySessions ?? state.recoverySessions,
        dismissedRecoverySessionKeys: dismissedRecoverySessionKeys ?? state.dismissedRecoverySessionKeys,
        recoveryTransfers: recoveryTransfers ?? state.recoveryTransfers,
        liveCwds: nextLiveCwds,
        liveSessionIds: liveSessionIds ?? state.liveSessionIds,
        liveGitRoots: nextLiveGitRoots,
        hydrating: false,
      };
    });
  },

  addTab: (overrides?: Partial<Tab>, placement?: { x: number; y: number }, policy?: {preserveProjectOwnership?: boolean;preserveSelection?:boolean}) => {
    if(policy?.preserveProjectOwnership){
      const project=get().groups.find(group=>group.id===overrides?.groupId);
      const normalize=(path?:string)=>path?.replace(/\/+$/,"");
      if(!project || !project.projectRoot || normalize(project.projectRoot)!==normalize(overrides?.projectCwd))throw new Error("The selected project changed before creation.");
    }
    const newTab = createDefaultTab(overrides);
    workspaceMutationVersion += 1;
    set((state) => {
      // UI view policy only. Preserve the entire current selection atomically;
      // it neither authorizes a native launch nor changes terminal readiness.
      const preserveSelection=policy?.preserveSelection===true;
      const tabs = [...state.tabs, newTab];
      const nextCanvas = {
          ...state.canvasState,
          nodes: [
            ...state.canvasState.nodes,
            placement
              ? { ...terminalNodeForTab(newTab, state.tabs.length), x: placement.x, y: placement.y }
              : terminalNodeForTab(newTab, state.tabs.length),
          ],
          selectedNodeId: preserveSelection ? state.canvasState.selectedNodeId : `terminal-map-${newTab.id}`,
          ...(policy?.preserveSelection===false ? {selectedNodeIds:[`terminal-map-${newTab.id}`]}:{}),
        };
      const canvasState = policy?.preserveProjectOwnership ? nextCanvas : normalizeCanvasState(nextCanvas,tabs);
      // Reconcile so the new terminal joins the single project for its path
      // (and any same-path siblings collapse together) instead of forming a
      // separate row. (TC-034)
      const projects = policy?.preserveProjectOwnership ? {tabs,groups:state.groups} : reconcileProjectGroups(tabs, state.groups, canvasState, state.liveCwds, state.liveGitRoots);
      const newTabGroupId = projects.tabs.find((tab) => tab.id === newTab.id)?.groupId ?? null;
      const newTabProject = newTabGroupId
        ? projects.groups.find((group) => group.id === newTabGroupId)
        : null;
      const shouldFollowNewTabProject =
        newTab.groupId !== null &&
        state.activeGroupFilter !== null &&
        state.activeGroupFilter !== newTabGroupId;
      const bumpActive = (groupList: Group[]) =>
        newTabGroupId
          ? groupList.map((group) =>
              group.id === newTabGroupId ? { ...group, lastActiveTabId: newTab.id } : group
            )
          : groupList;
      return {
        tabs: projects.tabs,
        activeTabId: preserveSelection ? state.activeTabId : newTab.id,
        // A fresh terminal has no live PTY yet. Do not leave the previous pane
        // globally active while the new daemon session is attaching; the canvas
        // and keyboard routing would briefly keep rendering/focusing that pane.
        activeTerminalId: preserveSelection ? state.activeTerminalId : null,
        activeGroupFilter: !preserveSelection && shouldFollowNewTabProject ? newTabGroupId : state.activeGroupFilter,
        activeGroupId: !preserveSelection && shouldFollowNewTabProject ? newTabGroupId : state.activeGroupId,
        projectRoot: !preserveSelection && shouldFollowNewTabProject
          ? newTabProject?.projectRoot ?? newTab.initialCwd ?? state.projectRoot
          : state.projectRoot,
        groups: preserveSelection ? projects.groups : bumpActive(projects.groups),
        terminalGroups: preserveSelection ? projects.groups : bumpActive(projects.groups),
        canvasState,
      };
    });
  },

  startTab: (id: string) => {
    workspaceMutationVersion += 1;
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === id && tab.unstarted ? { ...tab, unstarted: false } : tab,
      ),
    }));
  },

  removeTab: (id: string) => {
    workspaceMutationVersion += 1;
    set((state) => {
      const index = state.tabs.findIndex((t) => t.id === id);
      if (index === -1) return state;

      const remainingTabs = state.tabs.filter((t) => t.id !== id);
      const remainingNodes = state.canvasState.nodes.filter((node) => node.terminalTabId !== id);

      // If last tab was removed, create a fresh default tab
      if (remainingTabs.length === 0) {
        const replacement = createDefaultTab({ unstarted: true });
        const replacementCanvasState = normalizeCanvasState(
          {
            ...state.canvasState,
            nodes: remainingNodes,
          },
          [replacement]
        );
        return {
          tabs: [replacement],
          activeTabId: replacement.id,
          activeTerminalId: null,
          canvasState: {
            ...replacementCanvasState,
            selectedNodeId: replacementCanvasState.nodes.find((node) => node.terminalTabId === replacement.id)?.id ?? replacementCanvasState.nodes[0]?.id ?? null,
          },
        };
      }

      // Only update activeTabId if the removed tab was active
      if (state.activeTabId !== id) {
        return {
          tabs: remainingTabs,
          activeTerminalId: state.tabs
            .find((tab) => tab.id === id)
            ?.terminals.some((terminal) => terminal.id === state.activeTerminalId)
            ? null
            : state.activeTerminalId,
          canvasState: {
            ...state.canvasState,
            nodes: remainingNodes,
            selectedNodeId: selectNodeAfterRemovingTerminalTab({
              state,
              remainingNodes,
              removedTabId: id,
              nextTabId: null,
              followNextTab: false,
            }),
          },
        };
      }

      // Switch to the next terminal in the SAME project (then the one above it);
      // only when the project has no other terminal fall back to the list neighbour.
      const removedGroupId = state.tabs[index].groupId;
      const sameGroup = removedGroupId
        ? state.tabs.filter((t) => t.groupId === removedGroupId)
        : [];
      const groupIndex = sameGroup.findIndex((t) => t.id === id);
      const groupNeighbour = sameGroup[groupIndex + 1] ?? sameGroup[groupIndex - 1];
      const nextTab = groupNeighbour ?? remainingTabs[index] ?? remainingTabs[index - 1];

      return {
        tabs: remainingTabs,
        activeTabId: nextTab.id,
        activeTerminalId: null,
        canvasState: {
          ...state.canvasState,
          nodes: remainingNodes,
          selectedNodeId: selectNodeAfterRemovingTerminalTab({
            state,
            remainingNodes,
            removedTabId: id,
            nextTabId: nextTab.id,
            followNextTab: true,
          }),
        },
      };
    });
  },

  restoreRecoverySession: async (id: string) => {
    const session = get().recoverySessions.find((candidate) => candidate.id === id);
    if (!session || session.lifecycle === "intentional-kill") return;
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("daemon_restore_session", {
      id,
      reviewed: session.lifecycle === "unknown",
    });
    await hydrateWorkspace();
  },

  dismissRecoverySessions: (keys: string[]) => {
    if (keys.length === 0) return;
    set((state) => ({
      dismissedRecoverySessionKeys: [...new Set([
        ...state.dismissedRecoverySessionKeys,
        ...keys.filter((key) => typeof key === "string" && key.length > 0),
      ])],
    }));
  },

  archivePredecessor: (predecessorTabId: string, successorTabId: string, savedText?: string) => {
    const predecessor = get().tabs.find((tab) => tab.id === predecessorTabId);
    if (!predecessor || predecessorTabId === successorTabId) return;
    const ptyIds = predecessor.terminals.map((terminal) => terminal.id);
    const dropped: string[] = [];
    workspaceMutationVersion += 1;
    set((state) => {
      const successor = state.tabs.find((tab) => tab.id === successorTabId);
      if (!successor) return state;
      const merged = mergeEarlierSessions(
        [...(successor.earlierSessions ?? []), ...(predecessor.earlierSessions ?? [])],
        { ptyIds, title: predecessor.title, endedAt: Date.now(), ...(savedText ? { savedText } : {}) },
      );
      for (const session of merged.dropped) dropped.push(...session.ptyIds);
      const updated = state.tabs.map((tab) =>
        tab.id === successorTabId ? { ...tab, earlierSessions: merged.kept } : tab,
      );
      // The successor takes the predecessor's slot in the list (addTab appended it),
      // so the sidebar order does not change through a handover.
      const slot = updated.findIndex((tab) => tab.id === predecessorTabId);
      const without = updated.filter((tab) => tab.id !== successorTabId);
      const reordered =
        slot === -1
          ? updated
          : [...without.slice(0, slot), updated.find((tab) => tab.id === successorTabId)!, ...without.slice(slot)];
      return {
        // Keep the daemon sessions alive but never re-adopt them as tabs.
        closedSessionIds: [...new Set([...state.closedSessionIds, ...ptyIds])],
        tabs: reordered,
        // Whoever was looking at the old card follows it to the new one.
        ...(state.activeTabId === predecessorTabId ? { activeTabId: successorTabId, activeTerminalId: null } : {}),
      };
    });
    get().removeTab(predecessorTabId);
    scheduleWorkspacePersistence();
    if (dropped.length > 0) void killPtys(dropped);
  },

  archivePredecessorPreservingSessions: (predecessorTabId: string, successorTabId: string, savedText?: string) => {
    const predecessor = get().tabs.find((tab) => tab.id === predecessorTabId);
    const successor = get().tabs.find((tab) => tab.id === successorTabId);
    if (!predecessor || !successor || predecessorTabId === successorTabId) return false;
    const ptyIds = predecessor.terminals.map((terminal) => terminal.id);
    workspaceMutationVersion += 1;
    set((state) => {
      const currentSuccessor = state.tabs.find((tab) => tab.id === successorTabId)!;
      const existing = [...(currentSuccessor.earlierSessions ?? []), ...(predecessor.earlierSessions ?? [])];
      // The ordinary archive cap may kill overflow sessions. A committed protected
      // handoff retains all of them; only an explicit later close may end them.
      const merged = mergeEarlierSessions(existing,
        { ptyIds, title: predecessor.title, endedAt: Date.now(), ...(savedText ? { savedText } : {}) },
        existing.length + 1);
      const updated = state.tabs.map((tab) =>
        tab.id === successorTabId ? { ...tab, earlierSessions: merged.kept } : tab,
      );
      const slot = updated.findIndex((tab) => tab.id === predecessorTabId);
      const without = updated.filter((tab) => tab.id !== successorTabId);
      const reordered = [...without.slice(0, slot), updated.find((tab) => tab.id === successorTabId)!, ...without.slice(slot)];
      const retiredNodes=new Set(state.canvasState.nodes.filter(node=>node.terminalTabId===predecessorTabId).map(node=>node.id));
      const successorNode=state.canvasState.nodes.find(node=>node.terminalTabId===successorTabId);
      const selectedNodeId=state.canvasState.selectedNodeId && retiredNodes.has(state.canvasState.selectedNodeId)
        ? successorNode?.id ?? null : state.canvasState.selectedNodeId;
      const selectedNodeIds=[...new Set((state.canvasState.selectedNodeIds ?? []).flatMap(id=>retiredNodes.has(id)
        ? successorNode ? [successorNode.id]:[] : [id]))];
      const replaceRetiredGroupReference=(group:Group)=>group.lastActiveTabId===predecessorTabId
        ? {...group,lastActiveTabId:successorTabId}:group;
      return {
        closedSessionIds: [...new Set([...state.closedSessionIds, ...ptyIds])],
        tabs: reordered,
        groups:state.groups.map(replaceRetiredGroupReference),
        terminalGroups:state.terminalGroups.map(replaceRetiredGroupReference),
        canvasState:{...state.canvasState,selectedNodeId,selectedNodeIds},
        ...(state.activeTabId === predecessorTabId ? { activeTabId: successorTabId, activeTerminalId: null } : {}),
      };
    });
    // removeTab changes the map projection only; it does not kill a native PTY.
    get().removeTab(predecessorTabId);
    scheduleWorkspacePersistence();
    return true;
  },

  clearEarlierSession: async (tabId: string, index: number) => {
    const sessions = get().tabs.find((tab) => tab.id === tabId)?.earlierSessions ?? [];
    const target = sessions[index];
    if (!target) return;
    workspaceMutationVersion += 1;
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === tabId ? { ...tab, earlierSessions: sessions.filter((_, i) => i !== index) } : tab,
      ),
    }));
    scheduleWorkspacePersistence();
    await killPtys(target.ptyIds);
  },

  clearAllEarlierSessions: async (tabId: string) => {
    const sessions = get().tabs.find((tab) => tab.id === tabId)?.earlierSessions ?? [];
    if (sessions.length === 0) return;
    workspaceMutationVersion += 1;
    set((state) => ({
      tabs: state.tabs.map((tab) => (tab.id === tabId ? { ...tab, earlierSessions: [] } : tab)),
    }));
    scheduleWorkspacePersistence();
    await killPtys(sessions.flatMap((session) => session.ptyIds));
  },

  closeTerminalSession: async (id: string, reason: TerminalCloseReason = "operator") => {
    const tab = get().tabs.find((candidate) => candidate.id === id);
    if (!tab) return;

    let closeRestoreTarget = restoreTargetForTab(tab, get().liveCwds);
    if (!closeRestoreTarget && tab.terminals[0]) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const cwd = await getPtyCwd(tab.terminals[0].id, invoke);
        closeRestoreTarget = cwd.trim()
          ? { cwd: cwd.trim(), title: tab.title?.trim() || undefined }
          : null;
      } catch (error) {
        console.warn("Could not resolve the terminal CWD before close:", error);
      }
    }

    // Every terminal in the card: its registered terminals AND each terminal pane of its layout
    // (Terminal.tsx names a pane's session terminal-<tabId>-<paneId>). Bot-started cards could
    // have terminals: [], so a close removed the card and left the agent running (2026-10-26).
    const sessionIds = [...new Set([
      ...tab.terminals.map((terminal) => terminal.id),
      ...terminalPaneIdsOf(tab.splitLayout)
        .filter((paneId) => !tab.terminals.some((terminal) => terminal.paneId === paneId))
        .map((paneId) => `terminal-${tab.id}-${paneId}`),
    ])];

    console.info("[termfleet:user-close] requested", {
      reason,
      tabId: id,
      terminalIds: sessionIds,
      cwd: tab.initialCwd ?? null,
    });

    set((state) => ({
      recentlyClosed: pushRecentlyClosed(
        state.recentlyClosed,
        recentlyClosedTerminalFor(state, tab),
      ),
      closedRestoreTargets: (() => {
        const target = closeRestoreTarget;
        if (!target) return state.closedRestoreTargets;
        return [
          target,
          ...state.closedRestoreTargets.filter((candidate) => candidate.cwd !== target.cwd),
        ];
      })(),
      closedSessionIds: [
        ...new Set([
          ...state.closedSessionIds,
          ...sessionIds,
        ]),
      ],
      closedProviderSessionIds: [
        ...new Set([
          ...state.closedProviderSessionIds,
          ...tab.terminals
            .map((terminal) => terminal.providerSessionId)
            .filter((id): id is string => Boolean(id)),
        ]),
      ],
      tabs: state.tabs.map((candidate) =>
        candidate.id === id
          ? {
              ...candidate,
              terminals: candidate.terminals.map((terminal) => ({
                ...terminal,
                manualStopRequested: true,
                recoveryLifecycle: "closed-by-user",
              })),
            }
          : candidate,
      ),
    }));
    // Persist the close tombstone before killing the PTY. A restart or daemon
    // race must never observe a live session without the operator's explicit
    // close decision already recorded on disk.
    scheduleWorkspacePersistence();
    await flushWorkspacePersistence();
    // Remove the tab before awaiting PTY teardown. A child process can be slow
    // or unresponsive; the user's close decision must become visible and durable
    // even when cleanup takes longer than the UI interaction.
    get().removeTab(id);
    scheduleWorkspacePersistence();
    await flushWorkspacePersistence();
    // The durable tombstone and tab removal are already safe before cleanup;
    // teardown remains scoped to the explicitly closed PTYs.
    await killPtys(sessionIds);
  },

  restoreLastClosed: () => {
    let restored = false;
    set((state) => {
      const [item, ...remainingClosed] = state.recentlyClosed;
      if (!item) return state;

      if (item.kind !== "terminal") {
        return {
          recentlyClosed: remainingClosed,
        };
      }

      const restoredTab = tabForFreshRestore(item.tab);
      const restoredNodes = item.nodes.length > 0
        ? item.nodes
        : [terminalNodeForTab(restoredTab, state.tabs.length)];
      const restoredNodeIds = new Set(restoredNodes.map((node) => node.id));
      const selectedNodeIds = item.selectedNodeIds.filter((id) => restoredNodeIds.has(id));
      const selectedNodeId =
        (item.selectedNodeId && restoredNodeIds.has(item.selectedNodeId))
          ? item.selectedNodeId
          : selectedNodeIds[0] ?? restoredNodes[0]?.id ?? state.canvasState.selectedNodeId;
      const generatedBlankTab =
        state.tabs.length === 1 &&
        state.tabs[0].title === DEFAULT_TAB_TITLE &&
        state.tabs[0].terminals.length === 0 &&
        !state.tabs[0].initialCwd &&
        !state.tabs[0].workstream;
      const tabs = generatedBlankTab
        ? [restoredTab]
        : [
            ...state.tabs.filter((tab) => tab.id !== restoredTab.id),
            restoredTab,
          ];
      const restoredSessionIds = new Set(
        restoredTab.terminals.map((terminal) => terminal.id),
      );
      const remainingClosedSessionIds = state.closedSessionIds.filter(
        (sessionId) => !restoredSessionIds.has(sessionId),
      );
      const restoredProviderSessionIds = new Set(
        restoredTab.terminals
          .map((terminal) => terminal.providerSessionId)
          .filter((id): id is string => Boolean(id)),
      );
      const restoredCwd = restoredTab.initialCwd?.trim();
      const remainingClosedRestoreTargets = restoredCwd
        ? state.closedRestoreTargets.filter((target) => target.cwd !== restoredCwd)
        : state.closedRestoreTargets;

      restored = true;
      return {
        recentlyClosed: remainingClosed,
        closedSessionIds: remainingClosedSessionIds,
        closedProviderSessionIds: state.closedProviderSessionIds.filter(
          (sessionId) => !restoredProviderSessionIds.has(sessionId),
        ),
        closedRestoreTargets: remainingClosedRestoreTargets,
        tabs,
        activeTabId: restoredTab.id,
        activeTerminalId: null,
        canvasState: normalizeCanvasState(
          {
            ...state.canvasState,
            nodes: [
              ...state.canvasState.nodes.filter((node) =>
                node.terminalTabId !== restoredTab.id &&
                !restoredNodeIds.has(node.id)
              ),
              ...restoredNodes,
            ],
            selectedNodeId,
            selectedNodeIds: selectedNodeIds.length > 0 ? selectedNodeIds : selectedNodeId ? [selectedNodeId] : [],
          },
          tabs,
        ),
      };
    });
    return restored;
  },

  setActiveTab: (id: string) => {
    cancelPendingProjectSwitchActivation();
    set((state) => {
      const activeTab = state.tabs.find((tab) => tab.id === id);
      const linkedNode = state.canvasState.nodes.find((node) => node.terminalTabId === id);
      return {
        activeTabId: id,
        tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, lastUsedAt: Date.now() } : tab)),
        groups: activeTab?.groupId
          ? state.groups.map((group) =>
              group.id === activeTab.groupId ? { ...group, lastActiveTabId: id } : group
            )
          : state.groups,
        terminalGroups: activeTab?.groupId
          ? state.terminalGroups.map((group) =>
              group.id === activeTab.groupId ? { ...group, lastActiveTabId: id } : group
            )
          : state.terminalGroups,
        canvasState: {
          ...state.canvasState,
          selectedNodeId: linkedNode?.id ?? state.canvasState.selectedNodeId,
        },
      };
    });
  },

  updateTab: (id: string, updates: Partial<Tab>) => {
    set((state) => {
      const tabs = state.tabs.map((t) =>
        t.id === id
          ? (() => {
              const updated = { ...t, ...updates };
              if (updates.terminals) updated.terminals=updates.terminals.map(pane => ({...pane,
                sessionStateV2:projectSessionState(t.terminals.find(previous=>previous.paneId===pane.paneId),pane),
              }));
              if (updates.workstream) {
                const completesRun = updates.workstream.status === "done" || updates.workstream.phase === "complete";
                updated.workstream = {
                  ...updates.workstream,
                  completedAt: completesRun
                    ? updates.workstream.completedAt ?? t.workstream?.completedAt ?? Date.now()
                    : updates.workstream.completedAt,
                };
              }
              return updated;
            })()
          : t
      );
      // The map nodes only mirror `title` / `terminalCwd`. Rebuilding
      // canvasState on unrelated (high-frequency, runtime-only) tab updates
      // churns its identity and re-renders the whole map on every output chunk.
      // Only touch canvasState when one of those two fields actually changed.
      const affectsCanvas = updates.title !== undefined || updates.initialCwd !== undefined;
      if (!affectsCanvas) {
        return { tabs };
      }
      const canvasState = {
        ...state.canvasState,
        nodes: state.canvasState.nodes.map((node) =>
          node.terminalTabId === id
            ? {
                ...node,
                title: updates.title ?? node.title,
                terminalCwd: updates.initialCwd ?? node.terminalCwd,
              }
            : node
        ),
      };
      // When a terminal's cwd resolves or changes, re-home it to the single
      // project for that path (collapsing same-path terminals). Only on cwd
      // updates to avoid regrouping work on unrelated updates. (TC-034)
      if (updates.initialCwd !== undefined) {
        const projects = reconcileProjectGroups(tabs, state.groups, canvasState, state.liveCwds, state.liveGitRoots);
        return {
          tabs: projects.tabs,
          groups: projects.groups,
          terminalGroups: projects.groups,
          canvasState,
          ...activeProjectContextAfterReconcile(state, projects.tabs, projects.groups),
        };
      }
      return { tabs, canvasState };
    });
  },

  recordWorkstreamEvent: (tabId: string, event: WorkstreamEventInput) => {
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === tabId && tab.workstream
          ? (() => {
              const eventText = `${event.label} ${event.detail ?? ""}`.toLowerCase();
              const completesRun =
                event.status === "done" ||
                tab.workstream.phase === "complete" ||
                (event.kind === "signal" && (eventText.includes("complete") || eventText.includes("done")));
              return {
              ...tab,
              workstream: {
                ...tab.workstream,
                events: appendWorkstreamEvent(tab.workstream.events, event),
                ...(event.kind === "signal" ? { signalCount: (tab.workstream.signalCount ?? 0) + 1 } : {}),
                ...(event.kind === "control" ? { controlCount: (tab.workstream.controlCount ?? 0) + 1 } : {}),
                ...(event.kind === "prompt" ? { promptCount: (tab.workstream.promptCount ?? 0) + 1 } : {}),
                ...(event.kind === "sent" ? { sentCount: (tab.workstream.sentCount ?? 0) + 1 } : {}),
                ...(event.kind === "provider" || event.kind === "signal" || event.kind === "control"
                  ? { outcome: event.label }
                  : {}),
                ...(completesRun
                  ? { completedAt: tab.workstream.completedAt ?? Date.now() }
                  : {}),
                lastActivityAt: Date.now(),
              },
            };
            })()
          : tab
      ),
    }));
  },

  recordWorkstreamMemory: (tabId: string, memory: string) => {
    const trimmed = memory.trim();
    if (!trimmed) return;
    const updatedAt = Date.now();
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === tabId && tab.workstream
          ? {
              ...tab,
              workstream: {
                ...tab.workstream,
                memory: trimmed,
                currentActivity: "Operator memory updated",
                activityKind: "complete",
                activitySource: "operator",
                activityUpdatedAt: updatedAt,
                controlCount: (tab.workstream.controlCount ?? 0) + 1,
                outcome: "Operator memory updated",
                events: appendWorkstreamEvent(tab.workstream.events, {
                  kind: "control",
                  label: "Operator memory updated",
                  detail: trimmed,
                  status: tab.workstream.status,
                }),
                lastActivityAt: updatedAt,
              },
            }
          : tab
      ),
    }));
  },

  reviewCockpitObject: (tabId: string, objectId: string, reviewState: WorkstreamCockpitObjectReviewState) => {
    const reviewedAt = Date.now();
    set((state) => ({
      tabs: state.tabs.map((tab) => {
        if (tab.id !== tabId || !tab.workstream) return tab;
        const cockpitObjects = cockpitObjectsForReview(tab, reviewedAt);
        const object = cockpitObjects.find((candidate) => candidate.id === objectId);
        if (!object) return tab;
        const updatedObject = cockpitObjectReviewPatch(object, reviewState, reviewedAt);
        const label =
          reviewState === "accepted" ? "Cockpit object accepted" :
          reviewState === "dismissed" ? "Cockpit object dismissed" :
          reviewState === "proof-requested" ? "Cockpit object proof requested" :
          "Cockpit object reviewed";
        return {
          ...tab,
          workstream: {
            ...tab.workstream,
            cockpitObjects: cockpitObjects.map((candidate) =>
              candidate.id === objectId ? updatedObject : candidate
            ),
            currentActivity: label,
            activityKind: reviewState === "dismissed" || reviewState === "accepted" ? "complete" : "waiting",
            activitySource: "operator",
            activityUpdatedAt: reviewedAt,
            controlCount: (tab.workstream.controlCount ?? 0) + 1,
            outcome: `${label}: ${object.text}`,
            events: appendWorkstreamEvent(tab.workstream.events, {
              kind: "control",
              label,
              detail: object.text,
              status: tab.workstream.status,
            }),
            lastActivityAt: reviewedAt,
          },
        };
      }),
    }));
  },

  queueWorkstreamInput: (tabId: string, text: string, options = {}) => {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const source = options.source ?? "operator";
    const label = options.label?.trim();
    const sourcePrefix = source === "mission-control"
      ? `Mission control${label ? `: ${label}` : ""}`
      : "Operator";
    const input = {
      id: crypto.randomUUID(),
      text: trimmed,
      createdAt: Date.now(),
      source,
      ...(label ? { label } : {}),
    };
    set((state) => ({
      tabs: state.tabs.map((tab) => {
        if (tab.id !== tabId) return tab;
        const terminal = tab.terminals.find((candidate) => candidate.agentProvider || candidate.statusSummary?.provider);
        const restoredWorkstream = tab.workstream ?? (terminal ? {
          kind: "agent" as const,
          provider: terminal.agentProvider ?? terminal.statusSummary?.provider,
          mission: terminal.statusSummary?.mainTask || terminal.purpose?.title || `${terminal.agentProvider ?? "Agent"} work in ${tab.initialCwd ?? "the project"}`,
          cwd: tab.initialCwd,
          worktreePath: tab.initialCwd,
          currentActivity: terminal.currentActivity || terminal.statusSummary?.now,
          statusSummary: terminal.statusSummary,
          status: terminal.status === "failed" ? "failed" as const : terminal.status === "running" || terminal.status === "reconnected" ? "running" as const : "ready" as const,
          createdAt: Date.now(),
        } : undefined);
        if (!restoredWorkstream) return tab;
        return {
          ...tab,
          workstream: {
            ...restoredWorkstream,
            prompt: trimmed,
            phase: "queued",
            lastSummary: `${sourcePrefix} queued a follow-up prompt`,
            nextAction: "Wait for prompt dispatch",
            currentActivity: `${sourcePrefix} queued follow-up`,
            activityKind: "thinking",
            activitySource: "operator",
            activityUpdatedAt: Date.now(),
            promptCount: (restoredWorkstream.promptCount ?? 0) + 1,
            outcome: source === "mission-control" ? "Mission-control prompt queued" : "Follow-up queued",
            inputQueue: [...(restoredWorkstream.inputQueue ?? []), input],
            events: appendWorkstreamEvent(restoredWorkstream.events, {
              kind: "prompt",
              label: source === "mission-control" ? `Mission control queued${label ? ` ${label}` : ""}` : "Follow-up queued",
              detail: trimmed,
              status: restoredWorkstream.status,
            }),
            lastActivityAt: Date.now(),
          },
        };
      }),
    }));
    return input.id;
  },

  markWorkstreamInputSent: (tabId: string, inputId: string) => {
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === tabId && tab.workstream
          ? (() => {
              const sentInput = (tab.workstream.inputQueue ?? []).find((input) => input.id === inputId);
              const missionControlLabel = sentInput?.source === "mission-control"
                ? `Mission control${sentInput.label ? `: ${sentInput.label}` : ""}`
                : null;
              return {
              ...tab,
              workstream: {
                ...tab.workstream,
                phase: tab.workstream.phase === "queued" ? "launching" : tab.workstream.phase,
                lastSummary: tab.workstream.status === "ready" || tab.workstream.status === "running"
                  ? `${missionControlLabel ?? "Prompt"} sent to provider`
                  : tab.workstream.lastSummary,
                nextAction: tab.workstream.status === "ready" || tab.workstream.status === "running"
                  ? "Watch provider response"
                  : tab.workstream.nextAction,
                currentActivity: tab.workstream.status === "ready" || tab.workstream.status === "running"
                  ? `${missionControlLabel ?? "Prompt"} sent to provider`
                  : tab.workstream.currentActivity,
                activityKind: tab.workstream.status === "ready" || tab.workstream.status === "running"
                  ? "thinking"
                  : tab.workstream.activityKind,
                activitySource: tab.workstream.status === "ready" || tab.workstream.status === "running"
                  ? "operator"
                  : tab.workstream.activitySource,
                activityUpdatedAt: tab.workstream.status === "ready" || tab.workstream.status === "running"
                  ? Date.now()
                  : tab.workstream.activityUpdatedAt,
                sentCount: (tab.workstream.sentCount ?? 0) + 1,
                outcome: "Prompt sent",
                lastActivityAt: Date.now(),
                inputQueue: (tab.workstream.inputQueue ?? []).map((input) =>
                  input.id === inputId && !input.sentAt
                    ? { ...input, sentAt: Date.now() }
                    : input
                ),
                events: appendWorkstreamEvent(tab.workstream.events, {
                  kind: "sent",
                  label: missionControlLabel ? `${missionControlLabel} sent` : "Prompt sent",
                  detail: sentInput?.text,
                  status: tab.workstream.status,
                }),
              },
            };
            })()
          : tab
      ),
    }));
  },

  interruptWorkstream: async (tabId: string) => {
    const tab = get().tabs.find((candidate) => candidate.id === tabId);
    if (!tab?.workstream) return;
    await writePtys(tab.terminals.map((terminal) => terminal.id), "\x03");
    set((state) => ({
      tabs: state.tabs.map((candidate) =>
        candidate.id === tabId && candidate.workstream
          ? {
              ...candidate,
              workstream: {
                ...candidate.workstream,
                phase: "cancelling",
                lastSummary: "Cancellation requested",
                nextAction: "Wait for provider acknowledgement or hard-stop",
                currentActivity: "Cancellation requested",
                activityKind: "waiting",
                activitySource: "operator",
                activityUpdatedAt: Date.now(),
                controlCount: (candidate.workstream.controlCount ?? 0) + 1,
                outcome: "Cancellation requested",
                events: appendWorkstreamEvent(candidate.workstream.events, {
                  kind: "control",
                  label: "Cancellation requested",
                  detail: candidate.workstream.controlProtocol ?? candidate.workstream.stopBehavior,
                  status: candidate.workstream.status,
                }),
                lastActivityAt: Date.now(),
              },
            }
          : candidate
      ),
    }));
  },

  stopWorkstream: async (tabId: string) => {
    const tab = get().tabs.find((candidate) => candidate.id === tabId);
    if (!tab?.workstream) return;
    set((state) => ({
      tabs: state.tabs.map((candidate) =>
        candidate.id === tabId && candidate.workstream
          ? {
              ...candidate,
              terminals: candidate.terminals.map((terminal) => ({
                ...terminal,
                manualStopRequested: true,
              })),
              workstream: {
                ...candidate.workstream,
                status: "stopped",
                phase: "interrupted",
                lastSummary: "Workstream stopped",
                nextAction: "Restart or close the workstream",
                currentActivity: "Workstream stopped",
                activityKind: "idle",
                activitySource: "operator",
                activityUpdatedAt: Date.now(),
                outcome: "Stopped by operator",
              },
            }
          : candidate,
      ),
    }));
    await killPtys(tab.terminals.map((terminal) => terminal.id));
    set((state) => ({
      activeTerminalId: tab.terminals.some((terminal) => terminal.id === state.activeTerminalId)
        ? null
        : state.activeTerminalId,
      tabs: state.tabs.map((candidate) =>
        candidate.id === tabId && candidate.workstream
          ? {
              ...candidate,
              terminals: [],
              workstream: {
                ...candidate.workstream,
                status: "stopped",
                phase: "interrupted",
                lastSummary: "Workstream stopped",
                nextAction: "Restart or close the workstream",
                currentActivity: "Workstream stopped",
                activityKind: "idle",
                activitySource: "operator",
                activityUpdatedAt: Date.now(),
                controlCount: (candidate.workstream.controlCount ?? 0) + 1,
                outcome: "Stopped by operator",
                events: appendWorkstreamEvent(candidate.workstream.events, {
                  kind: "control",
                  label: "Stopped by operator",
                  detail: candidate.workstream.stopBehavior,
                  status: "stopped",
                }),
                lastActivityAt: Date.now(),
              },
            }
          : candidate
      ),
    }));
  },

  restartWorkstream: async (tabId: string, options = {}) => {
    const tab = get().tabs.find((candidate) => candidate.id === tabId);
    if (!tab?.workstream) return;
    const requestedAt = Date.now();
    const source = options.source === "mission-control" ? "Mission control" : "Operator";
    const label = options.label?.trim();
    await killPtys(tab.terminals.map((terminal) => terminal.id));
    set((state) => ({
      activeTerminalId: tab.terminals.some((terminal) => terminal.id === state.activeTerminalId)
        ? null
        : state.activeTerminalId,
      activeTabId: tabId,
      tabs: state.tabs.map((candidate) =>
        candidate.id === tabId && candidate.workstream
          ? {
              ...candidate,
              // Keep the pane descriptors mounted while the old PTYs are killed.
              // The generation below forces each Terminal component to remount and
              // reattach the same durable pane identity to the surviving daemon.
              terminals: withRestartableTerminals(candidate).terminals,
              workstream: {
                ...candidate.workstream,
                status: "ready",
                phase: "queued",
                providerAvailable: undefined,
                providerAvailabilityMessage: undefined,
                readiness: "unknown",
                readinessCheck: "Restart requested; waiting for provider startup output",
                authCheck: undefined,
                lastSummary: "Restart requested",
                nextAction: "Watch provider startup",
                currentActivity: "Restart requested",
                activityKind: "starting",
                activitySource: "operator",
                activityUpdatedAt: requestedAt,
                controlCount: (candidate.workstream.controlCount ?? 0) + 1,
                outcome: source === "Mission control" ? "Mission-control restart requested" : "Restart requested",
                generation: (candidate.workstream.generation ?? 0) + 1,
                events: appendWorkstreamEvent(candidate.workstream.events, {
                  kind: "control",
                  label: source === "Mission control" ? "Mission control requested restart" : "Restart requested",
                  detail: label
                    ? `${label}: terminal remounting through provider startup command`
                    : "Terminal remounting through provider startup command",
                  status: "ready",
                }),
                lastActivityAt: requestedAt,
              },
            }
          : candidate
      ),
    }));
  },

  reviewWorkstream: (tabId: string, options = {}) => {
    const reviewedAt = Date.now();
    const source = options.source === "mission-control" ? "Mission control" : "Operator";
    const label = options.label?.trim();
    set((state) => ({
      tabs: state.tabs.map((candidate) =>
        candidate.id === tabId && candidate.workstream
          ? {
              ...candidate,
              workstream: {
                ...candidate.workstream,
                status: candidate.workstream.status === "done" ? "done" : candidate.workstream.status,
                phase: "reviewed",
                lastSummary: "Workstream reviewed",
                nextAction: "Close or restart the workstream",
                currentActivity: "Workstream reviewed",
                activityKind: "complete",
                activitySource: "operator",
                activityUpdatedAt: reviewedAt,
                controlCount: (candidate.workstream.controlCount ?? 0) + 1,
                outcome: `${source} reviewed run`,
                completedAt: candidate.workstream.completedAt ?? reviewedAt,
                reviewedAt,
                events: appendWorkstreamEvent(candidate.workstream.events, {
                  kind: "control",
                  label: source === "Mission control" ? "Mission control reviewed run" : "Reviewed by operator",
                  detail: label ? `${label}: acknowledged the completed run record` : "Operator acknowledged the completed run record",
                  status: candidate.workstream.status,
                }),
                lastActivityAt: Date.now(),
              },
            }
          : candidate
      ),
    }));
  },

  requestWorktreeCleanup: (tabId: string, options = {}) => {
    const requestedAt = Date.now();
    const source = options.source === "mission-control" ? "Mission control" : "Operator";
    const label = options.label?.trim();
    set((state) => ({
      tabs: state.tabs.map((candidate) =>
        candidate.id === tabId && candidate.workstream
          ? {
              ...candidate,
              workstream: {
                ...candidate.workstream,
                worktreeCleanupStatus: "requested",
                worktreeCleanupNote: candidate.workstream.worktreePath
                  ? `Cleanup requested for ${candidate.workstream.worktreePath}`
                  : "Cleanup requested; no worktree path is recorded.",
                currentActivity: "Worktree cleanup requested",
                activityKind: "waiting",
                activitySource: "operator",
                activityUpdatedAt: requestedAt,
                controlCount: (candidate.workstream.controlCount ?? 0) + 1,
                outcome: source === "Mission control" ? "Mission-control cleanup requested" : "Worktree cleanup requested",
                events: appendWorkstreamEvent(candidate.workstream.events, {
                  kind: "control",
                  label: source === "Mission control" ? "Mission control requested worktree cleanup" : "Worktree cleanup requested",
                  detail: label
                    ? `${label}: ${candidate.workstream.worktreePath ?? candidate.workstream.worktreeCleanupNote ?? "no cleanup target recorded"}`
                    : candidate.workstream.worktreePath ?? candidate.workstream.worktreeCleanupNote,
                  status: candidate.workstream.status,
                }),
                lastActivityAt: requestedAt,
              },
            }
          : candidate
      ),
    }));
  },

  executeWorktreeCleanup: async (tabId: string) => {
    const tab = get().tabs.find((candidate) => candidate.id === tabId);
    if (!tab?.workstream) return;
    const requestedAt = Date.now();
    let status: "removed" | "blocked" | "manual" = "manual";
    let note = "Cleanup execution requires the Tauri desktop runtime.";
    if (tab.workstream.worktreePath) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const result = await invoke<{ status: string; note: string }>("workstream_remove_dedicated_worktree", {
          path: tab.workstream.worktreePath,
        });
        status = result.status === "removed" ? "removed" : result.status === "blocked" ? "blocked" : "manual";
        note = result.note;
      } catch (error) {
        status = "manual";
        note = `Cleanup execution requires desktop support: ${String(error)}`;
      }
    } else {
      status = "manual";
      note = "Cleanup cannot run because no worktree path is recorded.";
    }

    set((state) => ({
      tabs: state.tabs.map((candidate) =>
        candidate.id === tabId && candidate.workstream
          ? {
              ...candidate,
              workstream: {
                ...candidate.workstream,
                worktreeCleanupStatus: status,
                worktreeCleanupNote: note,
                currentActivity: status === "removed" ? "Worktree removed" : "Worktree cleanup needs attention",
                activityKind: status === "removed" ? "complete" : "blocked",
                activitySource: "operator",
                activityUpdatedAt: requestedAt,
                controlCount: (candidate.workstream.controlCount ?? 0) + 1,
                outcome: status === "removed" ? "Worktree removed" : "Worktree cleanup blocked",
                events: appendWorkstreamEvent(candidate.workstream.events, {
                  kind: "control",
                  label: status === "removed" ? "Worktree removed" : "Worktree cleanup blocked",
                  detail: note,
                  status: candidate.workstream.status,
                }),
                lastActivityAt: requestedAt,
              },
            }
          : candidate
      ),
    }));
  },

  reorderTabs: (fromIndex: number, toIndex: number) => {
    set((state) => {
      const tabs = [...state.tabs];
      const [moved] = tabs.splice(fromIndex, 1);
      tabs.splice(toIndex, 0, moved);
      return { tabs };
    });
  },

  // --- Group actions ---

  addGroup: (name: string, color?: string, projectRoot?: string) => {
    const { groups } = get();
    // One project per path: re-opening a folder reuses its existing group instead
    // of minting a duplicate (which previously split same-path terminals). (TC-034)
    const normalizedRoot = normalizeProjectPath(projectRoot);
    if (normalizedRoot) {
      const existing = groups.find(
        (group) => normalizeProjectPath(group.projectRoot) === normalizedRoot
      );
      if (existing) return existing.id;
    }
    const resolvedColor =
      color ?? GROUP_COLORS[groups.length % GROUP_COLORS.length];
    const newGroup: Group = {
      id: crypto.randomUUID(),
      name,
      color: resolvedColor,
      emoji: projectEmojiFor(normalizedRoot ?? name),
      emojiSource: "generated",
      projectRoot: normalizedRoot ?? projectRoot,
    };
    set((state) => ({
      groups: [...state.groups, newGroup],
      terminalGroups: [...state.groups, newGroup],
    }));
    return newGroup.id;
  },

  removeGroup: (id: string) => {
    set((state) => ({
      groups: state.groups.filter((g) => g.id !== id),
      terminalGroups: state.groups.filter((g) => g.id !== id),
      tabs: state.tabs.map((t) =>
        t.groupId === id ? { ...t, groupId: null } : t
      ),
      activeGroupFilter:
        state.activeGroupFilter === id ? null : state.activeGroupFilter,
      activeGroupId: state.activeGroupId === id ? null : state.activeGroupId,
    }));
  },

  updateGroup: (id: string, updates: Partial<Group>) => {
    set((state) => ({
      groups: state.groups.map((g) =>
        g.id === id ? { ...g, ...updates } : g
      ),
      terminalGroups: state.groups.map((g) =>
        g.id === id ? { ...g, ...updates } : g
      ),
    }));
  },

  setGroupFilter: (groupId: string | null) => {
    set({ activeGroupFilter: groupId, activeGroupId: groupId });
  },

  switchProject: (groupId: string | null) => {
    let nextTabId: string | null = null;
    set((state) => {
      const project = groupId ? state.groups.find((group) => group.id === groupId) : null;
      const projectTabs = groupId === null
        ? state.tabs
        : state.tabs.filter((tab) => tab.groupId === groupId);
      const rememberedTab =
        project?.lastActiveTabId
          ? projectTabs.find((tab) => tab.id === project.lastActiveTabId)
          : undefined;
      const nextTab = rememberedTab ?? projectTabs[0] ?? null;
      const nextRoot =
        groupId === null
          ? nextTab?.initialCwd ?? null
          : project?.projectRoot ?? nextTab?.initialCwd ?? null;
      nextTabId = nextTab?.id ?? null;

      return {
        activeGroupFilter: groupId,
        activeGroupId: groupId,
        projectRoot: nextRoot,
      };
    });
    scheduleProjectSwitchActivation(groupId, nextTabId);
  },

  setProjectRoot: (path: string | null, syncTerminal = true) => {
    set((state) => ({
      projectRoot: path,
      tabs: path && state.activeTabId
        ? state.tabs.map((tab) =>
            tab.id === state.activeTabId
              ? {
                  ...tab,
                  initialCwd: path,
                  splitLayout: updatePaneCwdInTree(tab.splitLayout, tab.activePaneId, path),
                }
              : tab
          )
        : state.tabs,
      canvasState: path && state.activeTabId
        ? {
            ...state.canvasState,
            nodes: state.canvasState.nodes.map((node) =>
              node.terminalTabId === state.activeTabId
                ? { ...node, terminalCwd: path }
                : node
            ),
          }
        : state.canvasState,
      groups: state.activeGroupFilter
        ? state.groups.map((group) =>
            group.id === state.activeGroupFilter
              ? {
                  ...group,
                  name: projectNameAfterRootChange(group, path),
                  projectRoot: path ?? undefined,
                }
              : group
          )
        : state.groups,
      terminalGroups: state.activeGroupFilter
        ? state.terminalGroups.map((group) =>
            group.id === state.activeGroupFilter
              ? {
                  ...group,
                  name: projectNameAfterRootChange(group, path),
                  projectRoot: path ?? undefined,
                }
              : group
          )
        : state.terminalGroups,
    }));
    if (path && syncTerminal) void syncActiveTerminalCwd(path);
  },

  pinProject: (path: string) => {
    const trimmed = path.trim().replace(/\/+$/, "") || path.trim();
    if (!trimmed) return;
    set((state) =>
      state.pinnedProjects.includes(trimmed)
        ? state
        : { pinnedProjects: [...state.pinnedProjects, trimmed] }
    );
  },

  unpinProject: (path: string) => {
    set((state) => ({
      pinnedProjects: state.pinnedProjects.filter((pinned) => pinned !== path),
    }));
  },

  setActiveTerminal: (id: string | null) => {
    set({ activeTerminalId: id });
  },

  setLiveCwd: (id: string, cwd: string) => {
    set((state) => {
      if (!id || !cwd || state.liveCwds[id] === cwd) return {};
      const liveCwds = { ...state.liveCwds, [id]: cwd };
      const projects = reconcileProjectGroups(state.tabs, state.groups, state.canvasState, liveCwds, state.liveGitRoots);
      return {
        liveCwds,
        tabs: projects.tabs,
        groups: projects.groups,
        terminalGroups: projects.groups,
        ...activeProjectContextAfterReconcile(state, projects.tabs, projects.groups),
      };
    });
  },

  setLiveGitRoot: (id: string, gitRoot: string) => {
    set((state) => {
      if (!id || state.liveGitRoots[id] === gitRoot) return {};
      const liveGitRoots = { ...state.liveGitRoots, [id]: gitRoot };
      const projects = reconcileProjectGroups(state.tabs, state.groups, state.canvasState, state.liveCwds, liveGitRoots);
      return {
        liveGitRoots,
        tabs: projects.tabs,
        groups: projects.groups,
        terminalGroups: projects.groups,
        ...activeProjectContextAfterReconcile(state, projects.tabs, projects.groups),
      };
    });
  },

  refreshLiveCwd: async (id: string) => {
    if (!id) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const cwd = await getPtyCwd(id, invoke);
      if (!cwd) return;
      const previousCwd = useWorkspaceStore.getState().liveCwds[id];
      useWorkspaceStore.getState().setLiveCwd(id, cwd);
      // Resolve the git toplevel only when the cwd actually changed — it's the
      // authoritative project boundary the header pill names. Failures (not a
      // repo / no git) clear to "" so the label falls back to the project name.
      if (cwd !== previousCwd) {
        try {
          const ctx = await invoke<{ gitRoot?: string | null }>("workstream_git_context", { cwd });
          useWorkspaceStore.getState().setLiveGitRoot(id, ctx?.gitRoot?.trim() || "");
        } catch {
          // git unavailable; keep the last known git root.
        }
      }
    } catch {
      // PTY may be gone or pre-attach; keep the last known cwd.
    }
  },

  replaceTerminalTaskLineup: (tabId: string, paneId: string, taskLineup: TaskLineupItem[]) => {
    set((state) => ({
      tabs: state.tabs.map((tab) => {
        if (tab.id !== tabId) return tab;
        const previous = tab.terminals.find((terminal) => terminal.paneId === paneId);
        if (!previous) return tab;
        return {
          ...tab,
          terminals: tab.terminals.map((terminal) =>
            terminal.paneId === paneId ? { ...terminal, taskLineup } : terminal
          ),
          workstream: tab.workstream ? { ...tab.workstream, taskLineup } : tab.workstream,
        };
      }),
    }));
  },

  setTerminalTaskSidebarCollapsed: (tabId: string, paneId: string, collapsed: boolean, nodeId?: string) => {
    set((state) => ({
      tabs: state.tabs.map((tab) => {
        if (tab.id !== tabId) return tab;
        return {
          ...tab,
          terminals: tab.terminals.map((terminal) =>
            terminal.paneId === paneId ? { ...terminal, taskSidebarCollapsed: collapsed } : terminal
          ),
        };
      }),
      canvasState: {
        ...state.canvasState,
        nodes: state.canvasState.nodes.map((node) =>
          node.id === nodeId || (node.type === "terminal" && node.terminalTabId === tabId)
            ? { ...node, taskSidebarCollapsed: collapsed }
            : node
        ),
      },
    }));
  },

  addOpenFile: (file: OpenFile) => {
    set((state) => ({
      openFiles: [
        file,
        ...state.openFiles.filter((openFile) => openFile.path !== file.path),
      ],
    }));
  },

  removeOpenFile: (path: string) => {
    set((state) => ({
      openFiles: state.openFiles.filter((file) => file.path !== path),
    }));
  },

  setWorkspaceMode: (mode: WorkspaceMode) => {
    set((state) => {
      const canvasState = normalizeCanvasState(state.canvasState, state.tabs);
      const projects = reconcileProjectGroups(state.tabs, state.groups, canvasState, state.liveCwds, state.liveGitRoots);
      // Map is home: "show the terminal" opens the active one full-window instead of the old split view.
      const focusTab = MAP_IS_HOME && mode === "split" ? state.tabs.find((tab) => tab.id === state.activeTabId) : undefined;
      const focus = focusTab?.activePaneId ? { enabled: true, tabId: focusTab.id, paneId: focusTab.activePaneId } : null;
      return {
        workspaceUiState: {
          ...state.workspaceUiState,
          workspaceMode: MAP_IS_HOME && mode === "split" && !focus ? "canvas" : mode,
          ...(focus ? { immersiveTerminal: focus } : {}),
        },
        tabs: projects.tabs,
        groups: projects.groups,
        terminalGroups: projects.groups,
        canvasState: normalizeCanvasState(state.canvasState, state.tabs),
      };
    });
  },

  reconcileCanvasState: () => {
    set((state) => {
      const canvasState = normalizeCanvasState(state.canvasState, state.tabs);
      const projects = reconcileProjectGroups(state.tabs, state.groups, canvasState, state.liveCwds, state.liveGitRoots);
      return {
        tabs: projects.tabs,
        groups: projects.groups,
        terminalGroups: projects.groups,
        canvasState,
      };
    });
  },

  reconcileProjectGroups: () => {
    set((state) => {
      const projects = reconcileProjectGroups(state.tabs, state.groups, state.canvasState, state.liveCwds, state.liveGitRoots);
      return {
        tabs: projects.tabs,
        groups: projects.groups,
        terminalGroups: projects.groups,
        ...activeProjectContextAfterReconcile(state, projects.tabs, projects.groups),
      };
    });
  },

  updateWorkspaceUiState: (updates: Partial<WorkspaceUiState>) => {
    if (typeof updates.workstreamQuestEnabled === "boolean") {
      saveWorkstreamQuestEnabled(updates.workstreamQuestEnabled);
    }
    set((state) => ({
      workspaceUiState: {
        ...state.workspaceUiState,
        ...updates,
      },
    }));
  },

  enterImmersiveTerminal: (tabId: string, paneId: string) => {
    set((state) => ({
      workspaceUiState: {
        ...state.workspaceUiState,
        workspaceMode: "split",
        immersiveTerminal: {
          enabled: true,
          tabId,
          paneId,
        },
      },
      activeTabId: tabId,
      tabs: state.tabs.map((tab) =>
        tab.id === tabId ? { ...tab, activePaneId: paneId } : tab
      ),
    }));
  },

  exitImmersiveTerminal: () => {
    set((state) => ({
      workspaceUiState: {
        ...state.workspaceUiState,
        ...(MAP_IS_HOME ? { workspaceMode: "canvas" as WorkspaceMode } : {}),
        immersiveTerminal: DEFAULT_UI_STATE.immersiveTerminal,
      },
    }));
  },

  toggleImmersiveTerminal: (tabId: string, paneId: string) => {
    set((state) => {
      const current = state.workspaceUiState.immersiveTerminal;
      const isTarget =
        current.enabled &&
        current.tabId === tabId &&
        current.paneId === paneId;
      return {
        workspaceUiState: {
          ...state.workspaceUiState,
          workspaceMode: isTarget ? (MAP_IS_HOME ? "canvas" : state.workspaceUiState.workspaceMode) : "split",
          immersiveTerminal: isTarget
            ? DEFAULT_UI_STATE.immersiveTerminal
            : { enabled: true, tabId, paneId },
        },
        activeTabId: isTarget ? state.activeTabId : tabId,
        tabs: isTarget
          ? state.tabs
          : state.tabs.map((tab) =>
              tab.id === tabId ? { ...tab, activePaneId: paneId } : tab
            ),
      };
    });
  },

  addCanvasNode: (node) => {
    const id = node.id ?? crypto.randomUUID();
    set((state) => ({
      canvasState: {
        ...state.canvasState,
        nodes: [
          ...state.canvasState.nodes.filter((candidate) =>
            candidate.id !== id &&
            (node.type !== "terminal" || !node.terminalTabId || candidate.terminalTabId !== node.terminalTabId)
          ),
          { ...node, id },
        ],
        selectedNodeId: id,
        selectedNodeIds: [id],
      },
    }));
  },

  updateCanvasNode: (id: string, updates: Partial<CanvasNode>, source?: "resize" | "workspace-update") => {
    const previous = get().canvasState.nodes.find((node) => node.id === id);
    if (previous) {
      const nextX = updates.x ?? previous.x;
      const nextY = updates.y ?? previous.y;
      const nextWidth = updates.width ?? previous.width;
      const nextHeight = updates.height ?? previous.height;
      const deltaX = nextX - previous.x;
      const deltaY = nextY - previous.y;
      const resized = nextWidth !== previous.width || nextHeight !== previous.height;
      if (deltaX !== 0 || deltaY !== 0 || resized) {
        recordCanvasNodeMovement(
          source ?? (resized ? "resize" : "workspace-update"),
          deltaX,
          deltaY,
          1,
          [id],
        );
      }
    }
    set((state) => ({
      canvasState: {
        ...state.canvasState,
        nodes: state.canvasState.nodes.map((node) =>
          node.id === id ? { ...node, ...updates } : node
        ),
      },
    }));
  },

  renameCanvasNode: (id: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;

    set((state) => {
      const renamedNode = state.canvasState.nodes.find((node) => node.id === id);
      const linkedTerminalTabId =
        renamedNode?.type === "terminal" ? renamedNode.terminalTabId : undefined;

      return {
        tabs: linkedTerminalTabId
          ? state.tabs.map((tab) =>
              tab.id === linkedTerminalTabId ? { ...tab, title: trimmed, topicLabel: trimmed } : tab
            )
          : state.tabs,
        canvasState: {
          ...state.canvasState,
          nodes: state.canvasState.nodes.map((node) =>
            node.id === id ? { ...node, title: trimmed, ...(node.type === 'terminal' ? {topicLabel:trimmed} : {}) } : node
          ),
        },
      };
    });
  },

  moveCanvasNodes: (ids: string[], delta: { x: number; y: number }) => {
    if (ids.length === 0 || (delta.x === 0 && delta.y === 0)) return;
    recordCanvasNodeMovement("drag", delta.x, delta.y, ids.length, ids);
    const idSet = new Set(ids);
    set((state) => ({
      canvasState: {
        ...state.canvasState,
        nodes: state.canvasState.nodes.map((node) =>
          idSet.has(node.id)
            ? {
                ...node,
                x: snapCanvasCoordinate(node.x + delta.x),
                y: snapCanvasCoordinate(node.y + delta.y),
              }
            : node
        ),
      },
    }));
  },

  alignCanvasNodes: (ids: string[], mode: CanvasAlignMode) => {
    if (ids.length < 2) return;
    const idSet = new Set(ids);
    const before = get().canvasState.nodes;
    set((state) => {
      const targets = state.canvasState.nodes.filter((node) => idSet.has(node.id));
      if (targets.length < 2) return {};
      const minX = Math.min(...targets.map((node) => node.x));
      const maxX = Math.max(...targets.map((node) => node.x + node.width));
      const minY = Math.min(...targets.map((node) => node.y));
      const maxY = Math.max(...targets.map((node) => node.y + node.height));
      const centerX = minX + (maxX - minX) / 2;
      const centerY = minY + (maxY - minY) / 2;
      return {
        canvasState: {
          ...state.canvasState,
          nodes: state.canvasState.nodes.map((node) => {
            if (!idSet.has(node.id)) return node;
            if (mode === "left") return { ...node, x: snapCanvasCoordinate(minX) };
            if (mode === "center-x") return { ...node, x: snapCanvasCoordinate(centerX - node.width / 2) };
            if (mode === "right") return { ...node, x: snapCanvasCoordinate(maxX - node.width) };
            if (mode === "top") return { ...node, y: snapCanvasCoordinate(minY) };
            if (mode === "center-y") return { ...node, y: snapCanvasCoordinate(centerY - node.height / 2) };
            return { ...node, y: snapCanvasCoordinate(maxY - node.height) };
          }),
        },
      };
    });
    recordCanvasLayoutMovement(before, get().canvasState.nodes);
  },

  distributeCanvasNodes: (ids: string[], mode: CanvasDistributeMode) => {
    if (ids.length < 3) return;
    const idSet = new Set(ids);
    const before = get().canvasState.nodes;
    set((state) => {
      const targets = state.canvasState.nodes.filter((node) => idSet.has(node.id));
      if (targets.length < 3) return {};
      const sorted = [...targets].sort((left, right) =>
        mode === "horizontal" ? left.x - right.x : left.y - right.y
      );
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const start = mode === "horizontal" ? first.x : first.y;
      const end = mode === "horizontal" ? last.x + last.width : last.y + last.height;
      const occupied = sorted.reduce(
        (sum, node) => sum + (mode === "horizontal" ? node.width : node.height),
        0
      );
      const gap = (end - start - occupied) / (sorted.length - 1);
      let cursor = start;
      const nextPositions = new Map<string, number>();
      for (const node of sorted) {
        nextPositions.set(node.id, cursor);
        cursor += (mode === "horizontal" ? node.width : node.height) + gap;
      }
      return {
        canvasState: {
          ...state.canvasState,
          nodes: state.canvasState.nodes.map((node) => {
            const next = nextPositions.get(node.id);
            if (next === undefined) return node;
            return mode === "horizontal"
              ? { ...node, x: snapCanvasCoordinate(next) }
              : { ...node, y: snapCanvasCoordinate(next) };
          }),
        },
      };
    });
    recordCanvasLayoutMovement(before, get().canvasState.nodes);
  },

  arrangeProjectRow: (groupId: string) => {
    const before = get().canvasState.nodes;
    set((state) => {
      const projects = resolveCanvasNodeProjects(state.canvasState.nodes, state.tabs);
      const targets = state.canvasState.nodes.filter((node) => projects.get(node.id) === groupId);
      if (targets.length < 2) return {};
      const nextPositions = planCanvasRow(targets);
      if (nextPositions.size === 0) return {};
      return {
        canvasState: {
          ...state.canvasState,
          nodes: state.canvasState.nodes.map((node) => {
            const next = nextPositions.get(node.id);
            return next
              ? {
                  ...node,
                  x: snapCanvasCoordinate(next.x),
                  y: snapCanvasCoordinate(next.y),
                }
              : node;
          }),
        },
      };
    });
    recordCanvasLayoutMovement(before, get().canvasState.nodes);
  },

  arrangeCanvasProjectLanes: () => {
    const before = get().canvasState.nodes;
    set((state) => {
      const nodes = state.canvasState.nodes;
      if (nodes.length < 2) return {};
      const projects = resolveCanvasNodeProjects(nodes, state.tabs);
      const nextPositions = planCanvasLanes(nodes, projects, {
        laneGap: CANVAS_PROJECT_LANE_GAP,
        itemGap: CANVAS_PROJECT_TERMINAL_GAP,
      });
      if (nextPositions.size === 0) return {};
      return {
        canvasState: {
          ...state.canvasState,
          nodes: nodes.map((node) => {
            const next = nextPositions.get(node.id);
            return next
              ? {
                  ...node,
                  x: snapCanvasCoordinate(next.x),
                  y: snapCanvasCoordinate(next.y),
                }
              : node;
          }),
        },
      };
    });
    recordCanvasLayoutMovement(before, get().canvasState.nodes);
  },

  reorderCanvasSidebarNodes: (draggedId: string, targetId: string, place: "before" | "after") => {
    if (draggedId === targetId) return;
    set((state) => {
      const terminalNodes = state.canvasState.nodes.filter(
        (node) => node.type === "terminal" && node.terminalTabId,
      );
      const nodeIds = terminalNodes.map((node) => node.id);
      if (!nodeIds.includes(draggedId) || !nodeIds.includes(targetId)) return {};
      const tabsById = new Map(state.tabs.map((tab) => [tab.id, tab]));
      const projectKey = (node: CanvasNode) =>
        tabsById.get(node.terminalTabId ?? "")?.groupId ?? null;
      const draggedNode = terminalNodes.find((node) => node.id === draggedId);
      const targetNode = terminalNodes.find((node) => node.id === targetId);
      if (!draggedNode || !targetNode || projectKey(draggedNode) !== projectKey(targetNode)) {
        return {};
      }
      const savedOrder = state.workspaceUiState.canvasSidebarManualOrder;
      const order = [
        ...savedOrder.filter((id) => nodeIds.includes(id)),
        ...nodeIds.filter((id) => !savedOrder.includes(id)),
      ];
      const projectNodeIds = order.filter((id) => {
        const node = terminalNodes.find((candidate) => candidate.id === id);
        return node && projectKey(node) === projectKey(draggedNode);
      });
      const movedProjectOrder = [...projectNodeIds];
      const [moved] = movedProjectOrder.splice(movedProjectOrder.indexOf(draggedId), 1);
      let to = movedProjectOrder.indexOf(targetId);
      if (place === "after") to += 1;
      movedProjectOrder.splice(to, 0, moved);
      let projectIndex = 0;
      const nextOrder = order.map((id) =>
        projectNodeIds.includes(id) ? movedProjectOrder[projectIndex++] : id,
      );
      return {
        workspaceUiState: {
          ...state.workspaceUiState,
          canvasSidebarManualOrder: nextOrder,
        },
      };
    });
  },

  reorderSidebarGroups: (draggedId, targetId, place, currentOrder) => {
    if (draggedId === targetId) return;
    set((state) => {
      if (!currentOrder.includes(draggedId) || !currentOrder.includes(targetId)) return {};
      const next = currentOrder.filter((id) => id !== draggedId);
      let to = next.indexOf(targetId);
      if (place === "after") to += 1;
      next.splice(to, 0, draggedId);
      return { workspaceUiState: { ...state.workspaceUiState, canvasSidebarGroupOrder: next } };
    });
  },

  // Persist the order the list is showing so it can never reshuffle later: ids
  // already saved keep their slot, brand-new groups go to the end, and a group
  // that was closed (no longer exists) is forgotten.
  syncSidebarGroupOrder: (visibleOrder) => {
    set((state) => {
      const saved = state.workspaceUiState.canvasSidebarGroupOrder;
      const known = new Set(state.groups.map((group) => group.id));
      const kept = saved.filter((id) => known.has(id) || state.groups.length === 0);
      const additions = visibleOrder.filter((id) => known.has(id) && !kept.includes(id));
      if (additions.length === 0 && kept.length === saved.length) return {};
      return {
        workspaceUiState: { ...state.workspaceUiState, canvasSidebarGroupOrder: [...kept, ...additions] },
      };
    });
  },

  // Cards keep the slot they were first shown in: ids already saved stay put, new
  // cards go to the end, and a closed card's slot is simply forgotten.
  syncSidebarCardOrder: (visibleNodeIds) => {
    set((state) => {
      const saved = state.workspaceUiState.canvasSidebarManualOrder;
      const live = new Set(state.canvasState.nodes.map((node) => node.id));
      const kept = saved.filter((id) => live.has(id));
      const additions = visibleNodeIds.filter((id) => live.has(id) && !kept.includes(id));
      if (additions.length === 0 && kept.length === saved.length) return {};
      return {
        workspaceUiState: { ...state.workspaceUiState, canvasSidebarManualOrder: [...kept, ...additions] },
      };
    });
  },

  reorderCanvasNodes: (draggedId: string, targetId: string, place: "before" | "after") => {
    if (draggedId === targetId) return;
    set((state) => {
      const nodes = [...state.canvasState.nodes];
      const from = nodes.findIndex((node) => node.id === draggedId);
      if (from < 0) return {};
      const [moved] = nodes.splice(from, 1);
      let to = nodes.findIndex((node) => node.id === targetId);
      if (to < 0) return {};
      if (place === "after") to += 1;
      nodes.splice(to, 0, moved);
      return { canvasState: { ...state.canvasState, nodes } };
    });
  },

  removeCanvasNode: (id: string) => {
    set((state) => {
      const nodes = state.canvasState.nodes.filter((node) => node.id !== id);
      const selectedNodeIds = (state.canvasState.selectedNodeIds ?? []).filter((nodeId) =>
        nodeId !== id && nodes.some((node) => node.id === nodeId)
      );
      const selectedNodeId =
        state.canvasState.selectedNodeId === id
          ? selectedNodeIds[0] ?? null
          : state.canvasState.selectedNodeId;
      return {
        canvasState: {
          ...state.canvasState,
          nodes,
          selectedNodeId,
          selectedNodeIds,
        },
      };
    });
  },

  selectCard: (nodeId: string) => {
    cancelPendingProjectSwitchActivation();
    set((state) => {
      const node = state.canvasState.nodes.find((candidate) => candidate.id === nodeId);
      if (!node) return {};
      const tab = node.terminalTabId ? state.tabs.find((candidate) => candidate.id === node.terminalTabId) : undefined;
      const remember = (groups: Group[]) =>
        tab?.groupId ? groups.map((group) => (group.id === tab.groupId ? { ...group, lastActiveTabId: tab.id } : group)) : groups;
      return {
        activeTabId: tab?.id ?? state.activeTabId,
        tabs: tab ? state.tabs.map((candidate) => (candidate.id === tab.id ? { ...candidate, lastUsedAt: Date.now() } : candidate)) : state.tabs,
        groups: remember(state.groups),
        terminalGroups: remember(state.terminalGroups),
        canvasState: { ...state.canvasState, selectedNodeId: node.id, selectedNodeIds: [node.id] },
      };
    });
  },

  selectCanvasNode: (id: string | null) => {
    set((state) => {
      const node = id ? state.canvasState.nodes.find((candidate) => candidate.id === id) : undefined;
      return {
        activeTabId: node?.terminalTabId ?? state.activeTabId,
        canvasState: {
          ...state.canvasState,
          selectedNodeId: id,
          selectedNodeIds: id ? [id] : [],
        },
      };
    });
  },

  selectCanvasNodes: (ids: string[]) => {
    set((state) => {
      const validIds = ids.filter((id) => state.canvasState.nodes.some((node) => node.id === id));
      const firstNode = validIds[0]
        ? state.canvasState.nodes.find((node) => node.id === validIds[0])
        : undefined;
      return {
        activeTabId: firstNode?.terminalTabId ?? state.activeTabId,
        canvasState: {
          ...state.canvasState,
          selectedNodeId: validIds[0] ?? null,
          selectedNodeIds: validIds,
        },
      };
    });
  },

  updateCanvasViewport: (viewport: Partial<CanvasState["viewport"]>, trigger: MapViewportTrigger) => {
    const from = get().canvasState.viewport;
    const to = { ...from, ...viewport };
    recordMapViewportChange(trigger, from, to);
    set((state) => ({ canvasState: { ...state.canvasState, viewport: to } }));
  },

  // --- Split pane actions ---

  splitPane: (
    tabId: string,
    paneId: string,
    direction: "horizontal" | "vertical",
    cwd?: string,
    paneType: "terminal" | "preview" = "terminal",
    previewUrl?: string,
    linkedTerminalPaneId?: string,
  ) => {
    const newPaneId = crypto.randomUUID();
    workspaceMutationVersion += 1;
    set((state) => ({
      tabs: state.tabs.map((t) => {
        if (t.id !== tabId) return t;
        const newLayout = splitNodeInTree(t.splitLayout, paneId, direction, newPaneId, cwd, paneType, previewUrl, linkedTerminalPaneId);
        return {
          ...t,
          splitLayout: newLayout,
          activePaneId: newPaneId,
        };
      }),
    }));
    return newPaneId;
  },

  updatePreviewPaneUrl: (tabId: string, paneId: string, previewUrl: string) => {
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              splitLayout: updatePanePreviewUrlInTree(t.splitLayout, paneId, previewUrl),
              terminals: t.terminals.map((terminal) =>
                state.canvasState.nodes.some((node) =>
                  node.type === "preview" &&
                  node.terminalTabId === tabId &&
                  node.previewPaneId === paneId &&
                  node.linkedTerminalPaneId === terminal.paneId
                )
                  ? { ...terminal, previewUrl }
                  : terminal
              ),
            }
          : t
      ),
      canvasState: {
        ...state.canvasState,
        nodes: state.canvasState.nodes.map((node) =>
          node.type === "preview" && node.terminalTabId === tabId && node.previewPaneId === paneId
            ? { ...node, title: titleForPreviewUrl(previewUrl), previewUrl }
            : node
        ),
      },
      workspaceUiState: {
        ...state.workspaceUiState,
        previewUrl,
      },
    }));
  },

  closePane: (tabId: string, paneId: string) => {
    workspaceMutationVersion += 1;
    set((state) => {
      const closedSessionIds = state.tabs
        .find((tab) => tab.id === tabId)
        ?.terminals
        .filter((terminal) => terminal.paneId === paneId)
        .map((terminal) => terminal.id) ?? [];
      return {
      tabs: state.tabs.map((t) => {
        if (t.id !== tabId) return t;

        const newLayout = removeNodeFromTree(t.splitLayout, paneId);
        if (!newLayout) return t; // shouldn't happen if we guard in closeActivePane

        // Remove PTY entry for this pane
        const newTerminals = t.terminals.filter((term) => term.paneId !== paneId);

        // If the closed pane was active, pick another
        const leaves = getAllLeafIds(newLayout);
        const newActivePaneId =
          t.activePaneId === paneId
            ? leaves[0] ?? t.activePaneId
            : t.activePaneId;

        return {
          ...t,
          splitLayout: newLayout,
          terminals: newTerminals,
          activePaneId: newActivePaneId,
        };
      }),
      closedSessionIds: [
        ...new Set([...state.closedSessionIds, ...closedSessionIds]),
      ],
      closedProviderSessionIds: [
        ...new Set([
          ...state.closedProviderSessionIds,
          ...(
            state.tabs
              .find((tab) => tab.id === tabId)
              ?.terminals
              .filter((terminal) => terminal.paneId === paneId)
              .map((terminal) => terminal.providerSessionId)
              .filter((id): id is string => Boolean(id)) ?? []
          ),
        ]),
      ],
      canvasState: {
        ...state.canvasState,
        nodes: state.canvasState.nodes.filter((node) =>
          !(node.type === "preview" && node.terminalTabId === tabId && node.previewPaneId === paneId)
        ),
        selectedNodeId:
          state.canvasState.nodes.some((node) =>
            node.id === state.canvasState.selectedNodeId &&
            !(node.type === "preview" && node.terminalTabId === tabId && node.previewPaneId === paneId)
          )
            ? state.canvasState.selectedNodeId
            : null,
      },
      };
    });
  },

  setActivePane: (tabId: string, paneId: string) => {
    set((state) => {
      const linkedNode = state.canvasState.nodes.find((node) => node.terminalTabId === tabId);
      return {
        tabs: state.tabs.map((t) =>
          t.id === tabId ? { ...t, activePaneId: paneId } : t
        ),
        canvasState: {
          ...state.canvasState,
          selectedNodeId: linkedNode?.id ?? state.canvasState.selectedNodeId,
        },
      };
    });
  },

  updateSplitSizes: (tabId: string, splitNodeId: string, sizes: number[]) => {
    set((state) => ({
      tabs: state.tabs.map((t) => {
        if (t.id !== tabId) return t;
        return {
          ...t,
          splitLayout: updateSizesInTree(t.splitLayout, splitNodeId, sizes),
        };
      }),
    }));
  },

  // --- Computed ---

  getFilteredTabs: () => {
    const { tabs, activeGroupFilter } = get();
    if (activeGroupFilter === null) return tabs;
    return tabs.filter((t) => t.groupId === activeGroupFilter);
  },

  getActiveTab: () => {
    const { tabs, activeTabId } = get();
    return tabs.find((t) => t.id === activeTabId);
  },
}));

export function rebindSavedPaneToLiveOwner(options: {
  savedSessionId: string;
  ownerSessionId: string;
  provider: Exclude<AgentProvider, "shell">;
  providerSessionId: string;
}): boolean {
  let rebound = false;
  useWorkspaceStore.setState((state) => {
    const savedMatches = state.tabs.flatMap((tab, tabIndex) =>
      tab.terminals.flatMap((terminal, terminalIndex) =>
        terminal.id === options.savedSessionId
          ? [{ tabIndex, terminalIndex }]
          : [],
      ),
    );
    if (savedMatches.length !== 1) return state;
    const [{ tabIndex: savedTabIndex }] = savedMatches;
    const savedTabId = state.tabs[savedTabIndex].id;
    const ownerMatches = state.tabs.flatMap((tab, tabIndex) =>
      tab.terminals.flatMap((terminal) =>
        terminal.id === options.ownerSessionId
          ? [{ tabIndex, paneId: terminal.paneId }]
          : [],
      ),
    );
    if (ownerMatches.length > 1) return state;

    let tabs = state.tabs.slice();
    if (
      options.ownerSessionId !== options.savedSessionId &&
      ownerMatches.length === 1
    ) {
      const [{ tabIndex: ownerTabIndex, paneId: ownerPaneId }] = ownerMatches;
      const ownerTab = tabs[ownerTabIndex];
      const terminals = ownerTab.terminals.filter(
        (terminal) => terminal.id !== options.ownerSessionId,
      );
      const splitLayout = terminals.some(
        (terminal) => terminal.paneId === ownerPaneId,
      )
        ? ownerTab.splitLayout
        : removeNodeFromTree(ownerTab.splitLayout, ownerPaneId);
      if (!splitLayout && ownerTab.id === savedTabId) return state;
      tabs = splitLayout
        ? tabs.map((tab, index) =>
            index === ownerTabIndex
              ? {
                  ...tab,
                  terminals,
                  splitLayout,
                  activePaneId:
                    tab.activePaneId === ownerPaneId
                      ? getAllLeafIds(splitLayout)[0] ?? tab.activePaneId
                      : tab.activePaneId,
                }
              : tab,
          )
        : tabs.filter((_, index) => index !== ownerTabIndex);
    }

    const tabIndex = tabs.findIndex((tab) => tab.id === savedTabId);
    const terminalIndex = tabs[tabIndex]?.terminals.findIndex(
      (terminal) => terminal.id === options.savedSessionId,
    );
    if (tabIndex < 0 || terminalIndex == null || terminalIndex < 0) return state;
    const tab = tabs[tabIndex];
    tabs[tabIndex] = {
      ...tab,
      terminals: tab.terminals.map((terminal, index) =>
        index === terminalIndex
          ? {
              ...terminal,
              id: options.ownerSessionId,
              status: "reconnected",
              recoveryLifecycle: "alive",
              agentProvider: options.provider,
              providerSessionId: options.providerSessionId,
              reused: true,
              lastError: undefined,
            }
          : terminal,
      ),
    };
    const canvasNodes = state.canvasState.nodes
      .filter(
        (node) =>
          options.ownerSessionId === options.savedSessionId ||
          node.terminalPtyId !== options.ownerSessionId,
      )
      .map((node) =>
        node.terminalPtyId === options.savedSessionId
          ? { ...node, terminalPtyId: options.ownerSessionId }
          : node,
      );
    rebound = true;
    return {
      tabs,
      activeTabId: tabs.some((tab) => tab.id === state.activeTabId)
        ? state.activeTabId
        : savedTabId,
      activeTerminalId:
        state.activeTerminalId === options.savedSessionId
          ? options.ownerSessionId
          : state.activeTerminalId,
      canvasState: {
        ...state.canvasState,
        nodes: canvasNodes,
        selectedNodeId: canvasNodes.some(
          (node) => node.id === state.canvasState.selectedNodeId,
        )
          ? state.canvasState.selectedNodeId
          : null,
      },
    };
  });
  return rebound;
}

let pendingPersist: ReturnType<typeof window.setTimeout> | null = null;
let persistDirty = false;
let lastPersistedSnapshot = "";
let diskMirrorQueue: Promise<void> = Promise.resolve();

function buildPersistedSnapshot(state: WorkspaceState): PersistedWorkspace {
  return {
    tabs: state.tabs.map((tab) => ({
      ...tab,
      terminals: tab.terminals.map(persistedTerminalSnapshot),
    })),
    groups: state.groups,
    openFiles: state.openFiles,
    activeTabId: state.activeTabId,
    activeTerminalId: state.activeTerminalId,
    activeGroupId: state.activeGroupId,
    activeGroupFilter: state.activeGroupFilter,
    projectRoot: state.projectRoot,
    pinnedProjects: state.pinnedProjects,
    workspaceUiState: state.workspaceUiState,
    canvasState: state.canvasState,
    closedSessionIds: state.closedSessionIds,
    closedProviderSessionIds: state.closedProviderSessionIds,
    closedRestoreTargets: state.closedRestoreTargets,
    agentRecoveryMigrationVersion: state.agentRecoveryMigrationVersion,
    dismissedRecoverySessionKeys: state.dismissedRecoverySessionKeys,
    recoveryTransfers: state.recoveryTransfers,
  };
}

function persistWorkspaceSnapshot(snapshot: PersistedWorkspace, options: { force?: boolean } = {}) {
  let serialized: string;
  try {
    serialized = JSON.stringify(snapshot);
    if (!options.force && serialized === lastPersistedSnapshot) return;
  } catch (error) {
    console.warn("Could not serialize workspace state:", error);
    return;
  }

  // The disk mirror is authoritative. A browser-cache quota/security failure
  // must not prevent the durable checkpoint from being written.
  try {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, serialized);
  } catch (error) {
    console.warn("Could not update workspace cache:", error);
  }
  lastPersistedSnapshot = serialized;
  mirrorWorkspaceLayoutToDisk(serialized, Boolean(options.force));
}

// TF-015 storage budget: status updates change the workspace many times a
// second, and each change rewrote the whole ~0.3-0.5 MB layout file. Mirror at
// most every 2 s (latest state wins); forced saves and flushes write at once.
const DISK_MIRROR_MIN_INTERVAL_MS = 2_000;
let lastDiskMirrorAt = 0;
let pendingDiskMirror: string | null = null;
let pendingDiskMirrorTimer: ReturnType<typeof setTimeout> | null = null;
let diskMirrorFailures = 0;

function flushPendingDiskMirror() {
  const next = pendingDiskMirror;
  if (next !== null) mirrorWorkspaceLayoutToDisk(next, true);
}

function mirrorWorkspaceLayoutToDisk(serialized: string, force = false) {
  if (!isTauriRuntime()) return;
  const waitMs = lastDiskMirrorAt + DISK_MIRROR_MIN_INTERVAL_MS - Date.now();
  if (!force && waitMs > 0) {
    pendingDiskMirror = serialized;
    pendingDiskMirrorTimer ??= setTimeout(() => {
      pendingDiskMirrorTimer = null;
      flushPendingDiskMirror();
    }, waitMs);
    return;
  }
  if (pendingDiskMirrorTimer) clearTimeout(pendingDiskMirrorTimer);
  pendingDiskMirrorTimer = null;
  pendingDiskMirror = null;
  lastDiskMirrorAt = Date.now();
  // Tauri invokes are asynchronous; without a single-file queue, a slower older
  // save can complete after a newer save and roll the durable layout backwards.
  diskMirrorQueue = diskMirrorQueue
    .then(async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("workspace_layout_save", { contents: serialized });
    })
    .catch((error) => {
      diskMirrorFailures += 1;
      console.warn("Could not mirror workspace layout to disk:", error);
    });
}

function scheduleWorkspacePersistence() {
  // Only arm the debounce here — building the (potentially large) snapshot is
  // deferred to flush time so a burst of store writes (e.g. one per terminal
  // output chunk) collapses into a single snapshot build + persist per 250ms.
  persistDirty = true;
  if (pendingPersist) return;

  pendingPersist = window.setTimeout(() => {
    pendingPersist = null;
    if (!persistDirty) return;
    persistDirty = false;
    persistWorkspaceSnapshot(buildPersistedSnapshot(useWorkspaceStore.getState()));
  }, 250);
}

async function flushWorkspacePersistence(options: { force?: boolean } = {}) {
  if (pendingPersist) {
    clearTimeout(pendingPersist);
    pendingPersist = null;
  }
  if (persistDirty || options.force) {
    persistDirty = false;
    persistWorkspaceSnapshot(buildPersistedSnapshot(useWorkspaceStore.getState()), options);
  }
  flushPendingDiskMirror();
  flushStorageWrites();
  await diskMirrorQueue;
}

/** Reuse the single save queue, then verify the authoritative pending projection. */
export async function checkpointWorkspaceForOwnerLaunch(request:ExclusiveOwnerChildRequest):Promise<void> {
  const failures=diskMirrorFailures;
  await flushWorkspacePersistence({force:true});
  if(diskMirrorFailures!==failures)throw Error('pending owner card could not be saved');
  const {invoke}=await import('@tauri-apps/api/core');
  const raw=await invoke<string|null>('workspace_layout_load');
  if(typeof raw!=='string')throw Error('pending owner checkpoint unavailable');
  const saved=JSON.parse(raw);
  if(!saved||!Array.isArray(saved.tabs)||!Array.isArray(saved.groups)||!Array.isArray(saved.canvasState?.nodes)
    ||!pendingOwnerProjectionMatches(request,{tabs:saved.tabs,groups:saved.groups,nodes:saved.canvasState.nodes})) {
    throw Error('pending owner checkpoint identity unverified');
  }
  const current=useWorkspaceStore.getState();
  if(!pendingOwnerProjectionMatches(request,{tabs:current.tabs,groups:current.groups,nodes:current.canvasState.nodes}))throw Error('pending owner card changed during checkpoint');
}

let closeFlushInProgress = false;

async function installTauriClosePersistenceBarrier() {
  if (!isTauriRuntime()) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const appWindow = getCurrentWindow();
    await appWindow.onCloseRequested(async (event) => {
      if (closeFlushInProgress) return;
      event.preventDefault();
      closeFlushInProgress = true;
      console.info("[termfleet.lifecycle] close requested; persistence barrier started");
      try {
        const persistenceResult = await waitForClosePersistence(flushWorkspacePersistence);
        console.info(`[termfleet.lifecycle] persistence barrier ${persistenceResult}`);
        if (persistenceResult !== "flushed") {
          console.warn(`Workspace mirror ${persistenceResult}; closing window anyway.`);
        }
        const { invoke } = await import("@tauri-apps/api/core");
        console.info("[termfleet.lifecycle] requesting application exit");
        await invoke("exit_application");
      } catch (error) {
        closeFlushInProgress = false;
        console.warn("Could not flush workspace before close:", error);
      }
    });
  } catch (error) {
    console.warn("Could not install workspace close barrier:", error);
  }
}

void installTauriClosePersistenceBarrier();

window.addEventListener("beforeunload", () => {
  void flushWorkspacePersistence();
});

if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as typeof window & { __termfleetWorkspaceStore?: typeof useWorkspaceStore }).__termfleetWorkspaceStore = useWorkspaceStore;
}

useWorkspaceStore.subscribe(() => {
  if (FORCE_WORKSPACE_RESET_STATE) {
    return;
  }
  // Disk hydration is authoritative on desktop. Do not mirror the fast
  // localStorage cache while the durable layout is still being loaded, or a
  // restart can overwrite the repaired disk state before hydration reads it.
  if (useWorkspaceStore.getState().hydrating) {
    return;
  }

  scheduleWorkspacePersistence();
});
