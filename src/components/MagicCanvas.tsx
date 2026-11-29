import { invoke } from "@tauri-apps/api/core";
import {
AlignHorizontalJustifyCenter,
AlignHorizontalJustifyStart,
AlignVerticalJustifyCenter,
AlignVerticalJustifyStart,
Ban,
Bot,
CheckCircle2,
ChevronRight,
ClipboardCopy,
Columns3,
Eraser,
FileText,
Folder,
Layers3,
ListTodo,
LocateFixed,
Maximize2,
Minus,
NotebookText,
PenLine,
Plus,
RefreshCw,
RotateCcw,
Rows3,
StretchHorizontal,
StretchVertical,
TerminalSquare,
Trash2,
Wand2,
X
} from "lucide-react";
import {
useCallback,
useEffect,
useMemo,
useRef,
useState
} from "react";
import {
agentReconnectCommand,
type AgentRecoveryTarget,
} from "../lib/agentReconnect";
import {
paneSidecarFileName,
type AgentStatusSidecar,
} from "../lib/agentStatusSidecar";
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
isAuthRetryableAgentWorkstream,
isCleanupRequestableAgentWorkstream,
isRestartableAgentWorkstream,
isReviewItemCloseoutReady,
isolationBreakdownText,
latestMissionControlAskText,
missionBreakdownText,
missionControlAlternateText,
missionControlDispatchBreakdownText,
proofRequestPromptForWorkstream,
providerBreakdownText,
readinessBreakdownText,
riskBreakdownText,
statusCheckPromptForWorkstream,
summarizeAgentLane
} from "../lib/agentWorkstreamLane";
import { BOARD_DEFAULT_SIZE } from "../lib/boardStore";
import { openCleanupInAgents } from "../lib/botsDirectory";
import {
CANVAS_UNFILED_PROJECT_ID,
MAP_REVEAL_PROJECT_EVENT,
countCanvasLanes,
resolveCanvasNodeProjects,
} from "../lib/canvasArrange";
import { HELPER_TERMINAL_COLOR,childLinkSegments } from "../lib/childTerminals";
import { priorityPaneId } from "../lib/cpuPriority";
import type { GridSnapshot } from "../lib/gridSnapshot";
import { projectEmojiFor } from "../lib/projectEmoji";
import { startStatusPollLoop } from "../lib/statusPollLoop";
import { recordMapViewportChange } from "../lib/terminalGeometryLog";
import type { CanvasNode,Tab } from "../lib/types";
import {
workstreamActivityText
} from "../lib/workstreamActivity";
import {
formatWorkstreamOpsContext
} from "../lib/workstreamOpsContext";
import { createNewTab,useWorkspaceStore } from "../stores/workspace";
import { CanvasNodeView } from "./CanvasNodeView";
import {
FOCUS_TERMINAL_ZOOM,
MAX_ZOOM,
MIN_ZOOM,
READABLE_TERMINAL_ZOOM,
TERMINAL_LABEL_COLORS,
clamp,
nextNodePosition,
rectsIntersect,
snapTerminalPixel,
workstreamLabel,
type CanvasRect,
type SelectionBox,
type TerminalPreviewEntry
} from "./magicCanvasHelpers";
import { styles } from "./magicCanvasStyles";
import { MapMinimap } from "./MapMinimap";
import { UrgentMenuItem } from "./UrgentMenuItem";
// The "Agent runs" counter panels were removed as noise (owner, 2026-10-10).
const SHOW_AGENT_RUN_COUNTERS = false;

/** Room around a helper link so its stroke is never clipped at any zoom. */
const CHILD_LINK_PAD = 24;

const MAP_TOOLBAR_OPEN_KEY = "termfleet.mapToolbar.open";
const SELECTION_TOOLBAR_MIN_LEFT = 132;
const SELECTION_TOOLBAR_MIN_TOP = 58;
// Tallest terminal-card header layout, in px: workspace kicker row (20) + gap
// (8) + one-line task row (15) + gap (8) + the 19px/1.18 title row (23). The
// header renders a VARIABLE number of these rows as live status changes, so the
// block reserves the maximum and never resizes the terminal beneath it.
// Goal and Now are always rendered, so the summary has a stable natural height.
// Reserving an additional invisible minimum only creates dead space in compact cards.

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

      <MapMinimap
        nodes={canvasState.nodes}
        viewport={canvasState.viewport}
        containerWidth={containerSize.width}
        containerHeight={containerSize.height}
        onNavigateViewport={(next) => changeCanvasViewport("manual-pan", next)}
      />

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
