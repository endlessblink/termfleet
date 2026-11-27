import {PaneContextPanel} from './PaneContextPanel';
import {terminalTopic,terminalTopicDetails,existingTerminalTopicLabel} from '../lib/terminalTopic';
import {presentPaneGoal,presentPaneNow,presentPaneTask} from '../lib/paneContextPresentation';
import {
  CSSProperties,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyStart,
  ArrowUpRight,
  Ban,
  Bot,
  SendHorizontal,
  CheckCircle2,
  ChevronRight,
  ClipboardCopy,
  Columns3,
  FileText,
  Folder,
  Globe,
  LocateFixed,
  Layers3,
  ListTodo,
  Maximize2,
  Minus,
  NotebookText,
  PanelRightClose,
  PenLine,
  Plus,
  RefreshCw,
  RotateCcw,
  Rows3,
  Search,
  Square,
  StretchHorizontal,
  StretchVertical,
  TerminalSquare,
  Trash2,
  Wand2,
  Eraser,
  X,
} from "lucide-react";
import { UrgentMenuItem } from "./UrgentMenuItem";
import { priorityPaneId } from "../lib/cpuPriority";
import type { CanvasNode } from "../lib/types";
import {
  masterPlanPath,
  taskStatusColor,
  taskStatusLabel,
  type MasterPlanTask,
} from "../lib/masterPlanTasks";
import { useMasterPlanTasks } from "../hooks/useMasterPlanTasks";
import {
  pathTail,
  projectForTab,
  workspaceLabelFor,
} from "../lib/projectDisplay";
import { createNewTab, useWorkspaceStore } from "../stores/workspace";
import { openCleanupInAgents } from "../lib/botsDirectory";
import { projectEmojiFor } from "../lib/projectEmoji";
import {
  CANVAS_UNFILED_PROJECT_ID,
  MAP_REVEAL_PROJECT_EVENT,
  countCanvasLanes,
  resolveCanvasNodeProjects,
} from "../lib/canvasArrange";
import { TerminalComponent } from "./Terminal";
import { startStatusPollLoop } from "../lib/statusPollLoop";
import { TokenBudgetIndicator } from "./TokenBudgetIndicator";
import { LocalhostPreview } from "./LocalhostPreview";
import { BoardNode } from "./BoardNode";
import { BOARD_DEFAULT_SIZE } from "../lib/boardStore";
import type { GridSnapshot } from "../lib/gridSnapshot";
import {
  qualityCheckAuthoritativeTaskLabel,
  qualityCheckGoalLabel,
  qualityCheckNowLabel,
} from "../lib/terminalHeaderQuality";
import { traceTerminalLatency } from "../lib/terminalLatencyTrace";
import { recordMapViewportChange } from "../lib/terminalGeometryLog";
import type {
  Tab,
  TaskLineupItem,
  TerminalMainUserAsk,
  TerminalRuntimeStatus,
  WorkstreamStatusSummary,
} from "../lib/types";
import {
  agentLaneAuthRetryText,
  agentLaneAuthRetryTitle,
  agentLaneCleanupRequestText,
  agentLaneCleanupRequestTitle,
  agentLaneCloseoutText,
  agentLaneCloseoutTitle,
  agentLaneHealthText,
  agentLaneInterruptText,
  agentLaneInterruptTitle,
  agentLaneMemoryRequestText,
  agentLaneMemoryRequestTitle,
  agentLaneProofRequestText,
  agentLaneProofRequestTitle,
  agentLaneRestartText,
  agentLaneRestartTitle,
  agentLaneRiskMitigationText,
  agentLaneRiskMitigationTitle,
  agentLaneStatusSweepText,
  agentLaneStatusSweepTitle,
  agentLaneStatusText,
  attentionBreakdownText,
  cleanupBreakdownText,
  closeoutBreakdownText,
  formatAgentLaneBrief,
  formatAgentMissionControlBrief,
  formatAgentRunBrief,
  handoffMemoryPromptForWorkstream,
  isActiveAgentWorkstream,
  isAgentReviewCloseoutReady,
  isAuthRetryableAgentWorkstream,
  isCleanupRequestableAgentWorkstream,
  isRestartableAgentWorkstream,
  isReviewItemCloseoutReady,
  isStaleAgentWorkstream,
  isolationBreakdownText,
  latestMissionControlAskText,
  missionBreakdownText,
  missionControlAlternateText,
  missionControlDispatchBreakdownText,
  needsAgentProofRequest,
  proofRequestPromptForWorkstream,
  providerBreakdownText,
  readinessBreakdownText,
  riskBreakdownText,
  statusCheckPromptForWorkstream,
  summarizeAgentLane,
} from "../lib/agentWorkstreamLane";
import {
  agentStatusSummaryFromWorkstream,
  getDisplaySummary,
} from "../lib/agentStatusSummary";
import { CockpitSnapshotProbe } from "./CockpitSnapshotProbe";
import {
  workstreamActivityMeta,
  workstreamActivityText,
} from "../lib/workstreamActivity";
import { invoke } from "@tauri-apps/api/core";
import {
  paneSidecarFileName,
  type AgentStatusSidecar,
} from "../lib/agentStatusSidecar";
import {
  type AgentRecoveryTarget,
} from "../lib/agentReconnect";
import { reconnectSavedAgentPanes } from "../lib/agentReconnectRuntime";
import {
  formatWorkstreamBranch,
  formatWorkstreamIsolation,
  formatWorkstreamOpsContext,
} from "../lib/workstreamOpsContext";
import { snapshotPreviewRows } from "../lib/snapshotPreviewRows";
import {
  taskLineupNextLabel,
  taskLineupStats,
  terminalOutputClosesTaskLineup,
  visibleTaskLineup,
} from "../lib/taskLineup";
import {
  neutralHeaderTitle,
  normalizePersistedShellSummary,
  summaryFromDurableActivity,
  terminalPurposeFromContext,
  terminalTextLooksReadyPrompt,
} from "../lib/terminalHeaderDisplay";
import {
  buildTerminalHeaderState,
  resolveDistinctHeaderNow,
  resolveMapCardTaskRow,
} from "../lib/terminalHeaderState";
import { copyPaneLastReply } from "../lib/copyLastReply";
import { agentBudgetSignal } from "../lib/agentBudget";
import { openCodexModelPicker } from "../lib/codexModelPicker";
import { durableActivityIsLive } from "../lib/terminalActivity";
import {
  activityAddsInfo,
  headerTextsEquivalent,
} from "../lib/terminalHeaderViewModel";
import { badgeForAttention } from "../lib/terminalAttention";
import { paneBadgeAttention, livePaneScreen } from "../lib/sessionStatus";
import { stableHeader } from "../lib/stableHeader";
import { truncateAtWordBoundary } from "../lib/textTruncation";
import { agentProviderIdentity } from "../lib/agentProviderIdentity";
import { AgentProviderIdentity, TerminalSignifier } from "./AgentProviderIdentity";
import { agentReconnectCommand } from "../lib/agentReconnect";
import { TaskProgressBar } from "./TaskProgressBar";
import { childLinkSegments, HELPER_TERMINAL_COLOR } from "../lib/childTerminals";
import { EarlierSessionsChip } from "./EarlierSessionsChip";
// The "Agent runs" counter panels were removed as noise (owner, 2026-10-10).
const SHOW_AGENT_RUN_COUNTERS = false;

/** Room around a helper link so its stroke is never clipped at any zoom. */
const CHILD_LINK_PAD = 24;

type CanvasRect = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

type SelectionBox = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type TerminalBodyTaskRow = {
  id: string;
  task: string;
  state: string;
  next: string;
  meta?: string;
};

type TerminalOverlayBounds = {
  left: number;
  top: number;
  width: number;
  height: number;
};

const TERMINAL_LABEL_COLORS = [
  { label: "Default", value: undefined },
  { label: "Cyan", value: "#7dbac3" },
  { label: "Amber", value: "#dcb875" },
  { label: "Red", value: "#d96767" },
  { label: "Violet", value: "#a890d3" },
];

function rectsIntersect(a: CanvasRect, b: CanvasRect) {
  return (
    a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY
  );
}

const TASK_STATUS_RANK: Record<MasterPlanTask["status"], number> = {
  "in-progress": 0,
  blocked: 1,
  todo: 2,
  unknown: 3,
  done: 4,
};

// A temporary status poll must not erase a pane's last accepted purpose. The key is
// pane-owned, so one terminal can never borrow another terminal's Goal.
const lastKnownPaneGoal = new Map<string, string>();

function normalizedTaskSearchText(task: MasterPlanTask) {
  return `${task.id} ${task.title} ${task.status} ${task.rawStatus}`.toLowerCase();
}

function taskSearchRank(task: MasterPlanTask, query: string) {
  const value = query.trim().toLowerCase();
  if (!value) return TASK_STATUS_RANK[task.status] * 1000;
  const id = task.id.toLowerCase();
  if (id === value) return -3000;
  if (id.startsWith(value)) return -2000 + TASK_STATUS_RANK[task.status];
  if (task.title.toLowerCase().startsWith(value))
    return -1000 + TASK_STATUS_RANK[task.status];
  return TASK_STATUS_RANK[task.status] * 1000;
}

function visibleTaskOptions(tasks: MasterPlanTask[], query: string) {
  const normalizedQuery = query.trim().toLowerCase();
  return tasks
    .filter(
      (task) =>
        !normalizedQuery ||
        normalizedTaskSearchText(task).includes(normalizedQuery),
    )
    .sort((a, b) => {
      const byRank =
        taskSearchRank(a, normalizedQuery) - taskSearchRank(b, normalizedQuery);
      if (byRank !== 0) return byRank;
      return a.id.localeCompare(b.id, undefined, {
        numeric: true,
        sensitivity: "base",
      });
    });
}

function firstTaskIdFromText(...values: Array<string | undefined | null>) {
  for (const value of values) {
    const match = value?.match(/\b[A-Za-z]+-\d+\b/);
    if (match) return match[0];
  }
  return undefined;
}

const MAP_TOOLBAR_OPEN_KEY = "termfleet.mapToolbar.open";
const SELECTION_TOOLBAR_MIN_LEFT = 132;
const SELECTION_TOOLBAR_MIN_TOP = 58;
// Tallest terminal-card header layout, in px: workspace kicker row (20) + gap
// (8) + one-line task row (15) + gap (8) + the 19px/1.18 title row (23). The
// header renders a VARIABLE number of these rows as live status changes, so the
// block reserves the maximum and never resizes the terminal beneath it.
// Goal and Now are always rendered, so the summary has a stable natural height.
// Reserving an additional invisible minimum only creates dead space in compact cards.
const TERMINAL_STATUS_BLOCK_MIN_HEIGHT = 0;

const isMetaOpeningRequest = (value: string): boolean =>
  /^(?:explain|describe|tell me|show me|what(?:'s| is| about)|how does|why did|give me|summari[sz]e|review|assess|check now|did it improve|what are you doing|what is it|go|continue|i(?:'m| am) not seeing|i do not see|in design(?: or| and)? implementation|in implemenation)\b/i.test(
    value.trim(),
  );

const styles: Record<string, CSSProperties> = {
  shell: {
    position: "relative",
    width: "100%",
    height: "100%",
    overflow: "hidden",
    cursor: "grab",
    background:
      "radial-gradient(circle, var(--canvas-dot) 1px, transparent 1px), var(--surface-base)",
    backgroundSize: "24px 24px, auto",
  },
  toolbar: {
    position: "absolute",
    left: "50%",
    bottom: 22,
    zIndex: 22,
    transform: "translateX(-50%)",
    display: "flex",
    alignItems: "center",
    gap: 2,
    padding: 4,
    // Quiet look: one floating icon bar on the floor colour, a hairline edge,
    // no glass blur (blur repaints slowly under software drawing, TF-015).
    background: "var(--surface-base)",
    border: "1px solid var(--border-default)",
    borderRadius: 14,
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
    backdropFilter: "none",
    WebkitBackdropFilter: "none",
    transition: "opacity var(--motion-med)",
  },
  projectStrip: {
    position: "absolute",
    top: 14,
    left: 16,
    zIndex: 22,
    display: "flex",
    alignItems: "center",
    gap: 2,
    padding: 3,
    // Show a handful of projects; the rest are a side-scroll away.
    maxWidth: "min(640px, calc(100% - 120px))",
    minWidth: 0,
    overflowX: "auto",
    overscrollBehaviorX: "contain",
    scrollSnapType: "x proximity",
    scrollbarWidth: "none",
    maskImage:
      "linear-gradient(90deg, transparent 0, #000 10px, #000 calc(100% - 18px), transparent 100%)",
    background: "var(--surface-base)",
    border: "1px solid var(--border-default)",
    borderRadius: 12,
    boxShadow: "none",
    backdropFilter: "none",
    WebkitBackdropFilter: "none",
  },
  projectChip: {
    height: 30,
    flex: "0 0 auto",
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "0 10px",
    scrollSnapAlign: "start",
    border: "1px solid transparent",
    borderRadius: 9,
    background: "transparent",
    color: "var(--text-secondary)",
    fontFamily: "var(--font-ui)",
    fontSize: 12,
    whiteSpace: "nowrap",
    cursor: "pointer",
    transition: "background var(--motion-fast), color var(--motion-fast)",
  },
  projectChipCount: {
    color: "var(--text-muted)",
    fontFamily: "var(--font-mono)",
    fontSize: 11,
  },
  toolbarCollapsed: {
    padding: 4,
    opacity: 0.62,
  },
  selectionToolbar: {
    position: "absolute",
    zIndex: 26,
    display: "flex",
    alignItems: "center",
    gap: 2,
    padding: 3,
    transform: "translate(-50%, -100%)",
    background: "var(--surface-base)",
    border: "1px solid var(--border-default)",
    borderRadius: 12,
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
    backdropFilter: "none",
    WebkitBackdropFilter: "none",
    pointerEvents: "auto",
  },
  selectionCount: {
    height: 22,
    display: "inline-flex",
    alignItems: "center",
    padding: "0 8px",
    marginRight: 2,
    color: "var(--text-secondary)",
    fontFamily: "var(--font-ui)",
    fontSize: 12,
    whiteSpace: "nowrap",
  },
  mapChip: {
    width: 36,
    height: 36,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    padding: 0,
    border: "1px solid transparent",
    borderRadius: 9,
    background: "transparent",
    color: "var(--text-muted)",
    fontFamily: "var(--font-ui)",
    fontSize: 12,
    cursor: "pointer",
    transition: "background var(--motion-fast), color var(--motion-fast)",
  },
  toolButton: {
    width: 36,
    height: 36,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    border: "1px solid transparent",
    borderRadius: 9,
    background: "transparent",
    color: "var(--text-muted)",
    fontFamily: "var(--font-ui)",
    fontSize: 12,
    padding: 0,
    whiteSpace: "nowrap",
    cursor: "pointer",
    pointerEvents: "auto",
    transition:
      "background var(--motion-fast), border-color var(--motion-fast), color var(--motion-fast)",
  },
  iconButton: {
    height: 30,
    width: 30,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    border: "1px solid transparent",
    borderRadius: 8,
    background: "transparent",
    color: "var(--text-muted)",
    cursor: "pointer",
    pointerEvents: "auto",
    transition:
      "background var(--motion-fast), border-color var(--motion-fast), color var(--motion-fast)",
  },
  tidyMenu: {
    position: "absolute",
    bottom: "calc(100% + 10px)",
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: 30,
    minWidth: 230,
    display: "grid",
    gap: 2,
    padding: 4,
    background: "var(--surface-base)",
    border: "1px solid var(--border-default)",
    borderRadius: 12,
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
    backdropFilter: "none",
    WebkitBackdropFilter: "none",
  },
  tidyMenuItem: {
    display: "flex",
    alignItems: "center",
    gap: 9,
    height: 32,
    padding: "0 10px",
    border: "1px solid transparent",
    borderRadius: 8,
    background: "transparent",
    color: "var(--text-secondary)",
    fontFamily: "var(--font-ui)",
    fontSize: 13,
    textAlign: "left",
    whiteSpace: "nowrap",
    cursor: "pointer",
    transition: "background var(--motion-fast), color var(--motion-fast)",
  },
  agentLaneOverlay: {
    position: "absolute",
    left: 16,
    bottom: 22,
    zIndex: 20,
    minWidth: 286,
    maxWidth: 420,
    maxHeight: 280,
    display: "grid",
    gap: 8,
    padding: "10px 12px",
    background: "var(--surface-base)",
    border: "1px solid var(--border-default)",
    borderRadius: 12,
    boxShadow: "none",
    overflowY: "auto",
  },
  agentLaneHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    color: "var(--text-primary)",
    fontSize: 12,
    fontWeight: 500,
  },
  agentLaneStats: {
    display: "flex",
    flexWrap: "wrap",
    gap: 5,
  },
  agentLaneChip: {
    height: 20,
    display: "inline-flex",
    alignItems: "center",
    padding: "0 6px",
    borderRadius: "var(--radius-sm)",
    border: "1px solid var(--border-default)",
    background: "transparent",
    color: "var(--text-secondary)",
    fontSize: 11,
  },
  agentLaneList: {
    display: "grid",
    gap: 4,
  },
  agentLaneItem: {
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    gap: 8,
    alignItems: "center",
    color: "var(--text-secondary)",
    fontSize: 11,
  },
  selectionRect: {
    position: "fixed",
    zIndex: 30,
    border: "1px solid transparent",
    background: "color-mix(in srgb, var(--accent-fill) 18%, transparent)",
    borderRadius: "var(--radius-sm)",
    pointerEvents: "none",
  },
  toolbarDivider: {
    width: 1,
    height: 20,
    background: "var(--border-default)",
    margin: "0 3px",
    flex: "0 0 auto",
  },
  viewportControls: {
    position: "absolute",
    right: 18,
    bottom: 22,
    zIndex: 20,
    display: "flex",
    alignItems: "center",
    gap: 2,
    padding: 3,
    background: "var(--surface-base)",
    border: "1px solid var(--border-default)",
    borderRadius: 12,
    boxShadow: "none",
  },
  zoomReadout: {
    minWidth: 44,
    textAlign: "center",
    color: "var(--text-secondary)",
    fontSize: 12,
    fontFamily: "var(--font-mono)",
    fontVariantNumeric: "tabular-nums",
  },
  button: {
    height: 32,
    minWidth: 32,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    border: "1px solid transparent",
    borderRadius: 9,
    background: "transparent",
    color: "var(--text-muted)",
    fontFamily: "var(--font-ui)",
    fontSize: 12,
    padding: "0 6px",
    cursor: "pointer",
    pointerEvents: "auto",
    transition:
      "background var(--motion-fast), border-color var(--motion-fast), color var(--motion-fast), transform var(--motion-fast)",
  },
  buttonDisabled: {
    opacity: 0.42,
    cursor: "default",
  },
  stage: {
    position: "absolute",
    inset: 0,
    transformOrigin: "0 0",
    backfaceVisibility: "hidden",
  },
  childLink: {
    position: "absolute",
    overflow: "visible",
    pointerEvents: "none",
  },
  terminalOverlayLayer: {
    position: "absolute",
    inset: 0,
    zIndex: 12,
    pointerEvents: "none",
  },
  terminalOverlayPane: {
    position: "absolute",
    overflow: "hidden",
    pointerEvents: "auto",
    background: "var(--surface-sunken)",
  },
  node: {
    position: "absolute",
    display: "flex",
    flexDirection: "column",
    background: "var(--surface-panel)",
    border: "1px solid var(--border-default)",
    borderRadius: 10,
    boxShadow: "none",
    overflow: "visible",
    transition:
      "border-color var(--motion-med), box-shadow var(--motion-med), transform var(--motion-fast)",
  },
  nodeHeader: {
    minHeight: 42,
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "0 10px 0 12px",
    borderBottom: "1px solid var(--border-subtle)",
    background:
      "transparent" /* TF-015: solid, gradients repaint slowly in software */,
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
    cursor: "grab",
    userSelect: "none",
  },
  terminalNodeHeader: {
    // Quiet look (Map.dc.html): ONE 38px identity row (provider mark, name, status
    // dot) over one quiet task line. Fixed row boxes, so live status never resizes
    // the terminal underneath. Icon actions sit in column 2 and open on hover.
    minHeight: 66,
    position: "relative",
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    gridTemplateRows: "38px auto",
    columnGap: 8,
    rowGap: 0,
    alignItems: "center",
    padding: "0 12px 6px",
  },
  agentNodeHeader: {
    // Quiet look (Map.dc.html): ONE 38px identity row (provider mark, name, status
    // dot) over one quiet task line. Fixed row boxes, so live status never resizes
    // the terminal underneath. Icon actions sit in column 2 and open on hover.
    minHeight: 66,
    position: "relative",
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    gridTemplateRows: "38px auto",
    columnGap: 8,
    rowGap: 0,
    alignItems: "center",
    padding: "0 12px 6px",
  },
  agentHeaderMetaRow: {
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    gap: 6,
  },
  agentHeaderActions: {
    // Icon-only card actions: column 2 of the identity row, invisible at rest and
    // shown on hover / keyboard focus (global.css .map-card-actions). In flow, so
    // they never cover Connect, the dot or the budget.
    gridRow: 1,
    gridColumn: 2,
    alignSelf: "center",
    height: 26,
    display: "flex",
    flexWrap: "nowrap",
    justifyContent: "flex-end",
    alignItems: "center",
    gap: 0,
  },
  nodeTitle: {
    flex: 1,
    minWidth: 0,
    overflow: "visible",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: 13,
    fontWeight: 500,
    color: "var(--text-primary)",
  },
  nodeTitleMeta: {
    overflow: "visible",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-secondary)",
    fontSize: 11,
    marginTop: 1,
  },
  nodeTitleActivity: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--accent-live)",
    fontSize: 11,
    fontWeight: 500,
    marginTop: 1,
  },
  nodeTitleActivityLabel: {
    color: "var(--text-secondary)",
    fontSize: 11,
    fontWeight: 500,
    textTransform: "uppercase",
    letterSpacing: 0,
  },
  terminalStatusBlock: {
    minWidth: 0,
    gridColumn: "1",
    gridRow: "1 / span 2",
    display: "grid",
    gridTemplateRows: "38px auto",
    gap: 0,
    alignItems: "center",
    alignContent: "start",
    padding: 0,
    border: "1px solid transparent",
    borderWidth: 0,
    background: "transparent",
    // Fixed row boxes (38px row + one-line band) keep ONE height whatever the live
    // status says, so the terminal beneath never jumps.
    minHeight: TERMINAL_STATUS_BLOCK_MIN_HEIGHT,
  },
  terminalStatusLayout: {
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) minmax(0, 30%)",
    gap: 10,
    alignItems: "start",
  },
  terminalStatusSummaryColumn: {
    minWidth: 0,
    display: "grid",
    gap: 9,
    alignContent: "start",
  },
  terminalStatusKicker: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    minWidth: 0,
    height: 38,
    flexWrap: "nowrap",
    overflow: "hidden",
    color: "var(--text-secondary)",
    fontSize: 13,
    fontWeight: 500,
    letterSpacing: 0,
  },
  terminalConnectAction: {
    order: 1,
    flex: "none",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    height: 26,
    minWidth: 26,
    padding: "0 5px",
    border: "1px solid transparent",
    borderRadius: 7,
    background: "transparent",
    color: "var(--text-secondary)",
    cursor: "pointer",
    fontFamily: "var(--font-ui)",
    fontSize: 12,
    fontWeight: 500,
    whiteSpace: "nowrap",
  },
  attentionBadge: {
    // Status = a small dot; the words live in the tooltip (orange only = needs you).
    order: 2,
    flex: "none",
    width: 16,
    height: 16,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    border: "1px solid transparent",
    borderWidth: 0,
    background: "transparent",
    fontSize: 0,
    lineHeight: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
  },
  attentionDot: {
    width: 7,
    height: 7,
    borderRadius: "50%",
    flexShrink: 0,
  },
  terminalTaskRow: {
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: "48px minmax(0, 1fr)",
    alignItems: "start",
    gap: 10,
    color: "var(--text-primary)",
    fontSize: 13,
    fontWeight: 400,
    lineHeight: "17px",
  },
  terminalTaskLabel: {
    color: "var(--text-tertiary)",
    fontSize: 11,
    fontWeight: 500,
    letterSpacing: 0,
    lineHeight: "16px",
    textTransform: "uppercase",
  },
  terminalTaskValue: {
    minWidth: 0,
    // TWO lines, at a FIXED height (the operator asked for two so a long goal is
    // readable). Height must never depend on the text: a header that grows and shrinks
    // resizes the terminal underneath, which is what made the view jump. So the box is
    // always exactly two lines tall, whether the task is one word or a full sentence.
    display: "-webkit-box",
    WebkitBoxOrient: "vertical" as const,
    WebkitLineClamp: 2,
    overflow: "hidden",
    textOverflow: "clip",
    overflowWrap: "anywhere",
    whiteSpace: "normal" as const,
    lineHeight: "17px",
    maxHeight: "34px",
    color: "var(--text-primary)",
    fontSize: 13,
    fontWeight: 400,
  },
  terminalContextRow: {
    padding: "7px 0",
    borderTop: "1px solid var(--border-subtle)",
    borderLeft: "none",
    borderRadius: 0,
    background: "transparent",
  },
  terminalContextValue: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "clip",
    overflowWrap: "anywhere",
    whiteSpace: "normal" as const,
    display: "-webkit-box",
    WebkitBoxOrient: "vertical" as const,
    WebkitLineClamp: 2,
    color: "var(--text-primary)",
    fontSize: 13,
    fontWeight: 400,
    lineHeight: "17px",
  },
  terminalNowRow: {
    padding: "7px 0",
    borderTop: "1px solid var(--border-subtle)",
  },
  workspacePill: {
    // The card's name (Map.dc.html header title): plain text, no pill. It takes
    // the free space, so the status dot always lands at the row's right end.
    minWidth: 0,
    flex: "1 1 auto",
    display: "block",
    padding: 0,
    border: "1px solid transparent",
    borderWidth: 0,
    background: "transparent",
    color: "var(--text-primary)",
    fontSize: 13.5,
    fontWeight: 500,
    lineHeight: "20px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    textTransform: "none",
  },
  terminalStatusTitle: {
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: "48px minmax(0, 1fr)",
    alignItems: "start",
    gap: 10,
    overflow: "hidden",
    color: "var(--text-primary)",
    fontSize: 13,
    fontWeight: 400,
    lineHeight: "17px",
    padding: "7px 0",
    borderTop: "1px solid var(--border-subtle)",
    background: "transparent",
    // Fixed two-line box (1px border + 7px + 2 × 17px + 7px): a one-line and a
    // two-line task occupy the same space, so the terminal below never jumps.
    boxSizing: "border-box" as const,
    height: 49,
  },
  terminalNowActiveLabel: {
    ...({
      color: "var(--text-tertiary)",
      fontSize: 11,
      fontWeight: 500,
      letterSpacing: 0,
      lineHeight: "16px",
      textTransform: "uppercase",
    } as CSSProperties),
  },
  terminalNowActiveValue: {
    minWidth: 0,
    display: "-webkit-box",
    WebkitBoxOrient: "vertical" as const,
    WebkitLineClamp: 2,
    overflow: "hidden",
    textOverflow: "clip",
    whiteSpace: "normal" as const,
    lineHeight: "17px",
    fontSize: 13,
    fontWeight: 400,
  },
  renameInput: {
    width: "100%",
    minWidth: 0,
    height: 30,
    border: "1px solid transparent",
    borderRadius: "var(--radius-md)",
    background: "var(--surface-rail)",
    color: "var(--text-primary)",
    fontFamily: "var(--font-ui)",
    fontSize: 15,
    fontWeight: 500,
    padding: "0 8px",
  },
  terminalStatusGrid: {
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: 0,
    alignItems: "center",
  },
  terminalStatusField: {
    minWidth: 0,
    maxWidth: "100%",
    minHeight: 30,
    display: "grid",
    alignContent: "center",
    gap: 2,
    padding: 0,
    borderRadius: 0,
    border: "none",
    background: "transparent",
  },
  terminalStatusFieldLabel: {
    color: "color-mix(in srgb, var(--text-secondary) 62%, transparent)",
    fontSize: 11,
    fontWeight: 500,
    letterSpacing: 0,
  },
  terminalStatusFieldValue: {
    minWidth: 0,
    overflow: "visible",
    overflowWrap: "anywhere",
    whiteSpace: "normal",
    color: "var(--text-secondary)",
    fontSize: 12,
    lineHeight: 1.25,
  },
  terminalStatusNow: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-primary)",
    fontSize: 13,
    fontWeight: 500,
    lineHeight: 1.25,
  },
  agentStatusBlock: {
    minWidth: 0,
    gridColumn: "1",
    gridRow: "1 / span 2",
    display: "grid",
    gridTemplateRows: "38px auto",
    alignItems: "center",
    gap: 0,
  },
  agentWorkingLine: {
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: "48px minmax(0, 1fr)",
    alignItems: "start",
    gap: 10,
    padding: "7px 0",
    borderTop: "1px solid var(--border-subtle)",
    color: "var(--text-primary)",
    fontSize: 13,
    fontWeight: 400,
    lineHeight: "17px",
  },
  agentStatusLabel: {
    color: "var(--text-tertiary)",
    fontSize: 11,
    fontWeight: 500,
    textTransform: "uppercase",
    letterSpacing: 0,
    lineHeight: "16px",
  },
  agentWorkingText: {
    minWidth: 0,
    overflow: "hidden",
    color: "var(--text-primary)",
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 2,
    overflowWrap: "anywhere",
    lineHeight: "17px",
  },
  agentStatusDetailGrid: {
    minWidth: 0,
    display: "grid",
    gridTemplateRows: "auto auto",
    gap: 5,
    alignItems: "start",
  },
  agentStatusDetail: {
    minWidth: 0,
    display: "flex",
    alignItems: "baseline",
    gap: 5,
    overflow: "hidden",
    color: "var(--text-secondary)",
    fontSize: 11,
    lineHeight: 1.2,
  },
  agentStatusDetailText: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  agentStatusChips: {
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    gap: 5,
    flexWrap: "wrap",
  },
  agentStatusChip: {
    // Provider mark only (Claude spark / Codex / shell prompt); the word stays in
    // the DOM for screen readers and the tooltip.
    order: -1,
    flex: "none",
    width: 16,
    height: 16,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    border: "1px solid transparent",
    borderWidth: 0,
    background: "transparent",
    color: "var(--text-tertiary)",
    fontSize: 0,
    lineHeight: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
    zoom: 1.15,
  },
  agentTaskPanel: {
    minWidth: 0,
    display: "grid",
    gap: 6,
    paddingTop: 7,
    borderTop: "1px solid var(--border-subtle)",
  },
  terminalTaskPanel: {
    minWidth: 0,
    display: "grid",
    gap: 6,
    paddingLeft: 10,
    borderLeft: "1px solid var(--border-subtle)",
  },
  agentTaskHeader: {
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    color: "var(--text-secondary)",
    fontSize: 11,
    fontWeight: 500,
    textTransform: "uppercase",
    letterSpacing: 0,
  },
  agentTaskRow: {
    minWidth: 0,
    display: "grid",
    gap: 3,
  },
  agentTaskTitle: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-primary)",
    fontSize: 12,
    fontWeight: 500,
  },
  agentTaskMeta: {
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    gap: 5,
    overflow: "hidden",
    color: "var(--text-secondary)",
    fontSize: 11,
  },
  agentTaskNext: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  nodeKind: {
    height: 18,
    display: "flex",
    alignItems: "center",
    padding: 0,
    borderRadius: 0,
    background: "transparent",
    color: "var(--text-muted)",
    fontSize: 11,
    letterSpacing: 0,
  },
  projectEmojiBadge: {
    width: 22,
    height: 22,
    flex: "0 0 auto",
    display: "grid",
    placeItems: "center",
    border: "1px solid transparent",
    borderRadius: "var(--radius-sm)",
    background: "transparent",
    fontSize: 14,
    lineHeight: 1,
  },
  projectEmojiZoomBadge: {
    // Far-zoom project identity: sits in the terminal area's corner, clear of
    // the name row and task line.
    position: "absolute",
    left: 10,
    top: 74,
    zIndex: 5,
    width: 34,
    height: 34,
    display: "grid",
    placeItems: "center",
    border: "1px solid var(--border-default)",
    borderRadius: 9,
    background: "var(--surface-base)",
    fontSize: 21,
    lineHeight: 1,
    pointerEvents: "none",
  },
  taskBadge: {
    height: 22,
    minWidth: 0,
    maxWidth: 188,
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "0 7px",
    border: "1px solid transparent",
    borderRadius: "var(--radius-md)",
    background: "var(--surface-rail)",
    color: "var(--text-secondary)",
    fontSize: 11,
    fontFamily: "var(--font-ui)",
    cursor: "pointer",
  },
  taskDot: {
    width: 6,
    height: 6,
    borderRadius: 999,
    flexShrink: 0,
  },
  taskPickerScrim: {
    position: "fixed",
    inset: 0,
    zIndex: 60,
    background: "rgba(10, 13, 15, 0.42)",
    cursor: "default",
  },
  taskPicker: {
    position: "fixed",
    left: "50%",
    top: "50%",
    zIndex: 61,
    width: "min(680px, calc(100vw - 32px))",
    maxHeight: "min(680px, calc(100dvh - 56px))",
    display: "grid",
    gridTemplateRows: "auto auto minmax(0, 1fr) auto",
    gap: 10,
    padding: 12,
    border: "1px solid var(--border-strong)",
    borderRadius: "var(--radius-lg)",
    background: "color-mix(in srgb, var(--surface-raised) 97%, transparent)",
    boxShadow: "var(--elev-dialog)",
    transform: "translate(-50%, -50%)",
    animation: "workbench-popover-in var(--motion-med)",
    cursor: "default",
  },
  taskPickerHeader: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    gap: 10,
    alignItems: "start",
  },
  taskPickerTitle: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    color: "var(--text-primary)",
    fontSize: 14,
    fontWeight: 500,
  },
  taskPickerMeta: {
    marginTop: 5,
    display: "flex",
    flexWrap: "wrap",
    gap: 6,
    color: "var(--text-secondary)",
    fontSize: 11,
  },
  taskPickerPill: {
    minWidth: 0,
    maxWidth: 260,
    height: 20,
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    padding: "0 7px",
    border: "1px solid transparent",
    borderRadius: "var(--radius-sm)",
    background: "color-mix(in srgb, var(--surface-rail) 86%, transparent)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  taskPickerSearchRow: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    gap: 8,
    alignItems: "center",
  },
  taskPickerSearch: {
    minWidth: 0,
    height: 34,
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "0 10px",
    border: "1px solid transparent",
    borderRadius: "var(--radius-md)",
    background: "var(--surface-rail)",
    color: "var(--text-secondary)",
  },
  taskPickerInput: {
    flex: 1,
    minWidth: 0,
    height: "100%",
    border: "none",
    outline: "none",
    background: "transparent",
    color: "var(--text-primary)",
    fontSize: 12,
  },
  taskPickerList: {
    minHeight: 170,
    display: "grid",
    alignContent: "start",
    gap: 6,
    paddingRight: 2,
    overflowY: "auto",
  },
  taskPickerRow: {
    width: "100%",
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: "92px minmax(0, 1fr) auto",
    gap: 10,
    alignItems: "center",
    padding: "9px 10px",
    border: "1px solid transparent",
    borderRadius: "var(--radius-md)",
    background: "color-mix(in srgb, var(--surface-rail) 76%, transparent)",
    color: "var(--text-secondary)",
    textAlign: "left",
    cursor: "pointer",
  },
  taskPickerRowActive: {
    border: "1px solid var(--accent-fill)",
    background: "var(--accent-tint)",
  },
  taskPickerTaskId: {
    color: "var(--text-primary)",
    fontFamily: "var(--font-mono)",
    fontSize: 12,
    letterSpacing: 0,
  },
  taskPickerTaskTitle: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-primary)",
    fontSize: 12,
    fontWeight: 500,
  },
  taskPickerTaskMeta: {
    minWidth: 0,
    marginTop: 3,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-secondary)",
    fontSize: 11,
  },
  taskPickerStatus: {
    height: 22,
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "0 7px",
    border: "1px solid transparent",
    borderRadius: "var(--radius-sm)",
    color: "var(--text-primary)",
    fontSize: 11,
    whiteSpace: "nowrap",
  },
  taskPickerFooter: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    gap: 8,
    alignItems: "end",
    paddingTop: 2,
    borderTop: "1px solid var(--border-subtle)",
  },
  taskPickerManualBlock: {
    display: "grid",
    gap: 5,
  },
  taskPickerLabel: {
    color: "var(--text-secondary)",
    fontSize: 11,
    fontWeight: 500,
    textTransform: "uppercase",
    letterSpacing: 0,
  },
  taskPickerManual: {
    height: 30,
    minWidth: 0,
    border: "1px solid transparent",
    borderRadius: "var(--radius-md)",
    padding: "0 9px",
    background: "var(--surface-rail)",
    color: "var(--text-primary)",
    fontSize: 12,
  },
  taskPickerActions: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 7,
  },
  taskPickerButton: {
    height: 30,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    padding: "0 10px",
    border: "1px solid transparent",
    borderRadius: "var(--radius-md)",
    background: "var(--surface-rail)",
    color: "var(--text-secondary)",
    fontSize: 12,
    cursor: "pointer",
  },
  taskPickerPrimaryButton: {
    border: "1px solid var(--accent-fill)",
    background: "var(--accent-tint)",
    color: "var(--accent)",
  },
  taskPickerDangerButton: {
    border:
      "1px solid color-mix(in srgb, var(--accent-danger) 42%, var(--border-subtle))",
    color: "var(--accent-danger)",
  },
  taskPickerEmpty: {
    minHeight: 150,
    display: "grid",
    placeItems: "center",
    padding: 18,
    border: "1px dashed var(--border-subtle)",
    borderRadius: "var(--radius-md)",
    color: "var(--text-secondary)",
    fontSize: 12,
    textAlign: "center",
  },
  nodeBody: {
    flex: 1,
    minHeight: 0,
    padding: 10,
    color: "var(--text-secondary)",
    fontSize: 13,
    lineHeight: 1.45,
    overflow: "auto",
  },
  boardBody: {
    flex: 1,
    minHeight: 0,
    position: "relative",
    padding: 0,
    overflow: "hidden",
  },
  noteBody: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    padding: 8,
    background:
      "color-mix(in srgb, var(--surface-raised) 88%, var(--surface-rail))",
  },
  noteTextarea: {
    width: "100%",
    minHeight: 0,
    resize: "none",
    padding: "7px 8px",
    border: "1px solid transparent",
    borderRadius: "var(--radius-md)",
    background: "var(--surface-rail)",
    color: "var(--text-primary)",
    font: "inherit",
    fontSize: 13,
    lineHeight: 1.45,
  },
  terminalBody: {
    flex: 1,
    minHeight: 0,
    padding: 0,
    overflow: "hidden",
    background: "var(--surface-sunken)",
  },
  terminalBodyWithTasks: {
    // Grid columns + overflow are set inline at the body div (they depend on the
    // collapsed/expanded state): terminal (1fr) + task column (44px / 224px).
    flex: 1,
    minHeight: 0,
    display: "grid",
    background: "var(--surface-sunken)",
    position: "relative",
  },
  shellTerminalBody: {
    flex: 1,
    minHeight: 0,
    display: "grid",
    gridTemplateRows: "minmax(0, 1fr)",
    background: "var(--surface-sunken)",
    position: "relative",
  },
  terminalBodyTaskContent: {
    minWidth: 0,
    minHeight: 0,
    height: "100%",
    display: "grid",
    gridTemplateRows: "minmax(0, 1fr)",
    overflow: "hidden",
  },
  terminalBodyTaskSidebar: {
    // Float the expanded list just OUTSIDE the node to the right so it never
    // shrinks the terminal (content keeps full width). This only shows because the
    // node card AND the terminal body are overflow:visible; the inner
    // terminalBodyTaskContent stays overflow:hidden so the terminal itself is still
    // clipped. (Earlier the body was overflow:hidden, which clipped this sidebar to
    // nothing — brightPixels 0.)
    // In-flow second column of the card (sized by the body grid), NOT a floating
    // slab. The card owns the rounding + shadow; this is just the right zone, set
    // off from the terminal by a single 1px divider. One flat step up in surface so
    // it reads as part of the same card, recessed from the live terminal.
    minWidth: 0,
    minHeight: 0,
    height: "100%",
    display: "flex",
    flexDirection: "column",
    gap: 9,
    padding: "11px 11px 12px 13px",
    borderLeft: "1px solid var(--border-subtle)",
    background: "var(--surface-rail)",
    color: "var(--text-secondary)",
    fontFamily: "var(--font-ui)",
    overflow: "hidden",
  },
  terminalBodyTaskRail: {
    // Collapsed affordance: a slim icon rail filling the card's 44px second column
    // (in-flow, not floated). Same surface + divider as the expanded panel.
    minWidth: 0,
    minHeight: 0,
    width: "100%",
    height: "100%",
    display: "grid",
    gridTemplateRows: "auto auto auto auto 1fr",
    justifyItems: "center",
    alignItems: "start",
    gap: 7,
    padding: "12px 6px",
    border: "none",
    borderLeft: "1px solid var(--border-subtle)",
    background: "transparent",
    color: "var(--text-tertiary)",
    fontFamily: "var(--font-ui)",
    cursor: "pointer",
    overflow: "hidden",
  },
  terminalBodyTaskRailText: {
    // Quiet toggle: the word stays for assistive tech, the strip shows the icon only.
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  },
  terminalBodyTaskRailCount: {
    minWidth: 16,
    height: 16,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--text-tertiary)",
    fontFamily: "var(--font-mono)",
    fontSize: 11,
    fontWeight: 400,
  },
  terminalBodyTaskRailMeta: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  },
  iconButtonSm: {
    width: 22,
    height: 22,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    border: "1px solid transparent",
    borderRadius: 6,
    background: "color-mix(in srgb, var(--surface-raised) 82%, transparent)",
    color: "var(--text-secondary)",
    cursor: "pointer",
  },
  terminalBodyTaskList: {
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    gap: 9,
    overflowY: "auto",
  },
  terminalBodyTaskRow: {
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: "12px minmax(0, 1fr)",
    gap: 8,
    alignItems: "start",
  },
  terminalBodyTaskMarker: {
    width: 8,
    height: 8,
    marginTop: 4,
    borderRadius: 2,
    border:
      "1px solid color-mix(in srgb, var(--accent-live) 70%, var(--border-subtle))",
    background: "color-mix(in srgb, var(--accent-live) 16%, transparent)",
  },
  terminalBodyTaskTitle: {
    minWidth: 0,
    color: "var(--text-primary)",
    fontSize: 12,
    fontWeight: 500,
    lineHeight: 1.25,
  },
  terminalBodyTaskEyebrow: {
    minWidth: 0,
    marginBottom: 2,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "color-mix(in srgb, var(--text-secondary) 70%, transparent)",
    fontSize: 11,
    fontWeight: 500,
  },
  liveTerminalBody: {
    flex: "1 1 auto",
    minHeight: 0,
    display: "grid",
    gridTemplateRows: "minmax(0, 1fr)",
  },
  liveTerminalOverlayPlaceholder: {
    height: "100%",
    minHeight: 0,
    background: "var(--surface-sunken)",
  },
  agentCockpit: {
    height: "100%",
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    background: "var(--surface-sunken)",
  },
  agentMissionPanel: {
    // Quiet look: the card shows the terminal; the workstream is one quiet line,
    // one hairline prompt row and a Details disclosure (plain label: value rows).
    position: "relative",
    zIndex: 2,
    flex: "0 0 auto",
    display: "grid",
    gap: 6,
    padding: "8px 12px",
    borderBottom: "1px solid var(--border-subtle)",
    background: "var(--surface-panel)",
  },
  agentMissionHeader: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    minWidth: 0,
    height: 20,
  },
  agentMissionLabel: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
  },
  agentMissionText: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-primary)",
    fontSize: 13,
    fontWeight: 400,
    lineHeight: "20px",
  },
  agentProviderGrid: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: 0,
  },
  agentDecisionRow: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: 0,
  },
  agentComposer: {
    display: "flex",
    alignItems: "center",
    gap: 2,
    minWidth: 0,
    height: 32,
    padding: "0 2px 0 0",
    border: "1px solid var(--border-default)",
    borderRadius: "var(--radius-md)",
    background: "transparent",
  },
  agentComposerInput: {
    flex: 1,
    minWidth: 0,
    height: 30,
    minHeight: 30,
    maxHeight: 30,
    resize: "none",
    padding: "6px 10px",
    border: "1px solid transparent",
    borderWidth: 0,
    borderRadius: "var(--radius-md)",
    background: "transparent",
    color: "var(--text-primary)",
    font: "inherit",
    fontSize: 12,
    lineHeight: "18px",
    overflow: "hidden",
  },
  agentComposerButton: {
    flex: "none",
    width: 26,
    height: 26,
    padding: 0,
    borderRadius: 7,
    border: "1px solid transparent",
    background: "transparent",
    color: "var(--text-secondary)",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
  },
  agentInputStrip: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: 0,
  },
  agentDetails: {
    display: "grid",
    gap: 4,
    color: "var(--text-secondary)",
    fontSize: 12,
  },
  agentDetailsSummary: {
    width: "fit-content",
    cursor: "pointer",
    color: "var(--text-tertiary)",
    fontSize: 12,
    userSelect: "none",
  },
  agentDetailsBody: {
    display: "grid",
    gap: 0,
    paddingTop: 4,
    maxHeight: 220,
    overflowY: "auto",
  },
  agentRunRecordRow: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: 0,
  },
  agentDecisionCell: {
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: "92px minmax(0, 1fr)",
    alignItems: "baseline",
    gap: 8,
    padding: "2px 0",
    border: "1px solid transparent",
    borderWidth: 0,
    background: "transparent",
  },
  agentProviderCell: {
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: "92px minmax(0, 1fr)",
    alignItems: "baseline",
    gap: 8,
    padding: "2px 0",
    border: "1px solid transparent",
    borderWidth: 0,
    background: "transparent",
  },
  agentProviderCellLabel: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-tertiary)",
    fontSize: 12,
  },
  agentProviderCellValue: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-secondary)",
    fontSize: 12,
  },
  agentStatusPill: {
    // Status word, quiet mono (no pill, no uppercase).
    flex: "none",
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: 0,
    border: "1px solid transparent",
    borderWidth: 0,
    background: "transparent",
    color: "var(--text-tertiary)",
    fontFamily: "var(--font-mono)",
    fontSize: 11,
  },
  agentTimeline: {
    display: "grid",
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    gap: 6,
  },
  agentEvent: {
    minWidth: 0,
    minHeight: 44,
    display: "grid",
    alignContent: "start",
    gap: 2,
    padding: "6px 7px",
    borderRadius: "var(--radius-md)",
    border: "1px solid transparent",
    background: "color-mix(in srgb, var(--surface-rail) 92%, transparent)",
  },
  agentEventTop: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    minWidth: 0,
  },
  agentEventKind: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--accent-live)",
    fontSize: 11,
    textTransform: "uppercase",
  },
  agentEventTime: {
    color: "var(--text-secondary)",
    fontSize: 11,
    flexShrink: 0,
  },
  agentEventLabel: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-primary)",
    fontSize: 11,
  },
  agentTerminalSlot: {
    position: "relative",
    zIndex: 1,
    flex: "1 1 auto",
    minHeight: 0,
    overflow: "hidden",
  },
  nativeTerminalPreview: {
    height: "100%",
    display: "grid",
    gridTemplateRows: "1fr auto",
    gap: 12,
    padding: 16,
    background: "#0e1317",
    color: "var(--terminal-fg)",
    cursor: "pointer",
  },
  nativeTerminalPreviewGrid: {
    display: "grid",
    alignContent: "start",
    gap: 8,
    padding: 12,
    border: "1px solid transparent",
    borderRadius: "var(--radius-md)",
    background:
      "linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), rgba(0,0,0,0.18)",
    backgroundSize: "28px 28px",
  },
  nativeTerminalPrompt: {
    display: "flex",
    alignItems: "center",
    gap: 9,
    minWidth: 0,
    fontFamily: "var(--font-mono)",
    fontSize: 13,
    color: "var(--terminal-fg)",
  },
  nativeTerminalPromptGlyph: {
    color: "var(--accent-live)",
  },
  nativeTerminalPath: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-secondary)",
  },
  nativeTerminalAction: {
    height: 32,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    border: "1px solid transparent",
    borderRadius: "var(--radius-md)",
    background: "var(--surface-raised)",
    color: "var(--text-primary)",
    fontFamily: "var(--font-ui)",
    fontSize: 12,
    cursor: "pointer",
  },
  terminalSummary: {
    height: "100%",
    overflow: "hidden",
    background: "#13181b",
    cursor: "pointer",
    userSelect: "none",
  },
  terminalSummaryContent: {
    height: "100%",
    display: "grid",
    gridTemplateRows: "1fr auto",
    gap: 12,
    padding: 14,
    color: "var(--terminal-fg)",
    transformOrigin: "top left",
    userSelect: "none",
  },
  terminalMiniSummaryContent: {
    height: "100%",
    display: "grid",
    gridTemplateRows: "1fr auto",
    gap: 8,
    padding: 10,
    color: "var(--terminal-fg)",
    transformOrigin: "top left",
    userSelect: "none",
  },
  terminalMiniTitle: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    alignSelf: "end",
    color: "var(--text-primary)",
    fontFamily: "var(--font-ui)",
    fontSize: 14,
    fontWeight: 500,
  },
  terminalMiniMeta: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-secondary)",
    fontFamily: "var(--font-mono)",
    fontSize: 11,
  },
  terminalMiniFooter: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    color: "var(--text-secondary)",
    fontFamily: "var(--font-ui)",
    fontSize: 11,
  },
  terminalSummaryPanel: {
    minHeight: 0,
    display: "grid",
    alignContent: "start",
    gap: 8,
    padding: 13,
    borderRadius: "var(--radius-md)",
    background: "rgba(255,255,255,0.025)",
    border: "1px solid transparent",
  },
  terminalSummaryTitle: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-primary)",
    fontFamily: "var(--font-ui)",
    fontSize: 14,
    fontWeight: 500,
  },
  terminalSummaryMeta: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-secondary)",
    fontFamily: "var(--font-mono)",
    fontSize: 12,
  },
  terminalSummaryCommand: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    minWidth: 0,
    marginTop: 6,
    paddingTop: 10,
    borderTop: "1px solid var(--border-subtle)",
    color: "var(--terminal-fg)",
    fontFamily: "var(--font-mono)",
    fontSize: 12,
  },
  terminalSummaryFooter: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    color: "var(--text-secondary)",
    fontFamily: "var(--font-ui)",
    fontSize: 11,
  },
  terminalMapPreview: {
    // Zoomed-out card body (quiet look): just the terminal text on the terminal
    // floor. Name, status and folder already sit in the card header above.
    height: "100%",
    display: "grid",
    gridTemplateRows: "auto 1fr auto",
    gap: 0,
    padding: "8px 12px",
    overflow: "hidden",
    background: "var(--terminal-bg)",
    color: "var(--terminal-fg)",
    cursor: "pointer",
    userSelect: "none",
  },
  terminalMapPreviewHeader: {
    display: "none",
  },
  terminalMapPreviewTitle: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-primary)",
    fontFamily: "var(--font-ui)",
    fontSize: 13,
    fontWeight: 500,
  },
  terminalMapPreviewMeta: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-secondary)",
    fontFamily: "var(--font-mono)",
    fontSize: 11,
  },
  terminalMapPreviewStatus: {
    minWidth: 0,
    color: "var(--text-secondary)",
    fontFamily: "var(--font-ui)",
    fontSize: 11,
    textTransform: "uppercase",
  },
  terminalMapPreviewBody: {
    minHeight: 0,
    display: "block",
    padding: 0,
    background: "transparent",
    overflow: "hidden",
  },
  terminalMapPreviewRow: {
    height: 8,
    display: "block",
    overflow: "hidden",
    whiteSpace: "pre",
    fontFamily: "var(--font-mono)",
    fontSize: 11,
    lineHeight: "8px",
    letterSpacing: 0,
  },
  terminalMapPreviewCell: {
    display: "inline",
  },
  terminalMapPreviewFooter: {
    display: "none",
  },
  closeButton: {
    border: "none",
    background: "transparent",
    color: "var(--text-secondary)",
    cursor: "pointer",
    fontFamily: "var(--font-ui)",
    fontSize: 14,
  },
  headerButton: {
    border: "1px solid transparent",
    background: "transparent",
    color: "var(--text-muted)",
    cursor: "pointer",
    fontFamily: "var(--font-ui)",
    fontSize: 12,
    height: 24,
    minWidth: 24,
    borderRadius: 7,
    padding: "0 5px",
    transition:
      "background var(--motion-fast), border-color var(--motion-fast), color var(--motion-fast)",
  },
  resizeHandle: {
    position: "absolute",
    zIndex: 8,
  },
  cornerHandle: {
    width: 12,
    height: 12,
    border: "1px solid transparent",
    borderRadius: 3,
    background: "var(--border-default)",
  },
  edgeHandle: {
    background: "transparent",
  },
  sizeBadge: {
    position: "absolute",
    right: 22,
    bottom: 5,
    zIndex: 7,
    padding: "2px 6px",
    borderRadius: 4,
    background: "var(--surface-base)",
    border: "1px solid var(--border-default)",
    color: "var(--text-secondary)",
    fontSize: 11,
    fontFamily: "var(--font-mono)",
    pointerEvents: "none",
  },
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    margin: -1,
    padding: 0,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
    border: 0,
  },
  projectZone: {
    position: "absolute",
    border: "1px solid var(--border-default)",
    borderRadius: 16,
    pointerEvents: "none",
  },
  projectZoneLabel: {
    position: "absolute",
    top: -26,
    left: 4,
    display: "flex",
    alignItems: "center",
    gap: 6,
    color: "var(--text-secondary)",
    fontFamily: "var(--font-ui)",
    fontSize: 12,
    whiteSpace: "nowrap",
  },
  minimap: {
    position: "absolute",
    right: 18,
    bottom: 70,
    zIndex: 20,
    width: 180,
    height: 110,
    overflow: "hidden",
    background: "var(--surface-base)",
    border: "1px solid var(--border-default)",
    borderRadius: 12,
    pointerEvents: "none",
  },
  empty: {
    position: "absolute",
    left: "50%",
    top: "50%",
    transform: "translate(-50%, -50%)",
    color: "var(--text-secondary)",
    fontSize: 13,
    textAlign: "center",
  },
};

const NODE_MIN_SIZE = {
  terminal: { width: 1180, height: 720 },
  preview: { width: 620, height: 420 },
  file: { width: 260, height: 120 },
  note: { width: 220, height: 120 },
  board: { width: 380, height: 280 },
};
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.2;
/** TF-230: one service event per press on a map card (what was pressed, what the app did). Never blocks the press. */
function recordCardPress(id: string, action: string, result: string) {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
  void import("@tauri-apps/api/core")
    .then(({ invoke }) => invoke("daemon_record_press", { id, action, result }))
    .catch(() => undefined);
}

const READABLE_TERMINAL_ZOOM = 1;
const FOCUS_TERMINAL_ZOOM = 1;
const MAP_TERMINAL_MAX_RENDER_SCALE = 2;
const MAP_LIVE_TERMINALS_ENABLED =
  (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
    ?.VITE_MAP_LIVE_TERMINALS !== "0";
// Viewport culling: keep the visible working set live while bounding renderer
// pressure on very large maps. Off-screen / over-cap nodes fall back to the
// cheap DOM snapshot preview.
// Inflate the visible rect (canvas-space px) so the one nearby warm node starts
// just before it scrolls into view, avoiding a blank flash on pan.
const CULL_OVERSCAN_PX = 400;
// Keep only the selected work surface fully live. More full WebKitGTK
// canvas/grid renderers make a busy multi-pane map feel sluggish; everything
// else uses the cheap DOM snapshot preview and warms when selected.
const MAX_LIVE_TERMINALS = 1;
// Max preview refresh rate per node (ms between flushes). A busy live terminal
// should not drive React map-state churn while the canvas itself is rendering.
const PREVIEW_THROTTLE_MS = 2000;

function mapTerminalRenderScaleForZoom(zoom: number) {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAP_TERMINAL_MAX_RENDER_SCALE, Math.max(1, zoom));
}

function workstreamLabel(provider?: string) {
  if (provider === "opencode") return "OpenCode";
  if (provider === "claude") return "Claude";
  if (provider === "shell") return "Shell";
  return "Codex";
}

function readableSnapshotText(snapshot?: GridSnapshot) {
  if (!snapshot?.cells.length) return undefined;
  const lines = snapshot.cells
    .map((row) =>
      row
        .map((cell) => (cell.c && cell.c !== "\u0000" ? cell.c : " "))
        .join("")
        .trimEnd(),
    )
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0);
  return lines.slice(-24).join("\n").slice(-1800) || undefined;
}

function shortEventTime(at: number) {
  return new Date(at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function shortRunId(runId?: string) {
  return runId ? runId.split("-").slice(-1)[0] : "pending";
}

function runTimestamp(at?: number) {
  return at
    ? new Date(at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "pending";
}

function activityAgo(at: number): string {
  if (!at) return "";
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.round(minutes / 60)}h`;
}

function TerminalBodyTaskSidebar({
  rows,
  testIdPrefix,
  ariaLabel,
  emptyText,
  recent,
  collapsed,
  onToggleCollapsed,
}: {
  rows: TerminalBodyTaskRow[];
  testIdPrefix: "canvas-terminal" | "canvas-agent";
  ariaLabel: string;
  emptyText: string;
  recent?: Array<{ text: string; at: number }>;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const progressItems: TaskLineupItem[] = rows.map((row) => ({
    id: row.id,
    content: row.task,
    status:
      row.state === "Done"
        ? "completed"
        : row.state === "Working"
          ? "in_progress"
          : "pending",
    source: "summary",
    updatedAt: 0,
  }));
  const stats = taskLineupStats(
    progressItems,
  );
  if (collapsed) {
    return (
      <button
        type="button"
        style={styles.terminalBodyTaskRail}
        data-testid={`${testIdPrefix}-task-rail`}
        aria-label={
          stats.total > 0
            ? `${ariaLabel}: ${stats.open} open, ${stats.done} done. Expand tasks.`
            : `${ariaLabel}: no task list captured for this run. Expand tasks.`
        }
        title={
          stats.total > 0
            ? `${stats.open} open · ${stats.done} done`
            : "No task list captured"
        }
        onClick={(event) => {
          event.stopPropagation();
          onToggleCollapsed();
        }}
        onMouseDown={(event) => event.stopPropagation()}
        onWheel={(event) => event.stopPropagation()}
      >
        <ListTodo size={14} strokeWidth={1.8} />
        <span style={styles.terminalBodyTaskRailText}>Tasks</span>
        {stats.total > 0 ? (
          <>
            <span style={styles.terminalBodyTaskRailCount}>{stats.total}</span>
            <span style={styles.terminalBodyTaskRailMeta}>
              {stats.open} open
            </span>
            <span style={styles.terminalBodyTaskRailMeta}>
              {stats.done} done
            </span>
          </>
        ) : (
          <span style={styles.terminalBodyTaskRailMeta}>No list</span>
        )}
      </button>
    );
  }

  return (
    <aside
      style={styles.terminalBodyTaskSidebar}
      data-testid={`${testIdPrefix}-task-sidebar`}
      aria-label={ariaLabel}
      onWheel={(event) => event.stopPropagation()}
    >
      <div style={styles.agentTaskHeader}>
        <span>Tasks</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <span>{rows.length > 0 ? rows.length : "No list"}</span>
          <button
            type="button"
            aria-label="Minimize tasks"
            title="Minimize tasks"
            style={styles.iconButtonSm}
            onClick={(event) => {
              event.stopPropagation();
              onToggleCollapsed();
            }}
          >
            <PanelRightClose size={13} strokeWidth={1.8} />
          </button>
        </span>
      </div>
      <TaskProgressBar items={progressItems} compact testId={`${testIdPrefix}-task-progress`} />
      {rows.length === 0 ? (
        recent && recent.length > 0 ? (
          <div
            data-testid={`${testIdPrefix}-recent`}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 5,
              minWidth: 0,
            }}
          >
            <div
              style={{
                color: "var(--text-tertiary)",
                fontSize: 11,
                textTransform: "uppercase",
                letterSpacing: 0,
              }}
            >
              Recent activity
            </div>
            {[...recent].reverse().map((entry, index) => (
              <div
                key={`${entry.at}-${index}`}
                title={entry.text}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 8,
                  minWidth: 0,
                  fontSize: 11,
                  color: "var(--text-secondary)",
                }}
              >
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {entry.text}
                </span>
                <span
                  style={{
                    flexShrink: 0,
                    color: "var(--text-tertiary)",
                    fontSize: 11,
                  }}
                >
                  {activityAgo(entry.at)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div
            data-testid={`${testIdPrefix}-task-empty`}
            style={{
              color: "var(--text-secondary)",
              fontSize: 11,
              lineHeight: 1.35,
            }}
          >
            {emptyText}
          </div>
        )
      ) : (
        <div style={styles.terminalBodyTaskList}>
          {rows.map((task) => {
            const done = task.state === "Done";
            return (
              <div
                key={task.id}
                style={{
                  ...styles.terminalBodyTaskRow,
                  opacity: done ? 0.62 : 1,
                }}
                data-testid={`${testIdPrefix}-task-row`}
                title={`${task.task} · ${task.state} · Next: ${task.next}`}
              >
                <span
                  style={{
                    ...styles.terminalBodyTaskMarker,
                    background: done
                      ? "var(--accent-live)"
                      : "color-mix(in srgb, var(--surface-rail) 90%, transparent)",
                  }}
                  aria-hidden="true"
                />
                <span style={{ minWidth: 0 }}>
                  {task.meta && (
                    <div style={styles.terminalBodyTaskEyebrow}>
                      {task.meta}
                    </div>
                  )}
                  <div
                    style={{
                      ...styles.terminalBodyTaskTitle,
                      color: done
                        ? "color-mix(in srgb, var(--text-secondary) 68%, transparent)"
                        : styles.terminalBodyTaskTitle.color,
                      textDecoration: done ? "line-through" : "none",
                      textDecorationThickness: done ? 1 : undefined,
                      textDecorationColor: done
                        ? "color-mix(in srgb, var(--text-tertiary) 48%, transparent)"
                        : undefined,
                    }}
                  >
                    {task.task}
                  </div>
                  <div
                    style={{
                      ...styles.agentTaskMeta,
                      textDecoration: done ? "line-through" : "none",
                      textDecorationThickness: done ? 1 : undefined,
                      textDecorationColor: done
                        ? "color-mix(in srgb, var(--text-tertiary) 42%, transparent)"
                        : undefined,
                    }}
                  >
                    <span data-testid={`${testIdPrefix}-task-state`}>
                      {task.state}
                    </span>
                    <span style={{ color: "var(--text-tertiary)" }}>·</span>
                    <span
                      style={styles.agentTaskNext}
                      data-testid={`${testIdPrefix}-task-next`}
                    >
                      Next: {task.next}
                    </span>
                  </div>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}

function currentLineupTaskRows(
  workstream: Tab["workstream"] | undefined,
  taskLineup: TaskLineupItem[] | undefined,
  summary: WorkstreamStatusSummary | undefined,
): TerminalBodyTaskRow[] {
  void workstream;
  void summary;
  if (taskLineup?.length) {
    return taskLineup.map((item) => ({
      id: item.id,
      task: item.content,
      state:
        item.status === "completed"
          ? "Done"
          : item.status === "in_progress"
            ? "Working"
            : item.status === "cancelled"
              ? "Cancelled"
              : "Not done",
      next: taskLineupNextLabel(item),
    }));
  }

  return [];
}

function recoveryPromptFor(workstream?: Tab["workstream"]) {
  return `Recover ${workstreamLabel(workstream?.provider)} agent: inspect the failure output, summarize the root cause, and propose the next command.`;
}

type ResizeDirection = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

function isDesktopNativeRuntime() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function snapTerminalPixel(
  value: number,
  nodeType: CanvasNode["type"],
  zoom: number,
) {
  return nodeType === "terminal" && zoom === 1 ? Math.round(value) : value;
}

function clampNodeSize(
  type: CanvasNode["type"],
  width: number,
  height: number,
) {
  const min = NODE_MIN_SIZE[type];
  return {
    width: Math.max(min.width, Math.round(width)),
    height: Math.max(min.height, Math.round(height)),
  };
}

function cursorForDirection(direction: ResizeDirection) {
  if (direction === "n" || direction === "s") return "ns-resize";
  if (direction === "e" || direction === "w") return "ew-resize";
  if (direction === "ne" || direction === "sw") return "nesw-resize";
  return "nwse-resize";
}

function handleStyle(direction: ResizeDirection): CSSProperties {
  const edge = 6;
  const corner = 14;
  const base = {
    ...styles.resizeHandle,
    cursor: cursorForDirection(direction),
  };

  if (direction === "n")
    return {
      ...base,
      ...styles.edgeHandle,
      left: corner,
      right: corner,
      top: -edge,
      height: edge * 2,
    };
  if (direction === "s")
    return {
      ...base,
      ...styles.edgeHandle,
      left: corner,
      right: corner,
      bottom: -edge,
      height: edge * 2,
    };
  if (direction === "e")
    return {
      ...base,
      ...styles.edgeHandle,
      top: corner,
      bottom: corner,
      right: -edge,
      width: edge * 2,
    };
  if (direction === "w")
    return {
      ...base,
      ...styles.edgeHandle,
      top: corner,
      bottom: corner,
      left: -edge,
      width: edge * 2,
    };
  if (direction === "ne")
    return {
      ...base,
      ...styles.cornerHandle,
      top: -corner / 2,
      right: -corner / 2,
    };
  if (direction === "nw")
    return {
      ...base,
      ...styles.cornerHandle,
      top: -corner / 2,
      left: -corner / 2,
    };
  if (direction === "se")
    return {
      ...base,
      ...styles.cornerHandle,
      bottom: -corner / 2,
      right: -corner / 2,
    };
  return {
    ...base,
    ...styles.cornerHandle,
    bottom: -corner / 2,
    left: -corner / 2,
  };
}

function nextNodePosition(count: number) {
  return {
    x: 120 + (count % 4) * 36,
    y: 90 + (count % 5) * 34,
  };
}

type TerminalPreviewEntry = {
  snapshot: GridSnapshot;
  updatedAt: number;
};

function TerminalMapPreview({
  title,
  meta,
  status,
  ptyCount,
  preview,
  onActivate,
  onOpen,
}: {
  title: string;
  meta?: string;
  status?: TerminalRuntimeStatus;
  ptyCount: number;
  preview?: TerminalPreviewEntry;
  onActivate: () => void;
  onOpen: () => void;
}) {
  const rows = snapshotPreviewRows(preview?.snapshot);
  const ageSeconds = preview
    ? Math.max(0, Math.round((Date.now() - preview.updatedAt) / 1000))
    : null;

  return (
    <div
      style={styles.terminalMapPreview}
      role="button"
      tabIndex={0}
      data-terminal-map-preview="state-shape"
      onMouseDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onActivate();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onActivate();
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        event.stopPropagation();
        onActivate();
      }}
    >
      <div style={styles.terminalMapPreviewHeader}>
        <div style={{ minWidth: 0 }}>
          <div style={styles.terminalMapPreviewTitle}>{title}</div>
          <div style={styles.terminalMapPreviewMeta}>{meta ?? "No cwd"}</div>
          {/* The work activity ("Now: …") is shown once, in the node status block below;
              repeating it here was the duplicate header the cockpit showed. (TC-033) */}
        </div>
        <div style={styles.terminalMapPreviewStatus}>{status ?? "stale"}</div>
      </div>
      <div style={styles.terminalMapPreviewBody} aria-hidden="true">
        {rows.map((row, rowIndex) => (
          <div key={rowIndex} style={styles.terminalMapPreviewRow}>
            {row.segments.map((segment, segmentIndex) => (
              <span
                key={segmentIndex}
                style={{
                  ...styles.terminalMapPreviewCell,
                  color: segment.color,
                  opacity: segment.active ? 0.95 : 0.28,
                }}
              >
                {segment.text}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div style={styles.terminalMapPreviewFooter}>
        <span>
          {preview
            ? `${preview.snapshot.cols}x${preview.snapshot.rows}`
            : "waiting"}
        </span>
        <span>
          {ageSeconds === null ? `${ptyCount} PTY` : `${ageSeconds}s ago`}
        </span>
      </div>
    </div>
  );
}

function CanvasNodeViewImpl({
  node,
  live,
  terminalOverlayRoot,
  focusNode,
  terminalPreview,
  onTerminalSnapshot,
  onOpenNodeLabelMenu,
  onPanStart,
}: {
  node: CanvasNode;
  // Whether this terminal node mounts a full live renderer. When false (off
  // screen / over the live cap) it shows the cheap snapshot preview instead.
  // Computed once per render by the parent live-node set.
  live: boolean;
  terminalOverlayRoot: HTMLDivElement | null;
  focusNode: (node: CanvasNode, zoom: number) => void;
  terminalPreview?: TerminalPreviewEntry;
  onTerminalSnapshot: (nodeId: string, snapshot: GridSnapshot) => void;
  onOpenNodeLabelMenu: (nodeId: string, event: React.MouseEvent) => void;
  onPanStart: (event: React.MouseEvent) => void;
}) {
  const groups = useWorkspaceStore((state) => state.groups);
  const selectedNodeId = useWorkspaceStore(
    (state) => state.canvasState.selectedNodeId,
  );
  const storedSelectedNodeIds = useWorkspaceStore(
    (state) => state.canvasState.selectedNodeIds,
  );
  const zoom = useWorkspaceStore((state) => state.canvasState.viewport.zoom);
  const viewportX = useWorkspaceStore((state) => state.canvasState.viewport.x);
  const viewportY = useWorkspaceStore((state) => state.canvasState.viewport.y);
  const updateCanvasNode = useWorkspaceStore((state) => state.updateCanvasNode);
  const renameCanvasNode = useWorkspaceStore((state) => state.renameCanvasNode);
  const moveCanvasNodes = useWorkspaceStore((state) => state.moveCanvasNodes);
  const removeCanvasNode = useWorkspaceStore((state) => state.removeCanvasNode);
  const closeTerminalSession = useWorkspaceStore(
    (state) => state.closeTerminalSession,
  );
  const closePane = useWorkspaceStore((state) => state.closePane);
  const updatePreviewPaneUrl = useWorkspaceStore(
    (state) => state.updatePreviewPaneUrl,
  );
  const selectCanvasNode = useWorkspaceStore((state) => state.selectCanvasNode);
  const selectCanvasNodes = useWorkspaceStore(
    (state) => state.selectCanvasNodes,
  );
  const setActiveTab = useWorkspaceStore((state) => state.setActiveTab);
  const setActivePane = useWorkspaceStore((state) => state.setActivePane);
  const setActiveTerminal = useWorkspaceStore(
    (state) => state.setActiveTerminal,
  );
  const setWorkspaceMode = useWorkspaceStore((state) => state.setWorkspaceMode);
  const workspaceProjectRoot = useWorkspaceStore((state) => state.projectRoot);
  const terminalRendererMode = useWorkspaceStore(
    (state) => state.workspaceUiState.terminalRendererMode,
  );
  const dragRef = useRef<{
    x: number;
    y: number;
    nodeX: number;
    nodeY: number;
    lastDeltaX: number;
    lastDeltaY: number;
  } | null>(null);
  const resizeRef = useRef<{
    pointerX: number;
    pointerY: number;
    nodeX: number;
    nodeY: number;
    width: number;
    height: number;
    direction: ResizeDirection;
  } | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const terminalBodyRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const [isResizing, setIsResizing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(node.title);
  const [operatorDraft, setOperatorDraft] = useState("");
  const [taskPickerOpen, setTaskPickerOpen] = useState(false);
  const [taskPickerQuery, setTaskPickerQuery] = useState("");
  const [manualTaskId, setManualTaskId] = useState(
    node.taskBinding?.taskId ?? "",
  );
  const [terminalOverlayBounds, setTerminalOverlayBounds] =
    useState<TerminalOverlayBounds | null>(null);
  const [connectionGeneration, setConnectionGeneration] = useState(0);
  const [connectedTerminalId, setConnectedTerminalId] = useState<string | null>(
    null,
  );
  // Outcome of the last "Connect terminal" click. Previously every reconnect
  // failure went to console.warn, so the button looked inert while it had in
  // fact refused (or worse, collided with a live agent). Surfaced in the card.
  const [canvasNotice, setCanvasNotice] = useState<string | null>(null);
  const selectedNodeIds =
    storedSelectedNodeIds ?? (selectedNodeId ? [selectedNodeId] : []);
  const selected =
    selectedNodeIds.includes(node.id) || selectedNodeId === node.id;
  const labelColor = node.type === "terminal" ? node.labelColor : undefined;
  const labelStatusBlockStyle: CSSProperties | undefined = labelColor
    ? {
        // Quiet look: the label colour is a 2px edge on the name row, not a tinted box.
        paddingLeft: 8,
        backgroundImage: `linear-gradient(90deg, color-mix(in srgb, ${labelColor} 100%, transparent) 0 2px, transparent 2px)`,
      }
    : undefined;
  // Below readable zoom, show the cheap character preview. At readable zoom,
  // the parent live set decides whether the full renderer should mount.
  const connectionActive = connectedTerminalId !== null;
  const showTerminalPreview =
    node.type === "terminal" &&
    zoom < READABLE_TERMINAL_ZOOM &&
    !connectionActive;
  // A blank placeholder card must not start a shell just because it is selected
  // (Noam 2026-10-27, "this terminal was opened for no reason"): it waits for Start terminal.
  const tabUnstarted = useWorkspaceStore((state) =>
    node.terminalTabId
      ? state.tabs.find((tab) => tab.id === node.terminalTabId)?.unstarted === true
      : false,
  );
  const shouldMountTerminal =
    node.type === "terminal" &&
    (live || connectionActive) &&
    !tabUnstarted &&
    !showTerminalPreview;
  const shouldOverlayTerminal =
    shouldMountTerminal && selected && terminalOverlayRoot !== null;

  const syncTerminalOverlayBounds = useCallback(() => {
    const body = terminalBodyRef.current;
    const root = terminalOverlayRoot;
    if (!body || !root || !shouldOverlayTerminal) {
      setTerminalOverlayBounds(null);
      return;
    }
    const bodyRect = body.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    // Quantise to whole pixels: the card is CSS-scaled, so raw rects carry
    // sub-pixel noise that would re-place (and re-measure) the overlay on every
    // frame - a resize storm the terminal renders as jitter.
    const next: TerminalOverlayBounds = {
      left: Math.round(bodyRect.left - rootRect.left),
      top: Math.round(bodyRect.top - rootRect.top),
      width: Math.round(bodyRect.width),
      height: Math.round(bodyRect.height),
    };
    setTerminalOverlayBounds((current) => {
      if (
        current &&
        Math.abs(current.left - next.left) < 0.5 &&
        Math.abs(current.top - next.top) < 0.5 &&
        Math.abs(current.width - next.width) < 0.5 &&
        Math.abs(current.height - next.height) < 0.5
      ) {
        return current;
      }
      return next;
    });
  }, [shouldOverlayTerminal, terminalOverlayRoot]);

  useEffect(() => {
    if (!shouldOverlayTerminal) {
      setTerminalOverlayBounds(null);
      return;
    }
    const frame = requestAnimationFrame(syncTerminalOverlayBounds);
    const body = terminalBodyRef.current;
    const root = terminalOverlayRoot;
    const observer =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(syncTerminalOverlayBounds)
        : null;
    if (body) observer?.observe(body);
    if (root) observer?.observe(root);
    window.addEventListener("resize", syncTerminalOverlayBounds);
    window.addEventListener("scroll", syncTerminalOverlayBounds, true);
    window.addEventListener(
      "termfleet-map-terminal-overlay-sync",
      syncTerminalOverlayBounds,
    );
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", syncTerminalOverlayBounds);
      window.removeEventListener("scroll", syncTerminalOverlayBounds, true);
      window.removeEventListener(
        "termfleet-map-terminal-overlay-sync",
        syncTerminalOverlayBounds,
      );
    };
  }, [
    node.height,
    node.width,
    node.x,
    node.y,
    selected,
    shouldOverlayTerminal,
    syncTerminalOverlayBounds,
    terminalOverlayRoot,
    zoom,
    viewportX,
    viewportY,
  ]);

  useEffect(() => {
    if (!renaming) return;
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
  }, [renaming]);

  const onMouseDown = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const currentCanvasState = useWorkspaceStore.getState().canvasState;
      const currentSelectedNodeIds =
        currentCanvasState.selectedNodeIds ??
        (currentCanvasState.selectedNodeId
          ? [currentCanvasState.selectedNodeId]
          : []);
      const clearSelectedPreviewOnClick =
        node.type === "preview" &&
        currentSelectedNodeIds.length === 1 &&
        currentSelectedNodeIds[0] === node.id &&
        !event.shiftKey &&
        !event.metaKey &&
        !event.ctrlKey;
      if (event.shiftKey || event.metaKey || event.ctrlKey) {
        const nextIds = currentSelectedNodeIds.includes(node.id)
          ? currentSelectedNodeIds.filter((id) => id !== node.id)
          : [...currentSelectedNodeIds, node.id];
        selectCanvasNodes(nextIds.length > 0 ? nextIds : [node.id]);
      } else if (!currentSelectedNodeIds.includes(node.id)) {
        selectCanvasNode(node.id);
      }
      const dragIds =
        currentSelectedNodeIds.includes(node.id) &&
        currentSelectedNodeIds.length > 1
          ? currentSelectedNodeIds
          : [node.id];
      dragRef.current = {
        x: event.clientX,
        y: event.clientY,
        nodeX: node.x,
        nodeY: node.y,
        lastDeltaX: 0,
        lastDeltaY: 0,
      };
      let moved = false;
      // TF-015: every mousemove used to commit a store update, re-rendering the
      // map, sidebar and headers. When a software repaint ran long, those updates
      // queued up and the card trailed the pointer. Apply at most one move per
      // frame, always with the newest pointer position.
      let pendingPointer: { clientX: number; clientY: number } | null = null;
      let moveFrame = 0;

      function applyPendingMove() {
        moveFrame = 0;
        const drag = dragRef.current;
        const pointer = pendingPointer;
        pendingPointer = null;
        if (!drag || !pointer) return;
        const nextX = drag.nodeX + (pointer.clientX - drag.x) / zoom;
        const nextY = drag.nodeY + (pointer.clientY - drag.y) / zoom;
        const totalDeltaX = snapTerminalPixel(nextX, node.type, zoom) - node.x;
        const totalDeltaY = snapTerminalPixel(nextY, node.type, zoom) - node.y;
        if (totalDeltaX === drag.lastDeltaX && totalDeltaY === drag.lastDeltaY) return;
        moveCanvasNodes(dragIds, {
          x: totalDeltaX - drag.lastDeltaX,
          y: totalDeltaY - drag.lastDeltaY,
        });
        drag.lastDeltaX = totalDeltaX;
        drag.lastDeltaY = totalDeltaY;
      }

      function onMouseMove(moveEvent: MouseEvent) {
        const drag = dragRef.current;
        if (!drag) return;
        if (
          Math.abs(moveEvent.clientX - drag.x) > 3 ||
          Math.abs(moveEvent.clientY - drag.y) > 3
        ) {
          moved = true;
        }
        pendingPointer = { clientX: moveEvent.clientX, clientY: moveEvent.clientY };
        if (!moveFrame) moveFrame = window.requestAnimationFrame(applyPendingMove);
      }

      function onMouseUp() {
        // Land exactly where the pointer was released.
        if (moveFrame) window.cancelAnimationFrame(moveFrame);
        applyPendingMove();
        dragRef.current = null;
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
        if (clearSelectedPreviewOnClick && !moved) {
          selectCanvasNodes([]);
        }
      }

      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [
      moveCanvasNodes,
      node.id,
      node.type,
      node.x,
      node.y,
      selectCanvasNode,
      selectCanvasNodes,
      selectedNodeIds,
      zoom,
    ],
  );

  const onResizeMouseDown = useCallback(
    (event: React.MouseEvent, direction: ResizeDirection) => {
      event.preventDefault();
      event.stopPropagation();
      selectCanvasNode(node.id);
      setIsResizing(true);
      resizeRef.current = {
        pointerX: event.clientX,
        pointerY: event.clientY,
        nodeX: node.x,
        nodeY: node.y,
        width: node.width,
        height: node.height,
        direction,
      };

      function onMouseMove(moveEvent: MouseEvent) {
        const resize = resizeRef.current;
        if (!resize) return;
        const deltaX = (moveEvent.clientX - resize.pointerX) / zoom;
        const deltaY = (moveEvent.clientY - resize.pointerY) / zoom;
        const affectsWest = resize.direction.includes("w");
        const affectsEast = resize.direction.includes("e");
        const affectsNorth = resize.direction.includes("n");
        const affectsSouth = resize.direction.includes("s");

        const rawWidth =
          resize.width +
          (affectsEast ? deltaX : 0) -
          (affectsWest ? deltaX : 0);
        const rawHeight =
          resize.height +
          (affectsSouth ? deltaY : 0) -
          (affectsNorth ? deltaY : 0);
        const next = clampNodeSize(node.type, rawWidth, rawHeight);

        updateCanvasNode(node.id, {
          ...next,
          userSized: true,
          x: snapTerminalPixel(
            affectsWest
              ? resize.nodeX + resize.width - next.width
              : resize.nodeX,
            node.type,
            zoom,
          ),
          y: snapTerminalPixel(
            affectsNorth
              ? resize.nodeY + resize.height - next.height
              : resize.nodeY,
            node.type,
            zoom,
          ),
        }, "resize");
      }

      function onMouseUp() {
        resizeRef.current = null;
        setIsResizing(false);
        document.body.classList.remove("no-select");
        document.body.style.cursor = "";
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
      }

      document.body.classList.add("no-select");
      document.body.style.cursor = cursorForDirection(direction);
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [
      node.height,
      node.id,
      node.type,
      node.width,
      node.x,
      node.y,
      selectCanvasNode,
      updateCanvasNode,
      zoom,
    ],
  );

  const onRename = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setRenameDraft(node.title);
      setRenaming(true);
    },
    [node.title],
  );

  const commitRename = useCallback(() => {
    renameCanvasNode(node.id, renameDraft);
    setRenaming(false);
  }, [node.id, renameCanvasNode, renameDraft]);

  const cancelRename = useCallback(() => {
    setRenameDraft(node.title);
    setRenaming(false);
  }, [node.title]);

  const renameEditor = (
    <input
      ref={renameInputRef}
      aria-label={`Rename ${node.type}`}
      data-testid={
        node.type === "terminal"
          ? "canvas-terminal-rename-input"
          : "canvas-node-rename-input"
      }
      dir="auto"
      style={styles.renameInput}
      value={renameDraft}
      onChange={(event) => setRenameDraft(event.target.value)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onBlur={commitRename}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          commitRename();
        } else if (event.key === "Escape") {
          event.preventDefault();
          cancelRename();
        }
      }}
    />
  );

  // Subscribe only to this node's tab. Subscribing to the whole tabs array made
  // every map node re-render whenever any pane emitted output or status.
  const restoredNodeCwd =
    node.terminalCwd ?? (node as CanvasNode & { cwd?: string }).cwd;
  const restoredNodePaneId = node.id.startsWith("recovered-pane-")
    ? node.id.slice("recovered-pane-".length)
    : node.id;
  const restoredNodePaneIds = new Set([
    node.id,
    restoredNodePaneId,
    node.linkedTerminalPaneId,
  ].filter((value): value is string => Boolean(value)));
  const linkedTab = useWorkspaceStore((state) =>
    state.tabs.find(
      (tab) =>
        tab.terminals.some((terminal) => restoredNodePaneIds.has(terminal.paneId)),
    ) ??
    (node.terminalTabId
      ? state.tabs.find((tab) => tab.id === node.terminalTabId)
      : undefined)
  );
  const panelColor = labelColor ?? linkedTab?.color;
  const linkedProject = projectForTab(linkedTab, groups);
  const projectEmoji = linkedProject?.emoji;
  const workstream = linkedTab?.workstream;
  const terminalRoot = restoredNodeCwd ?? linkedTab?.initialCwd;
  const taskRoot =
    linkedProject?.projectRoot ??
    terminalRoot ??
    workstream?.gitRoot ??
    workstream?.cwd ??
    workspaceProjectRoot;
  const normalizedTaskRoot = taskRoot?.replace(/\/+$/, "");
  const tasksByRoot = useMasterPlanTasks([normalizedTaskRoot]);
  const rootTasks = normalizedTaskRoot
    ? (tasksByRoot[normalizedTaskRoot] ?? [])
    : [];
  const taskOptions = useMemo(
    () => visibleTaskOptions(rootTasks, taskPickerQuery),
    [rootTasks, taskPickerQuery],
  );
  const taskPlanPath = normalizedTaskRoot
    ? masterPlanPath(normalizedTaskRoot)
    : "No project root";
  const terminalTabId = linkedTab?.id ?? `canvas-${node.id}`;
  // The map node MUST share the tab's active pane identity. Terminal.tsx derives
  // runtimeSessionId = `terminal-${tabId}-${paneId}`, so the map node and the split
  // pane only attach to the SAME daemon PTY when they agree on this paneId. The map
  // and split views are mutually exclusive (workspaceMode is canvas xor split, and
  // WorkspaceSurface mounts only one), so they never compete over the session at the
  // same time — sharing the id is exactly what lets switching between map and split
  // reattach to the live shell instead of minting a fresh one (the terminal-reset
  // regression). The `node.id` fallback is the LAST resort (a node with no live
  // tab); before it, prefer any pane the tab already owns, because spawning
  // against `node.id` (`terminal-map-<tabId>`) mints a SEPARATE daemon PTY from
  // the split's `terminal-<tabId>-<activePaneId>` — that orphan shell is the
  // "extra line on the map" that accrues across map↔split switches.
  // Resolve the pane represented by this map card, not whichever pane happened
  // to be active in the tab. A card can represent an inactive split pane; using
  // activePaneId here makes Connect attach to a different terminal.
  const linkedTerminal =
    linkedTab?.terminals.find((terminal) => terminal.id === node.terminalPtyId) ??
    linkedTab?.terminals.find((terminal) => terminal.paneId === node.linkedTerminalPaneId) ??
    linkedTab?.terminals.find((terminal) => terminal.paneId === node.id) ??
    linkedTab?.terminals.find((terminal) => restoredNodePaneIds.has(terminal.paneId)) ??
    (linkedTab?.terminals.length === 1 ? linkedTab.terminals[0] : undefined);
  // A single-pane tab records its one pane in the split layout. When the card has no
  // pane link of its own (Ctrl+Z restores a tab with its terminal list emptied), that
  // recorded pane IS this card's terminal; inventing one from the card id split the
  // map and split views onto different terminals.
  const singleLayoutPaneId =
    linkedTab?.splitLayout?.type === "terminal" ? linkedTab.splitLayout.id : undefined;
  const exactNodePaneId =
    node.linkedTerminalPaneId ??
    (restoredNodePaneId !== node.id ? restoredNodePaneId : undefined) ??
    singleLayoutPaneId ??
    node.id;
  const terminalPaneId =
    linkedTerminal?.paneId ?? exactNodePaneId;
  // Resolve the live PTY id only for this exact pane; never borrow another
  // terminal from the same project when this card's identity is missing.
  const linkedTerminalId = linkedTerminal?.id;
  const isAgentTerminal =
    workstream?.kind === "agent" ||
    Boolean(linkedTerminal?.agentProvider && linkedTerminal.agentProvider !== "shell");
  const liveTerminalRoot = useWorkspaceStore((state) =>
    linkedTerminalId ? state.liveCwds[linkedTerminalId] : undefined,
  );
  const terminalGitRoot = useWorkspaceStore((state) =>
    linkedTerminalId ? state.liveGitRoots[linkedTerminalId] : undefined,
  );
  const activateTerminalNode = useCallback(() => {
    selectCanvasNode(node.id);
    if (node.type === "terminal") {
      setActiveTab(terminalTabId);
      setActivePane(terminalTabId, terminalPaneId);
      setActiveTerminal(
        linkedTerminalId ?? `terminal-${terminalTabId}-${terminalPaneId}`,
      );
    }
    if (node.type === "terminal" && zoom < READABLE_TERMINAL_ZOOM) {
      focusNode(node, FOCUS_TERMINAL_ZOOM);
    }
  }, [
    focusNode,
    linkedTerminalId,
    node,
    selectCanvasNode,
    setActivePane,
    setActiveTab,
    setActiveTerminal,
    terminalPaneId,
    terminalTabId,
    zoom,
  ]);
  const terminalActivity =
    linkedTerminal?.durableActivity?.title ?? linkedTerminal?.currentActivity;
  const terminalWorkstreamAskText =
    workstream?.kind === "agent"
      ? [workstream.prompt, workstream.mission, workstream.taskLine?.text]
          .map((value) => value?.replace(/\s+/g, " ").trim())
          .find(
            (value) =>
              Boolean(value) &&
              !/^(?:Task|Goal|Context|Activity) not captured(?: for this pane)?$/i.test(
                value ?? "",
              ),
          )
      : undefined;
  const terminalWorkstreamAsk: TerminalMainUserAsk | undefined =
    terminalWorkstreamAskText
      ? {
          text: terminalWorkstreamAskText,
          source: "workstream",
          updatedAt:
            workstream?.activityUpdatedAt ??
            workstream?.taskLine?.capturedAt ??
            Date.now(),
        }
      : undefined;
  const terminalStoredMainUserAskApplies = Boolean(
    linkedTerminal?.mainUserAsk &&
    (!linkedTerminal.mainUserAsk.runId ||
      !linkedTerminal.activeRunId ||
      linkedTerminal.mainUserAsk.runId === linkedTerminal.activeRunId ||
      linkedTerminal.mainUserAsk.source === "status-sidecar"),
  );
  // Prefer the live cwd (polled from the PTY) over the initial cwd so the
  // breadcrumb tracks `cd`/`z`; falls back to the spawn cwd before the first poll.
  const resolvedTerminalRoot = liveTerminalRoot ?? terminalRoot;
  // The git toplevel of the live cwd — the authoritative project boundary used to
  // name the workspace pill when the stored project root is a shallow category
  // folder. Prefer the per-terminal resolved root, then the agent workstream's.
  const resolvedTerminalGitRoot = terminalGitRoot || workstream?.gitRoot || undefined;
  // Title a terminal node by what it actually points at: a named project wins,
  // otherwise the current directory's name (tracks cd/z via liveTerminalRoot).
  // A manual rename (title differs from the default) is respected.
  const terminalTitle = workspaceLabelFor({
    project: linkedProject,
    cwd: resolvedTerminalRoot,
    gitRoot: resolvedTerminalGitRoot,
    tabTitle: linkedTab?.title,
    nodeTitle: node.title,
  });
  // Agent panes receive their authoritative sidecar summary on the tab workstream;
  // shell panes keep it on the terminal. The map must read the same pane-owned
  // source as SplitPane or it renders "Goal not captured" after a successful poll.
  const terminalStatusSummaryCandidates = [
    linkedTerminal?.statusSummary,
    linkedTab?.terminals.length === 1 ? workstream?.statusSummary : undefined,
  ].filter((summary): summary is WorkstreamStatusSummary => Boolean(summary));
  const capturedSummaryGoalAccepted = (summary: WorkstreamStatusSummary) => {
    const goal = summary.mainTask?.trim() ?? "";
    const qualityInput = summary.mainTaskSource === "opening-request" && goal.endsWith("?")
      ? `${goal.slice(0, -1)}.`
      : goal;
    if (
      summary.mainTaskSource === "opening-request" &&
      goal.length <= 220 &&
      goal.split(/\s+/).filter(Boolean).length >= 8 &&
      !isMetaOpeningRequest(goal) &&
      !/[…]$/.test(goal)
    ) return true;
    return qualityCheckGoalLabel(qualityInput, {
      allowAboutWhatVoice: true,
      allowTrustedAboutWhat: summary.mainTaskSource === "about-what",
      maxLength:
        summary.mainTaskSource === "opening-request" ||
        summary.mainTaskSource === "user-prompt" ? 220 : 150,
    }).ok;
  };
  const terminalStatusSummary = terminalStatusSummaryCandidates[0];
  const terminalStatusGoalSummary = terminalStatusSummaryCandidates.find(
    (summary) => capturedSummaryGoalAccepted(summary),
  );
  const terminalSummaryHasAboutWhat = /^\$about-what$/i.test(
    terminalStatusGoalSummary?.userTask?.trim() ?? "",
  );
  const terminalAboutWhatText =
    terminalSummaryHasAboutWhat &&
           terminalStatusGoalSummary?.mainTaskSource === "plan-explanation" &&
           qualityCheckGoalLabel(terminalStatusGoalSummary.mainTask, {
            allowAboutWhatVoice: true,
            allowTrustedAboutWhat: true,
            maxLength: 150,
          }).ok
          ? terminalStatusGoalSummary.mainTask
      : undefined;
  const terminalStatusSummaryIsWorkstream =
    terminalStatusSummary === workstream?.statusSummary;
  // The pane can switch agents after launch; tab workstream metadata describes
  // the original launch and must not override this exact pane's current provider.
  const terminalAgentProvider =
    linkedTerminal?.agentProvider ??
    linkedTerminal?.statusSummary?.provider ??
    workstream?.provider ??
    terminalStatusSummary?.provider;
  const terminalAgentLabel = agentProviderIdentity(terminalAgentProvider);
  const terminalBranch = workstream?.gitBranch?.trim() || undefined;
  const directlyBoundTask = node.taskBinding
    ? rootTasks.find(
        (task) =>
          task.id.toLowerCase() === node.taskBinding?.taskId.toLowerCase(),
      )
    : undefined;

  const terminalExtractedSummary = getDisplaySummary(
    {
      mission: workstream?.mission ?? "Terminal",
      prompt: workstream?.prompt,
      userTask:
        (terminalStoredMainUserAskApplies
          ? linkedTerminal?.mainUserAsk?.text
          : undefined) ?? terminalWorkstreamAskText,
      provider:
        terminalAgentProvider ?? "shell",
      status:
        linkedTerminal?.status === "failed"
          ? "failed"
          : linkedTerminal?.status === "exited"
            ? "done"
            : linkedTerminal?.status === "running" ||
                linkedTerminal?.status === "reconnected"
              ? "running"
              : "ready",
      cwd: liveTerminalRoot,
      cwdLabel: pathTail(liveTerminalRoot),
      currentActivity: terminalActivity,
      terminalOutput: linkedTerminal?.terminalOutput,
      terminalVisibleText: linkedTerminal?.terminalVisibleText,
    },
    terminalStatusSummary,
  );
  const purposeTaskLineup = visibleTaskLineup(
    linkedTerminal?.taskLineup ?? workstream?.taskLineup,
    linkedTerminal?.activeRunId,
  );
  const previewVisibleText = readableSnapshotText(terminalPreview?.snapshot);
  const terminalVisibleText =
    previewVisibleText &&
    (!linkedTerminal?.terminalVisibleTextUpdatedAt ||
      (terminalPreview?.updatedAt ?? 0) >=
        linkedTerminal.terminalVisibleTextUpdatedAt)
      ? previewVisibleText
      : (linkedTerminal?.terminalVisibleText ?? previewVisibleText);
  const terminalPurposeOutput =
    terminalVisibleText || linkedTerminal?.terminalOutput || "";
  const terminalPurpose = terminalPurposeFromContext({
    stored: linkedTerminal?.purpose,
    workstreamTitle: linkedTerminal
      ? undefined
      : workstream?.prompt ?? workstream?.mission ?? workstream?.taskLine?.text,
    activeTaskTitle:
      purposeTaskLineup.find((item) => item.status === "in_progress")
        ?.content ?? purposeTaskLineup[0]?.content,
    terminalOutput:
      !linkedTerminal?.durableActivity ||
      /\bWorking\s+\(|\bImplement this plan\?|\bpress enter to confirm\b|\benter to select\b|\bcodex\s+resume\s+[0-9a-f-]{20,}|\bbackground terminal running\b|\b(?:systemctl|\.service|Loaded:\s+loaded|transient\/run-|--user|Hermes Desktop is running)\b/i.test(
        terminalPurposeOutput,
      )
        ? terminalPurposeOutput
        : undefined,
  });
  const terminalOutputClosedRaw = terminalOutputClosesTaskLineup(
    linkedTerminal?.terminalOutput,
  );
  const terminalWaitingForOperator =
    terminalExtractedSummary?.status === "waiting" &&
    terminalExtractedSummary.now === "Waiting for operator selection";
  const terminalAtReadyPrompt = terminalTextLooksReadyPrompt(
    linkedTerminal?.terminalVisibleText,
  );
  // A command label that stopped being refreshed has latched, not carried on running —
  // see durableActivityIsLive.
  const terminalActivityLive = durableActivityIsLive(
    linkedTerminal?.durableActivity,
  );
  const terminalHasConcreteVisibleSummary = Boolean(
    terminalExtractedSummary?.provider === "shell" &&
    terminalExtractedSummary.confidence === "high" &&
    /^(?:Playwright test|Running daily regression hunt|Running Yahav scrape)$/i.test(
      terminalExtractedSummary.task,
    ),
  );
  const terminalDurableActivityUsable = Boolean(
    linkedTerminal?.durableActivity && terminalActivityLive,
  );
  const terminalOutputClosed =
    terminalOutputClosedRaw &&
    !terminalDurableActivityUsable &&
    !terminalHasConcreteVisibleSummary &&
    !purposeTaskLineup.some((item) => item.source === "todo-write") &&
    !directlyBoundTask &&
    !node.taskBinding;
  const terminalReadyPromptCloses =
    terminalAtReadyPrompt &&
    !terminalActivityLive &&
    !terminalHasConcreteVisibleSummary &&
    !purposeTaskLineup.some((item) => item.source === "todo-write");
  const terminalClosedSummary: WorkstreamStatusSummary | null =
    terminalOutputClosed || terminalReadyPromptCloses
      ? {
          ...(terminalExtractedSummary ?? {}),
          task: "Idle",
          path:
            liveTerminalRoot ??
            pathTail(liveTerminalRoot) ??
            "workspace path unknown",
          now: "Idle",
          status: "idle",
          provider: "shell",
          confidence: "high",
          tasksFromTodoWrite: false,
        }
      : null;
  const terminalDisplaySummaryBaseRaw = terminalClosedSummary
    ? terminalClosedSummary
    : terminalDurableActivityUsable && linkedTerminal?.durableActivity
      ? summaryFromDurableActivity(
          linkedTerminal.durableActivity,
          liveTerminalRoot ??
            pathTail(liveTerminalRoot) ??
            "workspace path unknown",
          terminalExtractedSummary,
          undefined,
        )
      : normalizePersistedShellSummary(
          terminalExtractedSummary,
          liveTerminalRoot ??
            pathTail(liveTerminalRoot) ??
            "workspace path unknown",
          terminalPurpose,
        );
  const terminalDisplaySummaryBase = terminalDisplaySummaryBaseRaw;
  // The agent's real task list (sidecar) wins the title/now over heuristic
  // inference — see preferRealTaskSummary. (TC-033)
  // No real task → show the clean activity description ONLY while a command is actually
  // running (e.g. "building TypeScript and Vite production bundle"). A finished/stale
  // command (idle/success/error) must NOT linger as the title — fall to a clean status
  // word instead. The reliable "what's it working on" comes from the agent's TaskCreate
  // list; activity inference is a best-effort live indicator only. (TC-033)
  const terminalNeutralTitle =
    terminalDisplaySummaryBase.status === "working"
      ? neutralHeaderTitle(linkedTerminal?.status)
      : terminalDisplaySummaryBase.status === "blocked"
        ? "Needs attention"
        : terminalDisplaySummaryBase.status === "done" ||
            terminalDisplaySummaryBase.status === "idle"
          ? "Idle"
          : neutralHeaderTitle(linkedTerminal?.status);
  const terminalHeaderTaskLineup: TaskLineupItem[] | undefined =
    directlyBoundTask
      ? [
          {
            id: directlyBoundTask.id,
            content: directlyBoundTask.title,
            status:
              directlyBoundTask.status === "done" ? "completed" : "in_progress",
            source: "todo-write",
            updatedAt: 0,
          },
        ]
      : (linkedTerminal?.taskLineup ?? workstream?.taskLineup);
  const terminalHeaderTaskLine = linkedTerminal
    ? linkedTerminal.taskLine
    : workstream?.taskLine;
  const terminalProgressTotal = terminalHeaderTaskLineup?.length ?? 0;
  const terminalProgressPercent: number | null = terminalProgressTotal
    ? Math.min(
        95,
        Math.round(
          ((terminalHeaderTaskLineup ?? []).filter((item) => item.status === "completed").length /
            terminalProgressTotal) *
            100,
        ),
      )
    : null;
  const terminalHeader = buildTerminalHeaderState({
    sessionStateV2:linkedTerminal?.sessionStateV2,
    providerSessionId:linkedTerminal?.providerSessionId,
    paneId: terminalPaneId,
    terminalId: linkedTerminalId ?? terminalPaneId,
    runId: linkedTerminal?.activeRunId,
    project: linkedProject,
    liveCwd: resolvedTerminalRoot,
    liveGitRoot: resolvedTerminalGitRoot,
    terminalStatus: linkedTerminal?.status,
    paneKind: isAgentTerminal ? "agent" : "shell",
    taskLineup: terminalHeaderTaskLineup,
    activeRunId: linkedTerminal?.activeRunId,
    mainUserAsk: terminalStoredMainUserAskApplies
      ? linkedTerminal?.mainUserAsk
      : terminalWorkstreamAsk,
    statusSummary: terminalStatusSummary,
    // Agent-kind tabs store the resolved line on the WORKSTREAM, shell tabs on the
    // terminal. Reading only one of the two is how a whole class of panes lost it.
    taskLine: terminalHeaderTaskLine,
    summary: terminalDisplaySummaryBase,
    neutralTitle: terminalActivityLive ? null : terminalNeutralTitle,
    contextPurposeTitle: terminalPurpose?.title,
    contextPurposeSource: terminalPurpose?.source,
    workstreamTitle: linkedTerminal
      ? undefined
      : workstream?.mission ?? workstream?.prompt,
    activelyWorking:
      terminalActivityLive ||
      /\bWorking\s+\(|esc to interrupt\b/i.test(
        linkedTerminal?.terminalVisibleText ??
          linkedTerminal?.terminalOutput ??
          "",
      ),
    trustedActivitySummary:
      terminalDurableActivityUsable ||
      terminalDisplaySummaryBase.task === "Reviewing approval request" ||
      terminalDisplaySummaryBase.now === "Waiting for operator selection",
  });
  const sessionAuthority = terminalHeader.debug.statusAuthority === "v2";
  const workspaceLabel = terminalHeader.workspace;
  const terminalHeaderTaskCandidate = terminalHeaderTaskLineup
    ?.find(
      (item) =>
        item.status === "in_progress" &&
        !/^(?:Working|Thinking|Ready|Ready for next task|Idle|Status unavailable|Activity not captured)$/i.test(
          item.content.trim(),
        ),
    )
    ?.content?.trim();
  const terminalHeaderTaskLineCandidate =
    terminalHeaderTaskLine?.text?.trim() &&
    !/^(?:Working|Thinking|Ready|Ready for next task|Idle|Status unavailable|Activity not captured)$/i.test(
      terminalHeaderTaskLine.text.trim(),
    )
      ? terminalHeaderTaskLine.text.trim()
      : undefined;
  const terminalHeaderDurableActivityTask =
    linkedTerminal?.durableActivity?.title?.trim() &&
    !/^(?:Working|Thinking|Ready|Ready for next task|Idle|Status unavailable|Activity not captured)$/i.test(
      linkedTerminal.durableActivity.title.trim(),
    )
      ? linkedTerminal.durableActivity.title.trim()
      : undefined;
  const terminalHeaderStatusTask =
    terminalStatusSummary?.task?.trim() &&
    !/^(?:Working|Thinking|Ready|Ready for next task|Idle|Status unavailable|Activity not captured)$/i.test(
      terminalStatusSummary.task.trim(),
    )
      ? terminalStatusSummary.task.trim()
      : undefined;
  const canvasTaskFallback = "Task not captured";
  const terminalHeaderTaskDescription =
    sessionAuthority ? terminalHeader.taskDescription : terminalHeader.sources.goal === "shell-role"
      ? terminalHeader.taskDescription
      : resolveMapCardTaskRow({
          goal: terminalHeader.goalLabel,
          lineupTask: terminalHeaderTaskCandidate,
          taskLine: terminalHeaderTaskLineCandidate,
          durableActivityTask: terminalHeaderDurableActivityTask,
          statusTask: terminalHeaderStatusTask,
          latestRequest: terminalStatusSummary?.userTask,
          narration: terminalStatusSummary?.narration,
        }) ??
        canvasTaskFallback;
  const stabilizedTerminalHeaderTask = sessionAuthority ? terminalHeaderTaskDescription : stableHeader(
    `map-task-row:${terminalTabId}:${terminalPaneId}:${node.taskBinding?.taskId ?? "unbound"}`,
    { title: terminalHeaderTaskDescription, now: terminalHeaderTaskDescription },
    { nowMs: Date.now(), holdPlaceholders: true },
  ).title || terminalHeaderTaskDescription || canvasTaskFallback;
  const isCompleteGoalText = (value?: string | null) =>
    Boolean(
      value?.trim() &&
        !/[…]$/.test(value.trim()) &&
        !/\b(?:instead of|while|and|or|to|for|the|a|an)\s*[.!?]?$/i.test(value.trim()),
    );
  const terminalPaneGoalCandidate =
    terminalStatusGoalSummary?.mainTask?.trim() &&
    isCompleteGoalText(terminalStatusGoalSummary.mainTask) &&
    qualityCheckGoalLabel(
      terminalStatusGoalSummary.mainTaskSource === "opening-request" &&
        terminalStatusGoalSummary.mainTask.endsWith("?")
        ? `${terminalStatusGoalSummary.mainTask.slice(0, -1)}.`
        : terminalStatusGoalSummary.mainTask,
      {
      allowAboutWhatVoice: true,
      allowTrustedAboutWhat:
        terminalSummaryHasAboutWhat,
      maxLength:
        terminalStatusGoalSummary.mainTaskSource === "opening-request" ||
        terminalStatusGoalSummary.mainTaskSource === "user-prompt" ? 220 : 150,
      },
    ).ok &&
    !headerTextsEquivalent(
      terminalStatusSummary.mainTask,
      terminalHeaderTaskDescription,
    )
      ? terminalStatusGoalSummary.mainTask.trim()
      : undefined;
  // A missing pane-owned Goal is a real state, not an invitation to derive one from
  // the workspace name or current Task. Keep the value empty for all comparisons and
  // snapshot provenance; the card renders an explicit missing-state label below.
  const canvasGoalFallback = "";
  const terminalStatusGoalFallback =
    terminalPaneGoalCandidate &&
    isCompleteGoalText(terminalPaneGoalCandidate) &&
    qualityCheckGoalLabel(terminalPaneGoalCandidate, {
      allowAboutWhatVoice: true,
      allowTrustedAboutWhat:
        terminalSummaryHasAboutWhat,
      maxLength:
        terminalStatusGoalSummary?.mainTaskSource === "opening-request" ||
        terminalStatusGoalSummary?.mainTaskSource === "user-prompt" ? 220 : 150,
    }).ok
      ? terminalPaneGoalCandidate
      : undefined;
  const terminalHeaderTaskCaptured =
    terminalHeaderTaskDescription !== canvasTaskFallback;
  const terminalHeaderContextCandidate =
    terminalHeader.sources.context === "shell-role"
      ? terminalHeader.contextLabel
      : terminalAboutWhatText ??
        terminalPaneGoalCandidate ??
        terminalStatusGoalFallback ??
        (terminalHeader.hasCapturedContext &&
        qualityCheckGoalLabel(terminalHeader.contextLabel, {
       allowAboutWhatVoice:
         terminalSummaryHasAboutWhat &&
         terminalHeader.sources.context === "sidecar-todo" &&
        /^(?:this\s+session\s+is\s+about|I['’]m\s+|We['’]re\s+)/i.test(
          terminalHeader.contextLabel,
        ),
      allowTrustedAboutWhat:
        terminalSummaryHasAboutWhat &&
        terminalHeader.sources.context === "sidecar-todo",
      maxLength: 150,
        }).ok
          ? terminalHeader.contextLabel
          : undefined);
  const paneGoalMemoryKey = terminalPaneId || linkedTerminalId || node.id;
  const rememberedPaneGoal = lastKnownPaneGoal.get(paneGoalMemoryKey);
  const rememberedPaneGoalCandidate = rememberedPaneGoal &&
    qualityCheckGoalLabel(rememberedPaneGoal, {
      allowAboutWhatVoice: false,
      allowTrustedAboutWhat: false,
      maxLength: 220,
    }).ok
    ? rememberedPaneGoal
    : undefined;
  const terminalHeaderContextDescription =
    sessionAuthority ? terminalHeader.goalLabel : terminalHeaderContextCandidate &&
    isCompleteGoalText(terminalHeaderContextCandidate) &&
    !/^Make TermFleet (?:a reliable terminal cockpit so people can understand work and resume it safely|show clear tasks, goals, and current activity so work is easy to resume)[.!]?$/i.test(
      terminalHeaderContextCandidate,
    ) &&
    !headerTextsEquivalent(
      terminalHeaderContextCandidate,
      terminalHeaderTaskDescription,
    )
      ? terminalHeaderContextCandidate
      : rememberedPaneGoalCandidate ||
        (terminalStatusGoalSummary
          ? terminalStatusGoalSummary.mainTask?.trim() || canvasGoalFallback
          : canvasGoalFallback);
  if (
    paneGoalMemoryKey &&
    terminalHeaderContextDescription !== canvasGoalFallback &&
    qualityCheckGoalLabel(terminalHeaderContextDescription ?? "", {
      allowAboutWhatVoice: true,
      allowTrustedAboutWhat:
        terminalSummaryHasAboutWhat,
      maxLength:
        terminalStatusSummary?.mainTaskSource === "opening-request" ||
        terminalStatusSummary?.mainTaskSource === "user-prompt" ? 220 : 150,
    }).ok
  ) {
    lastKnownPaneGoal.set(
      paneGoalMemoryKey,
      terminalHeaderContextDescription ?? "",
    );
  }
  const terminalHeaderSnapshotContext =
    terminalHeader.sources.context === "shell-role"
      ? "Nothing asked in this pane yet"
      : terminalHeaderContextDescription;
  const terminalHeaderSnapshotGoal =
    terminalHeader.sources.goal === "shell-role"
      ? "Nothing asked in this pane yet"
      : terminalHeader.goalLabel;
  const terminalHeaderHasDisplayableContext = Boolean(terminalHeaderSnapshotContext);
  const terminalHeaderContextForSnapshot = terminalHeaderSnapshotContext || "";
  const terminalHeaderTitleRaw = sessionAuthority ? terminalHeader.currentActivity : terminalDurableActivityUsable && linkedTerminal?.durableActivity?.title ? linkedTerminal.durableActivity.title : terminalDurableActivityUsable &&
    terminalDisplaySummaryBase.task &&
    !/^(?:Terminal|Activity not captured|Status unavailable)$/i.test(
      terminalDisplaySummaryBase.task.trim(),
    )
    ? terminalDisplaySummaryBase.task
    : /^(?:Terminal|Activity not captured|Status unavailable|Idle|Working|Thinking|Ready|Ready for next task|Awaiting next action)$/i.test(
          terminalHeader.currentActivity.trim(),
        )
      ? terminalHeaderContextDescription || canvasGoalFallback
      : terminalHeader.currentActivity;
  const restoredNow = terminalDisplaySummaryBase.now;
  const restoredNowIsDistinct = Boolean(
    restoredNow &&
      !headerTextsEquivalent(restoredNow, terminalHeaderTaskDescription) &&
      !headerTextsEquivalent(restoredNow, canvasGoalFallback),
  );
  const restoredNowIsSettled = Boolean(
      terminalDisplaySummaryBase.narration &&
      restoredNow &&
      restoredNowIsDistinct &&
      qualityCheckNowLabel(restoredNow).ok &&
      !/^(?:Idle|Working|Ready|Awaiting next action|Activity not captured|Status unavailable)$/i.test(
        restoredNow.trim(),
      ),
  );
  const terminalHeaderNowRaw =
    sessionAuthority ? terminalHeader.currentActivity : terminalDurableActivityUsable &&
    restoredNowIsDistinct &&
    qualityCheckNowLabel(restoredNow).ok
      ? restoredNow
    : headerTextsEquivalent(terminalHeader.currentActivity, terminalHeaderTaskDescription) ||
      headerTextsEquivalent(terminalHeader.currentActivity, canvasGoalFallback)
      ? terminalNeutralTitle
      : terminalHeader.currentActivity;
  const terminalHeaderPath =
    terminalDurableActivityUsable &&
    !/\.(?:tsx?|jsx?|mjs|cjs|rs|md|json|sh|py)$/i.test(
      terminalDisplaySummaryBase.path ?? "",
    )
      ? terminalDisplaySummaryBase.path
      : terminalHeader.fullPath;
  // Anti-flicker for real sidecar task summaries. Bound MASTER_PLAN tasks and heuristic
  // shell-output fallbacks are authoritative per render, so they bypass the hold. (TC-035)
  const stabilizedNodeHeader = stableHeader(
    `map:${terminalTabId}:${terminalPaneId}:${node.taskBinding?.taskId ?? "unbound"}`,
    {
      title: truncateAtWordBoundary((terminalHeaderTitleRaw ?? "").toString(), 64),
      now: terminalHeaderNowRaw,
    },
    {
      nowMs: Date.now(),
      bypass:
        terminalHeader.sources.goal === "task-tool" ||
        !terminalStatusSummary?.tasksFromTodoWrite ||
        Boolean(terminalHeader.debug.titleUsesDistinctActivity) ||
        Boolean(directlyBoundTask) ||
        linkedTerminal?.status === "failed" ||
        linkedTerminal?.status === "exited",
    },
  );
  const terminalHeaderTitle = sessionAuthority || (terminalDurableActivityUsable && linkedTerminal?.durableActivity?.title) ? terminalHeaderTitleRaw : stabilizedNodeHeader.title;
  const terminalHeaderAttentionState = paneBadgeAttention(
    linkedTerminal,
    terminalStatusSummary?.status,
  );
  // Only show a "Now Active" line when it adds something beyond the task; otherwise
  // the card collapses to the single honest Task line (no duplicate/placeholder row).
  const terminalHeaderNowActiveVisible = activityAddsInfo(
    terminalHeaderTaskDescription,
    canvasGoalFallback,
    terminalHeaderAttentionState,
  ) && !headerTextsEquivalent(terminalHeaderTitle, terminalHeaderContextDescription);
  const terminalHeaderHasRealTask =
    !!terminalHeaderTaskDescription &&
    !/^Task not captured$/i.test(terminalHeaderTaskDescription.trim());
  // The goal now ALWAYS holds the prominent line and the moment sits under it, so there
  // is no longer a promotion decision — the two rows never swap places.
  void terminalHeaderHasRealTask;
  // Does this terminal need the operator, is it busy, or idle? Orthogonal to the
  // task text; replaces the vague "Working" wording.
  // ONE pure render-time translation of the pane's stored status — identical in every
  // view, nothing stored separately that can be dropped and flicker.
  const terminalHeaderAttention = badgeForAttention(
    terminalHeaderAttentionState,
  );
  const terminalHeaderSummarySignal = stabilizedNodeHeader.now;
  const terminalHeaderHasUsefulSummary =
    terminalHeader.currentActivity !== "Ready";
  const terminalHeaderHasTrustedSummary =
    terminalHeaderHasUsefulSummary &&
    terminalDisplaySummaryBase.confidence === "high";
  const terminalHeaderNowBase =
    /^(?:Idle|Ready|Awaiting next action|Ready for a user task)$/i.test(
      terminalHeaderSummarySignal.trim(),
    )
      ? /^(?:Idle|Ready|Awaiting next action|Ready for a user task)$/i.test(
          terminalHeader.currentActivity.trim(),
        )
          ? "Now not captured"
        : terminalHeader.currentActivity
      : terminalHeaderSummarySignal || terminalHeaderTitle || terminalNeutralTitle;
  const terminalHeaderNow = terminalHeaderNowBase;
  const terminalBudgetSignal = terminalStatusSummary?.budget
    ? agentBudgetSignal(
        terminalStatusSummary.budget,
        `${terminalHeaderTaskDescription} ${terminalHeaderNow}`,
      )
    : null;
  // The second row the operator asked for: what this pane is doing RIGHT NOW, under the
  // goal. `activityAddsInfo` is deliberately strict (it was built to suppress a
  // duplicate/filler line when the activity was the BIG line), so on its own it left the
  // row blank on panes that were plainly working — "relaunched nothing changed". When it
  // declines, the pane's own live status line is used instead, minus the filler words.
  const terminalHeaderNowRowText = (() => {
    if(sessionAuthority) return terminalHeader.currentActivity;
    // The visible Now row has its own resolver: a live durable command must
    // reach this row even when there is no Task/Goal to compare it against.
    if(terminalDurableActivityUsable && linkedTerminal?.durableActivity?.title &&
       qualityCheckNowLabel(linkedTerminal.durableActivity.title).ok)
      return linkedTerminal.durableActivity.title;
    const acceptableNow = (value?: string | null) => {
      const text = value?.trim() ?? "";
      return text && qualityCheckNowLabel(text).ok ? text : "";
    };
    // A settled agent report is stronger than a stale in-progress TodoWrite item. The
    // latter is intentionally not cleared by every provider after Stop, so it must never
    // overwrite the result the sidecar captured from the agent's final words.
    const settledNow = restoredNowIsSettled ? restoredNow : "";
    if (settledNow) return settledNow;
    // The resolver's own second line first: the agent's in-progress step, its pending
    // question, its own sentence — plain language, gated exactly like the goal above.
    const resolved = acceptableNow(linkedTerminal?.nowLine?.text);
    const distinctResolved = resolveDistinctHeaderNow(
      terminalHeaderTaskDescription,
      resolved,
    );
    if (
      distinctResolved &&
      !headerTextsEquivalent(distinctResolved, terminalHeaderContextDescription)
    )
      return distinctResolved;
    // The agent's own in-progress item, straight from the store. It is already there for
    // every pane with a live task list, so the row has content even before (or without)
    // a resolver pass.
    const liveStep = acceptableNow((
      linkedTerminal?.taskLineup ??
      workstream?.taskLineup ??
      []
    )
      .find((item) => item.status === "in_progress")
      ?.content);
    const distinctLiveStep = resolveDistinctHeaderNow(
      terminalHeaderTaskDescription,
      liveStep,
    );
    if (
      distinctLiveStep &&
      !headerTextsEquivalent(distinctLiveStep, terminalHeaderContextDescription)
    )
      return distinctLiveStep;
    if (
      terminalHeaderNowActiveVisible &&
      !headerTextsEquivalent(terminalHeaderTitle, terminalHeaderTaskDescription) &&
      !headerTextsEquivalent(terminalHeaderTitle, terminalHeaderContextDescription) &&
        !headerTextsEquivalent(terminalHeaderTitle, canvasGoalFallback)
    )
      return acceptableNow(terminalHeaderTitle);
    const candidate = acceptableNow(terminalHeaderNow);
    if (!candidate) return "";
    const distinctCandidate = resolveDistinctHeaderNow(
      terminalHeaderTaskDescription,
      candidate,
    );
    if (!distinctCandidate) return "";
    if (
      headerTextsEquivalent(distinctCandidate, terminalHeaderContextDescription) ||
      headerTextsEquivalent(distinctCandidate, canvasGoalFallback)
    )
      return "";
    return distinctCandidate;
  })();
  const stabilizedTerminalHeaderNowRow = stableHeader(
    `map-now-row:${terminalTabId}:${terminalPaneId}:${node.taskBinding?.taskId ?? "unbound"}`,
    {
      title: terminalHeaderTaskDescription,
      now: terminalHeaderNowRowText,
    },
    {
      nowMs: Date.now(),
      holdPlaceholders: true,
    },
  );
  const terminalHeaderNowRowStableText = sessionAuthority ? terminalHeader.currentActivity : stabilizedTerminalHeaderNowRow.now;
  const terminalHeaderNowRowVisible = Boolean(terminalHeaderNowRowStableText);
  const terminalHeaderNowDisplay =
    sessionAuthority ? terminalHeader.currentActivity : terminalHeader.sources.goal === "shell-role"
      ? terminalHeader.currentActivity
      : terminalHeaderNowRowStableText &&
    !/^(?:Status unavailable|Idle|Ready|Awaiting next action|Activity not captured)$/i.test(
      terminalHeaderNowRowStableText.trim(),
    )
      ? terminalHeaderNowRowStableText
      : "Now not captured";
  const terminalPanelGoal = presentPaneGoal({
                manualAsk: linkedTerminal?.mainUserAsk,
                capturedGoal: terminalHeaderContextDescription,
                capturedSource: terminalHeader.sources.context,
                summary: terminalStatusSummary,
                taskLine: terminalHeaderTaskLine,
                sessionId: linkedTerminal?.providerSessionId,
                runId: linkedTerminal?.activeRunId,
              });
  const terminalPanelNow = isAgentTerminal ? presentPaneNow({
                attention: terminalHeaderAttentionState,
                reportedNow: terminalHeaderNowDisplay,
                reportedStatus: terminalStatusSummary?.status,
                reportedAt: terminalStatusSummary?.updatedAt,
                screen: livePaneScreen(linkedTerminal),
                screenAt: terminalPreview?.updatedAt ?? linkedTerminal?.terminalVisibleTextUpdatedAt,
              }) : terminalHeaderNowDisplay;
  const topic = terminalTopic({terminal:linkedTerminal,manualTitle:node.topicLabel ?? linkedTab?.topicLabel,savedTitle:existingTerminalTopicLabel(node.title,workspaceLabel) ?? existingTerminalTopicLabel(linkedTab?.title,workspaceLabel),capturedGoal:terminalPanelGoal.text});
  const detectedLaneTaskId =
    node.taskBinding?.taskId ??
    firstTaskIdFromText(
      workstream?.mission,
      workstream?.prompt,
      workstream?.lastSummary,
      workstream?.nextAction,
      terminalStatusSummary?.task,
      terminalHeaderTitle,
      terminalHeaderSummarySignal,
      linkedTab?.title,
      node.title,
    );
  const boundTask =
    directlyBoundTask ??
    (detectedLaneTaskId
      ? rootTasks.find(
          (task) => task.id.toLowerCase() === detectedLaneTaskId.toLowerCase(),
        )
      : undefined);
  const queuedWorkstreamInput = workstream?.inputQueue?.find(
    (input) => !input.sentAt,
  );
  const latestInput =
    workstream?.inputQueue?.[workstream.inputQueue.length - 1];
  const latestMissionControlInput =
    latestInput?.source === "mission-control" ? latestInput : undefined;
  const cancellationPending = workstream?.phase === "cancelling";
  const canDraftRecovery =
    workstream?.phase === "blocked" ||
    workstream?.status === "failed" ||
    workstream?.providerAvailable === false;
  const canDraftProofRequest = needsAgentProofRequest(workstream);
  const canDraftStatusCheck =
    workstream?.kind === "agent" && isStaleAgentWorkstream(workstream);
  const canReviewWorkstream =
    workstream?.phase !== "reviewed" &&
    (workstream?.status === "done" || workstream?.phase === "complete") &&
    isAgentReviewCloseoutReady(workstream);
  const canRequestWorktreeCleanup =
    workstream?.kind === "agent" &&
    workstream.isolationMode === "dedicated-worktree" &&
    workstream.worktreeCleanupStatus !== "requested";
  const canExecuteWorktreeCleanup =
    workstream?.kind === "agent" &&
    workstream.isolationMode === "dedicated-worktree" &&
    workstream.worktreeCleanupStatus !== "removed" &&
    workstream.worktreeCleanupStatus !== "not-needed";
  const agentHeaderTitle =
    workstream?.kind === "agent"
      ? (workstream.mission ?? workstream.prompt ?? "Supervised agent run")
      : undefined;
  const agentHeaderMeta =
    workstream?.kind === "agent"
      ? `${workstreamLabel(workstream.provider)} agent · ${workstream.phase ?? workstream.status} · ${workstreamActivityText(workstream)}`
      : undefined;
  const agentStatusSummary = agentStatusSummaryFromWorkstream(workstream);
  const agentMissionTask = linkedTerminal
    ? undefined
    : agentHeaderTitle?.trim() || undefined;
  const agentCardStatusSummary = linkedTerminal
    ? terminalStatusSummary
    : agentStatusSummary;
  const agentCardTask =
    sessionAuthority ? terminalHeader.taskDescription : [stabilizedTerminalHeaderTask, agentMissionTask, agentCardStatusSummary?.task?.trim()]
      .find(
        (candidate) =>
          Boolean(candidate) &&
          !/^Clarify the cockpit header$/i.test(candidate ?? "") &&
          qualityCheckAuthoritativeTaskLabel(candidate).ok &&
          !headerTextsEquivalent(candidate, terminalHeaderContextDescription),
      ) ??
    stabilizedTerminalHeaderTask;
  const agentCardNow = (() => {
    if (terminalHeaderNowRowStableText) return terminalHeaderNowRowStableText;
    const renderedHeaderNow =
      qualityCheckNowLabel(terminalHeader.currentActivity).ok
        ? terminalHeader.currentActivity
        : undefined;
    const restoredAgentNow =
      resolveDistinctHeaderNow(agentCardTask, renderedHeaderNow) ??
      resolveDistinctHeaderNow(agentCardTask, agentCardStatusSummary?.now);
    if (!restoredAgentNow) {
      // Never repeat the Task row: when the agent's sentence is the Task, Now shows the
      // live action instead.
      // S2.91 (Noam 9 Nov, by button): an agent that wrote no Task line still shows the step its own session record holds.
      return [terminalHeader.currentActivity, agentCardStatusSummary?.now, terminalDurableActivityUsable ? linkedTerminal?.durableActivity?.title : undefined]
        .find((candidate) => qualityCheckNowLabel(candidate ?? "").ok && !headerTextsEquivalent(candidate, agentCardTask))
        ?.trim() || "Now not captured";
    }
    if (
      headerTextsEquivalent(restoredAgentNow, terminalHeaderContextDescription) ||
      headerTextsEquivalent(restoredAgentNow, canvasGoalFallback)
    )
      return restoredAgentNow;
    return restoredAgentNow;
  })();
  const laneChecklistTasks = (boundTask?.checklist ?? []).map(
    (item, index) => ({
      id: item.id,
      task: item.text,
      state: item.status === "done" ? "Done" : "Not done",
      next: item.status === "done" ? "Completed" : taskStatusLabel(item.status),
      meta: `Plan checklist ${index + 1}/${boundTask?.checklist?.length ?? 1}`,
    }),
  );
  const canonicalTerminalTaskLineup = visibleTaskLineup(
    linkedTerminal?.taskLineup,
    linkedTerminal?.activeRunId,
  );
  const canonicalWorkstreamTaskLineup = visibleTaskLineup(
    workstream?.taskLineup,
    linkedTerminal?.activeRunId,
  );
  const currentLineupTasks = currentLineupTaskRows(
    workstream,
    canonicalWorkstreamTaskLineup?.length
      ? canonicalWorkstreamTaskLineup
      : canonicalTerminalTaskLineup,
    workstream?.kind === "agent"
      ? (agentStatusSummary ?? undefined)
      : undefined,
  );
  const terminalBodyTasks =
    laneChecklistTasks.length > 0 ? laneChecklistTasks : currentLineupTasks;
  const taskSidebarCollapsed =
    linkedTerminal?.taskSidebarCollapsed ??
    node.taskSidebarCollapsed ??
    terminalBodyTasks.length === 0;
  const terminalBodyTaskPrefix: "canvas-agent" | "canvas-terminal" =
    isAgentTerminal ? "canvas-agent" : "canvas-terminal";
  const nodeKind =
    isAgentTerminal
      ? "agent"
      : node.type === "terminal"
        ? "shell"
        : node.type === "preview"
          ? "preview"
          : node.type;
  // Keep map terminals live on desktop. The map is the primary cockpit surface,
  // so terminal cards must not degrade into split-pane activation cards.
  const shouldUseNativeSplitForInteraction = false;
  void isDesktopNativeRuntime;
  void terminalRendererMode;
  const connectLinkedTerminal = useCallback(() => {
    if (!linkedTab) return;
    setCanvasNotice(null);
    // A blank placeholder card: this click is the operator asking for its shell.
    if (useWorkspaceStore.getState().tabs.find((tab) => tab.id === linkedTab.id)?.unstarted) {
      useWorkspaceStore.getState().startTab(linkedTab.id);
      selectCanvasNode(node.id);
      setActiveTab(linkedTab.id);
      setConnectionGeneration((generation) => generation + 1);
      return;
    }
    const currentState = useWorkspaceStore.getState();
    const currentTab =
      currentState.tabs.find((tab) => tab.id === linkedTab.id) ?? linkedTab;
    const currentNode =
      currentState.canvasState.nodes.find((candidate) => candidate.id === node.id) ??
      node;
    const currentRestoredNodePaneId = currentNode.id.startsWith("recovered-pane-")
      ? currentNode.id.slice("recovered-pane-".length)
      : currentNode.id;
    const currentNodePaneIds = new Set(
      [currentNode.id, currentRestoredNodePaneId, currentNode.linkedTerminalPaneId]
        .filter((paneId): paneId is string => Boolean(paneId)),
    );
    const currentTerminal =
      currentTab.terminals.find(
        (terminal) => terminal.id === currentNode.terminalPtyId,
      ) ??
      currentTab.terminals.find(
        (terminal) => terminal.paneId === currentNode.linkedTerminalPaneId,
      ) ??
      currentTab.terminals.find((terminal) => currentNodePaneIds.has(terminal.paneId)) ??
      (currentTab.terminals.length === 1 ? currentTab.terminals[0] : undefined);
    // Never fabricate a terminal id. The old fallback synthesised
    // `terminal-<tabId>-<paneId>` when no existing terminal matched, and
    // activating an id that does not exist makes the app CREATE a new empty
    // pane — the "Workspace / workspace path unknown / No task declared" cards
    // that appeared instead of the terminal being reattached. Reattaching the
    // wrong-or-new terminal is worse than saying so.
    if (!currentTerminal) {
      setCanvasNotice(
        "This card is not linked to a live terminal any more — open the terminal from its tab.",
      );
      recordCardPress(`terminal-${currentTab.id}-${currentRestoredNodePaneId}`, "connect", "no terminal behind the card");
      return;
    }
    const targetPaneId = currentTerminal?.paneId ?? terminalPaneId;
    const targetTerminalId = currentTerminal.id;
    traceTerminalLatency("frontend.map.connect.click", {
      nodeId: node.id,
      tabId: currentTab.id,
      paneId: targetPaneId,
      targetTerminalId,
      zoom,
      cardCount: currentState.canvasState.nodes.length,
      workstreamKind: workstream?.kind ?? "none",
    });
    selectCanvasNode(node.id);
    if (zoom < READABLE_TERMINAL_ZOOM) {
      focusNode(node, FOCUS_TERMINAL_ZOOM);
    }
    setActiveTab(currentTab.id);
    setActivePane(currentTab.id, targetPaneId);
    // Deliberately NOT gated on `workstream?.kind === "agent"`. That gate is why
    // the button "did exactly nothing" for most panes: only terminals launched
    // through the agent-workstream flow carry that tag, while a hand-started
    // `codex`/`claude` in a plain pane does not (TC-054). Those panes still have
    // a recovery sidecar, so they are perfectly resumable — the click just never
    // tried. `readRecovery` returning null is the real "nothing to reconnect"
    // signal, and it is reported rather than silently assumed.
    const canReconnectSavedAgent =
      typeof window !== "undefined" &&
      "__TAURI_INTERNALS__" in window &&
      Boolean(currentTerminal?.id);
    // Show the already-linked terminal immediately. Recovery may subsequently
    // replace it with the daemon's verified live owner, but waiting for that
    // async round trip made Connect terminal look inert in the desktop app.
    setConnectedTerminalId(targetTerminalId);
    setActiveTerminal(targetTerminalId);
    setConnectionGeneration((generation) => generation + 1);
    let attachedTerminalId = targetTerminalId;
    if (canReconnectSavedAgent) {
      void reconnectSavedAgentPanes(
        [{ ...currentTab, terminals: [currentTerminal] }],
        [],
        [],
        undefined,
        { restoreNow: true },
        )
        .then((result) => {
          // Re-read after recovery because a verified owner rebind changes the
          // terminal id while preserving this pane id. The previous code kept
          // `targetTerminalId`, which was the idle placeholder shown in the dock.
          const reboundTab = useWorkspaceStore
            .getState()
            .tabs.find((tab) => tab.id === currentTab.id);
          const reboundTerminal = reboundTab?.terminals.find(
            (terminal) => terminal.paneId === targetPaneId,
          );
          attachedTerminalId = reboundTerminal?.id ?? targetTerminalId;
          setConnectedTerminalId(attachedTerminalId);
          setActiveTerminal(attachedTerminalId);
          setConnectionGeneration((generation) => generation + 1);
          // The click already traced that it fired, resolved a terminal and
          // focused it. Trace the RECONNECT decision too: without this the log
          // proved the button worked but said nothing about why the chat did
          // not come back, which is what turned every round of this into
          // guesswork from screenshots.
          // TF-230: the press and what came of it are written to the service's own log, so "nothing happens" is readable.
          recordCardPress(currentTerminal.id, "connect", `resumed ${result.resumed.length}, running ${result.alreadyRunning.length}, no saved chat ${result.missingRecovery.length}, gone ${result.missingSession.length}, elsewhere ${result.ownedElsewhere.length}, waits for relaunch ${result.pendingColdRestore.length}, failed ${result.failed.length}${result.failed[0]?.reason ? " (" + result.failed[0].reason + ")" : ""}`);
          traceTerminalLatency("frontend.map.connect.reconnect", {
            nodeId: node.id,
            terminalId: currentTerminal.id,
            resumed: result.resumed.length,
            alreadyRunning: result.alreadyRunning.length,
            missingRecovery: result.missingRecovery.length,
            missingSession: result.missingSession.length,
            ownedElsewhere: result.ownedElsewhere.length,
            pendingColdRestore: result.pendingColdRestore.length,
            failed: result.failed.length,
            firstFailure: result.failed[0]?.reason ?? null,
          });
          // Never fail silently — a button that looks inert is why this went
          // unnoticed for so long.
          // EVERY outcome speaks. Covering only some of them is why the click
          // still looked dead: a pane whose agent exited cleanly has no saved
          // conversation, which landed in `missingRecovery` and said nothing.
          if (result.ownedElsewhere.length) {
            setCanvasNotice(
              "That chat is still open in another terminal — go to it there, or free it first.",
            );
          } else if (result.pendingColdRestore.length) {
            setCanvasNotice(
              "That chat is saved but no longer running — it comes back on the next relaunch.",
            );
          } else if (result.failed.length) {
            setCanvasNotice(
              `Could not reconnect the saved chat: ${result.failed[0].reason}`,
            );
          } else if (result.missingSession.length) {
            setCanvasNotice("The saved conversation is no longer on this machine.");
          } else if (result.missingRecovery.length) {
            setCanvasNotice(
              "No saved chat for this terminal — connected to the shell instead.",
            );
          } else if (result.alreadyRunning.length) {
            setCanvasNotice("Connected — the agent is already running here.");
          } else if (result.resumed.length) {
            setCanvasNotice("Reconnecting the saved chat…");
          }
        })
        .catch((error) => {
          const reason = error instanceof Error ? error.message : String(error);
          recordCardPress(currentTerminal.id, "connect", `failed: ${String(reason)}`);
          traceTerminalLatency("frontend.map.connect.reconnect", {
            nodeId: node.id,
            terminalId: currentTerminal.id,
            threw: reason,
          });
          // Calm one-liner in the card; the raw reason goes to the console.
          console.warn("Could not reconnect the saved chat:", reason);
          setCanvasNotice("Could not reconnect the saved chat. Try Connect terminal again.");
        });
    }
    let attempts = 0;
    const focusConnectedInput = () => {
      const inputs = Array.from(
        document.querySelectorAll<HTMLTextAreaElement>(
          ".terminal-canvas-input[data-terminal-session-id]",
        ),
      );
      const input =
        inputs.find(
          (candidate) => candidate.dataset.terminalSessionId === attachedTerminalId,
        ) ?? null;
      if (input) {
        useWorkspaceStore
          .getState()
          .setActiveTerminal(input.dataset.terminalSessionId ?? attachedTerminalId);
        input.focus({ preventScroll: true });
        return;
      }
      // A cold daemon/session attach can take several seconds on the map while
      // the renderer is mounting; keep the Connect focus handoff alive until
      // the actual input exists instead of losing it during that gap.
      if (attempts < 600) {
        attempts += 1;
        window.requestAnimationFrame(focusConnectedInput);
      }
    };
    window.requestAnimationFrame(focusConnectedInput);
  }, [
    focusNode,
    linkedTab,
    linkedTerminalId,
    node.id,
    node,
    workstream?.kind,
    selectCanvasNode,
    setActivePane,
    setActiveTab,
    setActiveTerminal,
    terminalPaneId,
    zoom,
  ]);
  const openLinkedTerminal = useCallback(() => {
    connectLinkedTerminal();
    setWorkspaceMode("split");
  }, [connectLinkedTerminal, setWorkspaceMode]);

  const toggleTaskSidebarCollapsed = useCallback(() => {
    if (!linkedTab) {
      updateCanvasNode(node.id, {
        taskSidebarCollapsed: !taskSidebarCollapsed,
      });
      return;
    }
    useWorkspaceStore
      .getState()
      .setTerminalTaskSidebarCollapsed(
        linkedTab.id,
        terminalPaneId,
        !taskSidebarCollapsed,
        node.id,
      );
  }, [
    linkedTab,
    node.id,
    taskSidebarCollapsed,
    terminalPaneId,
    updateCanvasNode,
  ]);

  const onBindTask = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setManualTaskId(node.taskBinding?.taskId ?? "");
      setTaskPickerQuery("");
      setTaskPickerOpen(true);
    },
    [node.taskBinding?.taskId],
  );

  const closeTaskPicker = useCallback(() => {
    setTaskPickerOpen(false);
  }, []);

  const bindTaskId = useCallback(
    (taskId: string) => {
      if (!normalizedTaskRoot) {
        return;
      }

      const trimmed = taskId.trim();
      if (!trimmed) return;
      updateCanvasNode(node.id, {
        taskBinding: {
          taskId: trimmed,
          planPath: masterPlanPath(normalizedTaskRoot),
        },
      });
      setTaskPickerOpen(false);
    },
    [node.id, normalizedTaskRoot, updateCanvasNode],
  );

  const clearTaskBinding = useCallback(() => {
    updateCanvasNode(node.id, { taskBinding: undefined });
    setManualTaskId("");
    setTaskPickerOpen(false);
  }, [node.id, updateCanvasNode]);

  const queueOperatorDraft = useCallback(() => {
    if (!linkedTab?.workstream) return;
    const queued = useWorkspaceStore
      .getState()
      .queueWorkstreamInput(linkedTab.id, operatorDraft);
    if (!queued) return;
    setOperatorDraft("");
    setActiveTab(linkedTab.id);
  }, [linkedTab, operatorDraft, setActiveTab]);

  const saveOperatorMemory = useCallback(() => {
    const trimmed = operatorDraft.trim();
    if (!linkedTab?.workstream || !trimmed) return;
    useWorkspaceStore.getState().recordWorkstreamMemory(linkedTab.id, trimmed);
    setOperatorDraft("");
    setActiveTab(linkedTab.id);
  }, [linkedTab, operatorDraft, setActiveTab]);

  const onFocusWorkstreamComposer = useCallback((event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    composerRef.current?.focus();
  }, []);

  const onSubmitWorkstreamInput = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      event.stopPropagation();
      queueOperatorDraft();
    },
    [queueOperatorDraft],
  );

  const onDraftRecoveryPrompt = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setOperatorDraft(recoveryPromptFor(linkedTab?.workstream));
      requestAnimationFrame(() => composerRef.current?.focus());
    },
    [linkedTab],
  );

  const onDraftProofRequest = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setOperatorDraft(proofRequestPromptForWorkstream(linkedTab?.workstream));
      requestAnimationFrame(() => composerRef.current?.focus());
    },
    [linkedTab],
  );

  const onDraftStatusCheck = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!linkedTab?.workstream) return;
      setOperatorDraft(statusCheckPromptForWorkstream(linkedTab.workstream));
      requestAnimationFrame(() => composerRef.current?.focus());
    },
    [linkedTab],
  );

  const onCopyWorkstreamBrief = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!linkedTab?.workstream) return;
      const brief = formatAgentRunBrief(linkedTab);
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(brief);
        return;
      }
      window.prompt("Agent run brief", brief);
    },
    [linkedTab],
  );

  const onStopWorkstream = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!linkedTab?.workstream) return;
      void useWorkspaceStore.getState().stopWorkstream(linkedTab.id);
    },
    [linkedTab],
  );

  const onInterruptWorkstream = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!linkedTab?.workstream) return;
      void useWorkspaceStore.getState().interruptWorkstream(linkedTab.id);
    },
    [linkedTab],
  );

  const onRestartWorkstream = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!linkedTab?.workstream) return;
      setActiveTab(linkedTab.id);
      void useWorkspaceStore.getState().restartWorkstream(linkedTab.id);
    },
    [linkedTab, setActiveTab],
  );

  const onReviewWorkstream = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!linkedTab?.workstream) return;
      useWorkspaceStore.getState().reviewWorkstream(linkedTab.id);
    },
    [linkedTab],
  );

  const onRequestWorktreeCleanup = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!linkedTab?.workstream) return;
      useWorkspaceStore.getState().requestWorktreeCleanup(linkedTab.id);
    },
    [linkedTab],
  );

  const onExecuteWorktreeCleanup = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (!linkedTab?.workstream) return;
      void useWorkspaceStore.getState().executeWorktreeCleanup(linkedTab.id);
    },
    [linkedTab],
  );

  const focusConnectedCanvasInput = useCallback(
    (input: HTMLTextAreaElement, sessionId: string) => {
      if (!connectionActive) return;
      traceTerminalLatency("frontend.map.connect.input_ready", {
        nodeId: node.id,
        sessionId,
        connectedTerminalId,
        activeElement: document.activeElement?.getAttribute(
          "data-terminal-session-id",
        ),
      });
      setActiveTerminal(sessionId);
      input.focus({ preventScroll: true });
      traceTerminalLatency("frontend.map.connect.input_focused", {
        nodeId: node.id,
        sessionId,
        activeElement: document.activeElement?.getAttribute(
          "data-terminal-session-id",
        ),
      });
    },
    [connectionActive, connectedTerminalId, node.id, setActiveTerminal],
  );

  const liveTerminalComponent = shouldMountTerminal ? (
    <TerminalComponent
      key={`${terminalTabId}-${terminalPaneId}-${workstream?.generation ?? 0}-${connectionGeneration}`}
      tabId={terminalTabId}
      paneId={terminalPaneId}
      cwd={node.terminalCwd ?? linkedTab?.initialCwd}
      command={workstream?.startupCommand}
      queuedInput={queuedWorkstreamInput}
      onQueuedInputSent={(inputId) => {
        if (linkedTab)
          useWorkspaceStore
            .getState()
            .markWorkstreamInputSent(linkedTab.id, inputId);
      }}
      attachToPtyId={connectedTerminalId ?? linkedTerminalId ?? null}
      runtimeActive={selected || connectionActive}
      onCanvasInputReady={
        connectionActive ? focusConnectedCanvasInput : undefined
      }
      onActivate={activateTerminalNode}
      standalone
      renderScale={
        shouldOverlayTerminal ? 1 : mapTerminalRenderScaleForZoom(zoom)
      }
      onSnapshot={(snapshot) => onTerminalSnapshot(node.id, snapshot)}
      // Preserve alternate-screen agent TUIs on the map so Claude/zellij-style
      // panes do not rewrap into corrupted fragments. Readability comes from
      // focusing the map at 100%, not by over-scaling a clipped canvas.
      mapProjection
    />
  ) : null;

  const body =
    node.type === "terminal" && shouldUseNativeSplitForInteraction ? (
      <div
        style={styles.nativeTerminalPreview}
        role="button"
        tabIndex={0}
        onClick={(event) => {
          event.stopPropagation();
          openLinkedTerminal();
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          openLinkedTerminal();
        }}
      >
        <div style={styles.nativeTerminalPreviewGrid}>
          <div style={styles.nativeTerminalPrompt}>
            <TerminalSquare size={15} strokeWidth={1.8} />
            <span style={styles.nativeTerminalPromptGlyph}>$</span>
            <span style={styles.nativeTerminalPath}>
              {pathTail(liveTerminalRoot)}
            </span>
          </div>
          <div style={styles.nativeTerminalPrompt}>
            <span style={styles.nativeTerminalPromptGlyph}>native</span>
            <span style={styles.nativeTerminalPath}>
              {linkedTab?.title ?? node.title}
            </span>
          </div>
        </div>
        <button
          style={styles.nativeTerminalAction}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            openLinkedTerminal();
          }}
        >
          <ArrowUpRight size={14} strokeWidth={1.8} />
          Open terminal
        </button>
      </div>
    ) : showTerminalPreview ? (
      <TerminalMapPreview
        title={terminalTitle}
        meta={pathTail(liveTerminalRoot)}
        status={linkedTerminal?.status}
        ptyCount={linkedTab?.terminals.length ?? 0}
        preview={terminalPreview}
        onActivate={activateTerminalNode}
        onOpen={connectLinkedTerminal}
      />
    ) : shouldMountTerminal ? (
      shouldOverlayTerminal ? (
        <div
          data-testid="canvas-terminal-overlay-placeholder"
          style={styles.liveTerminalOverlayPlaceholder}
          aria-hidden="true"
        />
      ) : (
        liveTerminalComponent
      )
    ) : node.type === "terminal" ? (
      <TerminalMapPreview
        title={terminalTitle}
        meta={pathTail(liveTerminalRoot)}
        status={linkedTerminal?.status}
        ptyCount={linkedTab?.terminals.length ?? 0}
        preview={terminalPreview}
        onActivate={activateTerminalNode}
        onOpen={connectLinkedTerminal}
      />
    ) : node.type === "preview" ? (
      <LocalhostPreview
        previewUrl={node.previewUrl}
        active={selected}
        onPreviewUrlChange={(previewUrl) => {
          if (linkedTab && node.previewPaneId) {
            updatePreviewPaneUrl(linkedTab.id, node.previewPaneId, previewUrl);
            return;
          }
          updateCanvasNode(node.id, {
            title: `Preview ${previewUrl.replace(/^https?:\/\//, "")}`,
            previewUrl,
          });
        }}
      />
    ) : node.type === "board" ? (
      <BoardNode
        boardId={node.id}
        title={node.title}
        zoom={zoom}
        liveZoom={READABLE_TERMINAL_ZOOM}
        onActivate={() => selectCanvasNode(node.id)}
      />
    ) : node.type === "file" ? (
      <div dir="auto">{node.filePath ?? "No file attached yet"}</div>
    ) : node.type === "note" ? (
      <textarea
        data-testid="canvas-note-editor"
        aria-label={`${node.title} note`}
        dir="auto"
        style={styles.noteTextarea}
        value={node.content ?? ""}
        placeholder="Write a command, blocker, or next action..."
        onMouseDown={(event) => {
          event.stopPropagation();
          selectCanvasNode(node.id);
        }}
        onClick={(event) => event.stopPropagation()}
        onWheel={(event) => event.stopPropagation()}
        onChange={(event) =>
          updateCanvasNode(node.id, { content: event.target.value })
        }
        onKeyDown={(event) => event.stopPropagation()}
      />
    ) : (
      <div dir="auto">{node.content}</div>
    );

  return (
    <section
      data-testid={
        node.type === "terminal" ? "canvas-terminal-node" : "canvas-node"
      }
      data-node-id={node.id}
      className={node.type === "terminal" ? "map-terminal-card" : undefined}
      style={{
        ...styles.node,
        left: node.x,
        top: node.y,
        width: node.width,
        height: node.height,
        zIndex:
          node.type === "terminal" && isAgentTerminal
            ? 25
            : selected
              ? 15
              : 1,
        border: selected
          ? "1px solid var(--accent-fill)"
          : node.type === "terminal" && terminalHeaderAttention.state === "waiting"
            ? "1px solid color-mix(in srgb, var(--state-waiting) 45%, var(--border-default))"
            : styles.node.border,
        boxShadow: "none",
      }}
      onMouseDown={(event) => {
        if (event.button === 1) {
          onPanStart(event);
          return;
        }
        if (event.button !== 0) return;
        event.stopPropagation();
        if (dragRef.current) return;
        const target = event.target as HTMLElement;
        if (
          selectedNodeIds.includes(node.id) &&
          selectedNodeIds.length > 1 &&
          !target.closest(".terminal-container,button,input,textarea,select")
        ) {
          onMouseDown(event);
          return;
        }
        activateTerminalNode();
        // TF-075: selecting a card must also hand it the keyboard, or a focused
        // command bar keeps swallowing keystrokes meant for this terminal.
        if (node.type === "terminal" && !target.closest("input,textarea,select")) {
          const sessionId = linkedTerminalId ?? `terminal-${terminalTabId}-${terminalPaneId}`;
          window.requestAnimationFrame(() => {
            document
              .querySelector<HTMLTextAreaElement>(
                `.terminal-canvas-input[data-terminal-session-id="${CSS.escape(sessionId)}"]`,
              )
              ?.focus({ preventScroll: true });
          });
        }
      }}
      onContextMenu={(event) => {
        if (node.type === "terminal") {
          onOpenNodeLabelMenu(node.id, event);
        }
      }}
    >
      {node.type === "terminal" &&
        projectEmoji &&
        zoom < READABLE_TERMINAL_ZOOM && (
          <span
            style={{
              ...styles.projectEmojiZoomBadge,
              transform: `scale(${Math.min(2.2, Math.max(1, 1 / Math.max(zoom, 0.35)))})`,
              transformOrigin: "top left",
            }}
            data-testid="canvas-terminal-project-emoji-zoom"
            title={workspaceLabel}
            aria-hidden="true"
          >
            {projectEmoji}
          </span>
        )}
      <div
        data-testid={
          node.type === "terminal"
            ? "canvas-terminal-node-header"
            : "canvas-node-header"
        }
        style={{
          ...styles.nodeHeader,
          ...(node.type === "terminal" && !agentStatusSummary
            ? styles.terminalNodeHeader
            : null),
          ...(agentStatusSummary ? styles.agentNodeHeader : null),
          // Identity colour is a 7% solid wash on the header (not an edge, not a gradient).
          ...(panelColor && node.type !== "terminal"
            ? {
                background: `color-mix(in srgb, ${panelColor} var(--identity-wash-pct), var(--surface-panel))`,
              }
            : null),
        }}
        onMouseDown={(event) => {
          if (event.button === 1) {
            onPanStart(event);
            return;
          }
          if (event.button !== 0) return;
          onMouseDown(event);
        }}
        onContextMenu={(event) => {
          if (node.type === "terminal") {
            onOpenNodeLabelMenu(node.id, event);
          }
        }}
      >
        {node.type === "terminal" && !agentStatusSummary && terminalActivityLive && (
          // S2.64: a hairline, absolutely placed, so the header never changes height. Real width from the agent's own task list; a dim full line when there is no list.
          <span
            aria-hidden="true"
            data-testid="terminal-progress-hairline"
            style={{
              position: "absolute",
              left: 0,
              bottom: 0,
              height: 2,
              pointerEvents: "none",
              background: "var(--accent-fill)",
              width: `${terminalProgressPercent ?? 100}%`,
              opacity: terminalProgressPercent === null ? 0.25 : 0.9,
            }}
          />
        )}
        <span
          style={{
            ...styles.nodeKind,
            color: panelColor ?? styles.nodeKind.color,
            ...(node.type === "terminal" ? { display: "none" } : null),
          }}
        >
          {nodeKind}
        </span>
        {node.type === "terminal" && projectEmoji && (
          <span
            style={{ ...styles.projectEmojiBadge, display: "none" }}
            data-testid="canvas-terminal-project-emoji"
            title={workspaceLabel}
            aria-label={`${workspaceLabel} project emoji`}
          >
            {projectEmoji}
          </span>
        )}
        {node.type === "terminal" &&
          workstream?.kind === "agent" &&
          !agentStatusSummary && (
            <span
              style={styles.taskBadge}
              title={[
                workstream.startupCommand
                  ? `Starts ${workstream.startupCommand}`
                  : (agentCardTask ?? canvasTaskFallback),
                workstream.providerAvailabilityMessage,
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              <Bot size={12} strokeWidth={1.8} />
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {workstreamLabel(workstream.provider)} · {workstream.status}
              </span>
            </span>
          )}
        {node.type === "terminal" && node.taskBinding && (
          <button
            type="button"
            style={styles.taskBadge}
            title={
              boundTask ? boundTask.title : "Task not found in MASTER_PLAN.md"
            }
            onMouseDown={(event) => event.stopPropagation()}
            onClick={onBindTask}
          >
            <span
              style={{
                ...styles.taskDot,
                background: taskStatusColor(boundTask?.status ?? "unknown"),
              }}
            />
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {node.taskBinding.taskId} ·{" "}
              {taskStatusLabel(boundTask?.status ?? "unknown")}
            </span>
          </button>
        )}
        {node.type === "terminal" && agentStatusSummary ? (
          <div
            style={{ ...styles.agentStatusBlock, ...labelStatusBlockStyle }}
            data-testid="canvas-agent-status-block"
            dir="auto"
            title={`${workspaceLabel} · ${agentCardTask} · ${agentStatusSummary.path} · ${terminalPanelNow}`}
            onMouseDown={(event) => {
              // The name row now fills the header, so it must keep middle-drag panning.
              if (event.button === 1) {
                event.stopPropagation();
                onPanStart(event);
                return;
              }
              onMouseDown(event);
            }}
            onDoubleClick={onRename}
          >
            <div style={styles.terminalStatusKicker}>
              <span
                style={{
                  display: "flex",
                  flex: 1,
                  alignItems: "center",
                  gap: 8,
                  minWidth: 0,
                  flexWrap: "nowrap",
                  overflow: "hidden",
                }}
              >
                {!topic.inferred && topic.source!=='missing' && <span data-testid="canvas-terminal-topic" data-topic-source={topic.source} title={terminalTopicDetails(topic)} style={{fontSize:13.5,lineHeight:'20px',color:'var(--text-primary)',fontWeight:500,minWidth:0,flex:'1 1 auto',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}} dir="auto">{topic.text}</span>}
                <span
                  style={{...styles.workspacePill, ...(!topic.inferred && topic.source!=='missing' ? {display:"none"} : null)}}
                  data-testid="canvas-agent-node-workspace"
                  title={workspaceLabel}
                >
                  {workspaceLabel}
                </span>
              </span>
              {terminalAgentLabel ? (
                <span
                  style={{ ...styles.agentStatusChip, ...(terminalAgentProvider === "codex" ? { color: "var(--provider-codex)" } : null) }}
                  title={`${terminalAgentLabel} agent`}
                  data-testid="canvas-terminal-agent-provider"
                >
                  <AgentProviderIdentity provider={terminalAgentProvider} />
                </span>
              ) : (
                <span
                  style={styles.agentStatusChip}
                  data-testid="canvas-terminal-regular-signifier"
                  title="Regular shell terminal"
                >
                  <TerminalSignifier provider={terminalAgentProvider} />
                </span>
              )}
              <span style={{...styles.attentionBadge,color:terminalHeaderAttention.color}} data-testid="canvas-terminal-node-attention" data-attention-state={terminalHeaderAttention.state} title={terminalHeaderAttention.label}>
                <span aria-hidden="true" style={{...styles.attentionDot,background:terminalHeaderAttention.color}} />{terminalHeaderAttention.label}
              </span>
              {linkedTab && (
                <button
                  type="button"
                  style={styles.terminalConnectAction}
                  data-testid="canvas-agent-connect-terminal"
                  title="Connect terminal"
                  aria-label="Connect terminal"
                  onPointerDown={(event) => event.stopPropagation()}
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    connectLinkedTerminal();
                  }}
                >
                  <TerminalSquare size={13} strokeWidth={1.8} />
                  <span style={tabUnstarted ? undefined : styles.srOnly}>{tabUnstarted ? "Start terminal" : "Connect terminal"}</span>
                </button>
              )}
              {canvasNotice && (
                <span
                  role="status"
                  aria-live="polite"
                  data-testid="canvas-connect-terminal-notice"
                  title={canvasNotice}
                  style={{
                    marginLeft: 8,
                    fontSize: 11,
                    color: "var(--text-secondary)",
                    maxWidth: 320,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {canvasNotice}
                </span>
              )}
            </div>
            <PaneContextPanel goal={terminalPanelGoal} task={presentPaneTask(terminalStatusSummary, agentCardTask)} now={terminalPanelNow} prefix="canvas-agent-node" compact />
            <div style={{display:"none"}} dir="auto">{agentStatusSummary.path}</div>
          </div>
        ) : node.type === "terminal" && (!isAgentTerminal || !agentStatusSummary) ? (
          <div
            style={{ ...styles.terminalStatusBlock, ...labelStatusBlockStyle }}
            data-testid="canvas-terminal-status-block"
            data-pane-id={terminalHeader.paneId}
            data-run-id={terminalHeader.runId ?? ""}
            data-full-path={terminalHeader.fullPath}
            data-goal-source={terminalHeader.sources.goal}
            data-activity-source={terminalHeader.sources.activity}
            data-path-source={terminalHeader.sources.path}
            data-header-version={terminalHeader.version}
            data-header-workspace-source={terminalHeader.sources.workspace}
            data-header-task-source={terminalHeader.sources.goal}
            data-header-title-source={terminalHeader.sources.activity}
            data-header-now-source={terminalHeader.sources.activity}
            dir="auto"
            title={`${workspaceLabel} · ${terminalHeaderTaskDescription} · ${terminalHeaderTitle} · ${terminalHeaderPath}`}
            onMouseDown={(event) => {
              // The name row now fills the header, so it must keep middle-drag panning.
              if (event.button === 1) {
                event.stopPropagation();
                onPanStart(event);
                return;
              }
              onMouseDown(event);
            }}
            onDoubleClick={onRename}
          >
            {renaming && renameEditor}
            <div
              style={{
                ...styles.terminalStatusKicker,
              }}
            >
              <span
                style={{
                  display: "flex",
                  flex: 1,
                  alignItems: "center",
                  gap: 8,
                  minWidth: 0,
                  flexWrap: "nowrap",
                  overflow: "hidden",
                }}
              >
                {!topic.inferred && topic.source!=='missing' && <span data-testid="canvas-terminal-topic" data-topic-source={topic.source} title={terminalTopicDetails(topic)} style={{fontSize:13.5,lineHeight:'20px',color:'var(--text-primary)',fontWeight:500,minWidth:0,flex:'1 1 auto',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}} dir="auto">{topic.text}</span>}
                <span
                  style={{...styles.workspacePill, ...(!topic.inferred && topic.source!=='missing' ? {display:"none"} : null)}}
                  data-testid="canvas-terminal-node-workspace"
                  title={workspaceLabel}
                >
                  {workspaceLabel}
                </span>
                {linkedTab?.childOf && (
                  <span
                    style={{ ...styles.workspacePill, flex: "none", fontSize: 12, fontWeight: 400, color: HELPER_TERMINAL_COLOR }}
                    data-testid="canvas-terminal-node-helper"
                    title="Opened by the terminal the dashed line leads to"
                  >
                    Helper
                  </span>
                )}
                {linkedTab?.earlierSessions && linkedTab.earlierSessions.length > 0 && (
                  <EarlierSessionsChip tabId={linkedTab.id} sessions={linkedTab.earlierSessions} />
                )}
                {terminalBranch && (
                  <span
                    style={{ ...styles.workspacePill, flex: "0 2 auto", fontFamily: "var(--font-mono)", fontSize: 11, fontWeight: 400, color: "var(--text-tertiary)" }}
                    data-testid="canvas-terminal-node-branch"
                    title={`Branch: ${terminalBranch}`}
                  >
                    {terminalBranch}
                  </span>
                )}
                {terminalAgentLabel ? (
                  <span
                    style={{ ...styles.agentStatusChip, ...(terminalAgentProvider === "codex" ? { color: "var(--provider-codex)" } : null) }}
                    title={`${terminalAgentLabel} agent`}
                    data-testid="canvas-terminal-agent-provider"
                  >
                    <AgentProviderIdentity provider={terminalAgentProvider} />
                  </span>
                ) : (
                  <span
                    style={styles.agentStatusChip}
                    data-testid="canvas-terminal-regular-signifier"
                    title="Regular shell terminal"
                  >
                    <TerminalSignifier provider={terminalAgentProvider} />
                  </span>
                )}
                <span
                  style={{
                    ...styles.attentionBadge,
                    color: terminalHeaderAttention.color,
                  }}
                  data-testid="canvas-terminal-node-attention"
                  data-attention-state={terminalHeaderAttention.state}
                  title={terminalHeaderAttention.label}
                >
                  <span
                    style={{
                      ...styles.attentionDot,
                      background: terminalHeaderAttention.color,
                    }}
                  />
                  {terminalHeaderAttention.label}
                </span>
                {linkedTab && (
                  <button
                    type="button"
                    style={styles.terminalConnectAction}
                    data-testid="canvas-terminal-connect-terminal"
                    title="Connect terminal"
                    aria-label="Connect terminal"
                    onPointerDown={(event) => event.stopPropagation()}
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      connectLinkedTerminal();
                    }}
                  >
                    <TerminalSquare size={13} strokeWidth={1.8} />
                    <span style={tabUnstarted ? undefined : styles.srOnly}>{tabUnstarted ? "Start terminal" : "Connect terminal"}</span>
                  </button>
                )}
                {/* The outcome of Connect terminal. It was only rendered on agent cards, so
                    on a plain terminal card the click looked dead (live repro 2026-09-24). */}
                {canvasNotice && (
                  <span
                    role="status"
                    aria-live="polite"
                    data-testid="canvas-terminal-connect-notice"
                    title={canvasNotice}
                    style={{
                      marginLeft: 8,
                      fontSize: 11,
                      color: "var(--text-secondary)",
                      maxWidth: 320,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {canvasNotice}
                  </span>
                )}
              </span>
              {terminalBudgetSignal && (
                <TokenBudgetIndicator
                  signal={terminalBudgetSignal}
                  testId="canvas-terminal-token-budget"
                  onOpenModelPicker={() =>
                    openCodexModelPicker(
                      `terminal-${terminalTabId}-${terminalPaneId}`,
                      linkedTerminalId ?? undefined,
                    )
                  }
                />
              )}
            </div>
            <PaneContextPanel
              goal={terminalPanelGoal}
              task={presentPaneTask(terminalStatusSummary, stabilizedTerminalHeaderTask)}
              now={terminalPanelNow}
              compact
            />
              {(
                <CockpitSnapshotProbe
                  key="cockpit-snapshot-probe"
                  entry={{
                    paneId: terminalPaneId,
                    terminalId: linkedTerminalId ?? undefined,
                    tabId: terminalTabId,
                    groupId: linkedTab?.groupId ?? null,
                    cwd: liveTerminalRoot ?? undefined,
                    path: terminalHeaderPath,
                    workspace: workspaceLabel,
                    previewTitle: terminalTitle,
                    projectEmoji,
                    kind: isAgentTerminal ? "agent" : "shell",
                    task: terminalHeaderTaskDescription,
                    taskSource: terminalHeaderTaskCaptured
                      ? terminalHeader.sources.goal
                      : "missing",
                    context: terminalHeaderHasDisplayableContext
                       ? terminalHeaderContextForSnapshot
                       : "",
                    contextSource: terminalHeaderHasDisplayableContext
                      ? terminalHeader.sources.context === "missing"
                      ? "missing"
                        : terminalHeader.sources.context
                      : "missing",
                    title:
                      terminalHeaderNowRowText ||
                      terminalHeaderContextDescription ||
                      terminalHeaderTitle,
                    titleSource: terminalHeaderNowRowText
                      ? terminalHeader.sources.activity
                      : terminalHeader.sources.context,
                    now: terminalPanelNow,
                    nowSource: terminalHeaderNowRowVisible
                      ? terminalHeader.sources.activity
                      : "missing",
                    status: linkedTerminal?.status,
                    attention: terminalHeaderAttentionState,
                    summaryStatus: linkedTerminal?.statusSummary?.status,
                    statusFromAgentLog: linkedTerminal?.statusSummary?.statusFromAgentLog,
                    tasksFromTodoWrite:
                      terminalStatusSummary?.tasksFromTodoWrite,
                    narration: terminalStatusSummary?.narration,
                    durableActivityTitle:
                      linkedTerminal?.durableActivity?.title,
                    currentActivity: linkedTerminal?.currentActivity,
                    terminalOutput:
                      linkedTerminal?.terminalOutput?.slice(-1800),
                    terminalVisibleText: terminalVisibleText?.slice(-1800),
                    terminalVisibleTextUpdatedAt:
                      terminalPreview?.updatedAt ??
                      linkedTerminal?.terminalVisibleTextUpdatedAt,
                    statusSummarySource: terminalStatusSummaryIsWorkstream
                      ? workstream?.statusSummarySource
                      : linkedTerminal?.statusSummarySource,
                    statusSummaryError: terminalStatusSummaryIsWorkstream
                      ? workstream?.statusSummaryError
                      : linkedTerminal?.statusSummaryError,
                    statusSummaryUpdatedAt: terminalStatusSummaryIsWorkstream
                      ? workstream?.statusSummaryUpdatedAt
                      : linkedTerminal?.statusSummaryUpdatedAt,
                    statusSummaryNarration: (
                      workstream?.statusSummary ?? linkedTerminal?.statusSummary
                    )?.narration,
                    statusSummaryTask: terminalStatusSummary?.task,
                     statusSummaryGoal:
                       terminalHeader.sources.goal === "shell-role"
                         ? terminalHeaderSnapshotGoal
                         : terminalStatusSummary?.mainTask,
                      statusSummaryGoalSource: terminalHeader.sources.goal === "shell-role"
                        ? "shell-role"
                        : terminalStatusSummary?.mainTaskSource ??
                       (terminalHeaderHasDisplayableContext &&
                       terminalHeaderContextDescription !== canvasGoalFallback
                         ? "status-summary"
                       : terminalHeaderHasDisplayableContext
                           ? terminalHeader.sources.context === "shell-role"
                             ? "shell-role"
                             : "missing"
                          : undefined),
                    statusSummaryConfidence:
                      terminalStatusSummary?.confidence ??
                      (terminalHeader.sources.context === "shell-role" ? "high" : undefined),
                    statusSummaryNow: terminalStatusSummary?.now,
                      statusSummaryPath: terminalStatusSummary?.path,
                    taskLineSource: terminalHeaderTaskLine?.source,
                    taskLineRejected: terminalHeaderTaskLine?.rejected,
                    taskLineup: canonicalTerminalTaskLineup.map((item) => ({
                      content: item.content,
                      status: item.status,
                    })),
                      debug: {
                        ...terminalHeader.debug,
                        waitingForOperator: terminalWaitingForOperator,
                        displayGoalKind: terminalPanelGoal.kind,
                        displayGoalSource: terminalPanelGoal.source,
                        displayGoalUpdatedAt: terminalPanelGoal.updatedAt,
                      previewVisibleTextUsed:
                        terminalVisibleText === previewVisibleText,
                    },
                  }}
                />
              )}
            <div
              style={{
                ...(terminalHeaderHasTrustedSummary
                  ? styles.terminalStatusLayout
                  : styles.terminalStatusSummaryColumn),
                display: "none",
              }}
            >
              <div style={styles.terminalStatusSummaryColumn}>
                <div style={styles.terminalStatusGrid}>
                  <span
                    style={styles.terminalStatusFieldValue}
                    data-testid="canvas-terminal-node-header-path"
                    title={terminalHeaderPath}
                  >
                    {terminalHeaderPath}
                  </span>
                  <span
                    data-testid="canvas-terminal-node-now"
                    title={terminalHeaderNow}
                    style={{ display: "none" }}
                  >
                    {terminalHeaderNow}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <span
            style={{ minWidth: 0, flex: 1 }}
            dir="auto"
            title="Double-click to rename"
            onDoubleClick={onRename}
          >
            <div
              style={styles.nodeTitle}
              data-testid={
                workstream?.kind === "agent"
                  ? "canvas-agent-node-header-title"
                  : "canvas-node-header-title"
              }
            >
              {renaming ? (
                renameEditor
              ) : (
                <span style={{ color: labelColor ?? "var(--text-primary)" }}>
                  {agentHeaderTitle ??
                    (node.type === "terminal" ? terminalTitle : node.title)}
                </span>
              )}
            </div>
            {node.type === "terminal" && (
              <div
                style={styles.nodeTitleMeta}
                data-testid={
                  workstream?.kind === "agent"
                    ? "canvas-agent-node-header-meta"
                    : "canvas-node-header-meta"
                }
              >
                {agentHeaderMeta ??
                  (linkedProject
                    ? `${pathTail(liveTerminalRoot)} · ${linkedTab?.title ?? node.title}`
                    : pathTail(liveTerminalRoot))}
              </div>
            )}
            {node.type === "preview" && node.previewUrl && (
              <div style={styles.nodeTitleMeta}>{node.previewUrl}</div>
            )}
          </span>
        )}
        {node.type === "preview" && (
          <button
            style={styles.headerButton}
            title="Open preview pane"
            aria-label="Open preview pane"
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              if (linkedTab) {
                setActiveTab(linkedTab.id);
                if (node.previewPaneId)
                  useWorkspaceStore
                    .getState()
                    .setActivePane(linkedTab.id, node.previewPaneId);
                setWorkspaceMode("split");
              }
            }}
          >
            <Globe size={13} strokeWidth={1.8} />
          </button>
        )}
        {node.type === "terminal" && (
          <div
            data-testid="canvas-terminal-card-actions"
            className="map-card-actions"
            style={{
              ...styles.agentHeaderActions,
              // Column 2 of the identity row (TF-053: never on the Goal line).
            }}
          >
            {workstream?.kind === "agent" && (
              <>
                <button
                  style={styles.headerButton}
                  title="Focus follow-up composer"
                  aria-label="Focus follow-up composer"
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={onFocusWorkstreamComposer}
                >
                  <Bot size={13} strokeWidth={1.8} />
                </button>
                <button
                  style={styles.headerButton}
                  title="Copy agent run brief"
                  aria-label="Copy agent run brief"
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={onCopyWorkstreamBrief}
                >
                  <ClipboardCopy size={13} strokeWidth={1.8} />
                </button>
                <button
                  style={{
                    ...styles.headerButton,
                    opacity: canReviewWorkstream ? undefined : 0.45,
                    cursor: canReviewWorkstream
                      ? styles.headerButton.cursor
                      : "default",
                  }}
                  title={
                    canReviewWorkstream
                      ? "Mark run reviewed"
                      : "Proof and handoff memory are required before review"
                  }
                  aria-label="Mark run reviewed"
                  disabled={!canReviewWorkstream}
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={onReviewWorkstream}
                >
                  <CheckCircle2 size={13} strokeWidth={1.8} />
                </button>
                {workstream.isolationMode === "dedicated-worktree" && (
                  <>
                    <button
                      style={{
                        ...styles.headerButton,
                        opacity: canRequestWorktreeCleanup ? undefined : 0.45,
                        cursor: canRequestWorktreeCleanup
                          ? styles.headerButton.cursor
                          : "default",
                      }}
                      title={
                        canRequestWorktreeCleanup
                          ? "Request worktree cleanup"
                          : "Worktree cleanup already requested"
                      }
                      aria-label="Request worktree cleanup"
                      disabled={!canRequestWorktreeCleanup}
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={onRequestWorktreeCleanup}
                    >
                      <Trash2 size={13} strokeWidth={1.8} />
                    </button>
                    <button
                      style={{
                        ...styles.headerButton,
                        opacity: canExecuteWorktreeCleanup ? undefined : 0.45,
                        cursor: canExecuteWorktreeCleanup
                          ? styles.headerButton.cursor
                          : "default",
                      }}
                      title={
                        canExecuteWorktreeCleanup
                          ? "Execute worktree cleanup"
                          : "Worktree cleanup is complete"
                      }
                      aria-label="Execute worktree cleanup"
                      disabled={!canExecuteWorktreeCleanup}
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={onExecuteWorktreeCleanup}
                    >
                      <X size={13} strokeWidth={1.8} />
                    </button>
                  </>
                )}
                <button
                  style={{
                    ...styles.headerButton,
                    opacity: cancellationPending ? 0.55 : undefined,
                    cursor: cancellationPending
                      ? "default"
                      : styles.headerButton.cursor,
                  }}
                  title={
                    cancellationPending
                      ? "Cancellation already requested"
                      : "Request graceful cancellation"
                  }
                  aria-label="Interrupt agent run"
                  disabled={cancellationPending}
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={onInterruptWorkstream}
                >
                  <Ban size={13} strokeWidth={1.8} />
                </button>
                <button
                  style={styles.headerButton}
                  title="Stop agent run"
                  aria-label="Stop agent run"
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={onStopWorkstream}
                >
                  <Square size={12} strokeWidth={1.8} />
                </button>
                <button
                  style={styles.headerButton}
                  title="Restart agent run"
                  aria-label="Restart agent run"
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={onRestartWorkstream}
                >
                  <RefreshCw size={13} strokeWidth={1.8} />
                </button>
              </>
            )}
            <button
              style={styles.headerButton}
              title={
                node.taskBinding
                  ? "Change task binding"
                  : "Bind MASTER_PLAN task"
              }
              aria-label={
                node.taskBinding
                  ? "Change task binding"
                  : "Bind MASTER_PLAN task"
              }
              onMouseDown={(event) => event.stopPropagation()}
              onClick={onBindTask}
            >
              <ListTodo size={13} strokeWidth={1.8} />
            </button>
            <button
              style={styles.headerButton}
              title="Copy last reply"
              aria-label="Copy last reply"
              data-testid="canvas-terminal-copy-last-reply"
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                const button = event.currentTarget;
                const labels = {
                  copied: "Copied the last reply",
                  "no-chat": "No agent chat found in this terminal",
                  "no-reply": "No reply to copy yet",
                  failed: "Could not copy the last reply",
                } as const;
                void copyPaneLastReply(terminalPaneId).then((outcome) => {
                  button.title = labels[outcome];
                  button.style.color =
                    outcome === "copied" ? "var(--state-running)" : "var(--text-secondary)";
                  window.setTimeout(() => {
                    button.title = "Copy last reply";
                    button.style.color = "";
                  }, 2500);
                });
              }}
            >
              <ClipboardCopy size={13} strokeWidth={1.8} />
            </button>
            <button
              style={styles.headerButton}
              title="Open full terminal"
              aria-label="Open full terminal"
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                      connectLinkedTerminal();
              }}
            >
              <ArrowUpRight size={13} strokeWidth={1.8} />
            </button>
            <button
              style={{ ...styles.closeButton, ...styles.headerButton }}
              title="Close terminal session"
              aria-label={
                linkedTab ? `Close ${linkedTab.title}` : "Remove node"
              }
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                if (linkedTab) {
                  closeTerminalSession(linkedTab.id);
                  return;
                }
                removeCanvasNode(node.id);
              }}
            >
              <X size={13} strokeWidth={1.8} />
            </button>
          </div>
        )}
        {node.type !== "terminal" && (
          <button
            style={{ ...styles.closeButton, ...styles.headerButton }}
            title={
              node.type === "preview"
                ? "Close preview pane"
                : linkedTab
                  ? "Close terminal session"
                  : "Remove node"
            }
            aria-label={
              node.type === "preview"
                ? `Close ${node.title}`
                : linkedTab
                  ? `Close ${linkedTab.title}`
                  : "Remove node"
            }
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              if (node.type === "preview") {
                if (linkedTab && node.previewPaneId) {
                  closePane(linkedTab.id, node.previewPaneId);
                  return;
                }
                removeCanvasNode(node.id);
                return;
              }
              if (linkedTab) {
                closeTerminalSession(linkedTab.id);
                return;
              }
              removeCanvasNode(node.id);
            }}
          >
            <X size={13} strokeWidth={1.8} />
          </button>
        )}
      </div>
      {taskPickerOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            <div
              data-testid="task-binding-picker-scrim"
              style={styles.taskPickerScrim}
              onMouseDown={closeTaskPicker}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Bind MASTER_PLAN task"
              data-testid="task-binding-picker"
              style={styles.taskPicker}
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === "Escape") closeTaskPicker();
              }}
            >
              <div style={styles.taskPickerHeader}>
                <div style={{ minWidth: 0 }}>
                  <div style={styles.taskPickerTitle}>
                    <ListTodo size={16} strokeWidth={1.8} />
                    <span>Bind MASTER_PLAN task</span>
                  </div>
                  <div style={styles.taskPickerMeta}>
                    <span style={styles.taskPickerPill} title={workspaceLabel}>
                      Workspace · {workspaceLabel}
                    </span>
                    <span style={styles.taskPickerPill} title={taskPlanPath}>
                      <FileText size={12} strokeWidth={1.8} />
                      {taskPlanPath}
                    </span>
                    {node.taskBinding && (
                      <span
                        style={styles.taskPickerPill}
                        title={
                          boundTask
                            ? boundTask.title
                            : "Current binding is not present in parsed tasks"
                        }
                      >
                        Current · {node.taskBinding.taskId}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  style={styles.taskPickerButton}
                  aria-label="Close task picker"
                  onClick={closeTaskPicker}
                >
                  <X size={14} strokeWidth={1.8} />
                </button>
              </div>

              <div style={styles.taskPickerSearchRow}>
                <label style={styles.taskPickerSearch}>
                  <Search size={14} strokeWidth={1.8} />
                  <input
                    data-testid="task-binding-search"
                    style={styles.taskPickerInput}
                    value={taskPickerQuery}
                    placeholder="Search task id, title, or status"
                    aria-label="Search MASTER_PLAN tasks"
                    autoFocus
                    onChange={(event) =>
                      setTaskPickerQuery(event.currentTarget.value)
                    }
                  />
                </label>
                <span style={{ color: "var(--text-secondary)", fontSize: 11 }}>
                  {taskOptions.length} of {rootTasks.length}
                </span>
              </div>

              <div
                style={styles.taskPickerList}
                data-testid="task-binding-options"
              >
                {!normalizedTaskRoot ? (
                  <div style={styles.taskPickerEmpty}>
                    This terminal does not have a project root yet. Open it from
                    a project workspace before binding a plan task.
                  </div>
                ) : rootTasks.length === 0 ? (
                  <div style={styles.taskPickerEmpty}>
                    No tasks were parsed from MASTER_PLAN.md. Use the manual
                    task id field below if the task exists in another ledger
                    format.
                  </div>
                ) : taskOptions.length === 0 ? (
                  <div style={styles.taskPickerEmpty}>
                    No tasks match this search. Try a task id, status, or a
                    shorter phrase.
                  </div>
                ) : (
                  taskOptions.map((task) => {
                    const active =
                      task.id.toLowerCase() ===
                      node.taskBinding?.taskId.toLowerCase();
                    return (
                      <button
                        key={task.id}
                        type="button"
                        data-testid="task-binding-option"
                        data-task-id={task.id}
                        style={{
                          ...styles.taskPickerRow,
                          ...(active ? styles.taskPickerRowActive : null),
                        }}
                        title={`${task.id} · ${taskStatusLabel(task.status)} · ${task.title}`}
                        onClick={() => bindTaskId(task.id)}
                      >
                        <span style={styles.taskPickerTaskId}>{task.id}</span>
                        <span style={{ minWidth: 0 }}>
                          <span style={styles.taskPickerTaskTitle}>
                            {task.title}
                          </span>
                          <span style={styles.taskPickerTaskMeta}>
                            {task.rawStatus || taskStatusLabel(task.status)}
                          </span>
                        </span>
                        <span
                          style={{
                            ...styles.taskPickerStatus,
                            background: `color-mix(in srgb, ${taskStatusColor(task.status)} 14%, var(--surface-rail))`,
                          }}
                        >
                          <span
                            style={{
                              ...styles.taskDot,
                              background: taskStatusColor(task.status),
                            }}
                          />
                          {active ? "Bound" : taskStatusLabel(task.status)}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <div style={styles.taskPickerFooter}>
                <label style={styles.taskPickerManualBlock}>
                  <span style={styles.taskPickerLabel}>Manual task id</span>
                  <input
                    data-testid="task-binding-manual-input"
                    style={styles.taskPickerManual}
                    value={manualTaskId}
                    placeholder="TC-021"
                    aria-label="Manual task id"
                    onChange={(event) =>
                      setManualTaskId(event.currentTarget.value)
                    }
                    onKeyDown={(event) => {
                      if (event.key !== "Enter") return;
                      event.preventDefault();
                      bindTaskId(manualTaskId);
                    }}
                  />
                </label>
                <div style={styles.taskPickerActions}>
                  {node.taskBinding && (
                    <button
                      type="button"
                      data-testid="task-binding-clear"
                      style={{
                        ...styles.taskPickerButton,
                        ...styles.taskPickerDangerButton,
                      }}
                      onClick={clearTaskBinding}
                    >
                      Clear binding
                    </button>
                  )}
                  <button
                    type="button"
                    style={styles.taskPickerButton}
                    onClick={closeTaskPicker}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="task-binding-manual-bind"
                    style={{
                      ...styles.taskPickerButton,
                      ...styles.taskPickerPrimaryButton,
                      opacity:
                        normalizedTaskRoot && manualTaskId.trim() ? 1 : 0.52,
                      cursor:
                        normalizedTaskRoot && manualTaskId.trim()
                          ? "pointer"
                          : "default",
                    }}
                    disabled={!normalizedTaskRoot || !manualTaskId.trim()}
                    onClick={() => bindTaskId(manualTaskId)}
                  >
                    Bind
                  </button>
                </div>
              </div>
            </div>
          </>,
          document.body,
        )}
      {shouldOverlayTerminal &&
        terminalOverlayRoot &&
        terminalOverlayBounds &&
        liveTerminalComponent &&
        createPortal(
          <div
            data-testid="canvas-terminal-live-overlay"
            data-node-id={node.id}
            style={{
              ...styles.terminalOverlayPane,
              left: terminalOverlayBounds.left,
              top: terminalOverlayBounds.top,
              width: terminalOverlayBounds.width,
              height: terminalOverlayBounds.height,
            }}
          >
            {liveTerminalComponent}
          </div>,
          terminalOverlayRoot,
        )}
      <div
        style={
          node.type === "terminal"
            ? {
                ...(workstream?.kind === "agent"
                  ? styles.terminalBodyWithTasks
                  : styles.shellTerminalBody),
                ...styles.liveTerminalBody,
                // The task panel is a real second column INSIDE the card: a narrow
                // icon rail when collapsed, the full list when expanded. The terminal
                // (column 1) makes room for it, so the two read as one card with a
                // single divider — no detached floating slab, no gap. overflow:hidden
                // keeps everything clipped to the card.
                gridTemplateColumns: taskSidebarCollapsed
                  ? "minmax(0, 1fr) 44px"
                  : "minmax(0, 1fr) 224px",
                overflow: "hidden",
              }
            : node.type === "note"
              ? styles.noteBody
              : node.type === "board"
                ? styles.boardBody
                : styles.nodeBody
        }
        onMouseDown={
          node.type === "terminal"
            ? (event) => {
                event.stopPropagation();
                activateTerminalNode();
              }
            : undefined
        }
        onClick={
          node.type === "terminal"
            ? (event) => event.stopPropagation()
            : undefined
        }
        onWheel={
          node.type === "terminal"
            ? (event) => event.stopPropagation()
            : undefined
        }
      >
        {node.type === "terminal" ? (
          <div
            ref={terminalBodyRef}
            style={styles.terminalBodyTaskContent}
            data-testid="canvas-terminal-task-content"
          >
            {workstream?.kind === "agent" ? (
              <div style={styles.agentCockpit}>
                <div
                  style={styles.agentMissionPanel}
                  data-testid="agent-cockpit-panel"
                >
                  <div style={styles.agentMissionHeader}>
                    <span style={{ minWidth: 0 }}>
                      <div style={styles.agentMissionLabel}>Task</div>
                      <div
                        style={{
                          ...styles.agentMissionText,
                          // Map.dc.html: the line turns warm only when it needs the owner.
                          ...(terminalHeaderAttention.state === "waiting" ? { color: "var(--accent)" } : null),
                        }}
                        title={agentCardTask ?? canvasTaskFallback}
                      >
                        {agentCardTask ?? canvasTaskFallback}
                      </div>
                    </span>
                    <span style={styles.agentStatusPill} title={terminalHeaderAttention.label}>
                      <span aria-hidden="true" style={{ ...styles.attentionDot, background: terminalHeaderAttention.color }} />
                      {workstream.phase ?? workstream.status}
                    </span>
                  </div>
                  <form
                    style={styles.agentComposer}
                    aria-label="Agent operator composer"
                    onSubmit={onSubmitWorkstreamInput}
                  >
                    <textarea
                      ref={composerRef}
                      style={styles.agentComposerInput}
                      aria-label="Agent follow-up prompt"
                      placeholder="Prompt the agent..."
                      value={operatorDraft}
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => setOperatorDraft(event.target.value)}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (
                          (event.metaKey || event.ctrlKey) &&
                          event.key === "Enter"
                        ) {
                          event.preventDefault();
                          queueOperatorDraft();
                        }
                      }}
                    />
                    <button
                      type="button"
                      style={{
                        ...styles.agentComposerButton,
                        display: canDraftRecovery
                          ? styles.agentComposerButton.display
                          : "none",
                      }}
                      aria-label="Draft recovery prompt"
                      title="Draft recovery prompt"
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={onDraftRecoveryPrompt}
                    >
                      <RefreshCw size={14} strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      style={{
                        ...styles.agentComposerButton,
                        display: canDraftProofRequest
                          ? styles.agentComposerButton.display
                          : "none",
                      }}
                      aria-label="Draft proof request"
                      title="Draft proof request"
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={onDraftProofRequest}
                    >
                      <FileText size={14} strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      style={{
                        ...styles.agentComposerButton,
                        display: canDraftStatusCheck
                          ? styles.agentComposerButton.display
                          : "none",
                      }}
                      aria-label="Draft status check"
                      title="Draft status check"
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={onDraftStatusCheck}
                    >
                      <NotebookText size={14} strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      style={{
                        ...styles.agentComposerButton,
                        opacity: operatorDraft.trim() ? undefined : 0.45,
                        cursor: operatorDraft.trim() ? "pointer" : "default",
                      }}
                      aria-label="Save operator memory"
                      title="Save handoff memory"
                      disabled={!operatorDraft.trim()}
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={saveOperatorMemory}
                    >
                      <ClipboardCopy size={14} strokeWidth={2} />
                    </button>
                    <button
                      type="submit"
                      style={{
                        ...styles.agentComposerButton,
                        ...(terminalHeaderAttention.state === "waiting"
                          ? { background: "var(--accent-fill)", color: "var(--surface-base)" }
                          : null),
                        opacity: operatorDraft.trim() ? undefined : 0.45,
                        cursor: operatorDraft.trim() ? "pointer" : "default",
                      }}
                      aria-label="Queue follow-up prompt"
                      title="Send prompt to agent"
                      disabled={!operatorDraft.trim()}
                      onMouseDown={(event) => event.stopPropagation()}
                    >
                      <SendHorizontal size={14} strokeWidth={1.8} />
                    </button>
                  </form>
                  <details style={styles.agentDetails}>
                    <summary style={styles.agentDetailsSummary}>
                      Details
                    </summary>
                    <div style={styles.agentDetailsBody}>
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent current activity"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={agentCardNow}
                        >
                          <span style={styles.agentProviderCellLabel}>Now</span>
                          <span style={styles.agentProviderCellValue}>
                            {agentCardNow}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={workstreamActivityMeta(workstream)}
                        >
                          <span style={styles.agentProviderCellLabel}>Signal</span>
                          <span style={styles.agentProviderCellValue}>
                            {workstreamActivityMeta(workstream)}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent operator guidance"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={workstream.lastSummary ?? "No summary yet"}
                        >
                          <span style={styles.agentProviderCellLabel}>Summary</span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.lastSummary ?? "Starting workstream"}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={workstream.nextAction ?? "Watch provider response"}
                        >
                          <span style={styles.agentProviderCellLabel}>Next</span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.nextAction ?? "Watch provider response"}
                          </span>
                        </div>
                      </div>
                      {latestMissionControlInput && (
                        <div
                          style={styles.agentDecisionRow}
                          aria-label="Agent cockpit ask"
                          data-testid="canvas-agent-cockpit-ask"
                        >
                          <div
                            style={styles.agentDecisionCell}
                            title={latestMissionControlInput.text}
                          >
                            <span style={styles.agentProviderCellLabel}>
                              Cockpit ask
                            </span>
                            <span style={styles.agentProviderCellValue}>
                              {latestMissionControlInput.text}
                            </span>
                          </div>
                          <div
                            style={styles.agentDecisionCell}
                            title={
                              latestMissionControlInput.sentAt
                                ? "Mission-control ask was sent to the provider"
                                : "Mission-control ask is queued for dispatch"
                            }
                          >
                            <span style={styles.agentProviderCellLabel}>
                              Ask state
                            </span>
                            <span style={styles.agentProviderCellValue}>
                              {latestMissionControlInput.label ?? "Mission control"}{" "}
                              ·{" "}
                              {latestMissionControlInput.sentAt ? "sent" : "queued"}
                            </span>
                          </div>
                        </div>
                      )}
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent memory"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.memory ?? "No agent memory reported yet."
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>Memory</span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.memory ?? "No agent memory reported yet."}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentInputStrip}
                        aria-label="Agent input history"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            latestInput?.text ?? "No operator input queued yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Latest input
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {latestInput?.text ?? "None"}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            latestInput?.sentAt
                              ? "Prompt has been sent to the provider"
                              : latestInput
                                ? "Prompt is queued for dispatch"
                                : "No prompt yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Input
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {latestInput
                              ? latestInput.sentAt
                                ? "sent"
                                : "queued"
                              : "none"}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent local context"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={workstream.cwd ?? "No launch cwd recorded"}
                        >
                          <span style={styles.agentProviderCellLabel}>Cwd</span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.cwdLabel ?? "workspace root unknown"}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.gitRoot ?? "No git repository detected"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>Git</span>
                          <span style={styles.agentProviderCellValue}>
                            {formatWorkstreamBranch(workstream)}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent workspace isolation"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.worktreePath ??
                            "No worktree path recorded"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Worktree
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.worktreePath ?? "unknown"}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.isolationNote ??
                            "Worktree isolation policy"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Isolation
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {formatWorkstreamIsolation(
                              workstream.isolationMode,
                              workstream.isolationStatus,
                            )}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent worktree cleanup"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.worktreeCleanupNote ??
                            "No cleanup status recorded"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Cleanup
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.worktreeCleanupStatus ?? "unknown"}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.worktreeCleanupNote ??
                            "No cleanup note recorded"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Cleanup note
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.worktreeCleanupNote ?? "pending"}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent output details"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.evidence ?? "No evidence reported yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Evidence
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.evidence ?? "pending"}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.artifact ?? "No artifact reported yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Artifact
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.artifact ?? "pending"}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentProviderGrid}
                        aria-label="Agent provider control surface"
                      >
                        <div
                          style={styles.agentProviderCell}
                          title={workstream.launchMode ?? "Terminal command"}
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Launch
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.launchMode ?? "terminal"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.readinessCheck ??
                            workstream.providerAvailabilityMessage
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Readiness
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.providerAvailable === false
                              ? "unavailable"
                              : (workstream.readiness ?? "unknown")}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.authCheck ??
                            "Auth inferred from provider output"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Auth
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.readiness === "auth-required"
                              ? "required"
                              : workstream.readiness === "provider-ready"
                                ? "ready"
                                : "watching"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.structuredStatus
                              ? "Provider-native status"
                              : "Status inferred from terminal output"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Status
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.structuredStatus
                              ? "structured"
                              : "terminal inferred"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.controlProtocol ??
                            workstream.stopBehavior ??
                            "PTY interrupt/kill"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Control
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.structuredStatus
                              ? "markers + pty"
                              : "pty fallback"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.stage ??
                            "Provider has not reported a work stage"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Stage
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.stage ?? "pending"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.confidence ??
                            "Provider has not reported confidence"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Confidence
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.confidence ?? "pending"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.risk ?? "Provider has not reported risk"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Risk
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.risk ?? "pending"}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentRunRecordRow}
                        aria-label="Agent run record"
                      >
                        <div
                          style={styles.agentProviderCell}
                          title={workstream.runId ?? "Run id pending"}
                        >
                          <span style={styles.agentProviderCellLabel}>Run</span>
                          <span style={styles.agentProviderCellValue}>
                            {shortRunId(workstream.runId)} · g
                            {workstream.generation ?? 0}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title="Queued prompts"
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Prompts
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.promptCount ?? 0}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title="Prompts sent to the provider"
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Sent
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.sentCount ?? 0}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title="Structured provider signals"
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Signals
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.signalCount ?? 0}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title="Operator control actions"
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Control
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.controlCount ?? 0}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.outcome ??
                            workstream.lastSummary ??
                            "No outcome yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Outcome
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.outcome ?? "Pending"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            typeof workstream.exitCode === "number"
                              ? `Provider exited with code ${workstream.exitCode}`
                              : "Provider has not exited"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Exit
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {typeof workstream.exitCode === "number"
                              ? workstream.exitCode
                              : "pending"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.completedAt
                              ? `Completed ${new Date(workstream.completedAt).toLocaleString()}`
                              : "Run not complete yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Done
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {runTimestamp(workstream.completedAt)}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.reviewedAt
                              ? `Reviewed ${new Date(workstream.reviewedAt).toLocaleString()}`
                              : "Run not reviewed yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Reviewed
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {runTimestamp(workstream.reviewedAt)}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentTimeline}
                        aria-label="Agent run timeline"
                      >
                        {(workstream.events ?? []).slice(-3).map((event) => (
                          <div
                            key={event.id}
                            style={styles.agentEvent}
                            title={event.detail ?? event.label}
                          >
                            <div style={styles.agentEventTop}>
                              <span style={styles.agentEventKind}>
                                {event.kind}
                              </span>
                              <span style={styles.agentEventTime}>
                                {shortEventTime(event.at)}
                              </span>
                            </div>
                            <div style={styles.agentEventLabel}>
                              {event.label}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </details>
                </div>
                <div
                  className="agent-terminal-slot"
                  style={styles.agentTerminalSlot}
                >
                  {body}
                </div>
              </div>
            ) : (
              body
            )}
          </div>
        ) : (
          body
        )}
        {node.type === "terminal" && (
          <TerminalBodyTaskSidebar
            rows={terminalBodyTasks}
            testIdPrefix={terminalBodyTaskPrefix}
            ariaLabel={
              workstream?.kind === "agent"
                ? "Agent terminal tasks"
                : "Terminal tasks"
            }
            recent={terminalDisplaySummaryBase.recent}
            collapsed={taskSidebarCollapsed}
            onToggleCollapsed={toggleTaskSidebarCollapsed}
            emptyText={
              detectedLaneTaskId
                ? `No checklist found for ${detectedLaneTaskId}. Add Acceptance bullets in MASTER_PLAN.md to show done and not-done tasks.`
                : workstream?.kind === "agent"
                  ? "No structured task lineup has been created for this agent yet."
                  : "No task list captured for this run."
            }
          />
        )}
      </div>
      {selected && (
        <>
          {(
            ["n", "s", "e", "w", "ne", "nw", "se", "sw"] as ResizeDirection[]
          ).map((direction) => (
            <div
              key={direction}
              style={handleStyle(direction)}
              onMouseDown={(event) => onResizeMouseDown(event, direction)}
              title={`Resize ${direction.toUpperCase()}`}
            />
          ))}
          {isResizing && (
            <div style={styles.sizeBadge}>
              {Math.round(node.width)} × {Math.round(node.height)}
            </div>
          )}
        </>
      )}
    </section>
  );
}

// Memoized so one node's preview/state update (parent re-render + .map) does not
// re-render every other node. Props are referentially stable: the parent passes
// useCallback'd handlers and per-node `terminalPreview` entries that only change
// for the node whose preview actually updated.
const CanvasNodeView = memo(CanvasNodeViewImpl);

export function MagicCanvas() {
  startStatusPollLoop();
  const canvasState = useWorkspaceStore((state) => state.canvasState);
  const tabs = useWorkspaceStore((state) => state.tabs);
  // FEATURE-64: a line from each parent agent's card to the children it started.
  const childLinks = useMemo(() => childLinkSegments(tabs, canvasState.nodes), [tabs, canvasState.nodes]);
  // The "Agent runs" summary covers the map; the operator must be able to close it.
  const [agentLaneHidden, setAgentLaneHidden] = useState(() => {
    try {
      return window.localStorage.getItem("termfleet.agentLaneHidden") === "1";
    } catch {
      return false;
    }
  });
  const hideAgentLane = useCallback(() => {
    setAgentLaneHidden(true);
    try {
      window.localStorage.setItem("termfleet.agentLaneHidden", "1");
    } catch {
      // Hidden for this session only.
    }
  }, []);
  const groups = useWorkspaceStore((state) => state.groups);
  const sidebarGroupOrder = useWorkspaceStore((state) => state.workspaceUiState.canvasSidebarGroupOrder);
  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const setActiveTab = useWorkspaceStore((state) => state.setActiveTab);
  const addCanvasNode = useWorkspaceStore((state) => state.addCanvasNode);
  const updateCanvasNode = useWorkspaceStore((state) => state.updateCanvasNode);
  const updateCanvasViewport = useWorkspaceStore(
    (state) => state.updateCanvasViewport,
  );
  const changeCanvasViewport = useCallback(
    (
      trigger: Parameters<typeof recordMapViewportChange>[0],
      patch: Partial<{ x: number; y: number; zoom: number }>,
    ) => {
      updateCanvasViewport(patch, trigger);
    },
    [updateCanvasViewport],
  );
  const selectCanvasNodes = useWorkspaceStore(
    (state) => state.selectCanvasNodes,
  );
  const alignCanvasNodes = useWorkspaceStore((state) => state.alignCanvasNodes);
  const distributeCanvasNodes = useWorkspaceStore(
    (state) => state.distributeCanvasNodes,
  );
  const arrangeProjectRow = useWorkspaceStore(
    (state) => state.arrangeProjectRow,
  );
  const arrangeCanvasProjectLanes = useWorkspaceStore(
    (state) => state.arrangeCanvasProjectLanes,
  );
  const openFiles = useWorkspaceStore((state) => state.openFiles);
  const shellRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [terminalOverlayRoot, setTerminalOverlayRoot] =
    useState<HTMLDivElement | null>(null);
  const panRef = useRef<{
    x: number;
    y: number;
    viewportX: number;
    viewportY: number;
    zoom: number;
    nextX: number;
    nextY: number;
  } | null>(null);
  const panRafRef = useRef<number | null>(null);
  const autoFittedCanvasTargetRef = useRef<string | null>(null);
  const [fileIndex, setFileIndex] = useState(0);
  // Map toolbar collapses to a single "Map" chip so it stops covering the canvas.
  // The choice is sticky across relaunches.
  const [toolbarOpen, setToolbarOpen] = useState(() => {
    try {
      return window.localStorage.getItem(MAP_TOOLBAR_OPEN_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const [tidyMenuOpen, setTidyMenuOpen] = useState(false);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [terminalPreviews, setTerminalPreviews] = useState<
    Record<string, TerminalPreviewEntry>
  >({});
  // Per-node throttle state for preview updates (leading + trailing).
  const previewThrottleRef = useRef<
    Map<
      string,
      { lastFlush: number; timer: number | null; pending: GridSnapshot | null }
    >
  >(new Map());
  const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);
  // --- Viewport culling: bound how many terminal nodes mount a live renderer ---
  // Measured size of the map viewport, used to project the visible canvas rect.
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  // Recency of last-live, per node id, for LRU/hysteresis when over the cap.
  const liveRecencyRef = useRef<Map<string, number>>(new Map());
  const liveTickRef = useRef(0);

  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    const apply = () =>
      setContainerSize({ width: el.clientWidth, height: el.clientHeight });
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Drop preview snapshots (and their throttle state) for nodes that no longer
  // exist. Previously entries were only ever added, so every closed terminal
  // leaked a full grid snapshot for the life of the session.
  useEffect(() => {
    const validIds = new Set(canvasState.nodes.map((n) => n.id));
    for (const id of previewThrottleRef.current.keys()) {
      if (!validIds.has(id)) {
        const entry = previewThrottleRef.current.get(id);
        if (entry?.timer != null) clearTimeout(entry.timer);
        previewThrottleRef.current.delete(id);
      }
    }
    setTerminalPreviews((current) => {
      let changed = false;
      const next: Record<string, TerminalPreviewEntry> = {};
      for (const [id, entry] of Object.entries(current)) {
        if (validIds.has(id)) next[id] = entry;
        else changed = true;
      }
      return changed ? next : current;
    });
  }, [canvasState.nodes]);

  // Clear any pending throttle timers on unmount.
  useEffect(() => {
    const throttle = previewThrottleRef.current;
    return () => {
      for (const entry of throttle.values()) {
        if (entry.timer != null) clearTimeout(entry.timer);
      }
      throttle.clear();
    };
  }, []);

  const { viewport, nodes, selectedNodeId, selectedNodeIds } = canvasState;
  const selectedCanvasNodeIds =
    selectedNodeIds ?? (selectedNodeId ? [selectedNodeId] : []);
  const selectedCanvasNodes = useMemo(
    () =>
      selectedCanvasNodeIds
        .map((id) => nodes.find((node) => node.id === id))
        .filter((node): node is CanvasNode => Boolean(node)),
    [nodes, selectedCanvasNodeIds],
  );
  useEffect(() => {
    if (containerSize.width <= 0 || containerSize.height <= 0 || !nodes.length)
      return;
    const target =
      nodes.find(
        (node) => node.type === "terminal" && node.terminalTabId === activeTabId,
      ) ??
      nodes.find((node) => node.type === "terminal") ??
      selectedCanvasNodes.find((node) => node.type === "terminal") ??
      nodes[0];
    if (!target) return;
    // Fit the initial map target once. Creating or activating another terminal
    // must not steal the operator's current map position; explicit Fit active
    // remains available through the map controls and card actions.
    if (autoFittedCanvasTargetRef.current !== null) return;
    // A persisted viewport belongs to the operator while it still contains the
    // restored target. A stale checkpoint can leave the camera beyond every
    // restored card, though; in that case the restart looked empty even though
    // hydration had rebuilt the terminals correctly. Repair only that case so a
    // deliberate, visible map position remains untouched.
    const viewLeft = -viewport.x / viewport.zoom;
    const viewTop = -viewport.y / viewport.zoom;
    const viewRight = (containerSize.width - viewport.x) / viewport.zoom;
    const viewBottom = (containerSize.height - viewport.y) / viewport.zoom;
    const targetIsVisible =
      target.x >= viewLeft &&
      target.x + target.width <= viewRight &&
      target.y >= viewTop &&
      target.y + target.height <= viewBottom;
    // Any part of the card on screen means the operator can find it: a scrolled or
    // zoomed camera that trims the card is a choice, not a lost view.
    const targetIntersectsView =
      target.x < viewRight &&
      target.x + target.width > viewLeft &&
      target.y < viewBottom &&
      target.y + target.height > viewTop;
    // Only move the camera to rescue an off-screen card; a card the operator can
    // already see stays exactly where it is, even on the default camera.
    if (targetIsVisible || targetIntersectsView) {
      autoFittedCanvasTargetRef.current = "preserved-operator-viewport";
      return;
    }
    // Never open below readable zoom: under it the primary terminal drops to the
    // static preview and the operator lands on a dead card. A card wider than the
    // map keeps its left edge (header, prompt) in view instead.
    const zoom = READABLE_TERMINAL_ZOOM;
    const centeredX = (containerSize.width - target.width * zoom) / 2;
    changeCanvasViewport("startup-offscreen-rescue", {
      x: Math.max(16, centeredX) - target.x * zoom,
      y: Math.max(40, (containerSize.height - target.height * zoom) / 2) - target.y * zoom,
      zoom,
    });
    autoFittedCanvasTargetRef.current = target.id;
  }, [activeTabId, changeCanvasViewport, containerSize, nodes, selectedCanvasNodes, viewport]);
  const activeTab = useMemo(
    () => tabs.find((tab) => tab.id === activeTabId),
    [activeTabId, tabs],
  );
  // Which project a tidy would act on, and how many cards of ANY kind belong
  // to it. Notes, boards and localhost previews count exactly like terminals —
  // tidy moves every card, so it must be enabled by every card too.
  const canvasNodeProjects = useMemo(
    () => resolveCanvasNodeProjects(nodes, tabs),
    [nodes, tabs],
  );
  // One label per project that has cards on the map, in map order (left to
  // right), so the strip reads like the side list's "By project" sections.
  const mapProjects = useMemo(() => {
    const byProject = new Map<
      string,
      { minX: number; minY: number; maxX: number; maxY: number; count: number }
    >();
    for (const node of nodes) {
      const projectId = canvasNodeProjects.get(node.id);
      if (!projectId || projectId === CANVAS_UNFILED_PROJECT_ID) continue;
      const box = byProject.get(projectId);
      if (box) {
        box.minX = Math.min(box.minX, node.x);
        box.minY = Math.min(box.minY, node.y);
        box.maxX = Math.max(box.maxX, node.x + node.width);
        box.maxY = Math.max(box.maxY, node.y + node.height);
        box.count += 1;
      } else {
        byProject.set(projectId, {
          minX: node.x,
          minY: node.y,
          maxX: node.x + node.width,
          maxY: node.y + node.height,
          count: 1,
        });
      }
    }
    const projects = [...byProject.entries()]
      .map(([id, box]) => {
        const group = groups.find((candidate) => candidate.id === id);
        return { id, group, label: group?.name ?? id, emoji: "", ...box };
      })
      .sort((a, b) => {
        // Same order as the sidebar: the saved group order, never map position.
        const slot = (id: string) => {
          const index = sidebarGroupOrder.indexOf(id);
          return index === -1 ? Number.MAX_SAFE_INTEGER : index;
        };
        return slot(a.id) - slot(b.id) || a.minX - b.minX || a.minY - b.minY;
      });
    const used = new Set<string>();
    // A group's icon is permanent: read it as-is, duplicates included.
    for (const project of projects) {
      const own = project.group?.emoji;
      if (own) project.emoji = own;
    }
    for (const project of projects) if (project.emoji) used.add(project.emoji);
    for (const project of projects) {
      if (project.emoji) continue;
      project.emoji = projectEmojiFor(
        project.group?.projectRoot ?? project.label,
        used,
      );
      used.add(project.emoji);
    }
    return projects;
  }, [canvasNodeProjects, groups, nodes, sidebarGroupOrder]);
  const revealMapProject = useCallback(
    (project: (typeof mapProjects)[number]) => {
      const width = containerSize.width || window.innerWidth;
      const height = containerSize.height || window.innerHeight;
      const padding = 48;
      const top = 64; // clear the project strip and the map tools
      const boxWidth = Math.max(1, project.maxX - project.minX);
      const boxHeight = Math.max(1, project.maxY - project.minY);
      const zoom = clamp(
        Math.min(
          1,
          (width - padding * 2) / boxWidth,
          (height - top - padding) / boxHeight,
        ),
        MIN_ZOOM,
        MAX_ZOOM,
      );
      changeCanvasViewport("project-reveal", {
        zoom,
        x: width / 2 - (project.minX + boxWidth / 2) * zoom,
        y:
          top +
          (height - top - padding) / 2 -
          (project.minY + boxHeight / 2) * zoom,
      });
      window.dispatchEvent(
        new CustomEvent(MAP_REVEAL_PROJECT_EVENT, {
          detail: { projectId: project.id },
        }),
      );
    },
    [changeCanvasViewport, containerSize.height, containerSize.width],
  );
  const projectRowGroupId = useMemo(() => {
    const selectedProjectId = selectedCanvasNodes
      .map((node) => canvasNodeProjects.get(node.id))
      .find((projectId) => Boolean(projectId));
    return selectedProjectId ?? activeTab?.groupId ?? null;
  }, [activeTab?.groupId, canvasNodeProjects, selectedCanvasNodes]);
  const projectRowMemberCount = useMemo(() => {
    if (!projectRowGroupId) return 0;
    return nodes.filter(
      (node) => canvasNodeProjects.get(node.id) === projectRowGroupId,
    ).length;
  }, [canvasNodeProjects, nodes, projectRowGroupId]);
  const canDistributeCanvasNodes = selectedCanvasNodes.length >= 3;
  const canArrangeProjectRow =
    Boolean(projectRowGroupId) && projectRowMemberCount >= 2;
  const canvasLaneCount = useMemo(
    () => countCanvasLanes(nodes, tabs),
    [nodes, tabs],
  );
  const canArrangeCanvasProjectLanes = canvasLaneCount >= 2;
  const canTidyCanvas = canArrangeProjectRow || canArrangeCanvasProjectLanes;
  // Screen-space anchor for the contextual align/distribute bar: centred on the
  // selection's bounding box, floating just above its top edge.
  const selectionToolbarAnchor = useMemo(() => {
    if (selectedCanvasNodes.length < 2) return null;
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    for (const node of selectedCanvasNodes) {
      minX = Math.min(minX, node.x);
      maxX = Math.max(maxX, node.x + node.width);
      minY = Math.min(minY, node.y);
    }
    if (
      !Number.isFinite(minX) ||
      !Number.isFinite(maxX) ||
      !Number.isFinite(minY)
    )
      return null;
    const left = ((minX + maxX) / 2) * viewport.zoom + viewport.x;
    const top = minY * viewport.zoom + viewport.y - 12;
    return {
      left: Math.max(left, SELECTION_TOOLBAR_MIN_LEFT),
      top: Math.max(top, SELECTION_TOOLBAR_MIN_TOP),
    };
  }, [selectedCanvasNodes, viewport.x, viewport.y, viewport.zoom]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        MAP_TOOLBAR_OPEN_KEY,
        toolbarOpen ? "1" : "0",
      );
    } catch {
      // Storage can be unavailable (private mode); the toolbar still works.
    }
    if (!toolbarOpen) setTidyMenuOpen(false);
  }, [toolbarOpen]);

  useEffect(() => {
    if (!canTidyCanvas) setTidyMenuOpen(false);
  }, [canTidyCanvas]);

  // Dismiss the Tidy popover on outside click or Escape.
  useEffect(() => {
    if (!tidyMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!toolbarRef.current?.contains(event.target as Node))
        setTidyMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTidyMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [tidyMenuOpen]);
  const liveNodeIds = useMemo(() => {
    const live = new Set<string>();
    if (!MAP_LIVE_TERMINALS_ENABLED) return live;
    // Below readable zoom every terminal already renders the cheap DOM preview,
    // so no live renderers are mounted regardless — nothing to cull.
    if (viewport.zoom < READABLE_TERMINAL_ZOOM) return live;

    const selectedIds =
      selectedNodeIds ?? (selectedNodeId ? [selectedNodeId] : []);
    const selectedTerminalNodeId =
      selectedIds.find((id) =>
        nodes.some((node) => node.id === id && node.type === "terminal"),
      ) ?? null;
    const activeTabNodeId = activeTabId
      ? (nodes.find(
          (node) =>
            node.type === "terminal" && node.terminalTabId === activeTabId,
        )?.id ?? null)
      : null;
    const primaryLiveNodeId = selectedTerminalNodeId ?? activeTabNodeId;
    const { x, y, zoom } = viewport;
    const { width: w, height: h } = containerSize;
    // Invert the stage transform to get the visible rect in canvas space, then
    // inflate by the overscan so nodes warm up just before scrolling into view.
    const viewLeft = -x / zoom - CULL_OVERSCAN_PX;
    const viewTop = -y / zoom - CULL_OVERSCAN_PX;
    const viewRight = (w - x) / zoom + CULL_OVERSCAN_PX;
    const viewBottom = (h - y) / zoom + CULL_OVERSCAN_PX;

    const recency = liveRecencyRef.current;
    const alwaysLive: string[] = [];
    const candidates: string[] = [];
    for (const node of nodes) {
      if (node.type !== "terminal") continue;
      // Keep exactly one primary work surface streaming even if off screen.
      const isAlwaysLive = node.id === primaryLiveNodeId;
      const intersects =
        w > 0 &&
        h > 0 &&
        node.x < viewRight &&
        node.x + node.width > viewLeft &&
        node.y < viewBottom &&
        node.y + node.height > viewTop;
      if (isAlwaysLive) alwaysLive.push(node.id);
      else if (intersects) candidates.push(node.id);
    }

    for (const id of alwaysLive) live.add(id);
    const remaining = Math.max(0, MAX_LIVE_TERMINALS - live.size);
    if (candidates.length <= remaining) {
      for (const id of candidates) live.add(id);
    } else {
      // Over the cap: keep the most-recently-live candidates (hysteresis avoids
      // dropping a node that just streamed while panning).
      candidates
        .sort((a, b) => (recency.get(b) ?? 0) - (recency.get(a) ?? 0))
        .slice(0, remaining)
        .forEach((id) => live.add(id));
    }
    return live;
  }, [
    nodes,
    viewport,
    containerSize,
    selectedNodeId,
    selectedNodeIds,
    activeTabId,
  ]);

  // Advance recency for currently-live nodes (used as hysteresis next compute).
  useEffect(() => {
    const recency = liveRecencyRef.current;
    for (const id of liveNodeIds) {
      liveTickRef.current += 1;
      recency.set(id, liveTickRef.current);
    }
  }, [liveNodeIds]);
  const selectionStartRef = useRef<{
    clientX: number;
    clientY: number;
    canvasX: number;
    canvasY: number;
  } | null>(null);
  // Right-click "create here" menu. Screen coords place the menu; canvas coords
  // drop the new node where the cursor is.
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    canvasX: number;
    canvasY: number;
  } | null>(null);
  const [labelMenu, setLabelMenu] = useState<{
    nodeId: string;
    x: number;
    y: number;
  } | null>(null);
  const [labelMenuRecovery, setLabelMenuRecovery] =
    useState<AgentRecoveryTarget | null>(null);
  const [labelMenuRecoveryLoading, setLabelMenuRecoveryLoading] =
    useState(false);
  const labelMenuNode = labelMenu
    ? canvasState.nodes.find((node) => node.id === labelMenu.nodeId)
    : undefined;
  const labelMenuTab = labelMenuNode?.terminalTabId
    ? tabs.find((tab) => tab.id === labelMenuNode.terminalTabId)
    : undefined;
  const labelMenuReconnectProvider =
    labelMenuTab?.workstream?.kind === "agent" &&
    (labelMenuTab.workstream.provider === "codex" ||
      labelMenuTab.workstream.provider === "claude")
      ? labelMenuTab.workstream.provider
      : null;
  const labelMenuReconnectTarget =
    labelMenuReconnectProvider &&
    labelMenuTab?.workstream?.providerSessionId
      ? {
          provider: labelMenuReconnectProvider,
          sessionId: labelMenuTab.workstream.providerSessionId,
        }
      : null;
  const resolvedLabelMenuReconnectTarget =
    labelMenuRecovery ?? labelMenuReconnectTarget;
  const resolvedLabelMenuReconnectProvider =
    labelMenuRecovery?.provider ?? labelMenuReconnectProvider;
  const agentLane = summarizeAgentLane(tabs);
  const activeAgentWorkstreams = agentLane.workstreams.filter(
    ({ workstream }) => isActiveAgentWorkstream(workstream),
  );
  const restartableAgentWorkstreams = agentLane.workstreams.filter(
    ({ workstream }) => isRestartableAgentWorkstream(workstream),
  );
  const authRetryableAgentWorkstreams = agentLane.workstreams.filter(
    ({ workstream }) => isAuthRetryableAgentWorkstream(workstream),
  );
  const cleanupRequestableAgentWorkstreams = agentLane.workstreams.filter(
    ({ workstream }) => isCleanupRequestableAgentWorkstream(workstream),
  );
  const closeoutReadyReviewItems = agentLane.reviewItems.filter((item) =>
    isReviewItemCloseoutReady(item),
  );
  const proofRequestItems = agentLane.proofItems;
  const memoryRequestItems = agentLane.memoryRequestItems;
  const riskMitigationItems = agentLane.riskItems;
  const queueAgentLaneStatusSweep = useCallback(() => {
    const targets = activeAgentWorkstreams;
    if (targets.length === 0) return;
    const store = useWorkspaceStore.getState();
    for (const { tab, workstream } of targets) {
      store.queueWorkstreamInput(
        tab.id,
        statusCheckPromptForWorkstream(workstream),
        {
          source: "mission-control",
          label: "Status sweep",
        },
      );
    }
    setActiveTab(targets[0].tab.id);
  }, [activeAgentWorkstreams, setActiveTab]);
  const interruptActiveAgentFleet = useCallback(() => {
    const targets = activeAgentWorkstreams;
    if (targets.length === 0) return;
    const store = useWorkspaceStore.getState();
    void Promise.all(
      targets.map(({ tab }) => store.interruptWorkstream(tab.id)),
    );
    setActiveTab(targets[0].tab.id);
  }, [activeAgentWorkstreams, setActiveTab]);
  const restartRecoveryAgentFleet = useCallback(() => {
    const targets = restartableAgentWorkstreams;
    if (targets.length === 0) return;
    const store = useWorkspaceStore.getState();
    setActiveTab(targets[0].tab.id);
    void Promise.all(
      targets.map(({ tab }) =>
        store.restartWorkstream(tab.id, {
          source: "mission-control",
          label: "Restart recovery",
        }),
      ),
    );
  }, [restartableAgentWorkstreams, setActiveTab]);
  const retryAuthAgentFleet = useCallback(() => {
    const targets = authRetryableAgentWorkstreams;
    if (targets.length === 0) return;
    const store = useWorkspaceStore.getState();
    setActiveTab(targets[0].tab.id);
    void Promise.all(
      targets.map(({ tab }) =>
        store.restartWorkstream(tab.id, {
          source: "mission-control",
          label: "Retry auth",
        }),
      ),
    );
  }, [authRetryableAgentWorkstreams, setActiveTab]);
  const requestCleanupFromAgentFleet = useCallback(() => {
    const targets = cleanupRequestableAgentWorkstreams;
    if (targets.length === 0) return;
    const store = useWorkspaceStore.getState();
    for (const { tab } of targets) {
      store.requestWorktreeCleanup(tab.id, {
        source: "mission-control",
        label: "Request cleanup",
      });
    }
    setActiveTab(targets[0].tab.id);
  }, [cleanupRequestableAgentWorkstreams, setActiveTab]);
  const reviewReadyAgentCloseouts = useCallback(() => {
    const targets = closeoutReadyReviewItems;
    if (targets.length === 0) return;
    const store = useWorkspaceStore.getState();
    for (const item of targets) {
      store.reviewWorkstream(item.tabId, {
        source: "mission-control",
        label: "Review",
      });
    }
    setActiveTab(targets[0].tabId);
  }, [closeoutReadyReviewItems, setActiveTab]);
  const requestProofFromAgentFleet = useCallback(() => {
    const targets = proofRequestItems
      .map((item) => tabs.find((tab) => tab.id === item.tabId))
      .filter((tab): tab is Tab => Boolean(tab?.workstream));
    if (targets.length === 0) return;
    const store = useWorkspaceStore.getState();
    for (const tab of targets) {
      const workstream = tab.workstream;
      if (!workstream) continue;
      store.queueWorkstreamInput(
        tab.id,
        proofRequestPromptForWorkstream(workstream),
        {
          source: "mission-control",
          label: "Request proof",
        },
      );
    }
    setActiveTab(targets[0].id);
  }, [proofRequestItems, setActiveTab, tabs]);
  const requestMemoryFromAgentFleet = useCallback(() => {
    const targets = memoryRequestItems
      .map((item) => tabs.find((tab) => tab.id === item.tabId))
      .filter((tab): tab is Tab => Boolean(tab?.workstream));
    if (targets.length === 0) return;
    const store = useWorkspaceStore.getState();
    for (const tab of targets) {
      const workstream = tab.workstream;
      if (!workstream) continue;
      store.queueWorkstreamInput(
        tab.id,
        handoffMemoryPromptForWorkstream(workstream),
        {
          source: "mission-control",
          label: "Request memory",
        },
      );
    }
    setActiveTab(targets[0].id);
  }, [memoryRequestItems, setActiveTab, tabs]);
  const requestRiskMitigationFromAgentFleet = useCallback(() => {
    const targets = riskMitigationItems
      .map((item) => ({ item, tab: tabs.find((tab) => tab.id === item.tabId) }))
      .filter(
        (
          target,
        ): target is { item: (typeof riskMitigationItems)[number]; tab: Tab } =>
          Boolean(target.tab?.workstream),
      );
    if (targets.length === 0) return;
    const store = useWorkspaceStore.getState();
    for (const { item, tab } of targets) {
      store.queueWorkstreamInput(tab.id, item.prompt, {
        source: "mission-control",
        label: "Mitigate risk",
      });
    }
    setActiveTab(targets[0].tab.id);
  }, [riskMitigationItems, setActiveTab, tabs]);

  const openCanvasMenu = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) return; // only empty canvas background
      event.preventDefault();
      const rect = shellRef.current?.getBoundingClientRect();
      const viewport = canvasState.viewport;
      const canvasX = rect
        ? (event.clientX - rect.left - viewport.x) / viewport.zoom
        : 0;
      const canvasY = rect
        ? (event.clientY - rect.top - viewport.y) / viewport.zoom
        : 0;
      setMenu({ x: event.clientX, y: event.clientY, canvasX, canvasY });
    },
    [canvasState.viewport],
  );

  const openNodeLabelMenu = useCallback(
    (nodeId: string, event: React.MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      setMenu(null);
      setLabelMenu({ nodeId, x: event.clientX, y: event.clientY });
      setLabelMenuRecovery(null);
      const node = useWorkspaceStore
        .getState()
        .canvasState.nodes.find((candidate) => candidate.id === nodeId);
      const tab = node?.terminalTabId
        ? useWorkspaceStore
            .getState()
            .tabs.find((candidate) => candidate.id === node.terminalTabId)
        : undefined;
      const paneId = tab?.activePaneId ?? tab?.terminals[0]?.paneId;
      if (!tab || !paneId) return;
      setLabelMenuRecoveryLoading(true);
      void invoke<string | null>("agent_status_read_sidecar", {
        fileName: paneSidecarFileName(`terminal-${tab.id}-${paneId}`),
      })
        .then((text) => {
          if (!text) return;
          const sidecar = JSON.parse(text) as AgentStatusSidecar;
          if (
            (sidecar.provider === "codex" || sidecar.provider === "claude") &&
            sidecar.sessionId?.trim()
          ) {
            setLabelMenuRecovery({
              provider: sidecar.provider,
              sessionId: sidecar.sessionId.trim(),
            });
          }
        })
        .catch(() => undefined)
        .finally(() => setLabelMenuRecoveryLoading(false));
    },
    [],
  );

  const createTerminalAt = useCallback(
    async (canvasX: number, canvasY: number) => {
      await createNewTab();
      const newTabId = useWorkspaceStore.getState().activeTabId;
      if (newTabId) {
        updateCanvasNode(`terminal-map-${newTabId}`, {
          x: Math.round(canvasX),
          y: Math.round(canvasY),
        });
      }
    },
    [updateCanvasNode],
  );

  const flushTerminalPreview = useCallback(
    (nodeId: string, snapshot: GridSnapshot) => {
      setTerminalPreviews((current) => ({
        ...current,
        [nodeId]: {
          // Shallow outer-array copy is sufficient: GridBuffer.apply() only ever
          // replaces whole row arrays by index (never mutates a stored row's
          // cells in place), so the captured row references stay frozen even as
          // the live buffer swaps slots on later frames. Avoids the O(rows×cols)
          // per-row deep copy that previously ran on every diff frame.
          snapshot: { ...snapshot, cells: snapshot.cells.slice() },
          updatedAt: Date.now(),
        },
      }));
    },
    [],
  );

  // Coalesce high-frequency snapshots (one per diff frame) so a busy terminal
  // does not drive a setState + map re-render on every frame. Leading-edge flush
  // keeps the preview responsive; a trailing timer delivers the final frame of a
  // burst.
  const updateTerminalPreview = useCallback(
    (nodeId: string, snapshot: GridSnapshot) => {
      const map = previewThrottleRef.current;
      let entry = map.get(nodeId);
      if (!entry) {
        entry = { lastFlush: 0, timer: null, pending: null };
        map.set(nodeId, entry);
      }
      const now = Date.now();
      const elapsed = now - entry.lastFlush;
      if (elapsed >= PREVIEW_THROTTLE_MS) {
        entry.lastFlush = now;
        entry.pending = null;
        flushTerminalPreview(nodeId, snapshot);
        return;
      }
      entry.pending = snapshot;
      if (entry.timer === null) {
        entry.timer = window.setTimeout(() => {
          const e = map.get(nodeId);
          if (!e) return;
          e.timer = null;
          e.lastFlush = Date.now();
          if (e.pending) {
            const pending = e.pending;
            e.pending = null;
            flushTerminalPreview(nodeId, pending);
          }
        }, PREVIEW_THROTTLE_MS - elapsed);
      }
    },
    [flushTerminalPreview],
  );

  const centerNode = useCallback(
    (node: CanvasNode, zoom: number, trigger: "center-node" | "fit-active" = "center-node") => {
      const shellRect = shellRef.current?.getBoundingClientRect();
      const width = shellRect?.width ?? window.innerWidth;
      const height = shellRect?.height ?? window.innerHeight;
      const padding = node.type === "terminal" ? 24 : 56;
      const fittedZoom =
        node.type === "terminal"
          ? zoom
          : Math.min(
              zoom,
              (width - padding * 2) / Math.max(1, node.width),
              (height - padding * 2) / Math.max(1, node.height),
            );
      const nextZoom = clamp(fittedZoom, MIN_ZOOM, MAX_ZOOM);
      const nextX = width / 2 - (node.x + node.width / 2) * nextZoom;
      const nextY = height / 2 - (node.y + node.height / 2) * nextZoom;
      changeCanvasViewport(trigger, {
        zoom: nextZoom,
        x: snapTerminalPixel(nextX, node.type, nextZoom),
        y: snapTerminalPixel(nextY, node.type, nextZoom),
      });
    },
    [changeCanvasViewport],
  );

  const focusSelectedNode = useCallback(() => {
    const selected =
      canvasState.nodes.find(
        (node) => node.id === canvasState.selectedNodeId,
      ) ??
      canvasState.nodes.find((node) => node.type === "terminal") ??
      canvasState.nodes[0];
    if (!selected) {
      changeCanvasViewport("reset-view", { x: 0, y: 0, zoom: 1 });
      return;
    }
    centerNode(
      selected,
      selected.type === "terminal" ? FOCUS_TERMINAL_ZOOM : 1,
      "fit-active",
    );
  }, [
    canvasState.nodes,
    canvasState.selectedNodeId,
    centerNode,
    changeCanvasViewport,
  ]);

  const fitAllNodes = useCallback(() => {
    if (canvasState.nodes.length === 0) {
      changeCanvasViewport("fit-all", { x: 0, y: 0, zoom: 1 });
      return;
    }
    const shellRect = shellRef.current?.getBoundingClientRect();
    const width = shellRect?.width ?? window.innerWidth;
    const height = shellRect?.height ?? window.innerHeight;
    const padding = 96;
    const bounds = canvasState.nodes.reduce(
      (acc, node) => ({
        minX: Math.min(acc.minX, node.x),
        minY: Math.min(acc.minY, node.y),
        maxX: Math.max(acc.maxX, node.x + node.width),
        maxY: Math.max(acc.maxY, node.y + node.height),
      }),
      { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
    );
    const contentWidth = Math.max(1, bounds.maxX - bounds.minX);
    const contentHeight = Math.max(1, bounds.maxY - bounds.minY);
    const nextZoom = clamp(
      Math.min(
        (width - padding * 2) / contentWidth,
        (height - padding * 2) / contentHeight,
      ),
      MIN_ZOOM,
      1,
    );
    changeCanvasViewport("fit-all", {
      zoom: nextZoom,
      x: width / 2 - (bounds.minX + contentWidth / 2) * nextZoom,
      y: height / 2 - (bounds.minY + contentHeight / 2) * nextZoom,
    });
  }, [canvasState.nodes, changeCanvasViewport]);

  const setZoomAt = useCallback(
    (
      nextZoomValue: number,
      trigger: "wheel-zoom" | "toolbar-zoom-in" | "toolbar-zoom-out",
      clientX?: number,
      clientY?: number,
    ) => {
      const viewport = canvasState.viewport;
      const nextZoom = clamp(nextZoomValue, MIN_ZOOM, MAX_ZOOM);
      const shellRect = shellRef.current?.getBoundingClientRect();

      if (!shellRect || clientX === undefined || clientY === undefined) {
        changeCanvasViewport(trigger, { zoom: nextZoom });
        return;
      }

      const localX = clientX - shellRect.left;
      const localY = clientY - shellRect.top;
      const canvasX = (localX - viewport.x) / viewport.zoom;
      const canvasY = (localY - viewport.y) / viewport.zoom;

      changeCanvasViewport(trigger, {
        zoom: nextZoom,
        x: localX - canvasX * nextZoom,
        y: localY - canvasY * nextZoom,
      });
    },
    [canvasState.viewport, changeCanvasViewport],
  );

  const startCanvasPan = useCallback(
    (event: React.MouseEvent, options?: { deselectOnClick?: boolean }) => {
      event.preventDefault();
      event.stopPropagation();
      let moved = false;
      panRef.current = {
        x: event.clientX,
        y: event.clientY,
        viewportX: canvasState.viewport.x,
        viewportY: canvasState.viewport.y,
        zoom: canvasState.viewport.zoom,
        nextX: canvasState.viewport.x,
        nextY: canvasState.viewport.y,
      };
      document.body.classList.add("no-select");
      if (shellRef.current) shellRef.current.style.cursor = "grabbing";

      // Drive the pan with direct, rAF-coalesced DOM writes instead of a store
      // write per mousemove. Writing canvasState.viewport on every move re-rendered
      // the whole canvas tree — and recomputed liveNodeIds (its memo depends on
      // viewport), churning every live terminal node — which is the pan lag. The
      // stage is a CSS-transformed container, so moving it pans all nodes for free
      // on the compositor. The store is committed once on mouseup.
      function applyPanToDom() {
        panRafRef.current = null;
        const pan = panRef.current;
        if (!pan) return;
        if (stageRef.current) {
          stageRef.current.style.transform = `translate(${pan.nextX}px, ${pan.nextY}px) scale(${pan.zoom})`;
        }
        if (shellRef.current) {
          shellRef.current.style.backgroundPosition = `${pan.nextX}px ${pan.nextY}px`;
        }
        window.dispatchEvent(new Event("termfleet-map-terminal-overlay-sync"));
      }

      function onMouseMove(moveEvent: MouseEvent) {
        const pan = panRef.current;
        if (!pan) return;
        if (
          Math.abs(moveEvent.clientX - pan.x) > 3 ||
          Math.abs(moveEvent.clientY - pan.y) > 3
        ) {
          moved = true;
        }
        pan.nextX = pan.viewportX + moveEvent.clientX - pan.x;
        pan.nextY = pan.viewportY + moveEvent.clientY - pan.y;
        if (panRafRef.current === null) {
          panRafRef.current = requestAnimationFrame(applyPanToDom);
        }
      }

      function onMouseUp() {
        const pan = panRef.current;
        panRef.current = null;
        if (panRafRef.current !== null) {
          cancelAnimationFrame(panRafRef.current);
          panRafRef.current = null;
        }
        document.body.classList.remove("no-select");
        if (shellRef.current) shellRef.current.style.cursor = "";
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
        // Commit the final viewport to the store once (recomputes liveNodeIds,
        // persists layout). Only when actually panned — a plain click stays cheap.
        if (pan && moved) {
          changeCanvasViewport("manual-pan", { x: pan.nextX, y: pan.nextY });
        }
        if (options?.deselectOnClick && !moved) {
          selectCanvasNodes([]);
        }
      }

      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
    },
    [
      canvasState.viewport.x,
      canvasState.viewport.y,
      canvasState.viewport.zoom,
      selectCanvasNodes,
      changeCanvasViewport,
    ],
  );

  const onCanvasMouseDown = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) return;
      if (event.button !== 0 && event.button !== 1) return;
      event.preventDefault();
      const rect = shellRef.current?.getBoundingClientRect();
      const viewport = canvasState.viewport;
      if (event.button === 0 && event.shiftKey && rect) {
        const canvasRect = rect;
        const canvasX =
          (event.clientX - canvasRect.left - viewport.x) / viewport.zoom;
        const canvasY =
          (event.clientY - canvasRect.top - viewport.y) / viewport.zoom;
        selectionStartRef.current = {
          clientX: event.clientX,
          clientY: event.clientY,
          canvasX,
          canvasY,
        };
        setSelectionBox({
          left: event.clientX,
          top: event.clientY,
          width: 0,
          height: 0,
        });
        document.body.classList.add("no-select");

        function onSelectMove(moveEvent: MouseEvent) {
          const start = selectionStartRef.current;
          if (!start) return;
          setSelectionBox({
            left: Math.min(start.clientX, moveEvent.clientX),
            top: Math.min(start.clientY, moveEvent.clientY),
            width: Math.abs(moveEvent.clientX - start.clientX),
            height: Math.abs(moveEvent.clientY - start.clientY),
          });
        }

        function onSelectUp(upEvent: MouseEvent) {
          const start = selectionStartRef.current;
          selectionStartRef.current = null;
          setSelectionBox(null);
          document.body.classList.remove("no-select");
          document.removeEventListener("mousemove", onSelectMove);
          document.removeEventListener("mouseup", onSelectUp);
          if (!start) return;
          const endCanvasX =
            (upEvent.clientX - canvasRect.left - viewport.x) / viewport.zoom;
          const endCanvasY =
            (upEvent.clientY - canvasRect.top - viewport.y) / viewport.zoom;
          const selectionRect: CanvasRect = {
            minX: Math.min(start.canvasX, endCanvasX),
            minY: Math.min(start.canvasY, endCanvasY),
            maxX: Math.max(start.canvasX, endCanvasX),
            maxY: Math.max(start.canvasY, endCanvasY),
          };
          const selectedIds = useWorkspaceStore
            .getState()
            .canvasState.nodes.filter((node) => node.type === "terminal")
            .filter((node) =>
              rectsIntersect(selectionRect, {
                minX: node.x,
                minY: node.y,
                maxX: node.x + node.width,
                maxY: node.y + node.height,
              }),
            )
            .map((node) => node.id);
          selectCanvasNodes(selectedIds);
        }

        document.addEventListener("mousemove", onSelectMove);
        document.addEventListener("mouseup", onSelectUp);
        return;
      }
      startCanvasPan(event, { deselectOnClick: event.button === 0 });
    },
    [canvasState.viewport, selectCanvasNodes, startCanvasPan],
  );

  const onCanvasWheel = useCallback(
    (event: React.WheelEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement;
      if (target.closest(".terminal-container")) return;
      event.preventDefault();
      const direction = event.deltaY > 0 ? -1 : 1;
      const factor = direction > 0 ? 1.1 : 0.9;
      setZoomAt(
        canvasState.viewport.zoom * factor,
        "wheel-zoom",
        event.clientX,
        event.clientY,
      );
    },
    [canvasState.viewport.zoom, setZoomAt],
  );

  const addNote = useCallback(() => {
    const pos = nextNodePosition(canvasState.nodes.length);
    addCanvasNode({
      type: "note",
      title: "Run note",
      x: pos.x,
      y: pos.y,
      width: 280,
      height: 160,
      content: "Capture the command, blocker, or next action for this run.",
    });
  }, [addCanvasNode, canvasState.nodes.length]);

  const addBoard = useCallback(() => {
    const pos = nextNodePosition(canvasState.nodes.length);
    addCanvasNode({
      type: "board",
      title: "Drawing board",
      x: pos.x,
      y: pos.y,
      width: BOARD_DEFAULT_SIZE.width,
      height: BOARD_DEFAULT_SIZE.height,
    });
  }, [addCanvasNode, canvasState.nodes.length]);

  const addTerminal = useCallback(() => {
    createNewTab();
  }, []);

  const addFile = useCallback(() => {
    const file = openFiles[fileIndex % Math.max(openFiles.length, 1)];
    const pos = nextNodePosition(canvasState.nodes.length);
    addCanvasNode({
      type: "file",
      title: file?.name ?? "File",
      x: pos.x,
      y: pos.y,
      width: 320,
      height: 150,
      filePath: file?.path,
      content:
        file?.path ??
        "Open a file from the explorer, then add another file node.",
    });
    setFileIndex((index) => index + 1);
  }, [addCanvasNode, canvasState.nodes.length, fileIndex, openFiles]);

  return (
    <div
      ref={shellRef}
      data-magic-canvas-shell
      tabIndex={0}
      aria-label="Operations map"
      style={{
        ...styles.shell,
        backgroundSize: `${Math.max(16, 24 * canvasState.viewport.zoom)}px ${Math.max(16, 24 * canvasState.viewport.zoom)}px, auto`,
        backgroundPosition: `${canvasState.viewport.x}px ${canvasState.viewport.y}px`,
      }}
      onMouseDown={onCanvasMouseDown}
      onWheel={onCanvasWheel}
      onContextMenu={openCanvasMenu}
    >
      {mapProjects.length > 0 && (
        <nav
          className="magic-canvas-glass magic-canvas-project-strip"
          style={styles.projectStrip}
          aria-label="Projects on this map"
          data-testid="map-project-strip"
          onMouseDown={(event) => event.stopPropagation()}
          onWheel={(event) => {
            event.stopPropagation();
            event.currentTarget.scrollLeft += event.deltaY + event.deltaX;
          }}
        >
          {mapProjects.map((project) => (
            <button
              key={project.id}
              type="button"
              className="magic-canvas-button"
              style={styles.projectChip}
              data-testid="map-project-chip"
              title={`Show ${project.label} on the map`}
              onClick={() => revealMapProject(project)}
            >
              <span aria-hidden="true">{project.emoji}</span>
              {project.label}
              <span style={styles.projectChipCount}>{project.count}</span>
            </button>
          ))}
        </nav>
      )}
      <div
        ref={toolbarRef}
        className={`magic-canvas-glass magic-canvas-toolbar${toolbarOpen ? "" : " magic-canvas-toolbar-collapsed"}`}
        style={{
          ...styles.toolbar,
          ...(toolbarOpen ? null : styles.toolbarCollapsed),
        }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          className="magic-canvas-chip"
          style={styles.mapChip}
          title={toolbarOpen ? "Hide map tools" : "Show map tools"}
          aria-label={toolbarOpen ? "Hide map tools" : "Show map tools"}
          aria-expanded={toolbarOpen}
          onClick={() => setToolbarOpen((open) => !open)}
        >
          <Layers3 size={16} strokeWidth={1.8} />
          <span style={styles.srOnly}>Map</span>
          <ChevronRight
            size={12}
            strokeWidth={2}
            style={{
              opacity: 0.5,
              transform: toolbarOpen ? "rotate(180deg)" : "none",
              transition: "transform var(--motion-med)",
            }}
          />
        </button>
        {toolbarOpen && (
          <>
            <span style={styles.toolbarDivider} aria-hidden="true" />
            <button
              className="magic-canvas-button"
              style={styles.toolButton}
              title="Add a terminal to the map"
              aria-label="Add terminal"
              onClick={addTerminal}
            >
              <TerminalSquare size={17} strokeWidth={1.7} />
              <span style={styles.srOnly}>Terminal</span>
            </button>
            <button
              className="magic-canvas-button"
              style={styles.toolButton}
              title="Add a note to the map"
              aria-label="Add note"
              onClick={addNote}
            >
              <NotebookText size={17} strokeWidth={1.7} />
              <span style={styles.srOnly}>Note</span>
            </button>
            <button
              className="magic-canvas-button"
              style={styles.toolButton}
              title="Add a drawing board to the map"
              aria-label="Add drawing board"
              onClick={addBoard}
            >
              <PenLine size={17} strokeWidth={1.7} />
              <span style={styles.srOnly}>Board</span>
            </button>
            <button
              className="magic-canvas-button"
              style={styles.toolButton}
              title="Add a file to the map"
              aria-label="Add file"
              onClick={addFile}
            >
              <FileText size={17} strokeWidth={1.7} />
              <span style={styles.srOnly}>File</span>
            </button>
            <span style={styles.toolbarDivider} aria-hidden="true" />
            <div style={{ position: "relative" }}>
              <button
                className="magic-canvas-button"
                style={{
                  ...styles.toolButton,
                  ...(!canTidyCanvas ? styles.buttonDisabled : null),
                }}
                title="Tidy everything on this map"
                aria-label="Tidy everything on this map"
                aria-haspopup="menu"
                aria-expanded={tidyMenuOpen}
                disabled={!canTidyCanvas}
                onClick={() => setTidyMenuOpen((open) => !open)}
              >
                <Wand2 size={17} strokeWidth={1.7} />
                <span style={styles.srOnly}>Tidy</span>
              </button>
              {tidyMenuOpen && (
                <div
                  className="magic-canvas-glass"
                  style={styles.tidyMenu}
                  role="menu"
                >
                  <button
                    className="magic-canvas-button"
                    style={{
                      ...styles.tidyMenuItem,
                      ...(!canArrangeProjectRow ? styles.buttonDisabled : null),
                    }}
                    role="menuitem"
                    aria-label="Arrange this project's cards in one row"
                    disabled={!canArrangeProjectRow}
                    onClick={() => {
                      if (projectRowGroupId)
                        arrangeProjectRow(projectRowGroupId);
                      setTidyMenuOpen(false);
                    }}
                  >
                    <Rows3 size={14} strokeWidth={1.8} />
                    Line this project up in a row
                  </button>
                  <button
                    className="magic-canvas-button"
                    style={{
                      ...styles.tidyMenuItem,
                      ...(!canArrangeCanvasProjectLanes
                        ? styles.buttonDisabled
                        : null),
                    }}
                    role="menuitem"
                    aria-label="Group every card into project lanes"
                    disabled={!canArrangeCanvasProjectLanes}
                    onClick={() => {
                      arrangeCanvasProjectLanes();
                      setTidyMenuOpen(false);
                    }}
                  >
                    <Columns3 size={14} strokeWidth={1.8} />
                    Group every project into lanes
                  </button>
                </div>
              )}
            </div>
            <button
              className="magic-canvas-button"
              style={styles.toolButton}
              title="Close the terminals that are idle and safe to close"
              aria-label="Clean up idle terminals"
              onClick={() => {
                openCleanupInAgents();
                useWorkspaceStore.getState().setWorkspaceMode("agents");
              }}
            >
              <Eraser size={17} strokeWidth={1.7} />
              <span style={styles.srOnly}>Clean up</span>
            </button>
          </>
        )}
      </div>

      {selectionToolbarAnchor && (
        <div
          className="magic-canvas-glass"
          style={{
            ...styles.selectionToolbar,
            left: selectionToolbarAnchor.left,
            top: selectionToolbarAnchor.top,
          }}
          onMouseDown={(event) => event.stopPropagation()}
          role="toolbar"
          aria-label="Arrange selected items"
        >
          <span style={styles.selectionCount}>
            {selectedCanvasNodes.length} selected
          </span>
          <span style={styles.toolbarDivider} aria-hidden="true" />
          <button
            className="magic-canvas-button"
            style={styles.iconButton}
            title="Line their left edges up"
            aria-label="Line their left edges up"
            onClick={() => alignCanvasNodes(selectedCanvasNodeIds, "left")}
          >
            <AlignHorizontalJustifyStart size={14} strokeWidth={1.8} />
          </button>
          <button
            className="magic-canvas-button"
            style={styles.iconButton}
            title="Line their top edges up"
            aria-label="Line their top edges up"
            onClick={() => alignCanvasNodes(selectedCanvasNodeIds, "top")}
          >
            <AlignVerticalJustifyStart size={14} strokeWidth={1.8} />
          </button>
          <button
            className="magic-canvas-button"
            style={styles.iconButton}
            title="Centre them side to side"
            aria-label="Centre them side to side"
            onClick={() => alignCanvasNodes(selectedCanvasNodeIds, "center-x")}
          >
            <AlignHorizontalJustifyCenter size={14} strokeWidth={1.8} />
          </button>
          <button
            className="magic-canvas-button"
            style={styles.iconButton}
            title="Centre them top to bottom"
            aria-label="Centre them top to bottom"
            onClick={() => alignCanvasNodes(selectedCanvasNodeIds, "center-y")}
          >
            <AlignVerticalJustifyCenter size={14} strokeWidth={1.8} />
          </button>
          {canDistributeCanvasNodes && (
            <>
              <span style={styles.toolbarDivider} aria-hidden="true" />
              <button
                className="magic-canvas-button"
                style={styles.iconButton}
                title="Even out the gaps left to right"
                aria-label="Even out the gaps left to right"
                onClick={() =>
                  distributeCanvasNodes(selectedCanvasNodeIds, "horizontal")
                }
              >
                <StretchHorizontal size={14} strokeWidth={1.8} />
              </button>
              <button
                className="magic-canvas-button"
                style={styles.iconButton}
                title="Even out the gaps top to bottom"
                aria-label="Even out the gaps top to bottom"
                onClick={() =>
                  distributeCanvasNodes(selectedCanvasNodeIds, "vertical")
                }
              >
                <StretchVertical size={14} strokeWidth={1.8} />
              </button>
            </>
          )}
        </div>
      )}

      {SHOW_AGENT_RUN_COUNTERS && agentLane.total > 0 && !agentLaneHidden && (
        <div
          style={styles.agentLaneOverlay}
          data-testid="canvas-agent-lane-summary"
          aria-label={agentLaneStatusText(agentLane)}
        >
          <div style={styles.agentLaneHeader}>
            <span
              style={{ display: "inline-flex", alignItems: "center", gap: 7 }}
            >
              <Bot size={13} strokeWidth={1.8} />
              Agent runs
            </span>
            <span
              style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            >
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-close"
                title="Close this panel"
                aria-label="Close agent runs panel"
                onClick={hideAgentLane}
              >
                <X size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-status-sweep"
                title={agentLaneStatusSweepTitle(agentLane)}
                aria-label="Request active agent status sweep"
                disabled={activeAgentWorkstreams.length === 0}
                onClick={queueAgentLaneStatusSweep}
              >
                <RefreshCw size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-interrupt-active"
                title={agentLaneInterruptTitle(agentLane)}
                aria-label="Interrupt active agent fleet"
                disabled={activeAgentWorkstreams.length === 0}
                onClick={interruptActiveAgentFleet}
              >
                <Ban size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-restart-recovery"
                title={agentLaneRestartTitle(agentLane)}
                aria-label="Restart recovery agent fleet"
                disabled={restartableAgentWorkstreams.length === 0}
                onClick={restartRecoveryAgentFleet}
              >
                <RotateCcw size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-retry-auth"
                title={agentLaneAuthRetryTitle(agentLane)}
                aria-label="Retry auth-blocked agent fleet"
                disabled={authRetryableAgentWorkstreams.length === 0}
                onClick={retryAuthAgentFleet}
              >
                <RefreshCw size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-request-cleanup"
                title={agentLaneCleanupRequestTitle(agentLane)}
                aria-label="Request cleanup for cleanup-ready agent fleet"
                disabled={cleanupRequestableAgentWorkstreams.length === 0}
                onClick={requestCleanupFromAgentFleet}
              >
                <Trash2 size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-request-proof"
                title={agentLaneProofRequestTitle(agentLane)}
                aria-label="Request proof from proof-needed agent fleet"
                disabled={proofRequestItems.length === 0}
                onClick={requestProofFromAgentFleet}
              >
                <FileText size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-request-memory"
                title={agentLaneMemoryRequestTitle(agentLane)}
                aria-label="Request handoff memory from memory-needed agent fleet"
                disabled={memoryRequestItems.length === 0}
                onClick={requestMemoryFromAgentFleet}
              >
                <NotebookText size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-mitigate-risk"
                title={agentLaneRiskMitigationTitle(agentLane)}
                aria-label="Request risk mitigation from risky agent fleet"
                disabled={riskMitigationItems.length === 0}
                onClick={requestRiskMitigationFromAgentFleet}
              >
                <Ban size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-review-ready"
                title={agentLaneCloseoutTitle(agentLane)}
                aria-label="Review ready agent closeouts"
                disabled={closeoutReadyReviewItems.length === 0}
                onClick={reviewReadyAgentCloseouts}
              >
                <CheckCircle2 size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-copy-mission"
                title="Copy mission control brief"
                aria-label="Copy mission control brief"
                onClick={() => {
                  if (navigator.clipboard?.writeText) {
                    void navigator.clipboard.writeText(
                      formatAgentMissionControlBrief(agentLane),
                    );
                  }
                }}
              >
                <ListTodo size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-copy-brief"
                title="Copy agent supervision brief"
                aria-label="Copy agent supervision brief"
                onClick={() => {
                  if (navigator.clipboard?.writeText) {
                    void navigator.clipboard.writeText(
                      formatAgentLaneBrief(agentLane),
                    );
                  }
                }}
              >
                <ClipboardCopy size={13} strokeWidth={1.8} />
              </button>
              <span>{agentLane.total}</span>
            </span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            <span
              data-testid="canvas-agent-lane-status-sweep-plan"
              title={agentLaneStatusSweepTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneStatusSweepText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-interrupt-plan"
              title={agentLaneInterruptTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneInterruptText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-restart-plan"
              title={agentLaneRestartTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneRestartText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-auth-retry-plan"
              title={agentLaneAuthRetryTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneAuthRetryText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-cleanup-plan"
              title={agentLaneCleanupRequestTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneCleanupRequestText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-closeout-plan"
              title={agentLaneCloseoutTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneCloseoutText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-proof-plan"
              title={agentLaneProofRequestTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneProofRequestText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-memory-plan"
              title={agentLaneMemoryRequestTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneMemoryRequestText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-risk-plan"
              title={agentLaneRiskMitigationTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneRiskMitigationText(agentLane)}
            </span>
          </div>
          <div style={styles.agentLaneStats}>
            <span
              style={styles.agentLaneChip}
              data-testid="canvas-agent-lane-total"
            >
              {agentLane.total} agents
            </span>
            <span style={styles.agentLaneChip}>{agentLane.active} active</span>
            <span style={styles.agentLaneChip}>
              {agentLane.waiting} waiting
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.blocked} blocked
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.complete} complete
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.workspaceGroups.length} groups
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.missionItemCount} mission rows
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.missionActionCount} actions
            </span>
            {agentLane.hiddenMissionItemCount > 0 && (
              <span style={styles.agentLaneChip}>
                +{agentLane.hiddenMissionItemCount} hidden rows
              </span>
            )}
            {agentLane.hiddenMissionActionCount > 0 && (
              <span style={styles.agentLaneChip}>
                +{agentLane.hiddenMissionActionCount} hidden actions
              </span>
            )}
            <span style={styles.agentLaneChip}>
              {agentLane.promptCount} prompts
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.missionControlPromptCount} mission prompts
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.missionControlPromptSentCount} mission sent
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.outputCount} outputs
            </span>
            <span style={styles.agentLaneChip}>{agentLane.nextCount} next</span>
            <span style={styles.agentLaneChip}>
              {agentLane.memoryItems.length} memories
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.recentEvents.length} events
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.staleItems.length} stale
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.evidenceItems.length} evidence
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.proofItems.length} proof
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.authItems.length} auth
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.riskItems.length} risk
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.recoveryItems.length} recovery
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.reviewItems.length} review
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.reviewCloseoutReady} closeout ready
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.reviewCloseoutBlocked} closeout blocked
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.reviewReadyWithProof} proven
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.reviewNeedsProof} unproven
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.reviewReadyWithMemory} handoff ready
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.reviewNeedsMemory} handoff missing
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.attentionItems.length} queue
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.dedicated} dedicated
            </span>
            <span style={styles.agentLaneChip}>{agentLane.shared} shared</span>
            <span style={styles.agentLaneChip}>
              {agentLane.cleanupRequested} cleanup
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.attention} attention
            </span>
          </div>
          <div
            style={styles.agentLaneItem}
            data-testid="canvas-agent-lane-headline"
            aria-label="Agent cockpit headline"
            title={agentLane.cockpitHeadline.detail}
          >
            <span
              style={{
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                color: "var(--text-primary)",
              }}
            >
              {agentLane.cockpitHeadline.label}
            </span>
            <span
              style={{
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {agentLane.cockpitHeadline.detail}
            </span>
          </div>
          <div
            style={styles.agentLaneItem}
            data-testid="canvas-agent-lane-health"
            aria-label="Agent lane health"
            title={agentLaneHealthText(agentLane)}
          >
            <span
              style={{
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                color: "var(--text-primary)",
              }}
            >
              Health
            </span>
            <span
              style={{
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {agentLaneHealthText(agentLane)}
            </span>
          </div>
          {agentLane.missionBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-mission-breakdown"
              title={missionBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Mission mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {missionBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.missionControlDispatchBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-dispatch-breakdown"
              title={missionControlDispatchBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Dispatch mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {missionControlDispatchBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.providerBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-provider-breakdown"
              title={providerBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Provider mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {providerBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.isolationBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-isolation-breakdown"
              title={isolationBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Isolation mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {isolationBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.cleanupBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-cleanup-breakdown"
              title={cleanupBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Cleanup mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {cleanupBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.readinessBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-readiness-breakdown"
              title={readinessBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Readiness mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {readinessBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.attentionBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-attention-breakdown"
              title={attentionBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Attention mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {attentionBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.riskBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-risk-breakdown"
              title={riskBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Risk mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {riskBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.closeoutBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-closeout-breakdown"
              title={closeoutBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Closeout mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {closeoutBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.supervisorItems.length > 0 && (
            <div
              style={styles.agentLaneList}
              aria-label="Agent mission control"
            >
              {agentLane.supervisorItems.map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={`${item.tabId}-${item.label}-${item.detail}`}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-supervisor-item"
                    title={`${item.label} ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (item.action === "queue-prompt" && item.prompt) {
                        useWorkspaceStore
                          .getState()
                          .queueWorkstreamInput(item.tabId, item.prompt, {
                            source: "mission-control",
                            label: item.label,
                          });
                      }
                      if (item.action === "review") {
                        useWorkspaceStore
                          .getState()
                          .reviewWorkstream(item.tabId, {
                            source: "mission-control",
                            label: item.label,
                          });
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      {item.label}
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.runIdentity} ·{" "}
                      {item.workspaceIdentity} · Now: {item.activity} · Signal:{" "}
                      {item.signalAge} · Source: {item.signalSource} ·{" "}
                      {item.detail}
                      {missionControlAlternateText(item)
                        ? ` · Also: ${missionControlAlternateText(item)}`
                        : ""}
                    </span>
                  </button>
                );
              })}
              {agentLane.hiddenMissionItemCount > 0 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-supervisor-overflow"
                  title={`${agentLane.hiddenMissionItemCount} mission rows and ${agentLane.hiddenMissionActionCount} actions hidden below the visible queue${agentLane.hiddenSupervisorItems[0] ? `: ${agentLane.hiddenSupervisorItems[0].title} · ${agentLane.hiddenSupervisorItems[0].label} · ${agentLane.hiddenSupervisorItems[0].detail}${missionControlAlternateText(agentLane.hiddenSupervisorItems[0]) ? ` · Also: ${missionControlAlternateText(agentLane.hiddenSupervisorItems[0])}` : ""}` : ""}`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.hiddenMissionItemCount} rows ·{" "}
                    {agentLane.hiddenMissionActionCount} actions
                  </span>
                  <span>
                    {agentLane.hiddenSupervisorItems[0]
                      ? `${agentLane.hiddenSupervisorItems[0].title} · ${agentLane.hiddenSupervisorItems[0].label} · ${agentLane.hiddenSupervisorItems[0].detail}${missionControlAlternateText(agentLane.hiddenSupervisorItems[0]) ? ` · Also: ${missionControlAlternateText(agentLane.hiddenSupervisorItems[0])}` : ""}`
                      : "Mission rows hidden below the visible queue"}
                  </span>
                </div>
              )}
            </div>
          )}
          {agentLane.primaryAttention && (
            <button
              type="button"
              className="magic-canvas-button"
              style={{
                ...styles.agentLaneItem,
                background: "transparent",
                border: "none",
                padding: "3px 0",
                textAlign: "left",
                cursor: "pointer",
              }}
              data-testid="canvas-agent-lane-attention"
              title={`Focus ${agentLane.primaryAttention.title}`}
              onClick={() => {
                const attention = agentLane.primaryAttention;
                if (!attention) return;
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === attention.tabId,
                );
                setActiveTab(attention.tabId);
                if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
              }}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                {agentLane.primaryAttention.label}
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {agentLane.primaryAttention.title} ·{" "}
                {agentLane.primaryAttention.detail}
              </span>
            </button>
          )}
          {agentLane.attentionItems.length > 0 && (
            <div
              style={styles.agentLaneList}
              aria-label="Agent attention queue"
            >
              {agentLane.attentionItems.slice(0, 3).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={item.tabId}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-attention-item"
                    title={`Send status check to ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      {item.label}
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.detail}
                    </span>
                  </button>
                );
              })}
              {agentLane.attentionItems.length > 3 && (
                <div
                  style={styles.agentLaneOverflow}
                  data-testid="canvas-agent-attention-overflow"
                >
                  +{agentLane.attentionItems.length - 3} more attention ·{" "}
                  {agentLane.attentionItems[3].label} ·{" "}
                  {agentLane.attentionItems[3].title} ·{" "}
                  {agentLane.attentionItems[3].detail}
                </div>
              )}
            </div>
          )}
          <div style={styles.agentLaneList} aria-label="Agent workspace groups">
            {agentLane.workspaceGroups.slice(0, 3).map((group) => {
              const node = canvasState.nodes.find(
                (candidate) => candidate.terminalTabId === group.primaryTabId,
              );
              const cleanupText =
                group.cleanupRequested > 0
                  ? ` · ${group.cleanupRequested} cleanup`
                  : "";
              const attentionText =
                group.attention > 0 ? ` · ${group.attention} attention` : "";
              return (
                <button
                  key={group.id}
                  type="button"
                  className="magic-canvas-button"
                  style={{
                    ...styles.agentLaneItem,
                    background: "transparent",
                    border: "none",
                    padding: "3px 0",
                    textAlign: "left",
                    cursor: node ? "pointer" : "default",
                  }}
                  data-testid="canvas-agent-workspace-group"
                  title={`Copy workspace group ${group.label}`}
                  onClick={() => {
                    if (!group.primaryTabId) return;
                    setActiveTab(group.primaryTabId);
                    if (navigator.clipboard?.writeText) {
                      void navigator.clipboard.writeText(group.brief);
                    }
                    if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                  }}
                >
                  <span
                    style={{
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      color: "var(--text-primary)",
                    }}
                  >
                    {group.label}
                  </span>
                  <span>
                    {group.total} agents · {group.active} active ·{" "}
                    {group.detail}
                    {cleanupText}
                    {attentionText}
                  </span>
                </button>
              );
            })}
            {agentLane.workspaceGroups.length > 3 && (
              <div
                style={styles.agentLaneOverflow}
                data-testid="canvas-agent-workspace-group-overflow"
              >
                +{agentLane.workspaceGroups.length - 3} more groups ·{" "}
                {agentLane.workspaceGroups[3].label} ·{" "}
                {agentLane.workspaceGroups[3].total} agents ·{" "}
                {agentLane.workspaceGroups[3].active} active ·{" "}
                {agentLane.workspaceGroups[3].detail}
              </div>
            )}
          </div>
          {agentLane.recentEvents.length > 0 && (
            <div style={styles.agentLaneList} aria-label="Agent recent events">
              {agentLane.recentEvents.slice(0, 3).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={`${item.tabId}-${item.at}-${item.label}`}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-recent-event"
                    title={`Copy event for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Copy event
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.label}
                      {item.detail ? ` · ${item.detail}` : ""}
                    </span>
                  </button>
                );
              })}
              {agentLane.recentEvents.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-recent-event-overflow"
                  title={`${agentLane.recentEvents.length - 3} recent events hidden below the visible event list`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.recentEvents.length - 3} more events
                  </span>
                  <span>
                    {agentLane.recentEvents[3].title} ·{" "}
                    {agentLane.recentEvents[3].label}
                    {agentLane.recentEvents[3].detail
                      ? ` · ${agentLane.recentEvents[3].detail}`
                      : ""}
                  </span>
                </div>
              )}
            </div>
          )}
          {agentLane.inputItems.length > 0 && (
            <div
              style={styles.agentLaneList}
              aria-label="Agent operator prompts"
            >
              {agentLane.inputItems.slice(0, 3).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={`${item.tabId}-${item.at}-${item.text}`}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-input-item"
                    title={`Copy prompt for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Copy prompt
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.state} · {item.text}
                    </span>
                  </button>
                );
              })}
              {agentLane.inputItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-input-overflow"
                  title={`${agentLane.inputItems.length - 3} operator prompts hidden below the visible prompt list`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.inputItems.length - 3} more prompts
                  </span>
                  <span>
                    {agentLane.inputItems[3].title} ·{" "}
                    {agentLane.inputItems[3].state} ·{" "}
                    {agentLane.inputItems[3].text}
                  </span>
                </div>
              )}
            </div>
          )}
          {agentLane.outputItems.length > 0 && (
            <div
              style={styles.agentLaneList}
              aria-label="Agent terminal output"
            >
              {agentLane.outputItems.slice(0, 3).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={`${item.tabId}-${item.at}-${item.output}`}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-output-item"
                    title={`Copy terminal output for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Copy output
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.output}
                    </span>
                  </button>
                );
              })}
              {agentLane.outputItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-output-overflow"
                  title={`${agentLane.outputItems.length - 3} terminal outputs hidden below the visible output list`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.outputItems.length - 3} more output
                  </span>
                  <span>
                    {agentLane.outputItems[3].title} ·{" "}
                    {agentLane.outputItems[3].output}
                  </span>
                </div>
              )}
            </div>
          )}
          {agentLane.nextItems.length > 0 && (
            <div style={styles.agentLaneList} aria-label="Agent next actions">
              {agentLane.nextItems.slice(0, 3).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={`${item.tabId}-${item.at}-${item.nextAction}`}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-next-item"
                    title={`Copy next action for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Copy next
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.nextAction}
                    </span>
                  </button>
                );
              })}
              {agentLane.nextItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-next-overflow"
                  title={`${agentLane.nextItems.length - 3} next actions hidden below the visible next-action list`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.nextItems.length - 3} more next
                  </span>
                  <span>
                    {agentLane.nextItems[3].title} ·{" "}
                    {agentLane.nextItems[3].nextAction}
                  </span>
                </div>
              )}
            </div>
          )}
          {agentLane.extractedItems.length > 0 && (
            <div
              style={styles.agentLaneList}
              aria-label="Extracted cockpit objects"
            >
              {agentLane.extractedItems.slice(0, 4).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <div
                    key={`${item.tabId}-${item.objectId}`}
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      gridTemplateColumns: "minmax(0, 1fr) auto",
                    }}
                    data-testid="canvas-agent-extracted-item"
                    data-review-state={item.reviewState}
                    title={`${item.label} ${item.reviewState} for ${item.title}`}
                  >
                    <span style={{ minWidth: 0 }}>
                      <span
                        style={{
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          display: "block",
                          color: "var(--text-primary)",
                        }}
                      >
                        {item.label} · {item.reviewState}
                      </span>
                      <span
                        style={{
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          display: "block",
                        }}
                      >
                        {item.title} · {item.text} · {item.source}
                      </span>
                    </span>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                      }}
                    >
                      <button
                        type="button"
                        className="magic-canvas-button"
                        style={{
                          ...styles.agentLaneIconButton,
                          width: "auto",
                          minWidth: 42,
                          padding: "0 6px",
                        }}
                        title={`Focus ${item.title}`}
                        aria-label={`Focus ${item.label}`}
                        onClick={() => {
                          setActiveTab(item.tabId);
                          if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                        }}
                      >
                        Focus
                      </button>
                      <button
                        type="button"
                        className="magic-canvas-button"
                        style={{
                          ...styles.agentLaneIconButton,
                          width: "auto",
                          minWidth: 40,
                          padding: "0 6px",
                        }}
                        title={
                          item.request
                            ? `Request proof for ${item.text}`
                            : `Convert ${item.label} to prompt`
                        }
                        aria-label={
                          item.request
                            ? `Request proof for ${item.label}`
                            : `Convert ${item.label} to prompt`
                        }
                        onClick={() => {
                          if (item.request) {
                            useWorkspaceStore
                              .getState()
                              .queueWorkstreamInput(item.tabId, item.request, {
                                source: "mission-control",
                                label: "Request proof",
                              });
                            useWorkspaceStore
                              .getState()
                              .reviewCockpitObject(
                                item.tabId,
                                item.objectId,
                                "proof-requested",
                              );
                          } else {
                            useWorkspaceStore
                              .getState()
                              .queueWorkstreamInput(item.tabId, item.prompt, {
                                source: "mission-control",
                                label: "Object prompt",
                              });
                            useWorkspaceStore
                              .getState()
                              .reviewCockpitObject(
                                item.tabId,
                                item.objectId,
                                "prompted",
                              );
                          }
                        }}
                      >
                        {item.request ? "Proof" : "Prompt"}
                      </button>
                      <button
                        type="button"
                        className="magic-canvas-button"
                        style={{
                          ...styles.agentLaneIconButton,
                          width: "auto",
                          minWidth: 40,
                          padding: "0 6px",
                        }}
                        title={`Copy ${item.label}`}
                        aria-label={`Copy ${item.label}`}
                        onClick={() => {
                          if (navigator.clipboard?.writeText)
                            void navigator.clipboard.writeText(item.brief);
                        }}
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        className="magic-canvas-button"
                        style={{
                          ...styles.agentLaneIconButton,
                          width: "auto",
                          minWidth: 48,
                          padding: "0 6px",
                        }}
                        title={`Accept ${item.text}`}
                        aria-label={`Accept ${item.label}`}
                        onClick={() =>
                          useWorkspaceStore
                            .getState()
                            .reviewCockpitObject(
                              item.tabId,
                              item.objectId,
                              "accepted",
                            )
                        }
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="magic-canvas-button"
                        style={{
                          ...styles.agentLaneIconButton,
                          width: "auto",
                          minWidth: 52,
                          padding: "0 6px",
                        }}
                        title={`Dismiss ${item.text}`}
                        aria-label={`Dismiss ${item.label}`}
                        onClick={() =>
                          useWorkspaceStore
                            .getState()
                            .reviewCockpitObject(
                              item.tabId,
                              item.objectId,
                              "dismissed",
                            )
                        }
                      >
                        Dismiss
                      </button>
                    </span>
                  </div>
                );
              })}
              {agentLane.extractedItems.length > 4 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-extracted-overflow"
                  title={`${agentLane.extractedItems.length - 4} extracted cockpit objects hidden below the visible list`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.extractedItems.length - 4} more extracted
                  </span>
                  <span>
                    {agentLane.extractedItems[4].title} ·{" "}
                    {agentLane.extractedItems[4].label} ·{" "}
                    {agentLane.extractedItems[4].text}
                  </span>
                </div>
              )}
            </div>
          )}
          {agentLane.staleItems.length > 0 && (
            <div style={styles.agentLaneList} aria-label="Agent stale queue">
              {agentLane.staleItems.slice(0, 3).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={item.tabId}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-stale-item"
                    title={`Focus ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      useWorkspaceStore
                        .getState()
                        .queueWorkstreamInput(item.tabId, item.prompt, {
                          source: "mission-control",
                          label: "Check in",
                        });
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Check in
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.detail}
                    </span>
                  </button>
                );
              })}
              {agentLane.staleItems.length > 3 && (
                <div
                  style={styles.agentLaneOverflow}
                  data-testid="canvas-agent-stale-overflow"
                >
                  +{agentLane.staleItems.length - 3} more stale ·{" "}
                  {agentLane.staleItems[3].title} ·{" "}
                  {agentLane.staleItems[3].detail}
                </div>
              )}
            </div>
          )}
          {agentLane.riskItems.length > 0 && (
            <div style={styles.agentLaneList} aria-label="Agent risk queue">
              {agentLane.riskItems.slice(0, 3).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={item.tabId}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-risk-item"
                    title={`Send risk mitigation prompt to ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      useWorkspaceStore
                        .getState()
                        .queueWorkstreamInput(item.tabId, item.prompt, {
                          source: "mission-control",
                          label: "Mitigate risk",
                        });
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Mitigate
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.detail}
                    </span>
                  </button>
                );
              })}
              {agentLane.riskItems.length > 3 && (
                <div
                  style={styles.agentLaneOverflow}
                  data-testid="canvas-agent-risk-overflow"
                >
                  +{agentLane.riskItems.length - 3} more risk ·{" "}
                  {agentLane.riskItems[3].title} ·{" "}
                  {agentLane.riskItems[3].detail}
                </div>
              )}
            </div>
          )}
          {agentLane.authItems.length > 0 && (
            <div style={styles.agentLaneList} aria-label="Agent auth queue">
              {agentLane.authItems.slice(0, 3).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={item.tabId}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-auth-item"
                    title={`Copy auth handoff for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Copy auth
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.reason} · {item.nextAction}
                    </span>
                  </button>
                );
              })}
              {agentLane.authItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-auth-overflow"
                  title={`${agentLane.authItems.length - 3} auth blockers hidden below the visible auth queue`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.authItems.length - 3} more auth
                  </span>
                  <span>
                    {agentLane.authItems[3].title} ·{" "}
                    {agentLane.authItems[3].reason} ·{" "}
                    {agentLane.authItems[3].nextAction}
                  </span>
                </div>
              )}
            </div>
          )}
          {agentLane.recoveryItems.length > 0 && (
            <div style={styles.agentLaneList} aria-label="Agent recovery queue">
              {agentLane.recoveryItems.slice(0, 3).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={item.tabId}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-recovery-item"
                    title={`Send recovery prompt to ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      useWorkspaceStore
                        .getState()
                        .queueWorkstreamInput(item.tabId, item.prompt, {
                          source: "mission-control",
                          label: "Recover",
                        });
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Recover
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.reason} · {item.prompt}
                    </span>
                  </button>
                );
              })}
              {agentLane.recoveryItems.length > 3 && (
                <div
                  style={styles.agentLaneOverflow}
                  data-testid="canvas-agent-recovery-overflow"
                >
                  +{agentLane.recoveryItems.length - 3} more recovery ·{" "}
                  {agentLane.recoveryItems[3].title} ·{" "}
                  {agentLane.recoveryItems[3].reason} ·{" "}
                  {agentLane.recoveryItems[3].prompt}
                </div>
              )}
            </div>
          )}
          {agentLane.proofItems.length > 0 && (
            <div
              style={styles.agentLaneList}
              aria-label="Agent proof needed queue"
            >
              {agentLane.proofItems.slice(0, 3).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={item.tabId}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-proof-item"
                    title={`Send proof request to ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      useWorkspaceStore
                        .getState()
                        .queueWorkstreamInput(item.tabId, item.request, {
                          source: "mission-control",
                          label: "Request proof",
                        });
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Request proof
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.summary} · {item.request}
                    </span>
                  </button>
                );
              })}
              {agentLane.proofItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-proof-overflow"
                  title={`${agentLane.proofItems.length - 3} proof requests hidden below the visible proof queue`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.proofItems.length - 3} more proof
                  </span>
                  <span>
                    {agentLane.proofItems[3].title} ·{" "}
                    {agentLane.proofItems[3].summary} ·{" "}
                    {agentLane.proofItems[3].request}
                  </span>
                </div>
              )}
            </div>
          )}
          {agentLane.evidenceItems.length > 0 && (
            <div style={styles.agentLaneList} aria-label="Agent evidence queue">
              {agentLane.evidenceItems.slice(0, 3).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={item.tabId}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-evidence-item"
                    title={
                      item.artifactPath
                        ? `Open artifact for ${item.title}`
                        : `Copy evidence for ${item.title}`
                    }
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (item.artifactPath) {
                        useWorkspaceStore.getState().addOpenFile({
                          path: item.artifactPath,
                          name: item.artifactName ?? item.artifactPath,
                          dirty: false,
                        });
                      }
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      {item.artifactPath ? "Open proof" : "Copy proof"}
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.evidence}
                      {item.artifact ? ` · ${item.artifact}` : ""}
                    </span>
                  </button>
                );
              })}
              {agentLane.evidenceItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-evidence-overflow"
                  title={`${agentLane.evidenceItems.length - 3} evidence rows hidden below the visible evidence queue`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.evidenceItems.length - 3} more evidence
                  </span>
                  <span>
                    {agentLane.evidenceItems[3].title} ·{" "}
                    {agentLane.evidenceItems[3].evidence}
                    {agentLane.evidenceItems[3].artifact
                      ? ` · ${agentLane.evidenceItems[3].artifact}`
                      : ""}
                  </span>
                </div>
              )}
            </div>
          )}
          {agentLane.reviewItems.length > 0 && (
            <div style={styles.agentLaneList} aria-label="Agent review queue">
              {agentLane.reviewItems.slice(0, 3).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                const canCloseout = isReviewItemCloseoutReady(item);
                return (
                  <button
                    key={item.tabId}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-review-item"
                    title={
                      canCloseout
                        ? `Mark ${item.title} reviewed`
                        : `Review blocked for ${item.title} until proof and handoff memory are ready`
                    }
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                      if (canCloseout) {
                        useWorkspaceStore
                          .getState()
                          .reviewWorkstream(item.tabId, {
                            source: "mission-control",
                            label: "Review",
                          });
                      }
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      {canCloseout ? "Review" : "Blocked review"}
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.proofStatus} · {item.handoffStatus} ·{" "}
                      {item.summary} · {item.detail}
                    </span>
                  </button>
                );
              })}
              {agentLane.reviewItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-review-overflow"
                  title={`${agentLane.reviewItems.length - 3} review items hidden below the visible review queue`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.reviewItems.length - 3} more review
                  </span>
                  <span>
                    {agentLane.reviewItems[3].title} ·{" "}
                    {agentLane.reviewItems[3].proofStatus} ·{" "}
                    {agentLane.reviewItems[3].handoffStatus} ·{" "}
                    {agentLane.reviewItems[3].summary}
                  </span>
                </div>
              )}
            </div>
          )}
          {agentLane.memoryItems.length > 0 && (
            <div style={styles.agentLaneList} aria-label="Agent lane memory">
              {agentLane.memoryItems.slice(0, 3).map((item) => {
                const node = canvasState.nodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={item.tabId}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-lane-memory"
                    title={`Copy memory for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Copy memory
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.memory}
                    </span>
                  </button>
                );
              })}
              {agentLane.memoryItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-memory-overflow"
                  title={`${agentLane.memoryItems.length - 3} memory rows hidden below the visible handoff-memory list`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.memoryItems.length - 3} more memory
                  </span>
                  <span>
                    {agentLane.memoryItems[3].title} ·{" "}
                    {agentLane.memoryItems[3].memory}
                  </span>
                </div>
              )}
            </div>
          )}
          <div style={styles.agentLaneList}>
            {agentLane.workstreams.slice(0, 3).map(({ tab, workstream }) => {
              const node = canvasState.nodes.find(
                (candidate) => candidate.terminalTabId === tab.id,
              );
              const askText = latestMissionControlAskText(workstream);
              return (
                <button
                  key={tab.id}
                  type="button"
                  className="magic-canvas-button"
                  style={{
                    ...styles.agentLaneItem,
                    background: "transparent",
                    border: "none",
                    padding: "3px 0",
                    textAlign: "left",
                    cursor: node ? "pointer" : "default",
                  }}
                  data-testid="canvas-agent-run-item"
                  title={`Copy run brief for ${tab.title}`}
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (navigator.clipboard?.writeText) {
                      void navigator.clipboard.writeText(
                        formatAgentRunBrief(tab),
                      );
                    }
                    if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                  }}
                >
                  <span
                    style={{
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Copy run
                  </span>
                  <span>
                    {workstreamLabel(workstream.provider)} ·{" "}
                    {workstream.phase ?? workstream.status} ·{" "}
                    {workstreamActivityText(workstream)} ·{" "}
                    {formatWorkstreamOpsContext(workstream)}
                    {askText ? ` · ${askText}` : ""}
                  </span>
                </button>
              );
            })}
            {agentLane.workstreams.length > 3 && (
              <div
                style={styles.agentLaneItem}
                data-testid="canvas-agent-run-overflow"
                title={`${agentLane.workstreams.length - 3} agent runs hidden below the visible run list`}
              >
                <span style={{ color: "var(--text-primary)" }}>
                  +{agentLane.workstreams.length - 3} more agents
                </span>
                <span>
                  {workstreamLabel(
                    agentLane.workstreams[3].workstream.provider,
                  )}{" "}
                  ·{" "}
                  {agentLane.workstreams[3].workstream.phase ??
                    agentLane.workstreams[3].workstream.status}{" "}
                  ·{" "}
                  {workstreamActivityText(agentLane.workstreams[3].workstream)}{" "}
                  ·{" "}
                  {formatWorkstreamOpsContext(
                    agentLane.workstreams[3].workstream,
                  )}
                  {latestMissionControlAskText(
                    agentLane.workstreams[3].workstream,
                  )
                    ? ` · ${latestMissionControlAskText(agentLane.workstreams[3].workstream)}`
                    : ""}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {canvasState.nodes.length === 0 && (
        <div style={styles.empty}>
          Map is empty. Add a note, shell, or file node.
        </div>
      )}

      {selectionBox && (
        <div
          data-testid="canvas-selection-rect"
          style={{
            ...styles.selectionRect,
            left: selectionBox.left,
            top: selectionBox.top,
            width: selectionBox.width,
            height: selectionBox.height,
          }}
        />
      )}

      <div
        ref={stageRef}
        style={{
          ...styles.stage,
          transform: `translate(${canvasState.viewport.x}px, ${canvasState.viewport.y}px) scale(${canvasState.viewport.zoom})`,
        }}
        onMouseDown={onCanvasMouseDown}
        onContextMenu={openCanvasMenu}
      >
        {/* Project outlines removed (Noam 2026-11-06: "thin white lines that are not needed"). */}
        {false && mapProjects.map((project) => (
          <div
            key={`zone-${project.id}`}
            data-testid="map-project-zone"
            aria-hidden="true"
            style={{
              ...styles.projectZone,
              left: project.minX - 24,
              top: project.minY - 24,
              width: project.maxX - project.minX + 48,
              height: project.maxY - project.minY + 48,
            }}
          >
            <span style={styles.projectZoneLabel}>
              <Folder size={13} strokeWidth={1.7} />
              {project.label}
            </span>
          </div>
        ))}
        {childLinks.map((link) => {
          // One small SVG per link, sized to the link itself: a single
          // map-wide SVG made every drag frame repaint far more than the line.
          const left = Math.min(link.x1, link.x2) - CHILD_LINK_PAD;
          const top = Math.min(link.y1, link.y2) - CHILD_LINK_PAD;
          return (
            <svg
              key={link.id}
              data-testid="canvas-child-link"
              data-child-tab-id={link.id}
              aria-hidden="true"
              width={Math.abs(link.x2 - link.x1) + CHILD_LINK_PAD * 2}
              height={Math.abs(link.y2 - link.y1) + CHILD_LINK_PAD * 2}
              style={{ ...styles.childLink, left, top }}
            >
              <line
                x1={link.x1 - left}
                y1={link.y1 - top}
                x2={link.x2 - left}
                y2={link.y2 - top}
                stroke={HELPER_TERMINAL_COLOR}
                strokeOpacity={0.9}
                strokeWidth={3}
                strokeDasharray="10 8"
                vectorEffect="non-scaling-stroke"
              />
              {/* A dot on each card edge, so the line reads as a real connection. */}
              {[
                [link.x1, link.y1],
                [link.x2, link.y2],
              ].map(([cx, cy], index) => (
                <g key={index} data-testid="canvas-child-link-dot">
                  <circle cx={cx - left} cy={cy - top} r={9} fill="var(--surface-sunken)" />
                  <circle cx={cx - left} cy={cy - top} r={6} fill={HELPER_TERMINAL_COLOR} />
                </g>
              ))}
            </svg>
          );
        })}
        {canvasState.nodes.map((node) => (
          <CanvasNodeView
            key={node.id}
            node={node}
            live={liveNodeIds.has(node.id)}
            terminalOverlayRoot={terminalOverlayRoot}
            focusNode={centerNode}
            terminalPreview={terminalPreviews[node.id]}
            onTerminalSnapshot={updateTerminalPreview}
            onOpenNodeLabelMenu={openNodeLabelMenu}
            onPanStart={startCanvasPan}
          />
        ))}
      </div>

      <div
        ref={setTerminalOverlayRoot}
        data-testid="canvas-terminal-overlay-layer"
        style={styles.terminalOverlayLayer}
      />

      {canvasState.nodes.length > 0 && containerSize.width > 0 && (() => {
        const { x: vx, y: vy, zoom: vz } = canvasState.viewport;
        const view = {
          minX: -vx / vz,
          minY: -vy / vz,
          maxX: (containerSize.width - vx) / vz,
          maxY: (containerSize.height - vy) / vz,
        };
        let minX = view.minX;
        let minY = view.minY;
        let maxX = view.maxX;
        let maxY = view.maxY;
        for (const node of canvasState.nodes) {
          minX = Math.min(minX, node.x);
          minY = Math.min(minY, node.y);
          maxX = Math.max(maxX, node.x + node.width);
          maxY = Math.max(maxY, node.y + node.height);
        }
        const pad = 10;
        const scale = Math.min(
          (180 - pad * 2) / Math.max(1, maxX - minX),
          (110 - pad * 2) / Math.max(1, maxY - minY),
        );
        const ox = pad + ((180 - pad * 2) - (maxX - minX) * scale) / 2;
        const oy = pad + ((110 - pad * 2) - (maxY - minY) * scale) / 2;
        const box = (x: number, y: number, w: number, h: number) => ({
          left: ox + (x - minX) * scale,
          top: oy + (y - minY) * scale,
          width: Math.max(2, w * scale),
          height: Math.max(2, h * scale),
        });
        return (
          <div
            style={styles.minimap}
            data-testid="map-minimap"
            aria-hidden="true"
          >
            {canvasState.nodes.map((node) => (
              <span
                key={node.id}
                style={{
                  position: "absolute",
                  ...box(node.x, node.y, node.width, node.height),
                  border: "1px dashed var(--border-strong)",
                  borderRadius: 3,
                }}
              />
            ))}
            <span
              style={{
                position: "absolute",
                ...box(view.minX, view.minY, view.maxX - view.minX, view.maxY - view.minY),
                border: "1.5px solid var(--text-muted)",
                borderRadius: 5,
              }}
            />
          </div>
        );
      })()}

      <div style={styles.viewportControls}>
        <button
          className="magic-canvas-button"
          style={styles.button}
          onClick={() => setZoomAt(canvasState.viewport.zoom * 0.9, "toolbar-zoom-out")}
          title="Zoom out"
          aria-label="Zoom out"
        >
          <Minus size={14} strokeWidth={1.8} />
        </button>
        <button
          className="magic-canvas-button"
          style={styles.button}
          onClick={focusSelectedNode}
          title="Fit active"
          aria-label="Fit active"
        >
          <LocateFixed size={14} strokeWidth={1.8} />
        </button>
        <span style={styles.zoomReadout}>
          {Math.round(canvasState.viewport.zoom * 100)}%
        </span>
        <button
          className="magic-canvas-button"
          style={styles.button}
          onClick={() => setZoomAt(canvasState.viewport.zoom * 1.1, "toolbar-zoom-in")}
          title="Zoom in"
          aria-label="Zoom in"
        >
          <Plus size={14} strokeWidth={1.8} />
        </button>
        <button
          className="magic-canvas-button"
          style={{
            ...styles.button,
            ...(!canArrangeCanvasProjectLanes ? styles.buttonDisabled : null),
          }}
          onClick={arrangeCanvasProjectLanes}
          title="Group every card into project lanes"
          aria-label="Group every card into project lanes"
          disabled={!canArrangeCanvasProjectLanes}
        >
          <Columns3 size={14} strokeWidth={1.8} />
        </button>
        <button
          className="magic-canvas-button"
          style={styles.button}
          onClick={fitAllNodes}
          title="Fit all"
          aria-label="Fit all"
        >
          <Maximize2 size={14} strokeWidth={1.8} />
        </button>
        <button
          className="magic-canvas-button"
          style={styles.button}
          onClick={focusSelectedNode}
          title="Reset to readable view"
          aria-label="Reset to readable view"
        >
          <RotateCcw size={14} strokeWidth={1.8} />
        </button>
      </div>

      {menu && (
        <>
          <div
            style={{ position: "fixed", inset: 0, zIndex: 50 }}
            onMouseDown={() => setMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault();
              setMenu(null);
            }}
          />
          <div
            role="menu"
            style={{
              position: "fixed",
              left: Math.min(menu.x, window.innerWidth - 196),
              top: Math.min(menu.y, window.innerHeight - 120),
              zIndex: 51,
              minWidth: 184,
              padding: 5,
              background: "var(--surface-raised)",
              borderRadius: "var(--radius-md)",
              boxShadow: "var(--elev-menu)",
              border: "1px solid var(--border-strong)",
            }}
          >
            {[
              {
                icon: <TerminalSquare size={14} strokeWidth={1.8} />,
                label: "New terminal here",
                run: () => createTerminalAt(menu.canvasX, menu.canvasY),
              },
              {
                icon: <NotebookText size={14} strokeWidth={1.8} />,
                label: "New note here",
                run: () =>
                  addCanvasNode({
                    type: "note",
                    title: "Run note",
                    x: Math.round(menu.canvasX),
                    y: Math.round(menu.canvasY),
                    width: 280,
                    height: 160,
                    content:
                      "Capture the command, blocker, or next action for this run.",
                  }),
              },
              {
                icon: <PenLine size={14} strokeWidth={1.8} />,
                label: "New drawing board here",
                run: () =>
                  addCanvasNode({
                    type: "board",
                    title: "Drawing board",
                    x: Math.round(menu.canvasX),
                    y: Math.round(menu.canvasY),
                    width: BOARD_DEFAULT_SIZE.width,
                    height: BOARD_DEFAULT_SIZE.height,
                  }),
              },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className="workspace-launch-config-item"
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: 9,
                  padding: "9px 10px",
                  border: "none",
                  borderRadius: "var(--radius-md)",
                  background: "transparent",
                  color: "var(--text-primary)",
                  fontFamily: "var(--font-ui)",
                  fontSize: 13,
                  cursor: "pointer",
                  textAlign: "left",
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  item.run();
                  setMenu(null);
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {labelMenu && (
        <>
          <div
            style={{ position: "fixed", inset: 0, zIndex: 50 }}
            onMouseDown={() => setLabelMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault();
              setLabelMenu(null);
            }}
          />
          <div
            role="menu"
            aria-label="Terminal label color"
            style={{
              position: "fixed",
              left: Math.min(labelMenu.x, window.innerWidth - 220),
              top: Math.min(labelMenu.y, window.innerHeight - 280),
              zIndex: 51,
              minWidth: 196,
              padding: 6,
              background: "var(--surface-raised)",
              borderRadius: "var(--radius-md)",
              boxShadow: "var(--elev-menu)",
              border: "1px solid var(--border-strong)",
            }}
          >
            <UrgentMenuItem
              paneId={priorityPaneId(labelMenuTab?.id, labelMenuTab?.activePaneId ?? labelMenuTab?.terminals[0]?.paneId)}
              onDone={() => setLabelMenu(null)}
            />
            {resolvedLabelMenuReconnectProvider && (
              <>
                <div
                  style={{
                    padding: "7px 9px 4px",
                    color: "var(--text-tertiary)",
                    fontFamily: "var(--font-ui)",
                    fontSize: 11,
    fontWeight: 500,
                    letterSpacing: "var(--label-caps-tracking)",
                    textTransform: "uppercase",
                  }}
                >
                  Reconnect this chat
                </div>
                <button
                  type="button"
                  role="menuitem"
                  className="workspace-launch-config-item"
                  aria-label={
                    resolvedLabelMenuReconnectTarget
                      ? `Copy exact ${resolvedLabelMenuReconnectProvider} reconnect command`
                      : "Conversation ID not captured"
                  }
                  disabled={!resolvedLabelMenuReconnectTarget || labelMenuRecoveryLoading}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    gap: 9,
                    padding: "9px",
                    border: "none",
                    borderRadius: "var(--radius-md)",
                    background: resolvedLabelMenuReconnectTarget
                      ? "color-mix(in srgb, var(--accent-info) 12%, transparent)"
                      : "transparent",
                    color: resolvedLabelMenuReconnectTarget
                      ? "var(--text-primary)"
                      : "var(--text-tertiary)",
                    fontFamily: "var(--font-ui)",
                    fontSize: 13,
                    cursor: resolvedLabelMenuReconnectTarget ? "pointer" : "default",
                    textAlign: "left",
                    opacity: resolvedLabelMenuReconnectTarget ? 1 : 0.72,
                  }}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    if (!resolvedLabelMenuReconnectTarget || labelMenuRecoveryLoading) return;
                    void navigator.clipboard?.writeText(
                      agentReconnectCommand(resolvedLabelMenuReconnectTarget),
                    );
                    setLabelMenu(null);
                  }}
                >
                  <ClipboardCopy size={15} strokeWidth={1.8} />
                  <span style={{ display: "grid", gap: 2 }}>
                    <span>
                      {labelMenuRecoveryLoading
                        ? "Finding this chat…"
                        : resolvedLabelMenuReconnectTarget
                          ? `Copy exact ${resolvedLabelMenuReconnectProvider} command`
                          : "Conversation ID not captured"}
                    </span>
                    <span
                      style={{
                        color: "var(--text-tertiary)",
                        fontSize: 11,
                      }}
                    >
                      {labelMenuRecoveryLoading
                        ? "Reading the pane's saved chat identity"
                        : resolvedLabelMenuReconnectTarget
                        ? "Paste it into a terminal to reopen this chat"
                        : "This chat cannot produce an exact command yet"}
                    </span>
                  </span>
                </button>
                <div
                  style={{
                    borderTop: "1px solid var(--border-subtle)",
                    margin: "4px 4px 2px",
                  }}
                />
              </>
            )}
            {TERMINAL_LABEL_COLORS.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className="workspace-launch-config-item"
                aria-label={`Set terminal label color ${item.label}`}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: 9,
                  padding: "8px 9px",
                  border: "none",
                  borderRadius: "var(--radius-md)",
                  background: "transparent",
                  color: "var(--text-primary)",
                  fontFamily: "var(--font-ui)",
                  fontSize: 13,
                  cursor: "pointer",
                  textAlign: "left",
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  const linkedTabId = useWorkspaceStore
                    .getState()
                    .canvasState.nodes.find(
                      (candidate) => candidate.id === labelMenu.nodeId,
                    )?.terminalTabId;
                  if (linkedTabId) {
                    useWorkspaceStore.getState().updateTab(linkedTabId, {
                      color: item.value,
                    });
                  }
                  updateCanvasNode(labelMenu.nodeId, {
                    labelColor: item.value,
                  });
                  setLabelMenu(null);
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 13,
                    height: 13,
                    borderRadius: 4,
                    background: item.value ?? "var(--surface-rail)",
                    boxShadow: item.value
                      ? "inset 0 0 0 1px color-mix(in srgb, #ffffff 20%, transparent)"
                      : "inset 0 0 0 1px var(--border-subtle)",
                  }}
                />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
