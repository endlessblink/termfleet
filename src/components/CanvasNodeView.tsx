import {
ArrowUpRight,
Ban,
Bot,
CheckCircle2,
ClipboardCopy,
FileText,
Globe,
ListTodo,
NotebookText,
RefreshCw,
Search,
SendHorizontal,
Square,
TerminalSquare,
Trash2,
X
} from "lucide-react";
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
import { useMasterPlanTasks } from "../hooks/useMasterPlanTasks";
import { agentBudgetSignal } from "../lib/agentBudget";
import { agentProviderIdentity } from "../lib/agentProviderIdentity";
import { reconnectSavedAgentPanes } from "../lib/agentReconnectRuntime";
import {
agentStatusSummaryFromWorkstream,
getDisplaySummary,
} from "../lib/agentStatusSummary";
import {
formatAgentRunBrief,
isAgentReviewCloseoutReady,
isStaleAgentWorkstream,
needsAgentProofRequest,
proofRequestPromptForWorkstream,
statusCheckPromptForWorkstream
} from "../lib/agentWorkstreamLane";
import { HELPER_TERMINAL_COLOR } from "../lib/childTerminals";
import { openCodexModelPicker } from "../lib/codexModelPicker";
import { copyPaneLastReply } from "../lib/copyLastReply";
import { describeMapConnectOutcome } from '../lib/deadMapCards';
import type { GridSnapshot } from "../lib/gridSnapshot";
import {
masterPlanPath,
taskStatusColor,
taskStatusLabel,
} from "../lib/masterPlanTasks";
import { presentPaneGoal,presentPaneNow,presentPaneTask } from '../lib/paneContextPresentation';
import {
pathTail,
projectForTab,
workspaceLabelFor,
} from "../lib/projectDisplay";
import { livePaneScreen,paneBadgeAttention } from "../lib/sessionStatus";
import { stableHeader } from "../lib/stableHeader";
import {
terminalOutputClosesTaskLineup,
visibleTaskLineup,
} from "../lib/taskLineup";
import { durableActivityIsLive } from "../lib/terminalActivity";
import { badgeForAttention } from "../lib/terminalAttention";
import {
neutralHeaderTitle,
normalizePersistedShellSummary,
summaryFromDurableActivity,
terminalPurposeFromContext,
terminalTextLooksReadyPrompt,
} from "../lib/terminalHeaderDisplay";
import {
qualityCheckAuthoritativeTaskLabel,
qualityCheckGoalLabel,
qualityCheckNowLabel,
} from "../lib/terminalHeaderQuality";
import {
buildTerminalHeaderState,
resolveDistinctHeaderNow,
resolveMapCardTaskRow,
} from "../lib/terminalHeaderState";
import {
activityAddsInfo,
headerTextsEquivalent,
} from "../lib/terminalHeaderViewModel";
import { traceTerminalLatency } from "../lib/terminalLatencyTrace";
import { existingTerminalTopicLabel,terminalTopic,terminalTopicDetails } from '../lib/terminalTopic';
import { truncateAtWordBoundary } from "../lib/textTruncation";
import type {
CanvasNode,TaskLineupItem,
TerminalMainUserAsk,
WorkstreamStatusSummary
} from "../lib/types";
import {
workstreamActivityMeta,
workstreamActivityText,
} from "../lib/workstreamActivity";
import {
formatWorkstreamBranch,
formatWorkstreamIsolation
} from "../lib/workstreamOpsContext";
import { useWorkspaceStore } from "../stores/workspace";
import { AgentProviderIdentity,TerminalSignifier } from "./AgentProviderIdentity";
import { BoardNode } from "./BoardNode";
import { CockpitSnapshotProbe } from "./CockpitSnapshotProbe";
import { EarlierSessionsChip } from "./EarlierSessionsChip";
import { LocalhostPreview } from "./LocalhostPreview";
import {
FOCUS_TERMINAL_ZOOM,
READABLE_TERMINAL_ZOOM,
clampNodeSize,
currentLineupTaskRows,
cursorForDirection,
firstTaskIdFromText,
handleStyle,
isDesktopNativeRuntime,
isMetaOpeningRequest,
mapTerminalRenderScaleForZoom,
readableSnapshotText,
recoveryPromptFor,
runTimestamp,
shortEventTime,
shortRunId,
snapTerminalPixel,
visibleTaskOptions,
workstreamLabel,
type ResizeDirection,
type TerminalOverlayBounds,
type TerminalPreviewEntry
} from "./magicCanvasHelpers";
import { styles } from "./magicCanvasStyles";
import { PaneContextPanel } from './PaneContextPanel';
import { TerminalComponent } from "./Terminal";
import { TerminalBodyTaskSidebar } from "./TerminalBodyTaskSidebar";
import { TerminalMapPreview } from "./TerminalMapPreview";
import { TokenBudgetIndicator } from "./TokenBudgetIndicator";
// A temporary status poll must not erase a pane's last accepted purpose. The key is
// pane-owned, so one terminal can never borrow another terminal's Goal.
const lastKnownPaneGoal = new Map<string, string>();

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
          // Never fail silently — every click outcome produces an honest notice
          // grounded in whether the terminal is actually live (TF-230).
          const isAttachedLive = useWorkspaceStore
            .getState()
            .liveSessionIds.includes(attachedTerminalId);
          const presentation = describeMapConnectOutcome(result, {
            isLive: isAttachedLive,
          });
          setCanvasNotice(presentation.notice);
        })
        .catch((error) => {
          const reason = error instanceof Error ? error.message : String(error);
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
              style={handleStyle(direction, styles)}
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

export const CanvasNodeView = memo(CanvasNodeViewImpl);
