import { isTerminalNavigationShortcut } from "../lib/terminalNavigation";
import {
  classifyAttachFailureStage,
  presentTerminalAttachFailure,
  type TerminalAttachFailure,
  type TerminalAttachStage,
} from "../lib/terminalAttachState";
// TC-017b/c/d — Canvas2D terminal renderer with input.
//
// Attaches the headless-VT grid, subscribes to the Rust binary dirty-diff
// channel (full sync repaints all; diffs touch only changed rows), and captures
// keystrokes via a hidden textarea (IME-friendly) translated through the keymap
// into VT bytes sent to the daemon PTY. No optimistic echo — the PTY echoes and
// the grid updates via diffs. A plain DOM <canvas>, so it pans/zooms with CSS
// transforms (split-pane and map cases both covered).

import { useCallback, useEffect, useRef, useState } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  createDaemonInputQueue,
  nextTerminalInputSequence,
  type DaemonInputQueue,
} from "../lib/daemonInputQueue";
import { getSharedAtlas, measureCell } from "../lib/fontAtlas";
import { register as registerExitWatch, unregister as unregisterExitWatch } from "../lib/exitWatcher";
import { GridBuffer } from "../lib/gridBuffer";
import { acceptGridFeedStatus, gridFeedNotice, type GridFeedStatus } from "../lib/gridFeedStatus";
import { decodeFrame } from "../lib/gridDiff";
import { useTerminalRenderTheme } from "../lib/tokens";
import { needsLegacyPromptRepair } from "../lib/legacyPromptRepair";
import { mapTerminalFrameGapMs, mapTerminalTransportMode, shouldRefreshMapSnapshot, terminalCanvasImageRendering } from "../lib/mapRenderCadence";
import {
  computeGridSize,
  mapNodeGridSize,
  mapNodeLayoutMode,
  renderPartial,
  renderSnapshot,
  sizeCanvasToGrid,
  type RenderTheme,
} from "../lib/gridRenderer";
import { decidePasteAction, encodePaste, isTerminalPasteShortcut, keyEventToBytes, shouldBracketAgentPromptPaste } from "../lib/keymap";
import {
  encodeMouseReport,
  pointerButtonToTerminalButton,
  shouldSendMouseMotionDragToTerminalApp,
  terminalWheelAction,
} from "../lib/terminalMouse";
import {
  computeSelectionAutoScrollDelta,
  hasSelectionExtent,
  normalizeRange,
  pointToCell,
  SELECTION_AUTO_SCROLL_INTERVAL_MS,
  selectionToText,
  visiblePointToAbsolute,
  visibleRowSpan,
  type CellPoint,
  type SelectionRange,
} from "../lib/selection";
import { useWorkspaceStore } from "../stores/workspace";
import { attachScopedRuntime, isExclusiveOwnerBinding, scopedRuntimeForSession } from "../lib/scopedRuntime";
import type { GridSnapshot } from "../lib/gridSnapshot";
import type { WorkstreamInput } from "../lib/types";
import { syncTerminalLatencyTraceEnv, traceTerminalLatency } from "../lib/terminalLatencyTrace";
import { scheduleCanvasRender } from "../lib/canvasRenderScheduler";
import {
  cycleMatchIndex,
  scrollDeltaToReveal,
  type SearchMatch,
} from "../lib/searchOverlay";
import {
  consumeTerminalWheelRows,
  terminalWheelNotchDelta,
  terminalViewportAction,
  terminalWheelRowDelta,
} from "../lib/terminalViewport";
import {
  recordTerminalGeometry,
  recordTerminalKeyRoute,
  recordTerminalInteractionLatency,
  recordTerminalWheelRoute,
  recordTerminalDragRoute,
} from "../lib/terminalGeometryLog";
import { createTerminalInteractionLatencyBatcher } from "../lib/terminalInteractionLatency";

// Hack is the terminal buffer font (Warp's default terminal font), bundled via
// @font-face. Fallbacks keep things sane before the face loads / on other systems.
// Per-terminal debug HUD (TC-047). Flip to true to surface each terminal's live
// mode + layout decision + sizes + wheel path, so rendering breakage (alt-screen
// fragmentation, black-bottom, reflow vs freeze, dead scroll) is visible at a
// glance. Off by default; flip true to resume the terminal-render investigation.
const DEBUG_TERM_HUD = false;
const FONT_FAMILY =
  '"Hack", "JetBrains Mono", "Geist Mono", "Cascadia Code", "Consolas", monospace';
const FONT_SIZE_PX = 14;
// Inactive map previews are informational; polling them every second keeps every
// mounted canvas and the WebKit compositor busy even when the operator is idle.
const BACKGROUND_SNAPSHOT_INTERVAL_MS = 10_000;
const LINE_HEIGHT = 1.2;
// Synthetic weight boost is DISABLED. Hack ships only 400/700; a `strokeText`
// halo in the glyph's own colour was tried to fake a medium weight, but measured
// blur testing (e2e/blur-metric) showed it inflates anti-aliased fringe pixels
// ~40% at every devicePixelRatio — that halo is exactly what read as "blurry"
// text on both the fullscreen pane and the map. Crisp 400 is the correct
// trade-off; if the buffer reads too thin, switch to a font with a real medium
// weight rather than re-introducing a stroke.
const FONT_WEIGHT_BOOST_PX = 0;

// Faces the glyph atlas rasterizes (regular/bold × upright/italic). The atlas
// measures cell width and bakes glyph tiles synchronously, so every face must be
// loaded first or the metrics/tiles fall back to a different font and misalign.
const TERMINAL_FONT_FACES = [
  `${FONT_SIZE_PX}px "Hack"`,
  `700 ${FONT_SIZE_PX}px "Hack"`,
  `italic ${FONT_SIZE_PX}px "Hack"`,
  `italic 700 ${FONT_SIZE_PX}px "Hack"`,
];
const TRANSIENT_ATTACH_RETRY_DELAYS_MS = [150, 400, 900];
// Upper bound on how long the canvas waits for the bundled terminal font before
// rendering with whatever faces resolved (fallback metrics). Guards against a
// stalled WebKitGTK font load blanking the terminal indefinitely.
const FONT_LOAD_TIMEOUT_MS = 1500;
const MAP_PROJECTION_MAX_DPR = 1.25;
const GTK_TERMINAL_CLIPBOARD_SHORTCUT_EVENT = "terminal-workspace-gtk-clipboard-shortcut";

const DEFAULT_TERMINAL_MODES = {
  appCursor: false,
  bracketedPaste: false,
  altScreen: false,
  mouseReport: false,
  alternateScroll: false,
  alternateScrollSet: false,
  sgrMouse: false,
  hasHistory: false,
  mouseMotion: false,
  mouseDrag: false,
};

function isTransientAttachError(error: unknown) {
  const message = String(error);
  return /\b(?:EAGAIN|Resource temporarily unavailable|os error 11)\b/i.test(message);
}

function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

// Fire-and-forget paste diagnostics → ~/.local/share/terminal-workspace/paste-debug.log
// (the WebKitGTK webview console isn't readable, so we trace through the backend).
// The optional corrId threads one copy/paste across the webview + backend layers.
function pasteLog(line: string, corrId?: string): void {
  if (!isTauriRuntime()) return;
  const safeLine = line
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7e]/g, "?")
    .slice(0, 900);
  void invoke("paste_debug_log", { line: corrId ? `corr=${corrId} ${safeLine}` : safeLine }).catch(() => {});
}

// Short correlation id per copy/paste operation.
function newCorrId(): string {
  try {
    return crypto.randomUUID().slice(0, 8);
  } catch {
    return `c${Date.now().toString(36).slice(-6)}`;
  }
}

interface TerminalCanvasProps {
  sessionId: string;
  tabId: string;
  paneId: string;
  cwd?: string;
  command?: string;
  cols?: number;
  rows?: number;
  theme?: RenderTheme;
  // Backing-store supersample factor. Map nodes can pass a zoom-aware factor so
  // glyphs stay readable under CSS scale(); split panes leave it 1. Constant per
  // mount — see the effect's dpr note.
  renderScale?: number;
  // Read-only map projection. When true and the session is in an interactive TUI
  // mode, the grid/PTY is NOT shrunk to the node; it stays at its working width and
  // the canvas is CSS-scaled to fit, so a wide agent/zellij frame is never reflowed
  // into garbage on a small map node. Plain shells still reflow.
  mapProjection?: boolean;
  // The pane runs a full-screen agent TUI that repaints itself on resize
  // (OpenCode). Map projection then reflows it to the node instead of freezing +
  // clipping it, so it tracks the node/window size like it does in any terminal.
  reflowSafeTui?: boolean;
  runtimeActive?: boolean;
  recoveryGeneration?: number;
  // Lifecycle reporting so the workspace store can track the canvas-owned PTY.
  // Without these, tab.terminals is never populated for canvas terminals (the
  // production default), so the status bar shows "0 ptys" and store ops that map
  // over tab.terminals (close, cwd-sync) silently no-op.
  onReady?: (ptyId: string, details: { reused: boolean }) => void;
  onInputReady?: (input: HTMLTextAreaElement, sessionId: string) => void;
  onStatus?: (status: "starting" | "failed", details?: { error?: string }) => void;
  onOutput?: (data: string) => void;
  onInputData?: (data: string) => void;
  onExit?: (details: { id: string; code: number; success: boolean }) => void;
  onSnapshot?: (snapshot: GridSnapshot) => void;
  queuedInput?: WorkstreamInput;
  onQueuedInputSent?: (inputId: string) => void;
}

export function TerminalCanvas({
  sessionId,
  tabId,
  paneId,
  cwd,
  command,
  cols = 80,
  rows = 24,
  theme: themeProp,
  renderScale = 1,
  mapProjection = false,
  reflowSafeTui = false,
  runtimeActive = true,
  recoveryGeneration = 0,
  onReady,
  onInputReady,
  onStatus,
  onOutput,
  onInputData,
  onExit,
  onSnapshot,
  queuedInput,
  onQueuedInputSent,
}: TerminalCanvasProps) {
  const tokenTheme = useTerminalRenderTheme();
  const theme = themeProp ?? tokenTheme;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    traceTerminalLatency("frontend.canvas.input_ready", {
      id: sessionId,
      tabId,
      paneId,
      runtimeActive,
      mapProjection,
    });
    onInputReady?.(input, sessionId);
  }, [mapProjection, onInputReady, paneId, runtimeActive, sessionId, tabId]);
  const daemonInputQueueRef = useRef<DaemonInputQueue | null>(null);
  const scrollToBottomPendingRef = useRef(false);
  const userViewportLockedRef = useRef(false);
  const lastInputAtRef = useRef(0);
  const pendingInputLatencyRef = useRef<{ inputAt: number } | null>(null);
  const pendingRenderLatencyRef = useRef<{ inputAt: number; diffAt: number } | null>(null);
  const interactionLatencyBatcherRef = useRef(
    createTerminalInteractionLatencyBatcher(recordTerminalInteractionLatency),
  );
  const wheelRemaindersRef = useRef({ history: 0, appArrows: 0, mouseReport: 0, appPages: 0 });
  const pasteShortcutArmedUntilRef = useRef(0);
  // Guards against two overlapping Ctrl+Shift+V reads (capture + bubble handlers)
  // racing the async backend clipboard read and double-pasting.
  const pasteReadInFlightRef = useRef(false);
  const nativePasteInputPendingUntilRef = useRef(0);
  // Stable handle to the current session id for the window-capture key handler,
  // which is registered once and must not close over a stale prop.
  const sessionIdRef = useRef(sessionId);
  sessionIdRef.current = sessionId;
  const runtimeActiveRef = useRef(runtimeActive);
  runtimeActiveRef.current = runtimeActive;
  // Read through a ref, never the attach effect's deps: a pane can be identified as
  // an agent TUI AFTER it attaches (its status hook stamps the provider mid-run),
  // and re-running the attach effect would tear down a live terminal to learn that.
  const reflowSafeTuiRef = useRef(reflowSafeTui);
  reflowSafeTuiRef.current = reflowSafeTui;
  // Handle to the live layout reconciler, so identifying the pane as an agent TUI
  // mid-run un-freezes it at once instead of waiting for the next redraw or resize.
  const reconcileLayoutRef = useRef<(() => void) | null>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  // Latest terminal modes, kept current by the diff stream, read by input.
  const modesRef = useRef({ ...DEFAULT_TERMINAL_MODES });
  // Callbacks are read through a ref so the (expensive) attach effect does not
  // re-run when the parent passes new closure identities each render.
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const nativeTransportGapRef=useRef(false);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;
  const onOutputRef = useRef(onOutput);
  onOutputRef.current = onOutput;
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;
  // True once the first diff frame has arrived, so modesRef reflects the real
  // terminal modes (bracketedPaste etc.) rather than the false defaults. Paste is
  // gated on this: pasting before the first frame would wrap with stale modes and
  // a multi-line paste's newlines (normalized to \r) would auto-run instead of
  // landing as bracketed paste. Waiters resolve when the first frame lands.
  const firstFrameRef = useRef(false);
  const firstFrameWaitersRef = useRef<Array<() => void>>([]);
  const sessionEpochRef = useRef(0);
  const inputGenerationRef = useRef(0);
  // Render context shared with pointer/copy handlers (set inside the effect).
  const bufferRef = useRef<GridBuffer | null>(null);
  const cellRef = useRef({ width: 8, height: 16, dpr: 1 });
  const selectionRef = useRef<SelectionRange | null>(null);
  const anchorRef = useRef<CellPoint | null>(null);
  const selectionPointerIdRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchMatchesRef = useRef<SearchMatch[]>([]);
  const activeSearchIndexRef = useRef(-1);
  const lastSelectionClientRef = useRef<{ x: number; y: number } | null>(null);
  const pendingMouseReportClickRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const mouseReportDragPointerRef = useRef<number | null>(null);
  const dragMotionReportsRef = useRef(0);
  const autoScrollTimerRef = useRef<number | null>(null);
  const autoScrollInFlightRef = useRef(false);
  // Gate atlas construction until the bundled Hack faces are loaded so cell
  // metrics and glyph tiles are measured against the real font, not a fallback.
  const [fontsReady, setFontsReady] = useState(
    () => typeof document === "undefined" || !document.fonts
      ? true
      : TERMINAL_FONT_FACES.every((face) => document.fonts.check(face)),
  );
  const [attachFailure, setAttachFailure] = useState<TerminalAttachFailure | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [feedNotice, setFeedNotice] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  // TC-047 per-terminal debug HUD state. Updated at render + layout-decision points.
  const hudRef = useRef({
    cols: 0, rows: 0, pxW: 0, pxH: 0, boxW: 0, boxH: 0,
    alt: false, mouse: false, off: 0, ty: 0, frame: "-", layout: "-",
    whN: 0, whKind: "-", clip: "-",
  });
  const [hudTick, setHudTick] = useState(0);
  const bumpHud = (patch: Partial<typeof hudRef.current>) => {
    if (!DEBUG_TERM_HUD) return;
    const cur = hudRef.current;
    let changed = false;
    for (const k of Object.keys(patch) as Array<keyof typeof patch>) {
      if (cur[k] !== patch[k]) { changed = true; break; }
    }
    if (!changed) return;
    hudRef.current = { ...cur, ...patch };
    setHudTick((t) => (t + 1) & 0xffff);
  };
  // Bumped whenever devicePixelRatio changes (dragging the window between
  // monitors of different DPI, or an OS scale change). dpr is read once when the
  // attach effect builds the glyph atlas + cell metrics, so without this the
  // canvas keeps the old monitor's pitch and renders blurry/mis-sized until the
  // next remount. Threading it through the effect deps re-measures at the new
  // dpr and re-fits. matchMedia carries no resize-loop risk (it fires on dpr
  // transitions only, off the ResizeObserver path).
  const [dprTick, setDprTick] = useState(0);

  useEffect(() => {
    syncTerminalLatencyTraceEnv().catch(console.error);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    let media: MediaQueryList | null = null;
    let disposed = false;
    const onChange = () => {
      if (disposed) return;
      setDprTick((tick) => tick + 1);
      // A matchMedia list is bound to one specific ratio; re-arm against the new
      // devicePixelRatio so the *next* transition also fires.
      subscribe();
    };
    const subscribe = () => {
      media?.removeEventListener?.("change", onChange);
      const dpr = window.devicePixelRatio || 1;
      media = window.matchMedia(`(resolution: ${dpr}dppx)`);
      media.addEventListener?.("change", onChange);
    };
    subscribe();
    return () => {
      disposed = true;
      media?.removeEventListener?.("change", onChange);
    };
  }, []);

  useEffect(() => {
    if (fontsReady || typeof document === "undefined" || !document.fonts) return;
    let cancelled = false;
    const markReady = () => {
      if (!cancelled) setFontsReady(true);
    };
    // Bounded fallback: WebKitGTK font loads can occasionally stall, and a hung
    // load must never leave the terminal blank forever. After the timeout we
    // proceed with whatever faces resolved (fallback metrics if Hack is missing)
    // rather than blocking the canvas on font readiness.
    const timeout = window.setTimeout(markReady, FONT_LOAD_TIMEOUT_MS);
    Promise.all(TERMINAL_FONT_FACES.map((face) => document.fonts.load(face)))
      // Wait for the fontset to settle so the synchronous atlas measures against
      // the real face, not a transient fallback.
      .then(() => document.fonts.ready)
      .catch(() => {})
      .finally(markReady);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [fontsReady]);

  const cancelSelectionAutoScroll = () => {
    if (autoScrollTimerRef.current !== null) {
      window.clearTimeout(autoScrollTimerRef.current);
      autoScrollTimerRef.current = null;
    }
    autoScrollInFlightRef.current = false;
  };

  useEffect(() => {
    searchMatchesRef.current = searchMatches;
    activeSearchIndexRef.current = activeSearchIndex;
    drawSelectionOverlay();
  }, [searchMatches, activeSearchIndex]);

  const drawSelectionOverlay = () => {
    const overlay = overlayRef.current;
    const buffer = bufferRef.current;
    if (!overlay || !buffer) return;
    const octx = overlay.getContext("2d");
    if (!octx) return;
    octx.clearRect(0, 0, overlay.width, overlay.height);
    const range = selectionRef.current;

    const { width, height, dpr } = cellRef.current;
    const cellW = width * dpr;
    const cellH = height * dpr;
    if (range) {
      octx.fillStyle = theme.selectionOverlay ?? "rgba(90, 140, 220, 0.35)";
      for (let row = 0; row < buffer.rows; row += 1) {
        const span = visibleRowSpan(range, row, buffer.displayOffset, buffer.cols);
        if (!span) continue;
        const x = Math.round(span[0] * cellW);
        const w = Math.ceil((span[1] - span[0] + 1) * cellW);
        octx.fillRect(x, Math.round(row * cellH), w, Math.ceil(cellH));
      }
    }

    for (const [index, match] of searchMatchesRef.current.entries()) {
      const visibleRow = match.line + buffer.displayOffset;
      if (visibleRow < 0 || visibleRow >= buffer.rows) continue;
      octx.fillStyle = index === activeSearchIndexRef.current
        ? (theme.searchActiveOverlay ?? "rgba(255, 184, 74, 0.72)")
        : (theme.searchMatchOverlay ?? "rgba(229, 201, 92, 0.38)");
      octx.fillRect(
        Math.round(match.col * cellW),
        Math.round(visibleRow * cellH),
        Math.max(1, Math.ceil(match.len * cellW)),
        Math.ceil(cellH),
      );
    }
  };

  // The pane's provider can be learned after attach (its status hook/plugin stamps
  // the sidecar a moment after the agent starts). Re-run the freeze/reflow decision
  // the instant that changes, so an agent TUI is not left frozen at a stale size.
  useEffect(() => {
    reconcileLayoutRef.current?.();
  }, [reflowSafeTui]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isTauriRuntime() || !fontsReady) return;

    let disposed = false;
    sessionEpochRef.current += 1;
    firstFrameRef.current = false;
    firstFrameWaitersRef.current = [];
    modesRef.current = { ...DEFAULT_TERMINAL_MODES };
    userViewportLockedRef.current = false;
    selectionRef.current = null;
    anchorRef.current = null;
    selectionPointerIdRef.current = null;
    lastSelectionClientRef.current = null;
    pendingMouseReportClickRef.current = null;
    cancelSelectionAutoScroll();
    setAttachFailure(null);
    const reportAttachFailure = (stage: TerminalAttachStage, rawDetail: string) => {
      setAttachFailure({
        stage: classifyAttachFailureStage(rawDetail, stage),
        detail: rawDetail,
        sessionLiveInDaemon: useWorkspaceStore.getState().liveSessionIds.includes(sessionId),
      });
    };
    // Fold the supersample factor into the device pixel ratio used for the backing
    // store and glyph atlas. The CSS box stays at logical size (sizeCanvasToGrid
    // sets style.width from cellWidth, not dpr), so a 2x renderScale just packs 2x
    // more device pixels behind the same on-screen size — crisp under CSS scale().
    // renderScale is constant per mount, so it's safe in this effect's deps.
    const requestedDpr = (window.devicePixelRatio || 1) * Math.max(1, renderScale);
    const dpr = mapProjection ? Math.min(requestedDpr, MAP_PROJECTION_MAX_DPR) : requestedDpr;
    const metrics = measureCell(FONT_FAMILY, FONT_SIZE_PX, dpr, LINE_HEIGHT, FONT_WEIGHT_BOOST_PX);
    // Shared across all terminal instances at this metrics identity — do not
    // dispose on unmount (see getSharedAtlas).
    const atlas = getSharedAtlas(metrics);
    const buffer = new GridBuffer();
    bufferRef.current = buffer;
    cellRef.current = { width: metrics.cellWidth, height: metrics.cellHeight, dpr };
    let ctx = sizeCanvasToGrid(canvas, atlas, cols, rows, dpr);
    ctx.fillStyle = theme.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let visibleContentSeen = false;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let backgroundSnapshotInterval: ReturnType<typeof setInterval> | null = null;
    let snapshotRefreshInFlight = false;
    let revisionCheckInFlight = false;
    let lastBackgroundRevision: number | null = null;
    let renderThrottleTimer: ReturnType<typeof setTimeout> | null = null;
    let lastRenderAt = 0;
    let reusedSession = false;
    let legacyPromptRepairSent = false;
    let renderScheduled = false;
    let pendingFullRender = false;
    const pendingRenderRows = new Set<number>();
    const attachToken = crypto.randomUUID();

    const syncOverlaySize = () => {
      const overlay = overlayRef.current;
      if (!overlay) return;
      if (overlay.width !== canvas.width) overlay.width = canvas.width;
      if (overlay.height !== canvas.height) overlay.height = canvas.height;
      overlay.style.width = canvas.style.width;
      overlay.style.height = canvas.style.height;
    };

    // Live geometry: the only record of what this pane actually rendered. Sampled from
    // the render path AND on a timer, because the failures it feeds off are geometry,
    // not traffic — an idle pane still has a canvas box that can be wrong, and a
    // render-only sample left the log empty for every quiet pane.
    const emitGeometry = () => {
      if (disposed) return;
      recordTerminalGeometry(sessionId, () => {
        const overlay = overlayRef.current;
        const rect = canvas.getBoundingClientRect();
        return {
          id: sessionId,
          map: mapProjection,
          cols: buffer.cols,
          rows: buffer.rows,
          displayOffset: buffer.displayOffset,
          hasHistory: modesRef.current.hasHistory,
          altScreen: modesRef.current.altScreen,
          mouseReport: modesRef.current.mouseReport,
          sgrMouse: modesRef.current.sgrMouse,
          alternateScroll: modesRef.current.alternateScroll,
          dpr,
          cellWidth: cellRef.current.width,
          cellHeight: cellRef.current.height,
          canvasDeviceWidth: canvas.width,
          canvasDeviceHeight: canvas.height,
          canvasCssWidth: parseFloat(canvas.style.width) || 0,
          canvasCssHeight: parseFloat(canvas.style.height) || 0,
          shellWidth: shellRef.current?.clientWidth ?? 0,
          shellHeight: shellRef.current?.clientHeight ?? 0,
          overlayDeviceWidth: overlay?.width ?? 0,
          overlayDeviceHeight: overlay?.height ?? 0,
          rectX: Math.round(rect.left),
          rectY: Math.round(rect.top),
          rectWidth: Math.round(rect.width),
          rectHeight: Math.round(rect.height),
        };
      });
    };
    // Keep output connectivity independent of local render frames and provider
    // activity. Reuse the existing idle-pane timer and allow only one read.
    let acceptedFeedStatus: GridFeedStatus | null = null;
    let feedReadInFlight = false;
    let lastFeedReadAt = performance.now();
    setFeedNotice("Connecting to terminal output…");
    const checkFeedStatus = async () => {
      if (disposed || !attached) return;
      if (performance.now() - lastFeedReadAt > 4500) setFeedNotice(gridFeedNotice(null));
      if (feedReadInFlight) return;
      feedReadInFlight = true;
      const feedReadStartedAt = performance.now();
      try {
        const value = await invoke("grid_feed_status", { id: sessionId, attachToken });
        if (disposed) return;
        if (performance.now() - feedReadStartedAt > 4500) {
          setFeedNotice(gridFeedNotice(null));
          return;
        }
        const status = acceptGridFeedStatus(value, sessionId, acceptedFeedStatus);
        if (status) acceptedFeedStatus = status;
        lastFeedReadAt = performance.now();
        setFeedNotice(gridFeedNotice(status));
      } catch {
        if (!disposed) setFeedNotice(gridFeedNotice(null));
      } finally {
        feedReadInFlight = false;
      }
    };
    const geometryTimer = setInterval(() => {
      emitGeometry();
      void checkFeedStatus();
    }, 2000);

    const scheduleRender = () => {
      const interactiveRender = performance.now() - lastInputAtRef.current < 120;
      if (mapProjection) {
        const now = performance.now();
        const minFrameGapMs = mapTerminalFrameGapMs(mapProjection, runtimeActiveRef.current, interactiveRender);
        const waitMs = minFrameGapMs - (now - lastRenderAt);
        if (waitMs > 0) {
          if (renderThrottleTimer === null) {
            renderThrottleTimer = setTimeout(() => {
              renderThrottleTimer = null;
              scheduleRender();
            }, waitMs);
          }
          return;
        }
      }
      if (renderScheduled) return;
      renderScheduled = true;
      scheduleCanvasRender(sessionId, () => {
        if (disposed) return;
        renderScheduled = false;
        lastRenderAt = performance.now();
        const interactionTiming = pendingRenderLatencyRef.current;
        pendingRenderLatencyRef.current = null;
        const full = pendingFullRender;
        const rowsToRender = new Set(pendingRenderRows);
        pendingFullRender = false;
        pendingRenderRows.clear();
        const snapshot = buffer.toSnapshot();
        onSnapshotRef.current?.(snapshot);
        const drawStartedAt = performance.now();
        if (full) {
          ctx = sizeCanvasToGrid(canvas, atlas, snapshot.cols, snapshot.rows, dpr);
          renderSnapshot(ctx, atlas, snapshot, dpr, theme);
        } else {
          renderPartial(ctx, atlas, snapshot, rowsToRender, dpr, theme);
        }
        const drawFinishedAt = performance.now();
        traceTerminalLatency("frontend.canvas.render", {
          id: sessionId,
          full,
          changedRows: rowsToRender.size,
          interactive: interactiveRender,
        });
        traceTerminalLatency("frontend.canvas.render.raf", {
          id: sessionId,
          full,
          changedRows: rowsToRender.size,
          interactive: interactiveRender,
        });
        requestAnimationFrame(() => {
          if (disposed) return;
          if (interactionTiming) {
            const frameCallbackAt = performance.now();
            interactionLatencyBatcherRef.current.record({
              recentInputToDiffMs: interactionTiming.diffAt - interactionTiming.inputAt,
              canvasDrawMs: drawFinishedAt - drawStartedAt,
              recentInputToFrameCallbackMs: frameCallbackAt - interactionTiming.inputAt,
            });
          }
          traceTerminalLatency("frontend.canvas.after_paint", {
            id: sessionId,
            full,
            changedRows: rowsToRender.size,
            interactive: interactiveRender,
          });
        });
        syncOverlaySize();
        if (preservesProjectionSize()) {
          applyProjectionClip();
        }
        drawSelectionOverlay();
        emitGeometry();
        if (DEBUG_TERM_HUD) {
          bumpHud({
            cols: snapshot.cols, rows: snapshot.rows,
            pxW: canvas.width, pxH: canvas.height,
            off: buffer.displayOffset,
            alt: modesRef.current.altScreen,
            mouse: modesRef.current.mouseReport || modesRef.current.sgrMouse,
            frame: full ? "full" : `d${rowsToRender.size}`,
          });
        }
      });
    };

    const channel = new Channel<ArrayBuffer>();
    const osc52ClipboardChannel = new Channel<{ text: string }>();
    osc52ClipboardChannel.onmessage = ({ text }) => {
      if (!disposed && text) {
        void invoke("clipboard_write_text", { text, corrId: newCorrId() }).catch(console.error);
      }
    };
    // "Frozen projection": the node keeps the terminal's working grid size and
    // clips it instead of reflowing. Only a full-screen TUI that would FRAGMENT on
    // reflow gets that; an agent TUI that repaints itself (OpenCode) reflows so it
    // tracks the node instead of sitting at a stale size with dead space around it.
    const preservesProjectionSize = () =>
      mapProjection && modesRef.current.altScreen && !reflowSafeTuiRef.current;

    channel.onmessage = (payload) => {
      if (disposed) return;
      let frame;
      let changed;
      try {
        frame = decodeFrame(payload);
        changed = buffer.apply(frame);
        // Scroll IPC can resolve before the refreshed grid frame arrives. Rebase a
        // held drag endpoint only after displayOffset reflects that new viewport.
        if (selectionPointerIdRef.current !== null) updateSelectionFocusFromLastPointer();
        const pendingInput = pendingInputLatencyRef.current;
        if (pendingInput) {
          pendingRenderLatencyRef.current = {
            inputAt: pendingInput.inputAt,
            diffAt: performance.now(),
          };
          pendingInputLatencyRef.current = null;
        }
        if (userViewportLockedRef.current && buffer.displayOffset === 0) {
          userViewportLockedRef.current = false;
        }
        traceTerminalLatency("frontend.canvas.diff.receive", {
          id: sessionId,
          full: frame.full,
          changedRows: changed.size,
          bytes: payload.byteLength,
          interactive: performance.now() - lastInputAtRef.current < 120,
        });
      } catch (error) {
        const message = `Terminal grid diff failed: ${String(error)}`;
        console.error(message, error);
        reportAttachFailure("diff-failed", message);
        onStatusRef.current?.("failed", { error: message });
        return;
      }
      setAttachFailure(null);
      const prevPreservedProjection = preservesProjectionSize();
      modesRef.current = {
        appCursor: buffer.appCursor,
        bracketedPaste: buffer.bracketedPaste,
        altScreen: buffer.altScreen,
        mouseReport: buffer.mouseReport,
        alternateScroll: buffer.alternateScroll,
        alternateScrollSet: buffer.alternateScrollSet,
        sgrMouse: buffer.sgrMouse,
        hasHistory: buffer.hasHistory,
        mouseMotion: buffer.mouseMotion,
        mouseDrag: buffer.mouseDrag,
      };
      const firstFrame = !firstFrameRef.current;
      if (firstFrame) {
        firstFrameRef.current = true;
        const waiters = firstFrameWaitersRef.current;
        firstFrameWaitersRef.current = [];
        for (const resolve of waiters) resolve();
      }
      const hasRenderableChange = frame.full || changed.size > 0;
      if (hasRenderableChange) {
        for (const row of changed) {
          pendingRenderRows.add(row);
        }
        pendingFullRender = pendingFullRender || frame.full;
        visibleContentSeen =
          visibleContentSeen ||
          (frame.full
            ? buffer.cells.some((row) => row.some((cell) => cell.c.trim() !== ""))
            : [...changed].some((row) =>
                buffer.cells[row]?.some((cell) => cell.c.trim() !== "")
              ));
        if (onOutputRef.current && buffer.contentDirtyRows.size > 0) {
          const changedText = [...buffer.contentDirtyRows]
            .sort((a, b) => a - b)
            .map((row) => buffer.cells[row]?.map((cell) => cell.c).join("").trimEnd() ?? "")
            .filter(Boolean)
            .join("\n");
          if (changedText) onOutputRef.current(changedText);
        }
      }
      if (reusedSession && firstFrame && !legacyPromptRepairSent) {
        const snapshot = buffer.toSnapshot();
        if (needsLegacyPromptRepair(snapshot)) {
          legacyPromptRepairSent = true;
          invoke("grid_scroll_to_bottom", { id: sessionId }).catch(console.error);
          invoke("daemon_write_session", { id: sessionId, data: "\x0c" }).catch(console.error);
        }
      }
      if (hasRenderableChange) scheduleRender();
      // Keep the map node fitted to the current mode: re-fit the frozen canvas
      // after a full sync (which resets canvas size), and switch freeze/reflow
      // when the inner app enters/leaves a true alt-screen TUI mode. Mouse-report
      // primary-screen prompts, including AskUserQuestion-style primary-screen
      // prompts, must not trigger a map resize; that extra SIGWINCH is what makes
      // question options duplicate and wrap into corrupted rows. The first frame
      // also runs this so the deferred post-attach reconcile happens once modes
      // are known.
      if (mapProjection && (firstFrame || frame.full || prevPreservedProjection !== preservesProjectionSize())) {
        reconcileLayout();
      }
    };

    // Reflow: derive cols/rows from the shell's pixel box and keep the PTY and
    // the headless grid in lock-step. The grid emits a full sync after a
    // dimension change, repainting at the new size.
    //
    // `attached` gates resize until grid_attach has completed. The ResizeObserver
    // can fire on the initial layout (and on the first window resize) BEFORE the
    // async attach below resolves; without this gate that early fire records the
    // pane size in lastCols/lastRows while grid_resize no-ops on the unattached
    // session, so the post-attach applyResize() then sees no change and the grid
    // stays stuck at the 80×24 attach default until the next resize. Gating keeps
    // lastCols/lastRows at the attach defaults so the first real fit always runs.
    let attached = false;
    let lastCols = cols;
    let lastRows = rows;

    // Derive the grid/PTY dimensions from the shell's pixel box. Falls back to
    // the prop defaults while the pane is unmeasured (clientWidth 0, e.g. a
    // not-yet-laid-out or hidden pane) so a collapsed pane never sends a bogus
    // 1-column size.
    const measure = (): { cols: number; rows: number } => {
      const shell = shellRef.current;
      if (!shell || shell.clientWidth <= 0 || shell.clientHeight <= 0) {
        return { cols, rows };
      }
      return computeGridSize(
        shell.clientWidth,
        shell.clientHeight,
        metrics.cellWidth,
        metrics.cellHeight,
      );
    };

    // Resize the headless grid and the PTY winsize together. The two MUST stay in
    // lock-step: the grid parses the PTY's byte stream, so if its width differs
    // from the PTY winsize the shell/TUI wraps lines for a width the grid doesn't
    // have, producing the duplicated/clipped-prompt corruption.
    //
    // Order matters: resize the GRID first (awaited), THEN the PTY. The PTY resize
    // raises SIGWINCH and the shell reprints its prompt at the new width; if the
    // grid parser hasn't resized yet it parses that reprint at the old width and
    // the prompt stacks/garbles. Awaiting grid_resize first guarantees the parser
    // is already at the new width when the reprint bytes arrive.
    const applyResize = async (preserveWorkingSize = false) => {
      if (disposed || !attached) return;
      const { cols: nextCols, rows: nextRows } = mapNodeGridSize(measure(), {
        cols: Math.max(lastCols, buffer.cols),
        rows: Math.max(lastRows, buffer.rows),
      }, preserveWorkingSize);
      if (nextCols === lastCols && nextRows === lastRows) return;
      lastCols = nextCols;
      lastRows = nextRows;
      try {
        await invoke("grid_resize", { id: sessionId, cols: nextCols, rows: nextRows });
      } catch (error) {
        console.error(error);
      }
      if (disposed) return;
      // Await the PTY resize too. Fire-and-forget left a window where applyResize
      // resolved while the SIGWINCH was still in flight; a fast shell could reprint
      // before its winsize updated, stacking a wrong-width prompt. Awaiting closes
      // that window (the grid is already at the new width from the await above).
      try {
        await invoke("daemon_resize_session", { id: sessionId, cols: nextCols, rows: nextRows });
      } catch (error) {
        console.error(error);
      }
    };

    // Map-projection viewport CLIP: an alt-screen TUI keeps its working grid size
    // (never reflowed to the small node — that fragments wide static TUIs), but
    // instead of down-scaling the frozen canvas to fit (which makes text tiny and
    // leaves aspect-ratio dead space), we render at 1:1 and anchor the canvas to
    // the node's BOTTOM-LEFT, letting the shell's overflow:hidden clip the rest.
    // Result: the node fills with legible text and the live prompt/cursor (always
    // at the bottom-left) stays visible; focus the node at 100% to pan to the rest.
    // Pointer math normalizes by the canvas' getBoundingClientRect, so the CSS
    // translate here doesn't break click/selection mapping.
    const applyProjectionClip = () => {
      const shell = shellRef.current;
      if (!canvas || !shell) return;
      const logicalW = parseFloat(canvas.style.width) || canvas.width / dpr;
      const logicalH = parseFloat(canvas.style.height) || canvas.height / dpr;
      if (logicalW <= 0 || logicalH <= 0) return;
      // Shift up when the grid is taller than the node so the bottom rows show;
      // keep the left edge pinned. Never shift a grid that already fits (>= 0).
      const dy = Math.min(0, shell.clientHeight - logicalH);
      const transform = dy < 0 ? `translateY(${dy}px)` : "";
      canvas.style.transformOrigin = "top left";
      canvas.style.transform = transform;
      const overlay = overlayRef.current;
      if (overlay) {
        overlay.style.transformOrigin = "top left";
        overlay.style.transform = transform;
      }
      if (DEBUG_TERM_HUD) bumpHud({ ty: Math.round(dy) });
    };

    const clearProjectionScale = () => {
      if (canvas.style.transform) canvas.style.transform = "";
      const overlay = overlayRef.current;
      if (overlay && overlay.style.transform) overlay.style.transform = "";
    };

    // Decide between freeze (interactive TUI on the map) and reflow (everything
    // else). For map nodes we must wait for the first frame so terminal modes are
    // known; reflowing a wide agent/TUI frame before then is exactly the corruption
    // this avoids. The first-frame handler re-runs this once modes are real.
    const reconcileLayout = () => {
      if (mapProjection && !firstFrameRef.current) return;
      // An interactive TUI on the map is frozen at its working size and clipped,
      // because reflowing a WIDE TUI into a SMALLER node fragments it (TC-037).
      // Preserve the working size as a lower bound in each dimension. A narrower
      // but taller card still needs more rows, without rewrapping its columns.
      const mode = mapNodeLayoutMode({
        altScreenOnMap: mapProjection && modesRef.current.altScreen,
        reflowSafeTui: reflowSafeTuiRef.current,
      });
      if (DEBUG_TERM_HUD) {
        bumpHud({
          layout: mapProjection ? mode : "split",
          boxW: shellRef.current?.clientWidth ?? 0,
          boxH: shellRef.current?.clientHeight ?? 0,
        });
      }
      if (mode === "freeze") {
        applyProjectionClip();
        void applyResize(true);
        return;
      }
      clearProjectionScale();
      void applyResize();
    };
    reconcileLayoutRef.current = reconcileLayout;

    // Coalesce ResizeObserver bursts. On the map a node animates/zooms into place
    // and the shell's pixel box steps through several intermediate sizes before it
    // settles; firing applyResize on each step sends a SIGWINCH per step, and the
    // shell reprints its prompt for every one — that's the stacked-duplicate-prompt
    // corruption. A trailing debounce collapses the burst into a single resize at
    // the final settled size, so the shell gets exactly one SIGWINCH. The forced
    // post-attach reconcile below stays immediate (it runs once, off this path).
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleResize = () => {
      if (resizeTimer !== null) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeTimer = null;
        reconcileLayout();
      }, 80);
    };

    const observer = new ResizeObserver(scheduleResize);
    if (shellRef.current) observer.observe(shellRef.current);

    const forceSnapshotRefresh = async (force = false) => {
      if (disposed || snapshotRefreshInFlight || (!force && visibleContentSeen)) return;
      snapshotRefreshInFlight = true;
      try {
        const json = await invoke<string>("grid_snapshot", { id: sessionId });
        if (disposed || (!force && visibleContentSeen)) return;
        const snapshot = JSON.parse(json) as GridSnapshot;
        if (!snapshot?.cells?.length) return;
        ctx = sizeCanvasToGrid(canvas, atlas, snapshot.cols, snapshot.rows, dpr);
        renderSnapshot(ctx, atlas, snapshot, dpr, theme);
        syncOverlaySize();
        drawSelectionOverlay();
        onSnapshotRef.current?.(snapshot);
        visibleContentSeen = snapshot.cells.some((row) =>
          row.some((cell) => cell.c.trim() !== "")
        );
      } catch (error) {
        if (!disposed) {
          const message = String(error);
          console.error("Terminal canvas snapshot refresh failed:", error);
          reportAttachFailure("snapshot-failed", message);
          onStatusRef.current?.("failed", { error: message });
        }
      } finally {
        snapshotRefreshInFlight = false;
      }
    };

    const refreshBackgroundIfChanged = async () => {
      if (disposed || revisionCheckInFlight) return;
      revisionCheckInFlight = true;
      try {
        const revision = await invoke<number>("grid_revision", { id: sessionId });
        if (disposed || !shouldRefreshMapSnapshot(lastBackgroundRevision, revision)) return;
        lastBackgroundRevision = revision;
        await forceSnapshotRefresh(true);
      } catch (error) {
        if (!disposed) console.error("Terminal grid revision check failed:", error);
      } finally {
        revisionCheckInFlight = false;
      }
    };

    const attachGrid = async (): Promise<void> => {
      // Ensure the daemon owns the PTY (the daemon is the PTY authority), then
      // attach the headless grid and subscribe to its binary diff stream.
      //
      // Spawn the PTY at the *measured* pane size (not the 80x24 prop default) so a
      // fresh shell prints its first prompt at the real width. The old path spawned
      // at 80, then resized — SIGWINCH made the shell reprint, leaving a stale
      // wrong-width prompt stacked above the live one (the duplicate-prompt bug).
      // Attach the grid at the same size so the daemon's scrollback replay (and a
      // reused session's wide history) is parsed at the width the shell is using.
      onStatusRef.current?.("starting");
      setAttachFailure(null);
      const scoped = scopedRuntimeForSession(useWorkspaceStore.getState().tabs, `terminal-${tabId}-${paneId}`);
      if (!isExclusiveOwnerBinding(scoped)) {
        const daemonStatus = await invoke<{ reachable: boolean; message: string }>("daemon_ensure_running");
        if (!daemonStatus.reachable) {
          throw new Error(daemonStatus.message);
        }
      }
      const init = measure();
      const ensured = scoped !== undefined
        ? await attachScopedRuntime(scoped, sessionId, invoke)
        : await invoke<{
        id: string;
        reused: boolean;
        cols?: number | null;
        rows?: number | null;
      }>("daemon_ensure_session", {
        id: sessionId,
        cwd,
        command,
        cols: init.cols,
        rows: init.rows,
      });
      if (disposed) return;
      // On a map node, attach a reused session at its live working size (read back
      // from the daemon) and DON'T resize it down: a wide alt-screen TUI shrunk to
      // the tiny node reflows into garbage and a static app never repaints. The
      // post-attach reconcile then either freezes+scales (alt-screen) or reflows
      // (plain shell) once the first frame reveals the mode. A fresh session has no
      // prior size, so it spawns at the node size like split panes.
      const keepWorkingSize =
        mapProjection &&
        // An agent TUI repaints on resize, so attach it at the NODE's size: it fills
        // the node immediately instead of coming back at a stale working size.
        !reflowSafeTuiRef.current &&
        ensured.reused &&
        typeof ensured.cols === "number" &&
        ensured.cols > 0 &&
        typeof ensured.rows === "number" &&
        ensured.rows > 0;
      const attachCols = keepWorkingSize ? (ensured.cols as number) : init.cols;
      const attachRows = keepWorkingSize ? (ensured.rows as number) : init.rows;
      reusedSession = ensured.reused;
      // A reused session is already running at its old winsize; bring it to this
      // pane's size. A fresh session already spawned at init size above, so resizing
      // it here would be a redundant SIGWINCH → an extra prompt reprint — skip it.
      // Map projection skips this entirely to preserve the working size.
      if (ensured.reused && !keepWorkingSize) {
        await invoke("daemon_resize_session", { id: sessionId, cols: attachCols, rows: attachRows });
        if (disposed) return;
      }
      await invoke("grid_attach", {
        id: sessionId,
        cols: attachCols,
        rows: attachRows,
        attachToken,
        onClipboardCopy: osc52ClipboardChannel,
      });
      if (disposed) return;
      await invoke("grid_scroll_to_bottom", { id: sessionId });
      if (disposed) return;
      attached = true;
      void checkFeedStatus();
      if(nativeTransportGapRef.current) {
        nativeTransportGapRef.current=false;
        void invoke('agent_status_runtime_event',{ptyId:sessionId,kind:'transport.reconnected'}).catch(()=>{});
      }
      lastCols = attachCols;
      lastRows = attachRows;
      if (mapTerminalTransportMode(mapProjection, runtimeActiveRef.current) === "snapshot") {
        await refreshBackgroundIfChanged();
        backgroundSnapshotInterval = setInterval(() => {
          void refreshBackgroundIfChanged();
        }, BACKGROUND_SNAPSHOT_INTERVAL_MS);
      } else {
        await invoke("grid_subscribe_diffs", { id: sessionId, onDiff: channel });
        refreshTimer = setTimeout(() => {
          void forceSnapshotRefresh();
        }, 900);
      }
      // One shared poller for the whole process fans out exit events to each
      // registered session (see exitWatcher) — instead of one interval + a
      // full daemon_list_session_events scan per terminal.
      registerExitWatch(sessionId, (exit) => {
        if (disposed) return;
        onExitRef.current?.(exit);
      });
      // Reconcile only if layout settled to a different size during the awaits.
      // On a map node this defers (firstFrame not yet) so the mode is known before
      // we choose freeze vs reflow; the first-frame handler runs it then.
      reconcileLayout();
      // Report the live PTY so the store records it in tab.terminals. The daemon
      // is the PTY authority and `reused` is true when we reattached to a session
      // that survived an unmount/project-switch (vs. a freshly spawned shell).
      onReadyRef.current?.(ensured.id, { reused: ensured.reused });
    };

    const attachWithRetry = async () => {
      for (let attempt = 0; attempt <= TRANSIENT_ATTACH_RETRY_DELAYS_MS.length; attempt += 1) {
        try {
          await attachGrid();
          return;
        } catch (error) {
          if (disposed) return;
          if (isTransientAttachError(error) && attempt < TRANSIENT_ATTACH_RETRY_DELAYS_MS.length) {
            const retryDelay = TRANSIENT_ATTACH_RETRY_DELAYS_MS[attempt];
            const message = `Terminal attach is busy; retrying in ${retryDelay}ms.`;
            console.warn(message, error);
            reportAttachFailure("attach-busy", message);
            onStatusRef.current?.("starting", { error: message });
            await delay(retryDelay);
            continue;
          }
          throw error;
        }
      }
    };

    attachWithRetry().catch((error) => {
      if (disposed) return;
      const message = String(error);
      console.error(error);
      reportAttachFailure("attach-failed", message);
      if(!nativeTransportGapRef.current) {
        nativeTransportGapRef.current=true;
        void invoke('agent_status_runtime_event',{ptyId:sessionId,kind:'transport.disconnected'}).catch(()=>{});
      }
      onStatusRef.current?.("failed", { error: message });
    });

    return () => {
      disposed = true;
      clearInterval(geometryTimer);
      cancelSelectionAutoScroll();
      if (refreshTimer !== null) clearTimeout(refreshTimer);
      if (backgroundSnapshotInterval !== null) clearInterval(backgroundSnapshotInterval);
      if (renderThrottleTimer !== null) clearTimeout(renderThrottleTimer);
      unregisterExitWatch(sessionId);
      if (resizeTimer !== null) clearTimeout(resizeTimer);
      daemonInputQueueRef.current?.dispose();
      daemonInputQueueRef.current = null;
      observer.disconnect();
      invoke("grid_detach", { id: sessionId, attachToken }).catch(() => {});
    };
  }, [sessionId, cwd, command, cols, rows, theme, fontsReady, renderScale, mapProjection, runtimeActive, dprTick, recoveryGeneration, retryNonce]);

  // The app is about to scroll its own view (wheel report / page key). If our
  // viewport sits in grid history, those scrolls would happen under a frozen view
  // of stale frames — Claude Code's fullscreen TUI leaves only old screens there.
  const leaveGridHistoryForApp = () => {
    if ((bufferRef.current?.displayOffset ?? 0) === 0) return;
    userViewportLockedRef.current = false;
    invoke("grid_scroll_to_bottom", { id: sessionIdRef.current }).catch(console.error);
  };

  const scheduleScrollToBottom = () => {
    if (userViewportLockedRef.current) return;
    if (scrollToBottomPendingRef.current) return;
    scrollToBottomPendingRef.current = true;
    requestAnimationFrame(() => {
      scrollToBottomPendingRef.current = false;
      invoke("grid_scroll_to_bottom", { id: sessionIdRef.current }).catch(console.error);
    });
  };

  const send = (data: string, seqId = nextTerminalInputSequence(), source = "canvas-send") => {
    onInputData?.(data);
    scheduleScrollToBottom();
    const inputAt = performance.now();
    lastInputAtRef.current = inputAt;
    pendingInputLatencyRef.current = { inputAt };
    let queue = daemonInputQueueRef.current;
    if (!queue) {
      queue = createDaemonInputQueue({
        getId: () => sessionIdRef.current,
        source,
        onFallbackError: console.error,
      });
      daemonInputQueueRef.current = queue;
    }
    queue.queue(data, seqId);
  };

  useEffect(() => {
    if (!queuedInput || queuedInput.sentAt) return;
    const inputId = queuedInput.id;
    const text = queuedInput.text.endsWith("\r") ? queuedInput.text : `${queuedInput.text}\r`;
    let cancelled = false;
    void waitForFirstFrame().then(() => {
      if (cancelled) return;
      onQueuedInputSent?.(inputId);
      send(text, nextTerminalInputSequence(), "canvas-workstream-input");
    });
    return () => {
      cancelled = true;
    };
  }, [queuedInput?.id, queuedInput?.sentAt, queuedInput?.text, onQueuedInputSent]);

  const claimTerminalKeyboard = useCallback(() => {
    // Tell the backend this terminal owns the keyboard, so the Linux GTK
    // Tab-interceptor routes Tab/Shift+Tab to the current PTY. This must also run
    // when sessionId changes while the hidden textarea stays focused; otherwise
    // GTK-level Tab rescue can keep pointing at the old PTY.
    invoke("set_focused_terminal", { id: sessionIdRef.current }).catch(() => {});
    // Mark this PTY as the active terminal so the top-bar breadcrumb tracks the
    // focused pane's live cwd.
    useWorkspaceStore.getState().setActiveTerminal(sessionIdRef.current);
  }, []);

  const syncFocusedTerminal = useCallback(() => {
    if (!inputRef.current || document.activeElement !== inputRef.current) return;
    claimTerminalKeyboard();
  }, [claimTerminalKeyboard]);

  useEffect(() => {
    syncFocusedTerminal();
  }, [sessionId, syncFocusedTerminal]);

  const clearHiddenInput = () => {
    const input = inputRef.current;
    if (!input) return;
    input.value = "";
  };

  const focusInput = () => {
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    claimTerminalKeyboard();
  };

  useEffect(() => {
    if (!runtimeActive) return;
    const frame = window.requestAnimationFrame(() => {
      focusInput();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [runtimeActive, sessionId]);

  const openSearch = () => {
    setSearchOpen(true);
    window.setTimeout(() => {
      searchInputRef.current?.focus({ preventScroll: true });
      searchInputRef.current?.select();
    }, 0);
  };

  const closeSearch = () => {
    setSearchOpen(false);
    setSearchMatches([]);
    setActiveSearchIndex(-1);
    window.setTimeout(focusInput, 0);
  };

  const navigateSearch = (direction: 1 | -1) => {
    const nextIndex = cycleMatchIndex(
      activeSearchIndexRef.current,
      searchMatchesRef.current.length,
      direction,
    );
    setActiveSearchIndex(nextIndex);
    const match = searchMatchesRef.current[nextIndex];
    const buffer = bufferRef.current;
    if (!match || !buffer) return;
    const delta = scrollDeltaToReveal(match.line, buffer.displayOffset, buffer.rows);
    if (delta !== 0) {
      invoke("grid_scroll", { id: sessionIdRef.current, delta }).catch(console.error);
    } else {
      window.requestAnimationFrame(drawSelectionOverlay);
    }
  };

  useEffect(() => {
    if (!searchOpen || !isTauriRuntime()) return;
    const query = searchQuery.trim();
    if (!query) {
      setSearchMatches([]);
      setActiveSearchIndex(-1);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      invoke<SearchMatch[]>("grid_search", {
        id: sessionId,
        query,
        caseSensitive: searchCaseSensitive,
      })
        .then((matches) => {
          if (cancelled) return;
          setSearchMatches(matches);
          setActiveSearchIndex(matches.length > 0 ? 0 : -1);
          if (matches.length > 0) {
            const buffer = bufferRef.current;
            if (!buffer) return;
            const delta = scrollDeltaToReveal(matches[0].line, buffer.displayOffset, buffer.rows);
            if (delta !== 0) {
              invoke("grid_scroll", { id: sessionId, delta }).catch(console.error);
            }
          }
        })
        .catch((error) => {
          if (!cancelled) console.error("Terminal buffer search failed", error);
        });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchOpen, searchQuery, searchCaseSensitive, sessionId]);

  const elementTakesKeyboard = (element: Element | null) => {
    if (!(element instanceof HTMLElement)) return false;
    const tagName = element.tagName.toLowerCase();
    return (
      element.isContentEditable ||
      tagName === "input" ||
      tagName === "textarea" ||
      tagName === "select" ||
      tagName === "button" ||
      tagName === "a" ||
      element.getAttribute("role") === "button" ||
      element.getAttribute("role") === "menuitem"
    );
  };

  const handleInputBlur = () => {
    window.setTimeout(() => {
      const input = inputRef.current;
      if (!input) return;
      if (document.activeElement === input) {
        claimTerminalKeyboard();
        return;
      }
      if (elementTakesKeyboard(document.activeElement)) {
        invoke("set_focused_terminal", { id: null }).catch(() => {});
        return;
      }
      focusInput();
    }, 0);
  };

  const terminalOwnsKeyboard = () => {
    const input = inputRef.current;
    if (!input) return false;
    if (document.activeElement === input) return true;

    const active = document.activeElement;
    if (elementTakesKeyboard(active)) return false;

    return useWorkspaceStore.getState().activeTerminalId === sessionIdRef.current;
  };

  const advanceInputGeneration = () => {
    inputGenerationRef.current += 1;
    return inputGenerationRef.current;
  };

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const clear = () => {
      input.value = "";
      queueMicrotask(() => {
        input.value = "";
      });
      window.setTimeout(() => {
        input.value = "";
      }, 0);
    };
    const onBeforeInput = (event: InputEvent) => {
      if (event.inputType === "insertFromPaste") {
        // Let the native paste event stay authoritative. On WebKitGTK,
        // cancelling beforeinput can race ahead of paste and make Ctrl+Shift+V
        // look dead; this listener is only a retained-value cleanup net.
        nativePasteInputPendingUntilRef.current = performance.now() + 350;
        event.stopPropagation();
      }
      clear();
    };
    input.addEventListener("beforeinput", onBeforeInput, true);
    input.addEventListener("input", clear, true);
    return () => {
      input.removeEventListener("beforeinput", onBeforeInput, true);
      input.removeEventListener("input", clear, true);
    };
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Copy/paste shortcuts are handled by the browser/clipboard, not as PTY keys.
    clearHiddenInput();
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && key === "f") {
      event.preventDefault();
      event.stopPropagation();
      openSearch();
      return;
    }
    if (event.ctrlKey && event.shiftKey && key === "f") {
      event.preventDefault();
      event.stopPropagation();
      useWorkspaceStore.getState().toggleImmersiveTerminal(tabId, paneId);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && (key === "c" || event.code === "KeyC")) {
      event.preventDefault();
      event.stopPropagation();
      copySelection();
      return;
    }
    if (isTerminalPasteShortcut(event.nativeEvent)) {
      // Read the clipboard directly — do NOT depend on a native paste event.
      pasteShortcutArmedUntilRef.current = performance.now() + 1500;
      event.preventDefault();
      event.stopPropagation();
      void pasteFromClipboardShortcut("bubble");
      return;
    }
    const bytes = keyEventToBytes(event.nativeEvent, {
      appCursor: modesRef.current.appCursor,
    });
    if (bytes !== null) {
      advanceInputGeneration();
      const seqId = nextTerminalInputSequence();
      traceTerminalLatency("frontend.canvas.keydown", {
        id: sessionId,
        bytes: bytes.length,
        seqId,
        key: event.key,
      });
      // preventDefault stops the browser default (notably Tab/Shift+Tab focus
      // traversal, which would otherwise move focus off this textarea and out of
      // the terminal); stopPropagation keeps the key from bubbling to any app
      // chrome listener. Together they guarantee a focused terminal owns the key.
      event.preventDefault();
      event.stopPropagation();
      send(bytes, seqId, "canvas-keydown");
    }
  };

  // Window-level CAPTURE keydown handler. The textarea's own onKeyDown is a
  // bubble-phase listener; WebKitGTK performs Tab/Shift+Tab focus traversal as a
  // default action that, on Linux, can move focus off the textarea before the
  // bubble handler runs — so Shift+Tab (zellij back-tab) never reached the PTY.
  // Capture phase fires window→target FIRST, so intercepting here lets us
  // preventDefault the traversal and forward the bytes while the terminal is
  // focused. stopPropagation also prevents the bubble handler from double-sending.
  useEffect(() => {
    const onCaptureKeyDown = (event: KeyboardEvent) => {
      // Dedicated operator-requested cockpit navigation belongs to the window.
      if (isTerminalNavigationShortcut(event)) return;
      if (!terminalOwnsKeyboard()) return;
      // The terminal already owns keyboard focus for ordinary typing. Calling
      // focus() here also reclaims the PTY and updates the workspace store on
      // every key; only restore focus when capture caught a key after focus moved.
      if (document.activeElement !== inputRef.current) focusInput();
      clearHiddenInput();
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && key === "f") {
        event.preventDefault();
        event.stopPropagation();
        openSearch();
        return;
      }
      const immersiveTerminal = useWorkspaceStore.getState().workspaceUiState.immersiveTerminal;
      const isImmersivePane =
        immersiveTerminal.enabled &&
        immersiveTerminal.tabId === tabId &&
        immersiveTerminal.paneId === paneId;
      if (
        isImmersivePane &&
        event.key === "Escape" &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        event.preventDefault();
        event.stopPropagation();
        useWorkspaceStore.getState().exitImmersiveTerminal();
        return;
      }
      if (event.ctrlKey && event.shiftKey && key === "f") {
        event.preventDefault();
        event.stopPropagation();
        useWorkspaceStore.getState().toggleImmersiveTerminal(tabId, paneId);
        return;
      }
      if (isTerminalPasteShortcut(event)) {
        // Read the clipboard directly — do NOT depend on a native paste event.
        // preventDefault + the direct read is what makes Ctrl+Shift+V reliable;
        // the old arm-then-wait design broke when this stopPropagation kept the
        // keydown from reaching the textarea so WebKit never fired `paste`.
        pasteShortcutArmedUntilRef.current = performance.now() + 1500;
        event.preventDefault();
        event.stopPropagation();
        void pasteFromClipboardShortcut("capture");
        return;
      }
      // Own copy in capture phase. If we only stop propagation here, the event
      // never reaches the textarea bubble handler and Ctrl+Shift+C silently
      // does nothing.
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && (key === "c" || event.code === "KeyC")) {
        event.preventDefault();
        event.stopPropagation();
        copySelection();
        return;
      }
      if (event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey && key === "z") {
        const store = useWorkspaceStore.getState();
        const tab = store.tabs.find((candidate) => candidate.id === store.activeTabId);
        const restoringAfterLastClose =
          store.recentlyClosed.length > 0 &&
          tab?.title === "Terminal" &&
          !tab.initialCwd &&
          !tab.workstream;
        if (restoringAfterLastClose && store.restoreLastClosed()) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
      const viewportAction = terminalViewportAction(
        event.key,
        bufferRef.current?.rows ?? rows,
        {
          altScreen: modesRef.current.altScreen,
          hasHistory: modesRef.current.hasHistory,
          mouseMotion: modesRef.current.mouseMotion,
        },
      );
      // Record the navigation decision itself. "history" with hasHistory === false is
      // the swallowed-key signature; action null means the key was handed to the app.
      if (
        event.key === "PageUp" ||
        event.key === "PageDown" ||
        event.key === "Home" ||
        event.key === "End"
      ) {
        recordTerminalKeyRoute({
          id: sessionIdRef.current,
          key: event.key,
          map: mapProjection,
          action: viewportAction ? viewportAction.kind : null,
          hasHistory: modesRef.current.hasHistory,
          altScreen: modesRef.current.altScreen,
          mouseReport: modesRef.current.mouseReport,
        });
      }
      if (viewportAction) {
        event.preventDefault();
        event.stopPropagation();
        if (viewportAction.kind === "top") {
          userViewportLockedRef.current = true;
          invoke("grid_scroll", { id: sessionIdRef.current, delta: 2_147_483_647 }).catch(
            console.error,
          );
        } else if (viewportAction.kind === "bottom") {
          userViewportLockedRef.current = false;
          invoke("grid_scroll_to_bottom", { id: sessionIdRef.current }).catch(console.error);
        } else {
          if (viewportAction.delta > 0) userViewportLockedRef.current = true;
          invoke("grid_scroll", {
            id: sessionIdRef.current,
            delta: viewportAction.delta,
          }).catch(console.error);
        }
        return;
      }
      if (
        modesRef.current.mouseMotion &&
        (event.key === "PageUp" || event.key === "PageDown" || event.key === "Home" || event.key === "End")
      ) {
        leaveGridHistoryForApp();
      }
      const bytes = keyEventToBytes(event, { appCursor: modesRef.current.appCursor });
      if (bytes === null) return;
      advanceInputGeneration();
      const seqId = nextTerminalInputSequence();
      traceTerminalLatency("frontend.canvas.keydown", {
        id: sessionIdRef.current,
        bytes: bytes.length,
        seqId,
        key: event.key,
        capture: true,
      });
      event.preventDefault();
      event.stopPropagation();
      send(bytes, seqId, "canvas-capture-keydown");
    };
    window.addEventListener("keydown", onCaptureKeyDown, true);
    return () => window.removeEventListener("keydown", onCaptureKeyDown, true);
  }, [paneId, tabId]);

  // Resolve once the first diff frame has set the real terminal modes, or after a
  // short timeout so a paste is never lost if the backend is slow/quiet.
  const waitForFirstFrame = (): Promise<void> => {
    if (firstFrameRef.current) return Promise.resolve();
    const epoch = sessionEpochRef.current;
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        if (epoch !== sessionEpochRef.current) return;
        resolve();
      };
      firstFrameWaitersRef.current.push(finish);
      window.setTimeout(finish, 500);
    });
  };

  const clearHiddenInputSoon = (input = inputRef.current) => {
    if (!input) return;
    input.value = "";
    queueMicrotask(() => {
      input.value = "";
    });
    window.setTimeout(() => {
      input.value = "";
    }, 0);
  };

  // `force` skips the generation guard. That guard drops input superseded by a
  // newer keystroke — correct for replayed keys, WRONG for a deliberate paste:
  // the async backend clipboard read adds latency, so an unrelated input event
  // can bump the generation before the paste resolves and silently swallow it
  // (the "copy several times to paste" regression). A paste the user asked for
  // must always land; only a session swap (epoch) may legitimately cancel it.
  const sendPasteText = (text: string, options?: { force?: boolean; corrId?: string }) => {
    if (!text) return;
    const corrId = options?.corrId;
    const epoch = sessionEpochRef.current;
    const generation = advanceInputGeneration();
    void waitForFirstFrame().then(() => {
      if (epoch !== sessionEpochRef.current) {
        pasteLog(`pty_send.drop terminal=${sessionIdRef.current} reason=session_changed epoch=${epoch} current=${sessionEpochRef.current}`, corrId);
        return;
      }
      if (!options?.force && generation !== inputGenerationRef.current) {
        pasteLog(`pty_send.drop terminal=${sessionIdRef.current} reason=input_generation_raced generation=${generation} current=${inputGenerationRef.current}`, corrId);
        return;
      }
      const bracketed =
        modesRef.current.bracketedPaste || shouldBracketPasteForVisibleAgentPrompt(text);
      send(encodePaste(text, bracketed), nextTerminalInputSequence(), "canvas-paste");
      pasteLog(`pty_send.ok terminal=${sessionIdRef.current} chars=${text.length} bracketed=${bracketed} force=${!!options?.force}`, corrId);
      clearHiddenInputSoon();
    });
  };

  const shouldBracketPasteForVisibleAgentPrompt = (text: string) => {
    const buffer = bufferRef.current;
    if (!buffer) return false;
    const visibleText = buffer.cells
      .map((row) => row.map((cell) => cell.c || " ").join("").trimEnd())
      .join("\n");
    return shouldBracketAgentPromptPaste(text, visibleText);
  };

  const clipboardHasImage = (data: DataTransfer | null) =>
    Boolean(data && Array.from(data.types).some((type) => type.startsWith("image/")));

  const sendImagePasteShortcut = () => {
    advanceInputGeneration();
    send("\x16", nextTerminalInputSequence(), "canvas-image-paste-shortcut");
    clearHiddenInputSoon();
  };

  // The Ctrl+Shift+V paste path reads the clipboard DIRECTLY rather than arming and
  // waiting for WebKitGTK to fire a native `paste` event. That event-based design
  // was fragile: a capture-phase stopPropagation (added to keep app/global
  // shortcuts from racing) stops the keydown reaching the textarea, so WebKit never
  // runs its paste command and no `paste` event fires — text paste silently broke
  // "again" (bd583fb). Reading the clipboard ourselves is deterministic and
  // independent of event propagation. Empty/denied text → fall back to forwarding
  // Ctrl-V (`\x16`) so an image on the clipboard still reaches the running agent.
  const pasteFromClipboardShortcut = async (origin: string) => {
    const corrId = newCorrId();
    if (pasteReadInFlightRef.current) {
      pasteLog(`paste_shortcut.drop origin=${origin} reason=read_in_flight`, corrId);
      return; // one read at a time → no double-paste
    }
    pasteReadInFlightRef.current = true;
    pasteLog(`paste_shortcut.read_start origin=${origin} tauri=${isTauriRuntime()}`, corrId);
    try {
      // Read the OS clipboard from the Rust backend — `navigator.clipboard.readText`
      // is blocked in WebKitGTK (that is the actual paste bug). Browser preview (no
      // Tauri runtime) still uses the webview API as a fallback.
      const text = isTauriRuntime()
        ? await Promise.race([
            invoke<string>("clipboard_read_text", { corrId }),
            // Backstop: a read that never returns must not wedge every later paste.
            new Promise<string>((_, reject) =>
              window.setTimeout(() => reject(new Error("clipboard read timed out")), 3000),
            ),
          ])
        : await navigator.clipboard.readText();
      if (text) {
        if (DEBUG_TERM_HUD) bumpHud({ clip: `paste:read ${text.length}` });
        pasteLog(`paste_shortcut.read_text chars=${text.length}`, corrId);
        // force: a user-initiated paste must never be dropped by the generation
        // guard just because an input raced during the async read.
        sendPasteText(text, { force: true, corrId });
        return;
      }
      pasteLog("paste_shortcut.read_empty action=agent_ctrl_v", corrId);
    } catch (error) {
      pasteLog(`paste_shortcut.read_error action=agent_ctrl_v error=${String(error)}`, corrId);
      // Clipboard unavailable → fall through to the image/agent path.
    } finally {
      pasteReadInFlightRef.current = false;
    }
    // No text (image on the clipboard) → forward Ctrl-V so the agent reads it.
    if (DEBUG_TERM_HUD) bumpHud({ clip: "paste:read-image" });
    sendImagePasteShortcut();
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const text = event.clipboardData.getData("text");
    const armed = performance.now() <= pasteShortcutArmedUntilRef.current;
    if (!text && !(armed && clipboardHasImage(event.clipboardData))) {
      if (DEBUG_TERM_HUD) bumpHud({ clip: `paste:empty armed=${armed ? "Y" : "n"}` });
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    pasteShortcutArmedUntilRef.current = 0;
    clearHiddenInputSoon(event.currentTarget);
    if (!armed) {
      if (DEBUG_TERM_HUD) bumpHud({ clip: "paste:DROPPED(not-armed)" });
      return;
    }
    if (!text) {
      if (DEBUG_TERM_HUD) bumpHud({ clip: "paste:image" });
      sendImagePasteShortcut();
      return;
    }
    if (DEBUG_TERM_HUD) bumpHud({ clip: `paste:sent ${text.length}` });
    sendPasteText(text);
  };

  const handleInput = (event: React.FormEvent<HTMLTextAreaElement>) => {
    // The textarea is only a focus/clipboard sink. WebKitGTK can retain pasted
    // text despite preventDefault(), then surface it on the next input event.
    // Never treat textarea.value as terminal input; keydown/paste handlers are
    // the authoritative PTY input paths.
    const text = event.currentTarget.value;
    if (text && performance.now() <= nativePasteInputPendingUntilRef.current) {
      nativePasteInputPendingUntilRef.current = 0;
      pasteLog(`native_input_paste_fallback chars=${text.length}`);
      sendPasteText(text, { force: true });
    }
    event.currentTarget.value = "";
  };

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const onPaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData("text/plain") ?? "";
      const armed = performance.now() <= pasteShortcutArmedUntilRef.current;
      const action = decidePasteAction({
        hasText: Boolean(text),
        hasImage: clipboardHasImage(event.clipboardData ?? null),
        armed,
      });
      if (action === "ignore") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      event.stopPropagation();
      pasteShortcutArmedUntilRef.current = 0;
      clearHiddenInputSoon(input);
      if (action === "image") {
        sendImagePasteShortcut();
        return;
      }
      sendPasteText(text);
    };
    input.addEventListener("paste", onPaste, true);
    return () => input.removeEventListener("paste", onPaste, true);
  }, []);

  const clientPointToCell = (clientX: number, clientY: number): CellPoint | null => {
    const buffer = bufferRef.current;
    const canvas = canvasRef.current;
    if (!buffer || !canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const { width, height } = cellRef.current;
    // Account for any CSS scale applied on the map by normalizing to logical px.
    const scaleX = rect.width / (canvas.width / cellRef.current.dpr);
    const scaleY = rect.height / (canvas.height / cellRef.current.dpr);
    const offsetX = (clientX - rect.left) / (scaleX || 1);
    const offsetY = (clientY - rect.top) / (scaleY || 1);
    return pointToCell(offsetX, offsetY, width, height, buffer.cols, buffer.rows);
  };

  const pointerToCell = (event: React.PointerEvent): CellPoint | null =>
    clientPointToCell(event.clientX, event.clientY);

  const clientPointToSelectionPoint = (clientX: number, clientY: number): CellPoint | null => {
    const buffer = bufferRef.current;
    const visible = clientPointToCell(clientX, clientY);
    if (!buffer || !visible) return null;
    return visiblePointToAbsolute(visible, buffer.displayOffset);
  };

  const pointerToSelectionPoint = (event: React.PointerEvent): CellPoint | null =>
    clientPointToSelectionPoint(event.clientX, event.clientY);

  const pointerToVtCell = (event: React.PointerEvent): { col: number; row: number } | null => {
    const buffer = bufferRef.current;
    if (!buffer) return null;
    const point = pointerToCell(event);
    return {
      col: Math.min(buffer.cols, Math.max(1, (point?.col ?? 0) + 1)),
      row: Math.min(buffer.rows, Math.max(1, (point?.row ?? 0) + 1)),
    };
  };

  const sendPointerMouseReport = (event: React.PointerEvent, release = false, motion = false) => {
    const terminalButton = motion ? 32 : pointerButtonToTerminalButton(event.button);
    if (terminalButton === null) return false;
    const cell = pointerToVtCell(event);
    if (!cell) return false;
    const modes = modesRef.current;
    send(encodeMouseReport({
      button: terminalButton,
      col: cell.col,
      row: cell.row,
      sgr: modes.sgrMouse,
      release,
      modifiers: event,
    }));
    return true;
  };

  const updateSelectionFocusFromLastPointer = () => {
    const anchor = anchorRef.current;
    const last = lastSelectionClientRef.current;
    if (!anchor || !last) return;
    const focus = clientPointToSelectionPoint(last.x, last.y);
    if (!focus) return;
    selectionRef.current = normalizeRange(anchor, focus);
    drawSelectionOverlay();
  };

  const scheduleSelectionAutoScroll = () => {
    if (autoScrollTimerRef.current !== null) return;
    const tick = () => {
      autoScrollTimerRef.current = null;
      if (!anchorRef.current || selectionPointerIdRef.current === null) return;
      const canvas = canvasRef.current;
      const last = lastSelectionClientRef.current;
      if (!canvas || !last) return;
      const rect = canvas.getBoundingClientRect();
      const delta = computeSelectionAutoScrollDelta(last.y, rect.top, rect.bottom);
      if (delta !== 0 && !autoScrollInFlightRef.current) {
        autoScrollInFlightRef.current = true;
        invoke("grid_scroll", { id: sessionIdRef.current, delta })
          .catch(console.error)
          .finally(() => {
            autoScrollInFlightRef.current = false;
            updateSelectionFocusFromLastPointer();
          });
      } else {
        updateSelectionFocusFromLastPointer();
      }
      autoScrollTimerRef.current = window.setTimeout(tick, SELECTION_AUTO_SCROLL_INTERVAL_MS);
    };
    autoScrollTimerRef.current = window.setTimeout(tick, SELECTION_AUTO_SCROLL_INTERVAL_MS);
  };

  const stopSelectionDrag = (event?: React.PointerEvent) => {
    pendingMouseReportClickRef.current = null;
    cancelSelectionAutoScroll();
    const pointerId = selectionPointerIdRef.current;
    selectionPointerIdRef.current = null;
    lastSelectionClientRef.current = null;
    anchorRef.current = null;
    if (event && pointerId !== null) {
      try {
        event.currentTarget.releasePointerCapture(pointerId);
      } catch {
        // Pointer capture may already be gone after cancellation/window blur.
      }
    }
  };

  const handlePointerCancel = (event: React.PointerEvent) => {
    if (selectionPointerIdRef.current !== null && selectionPointerIdRef.current !== event.pointerId) return;
    stopSelectionDrag(event);
    focusInput();
  };

  const logDragRoute = (
    event: React.PointerEvent,
    phase: "down" | "up",
    route: "app" | "local" | "none",
  ) => {
    const modes = modesRef.current;
    recordTerminalDragRoute({
      id: sessionIdRef.current,
      phase,
      route,
      shiftKey: event.shiftKey,
      mouseReport: modes.mouseReport,
      mouseDrag: modes.mouseDrag === true,
      mouseMotion: modes.mouseMotion === true,
      altScreen: modes.altScreen,
      row: pointerToVtCell(event)?.row ?? 0,
      rows: bufferRef.current?.rows ?? 0,
      motionReports: phase === "up" ? dragMotionReportsRef.current : undefined,
    });
  };

  const handlePointerDown = (event: React.PointerEvent) => {
    focusInput();
    if (event.button === 0) {
      dragMotionReportsRef.current = 0;
      logDragRoute(
        event,
        "down",
        shouldSendMouseMotionDragToTerminalApp(modesRef.current, event) ? "app" : "local",
      );
    }
    if (
      event.button === 0 &&
      shouldSendMouseMotionDragToTerminalApp(modesRef.current, event)
    ) {
      if (sendPointerMouseReport(event)) {
        mouseReportDragPointerRef.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (modesRef.current.mouseReport && !event.shiftKey) {
      if (modesRef.current.altScreen) {
        if (sendPointerMouseReport(event)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (event.button === 0) {
        pendingMouseReportClickRef.current = {
          pointerId: event.pointerId,
          clientX: event.clientX,
          clientY: event.clientY,
        };
      } else {
        if (sendPointerMouseReport(event)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
    }
    if (event.button !== 0) return;
    const cell = pointerToSelectionPoint(event);
    if (!cell) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    anchorRef.current = cell;
    selectionPointerIdRef.current = event.pointerId;
    lastSelectionClientRef.current = { x: event.clientX, y: event.clientY };
    selectionRef.current = null;
    scheduleSelectionAutoScroll();
    drawSelectionOverlay();
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    if (mouseReportDragPointerRef.current === event.pointerId) {
      if ((event.buttons & 1) === 0) {
        mouseReportDragPointerRef.current = null;
        return;
      }
      if (sendPointerMouseReport(event, false, true)) {
        dragMotionReportsRef.current += 1;
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (!anchorRef.current || selectionPointerIdRef.current !== event.pointerId) return;
    if ((event.buttons & 1) === 0) {
      stopSelectionDrag(event);
      return;
    }
    if (
      pendingMouseReportClickRef.current &&
      pendingMouseReportClickRef.current.pointerId === event.pointerId
    ) {
      const dx = Math.abs(event.clientX - pendingMouseReportClickRef.current.clientX);
      const dy = Math.abs(event.clientY - pendingMouseReportClickRef.current.clientY);
      if (dx >= 4 || dy >= 4) {
        pendingMouseReportClickRef.current = null;
      } else {
        return;
      }
    }
    event.preventDefault();
    event.stopPropagation();
    lastSelectionClientRef.current = { x: event.clientX, y: event.clientY };
    updateSelectionFocusFromLastPointer();
    scheduleSelectionAutoScroll();
  };

  const copySelection = () => {
    const buffer = bufferRef.current;
    const range = selectionRef.current;
    // TF-090: a click leaves a zero-width selection behind. Copying it wrote one
    // character over text an agent had just copied itself (OSC 52), so the
    // copy shortcut leaves the clipboard alone unless something is selected.
    if (!buffer || !range || !hasSelectionExtent(range)) {
      if (DEBUG_TERM_HUD) bumpHud({ clip: "copy:no-sel" });
      return;
    }
    invoke<string>("grid_selection_text", {
      id: sessionIdRef.current,
      startRow: range.start.row,
      startCol: range.start.col,
      endRow: range.end.row,
      endCol: range.end.col,
    })
      .catch(() => {
        if (buffer.displayOffset !== 0) return "";
        return selectionToText(buffer.cells, range);
      })
      .then((text) => {
        const corrId = newCorrId();
        if (text) {
          // Write via the Rust backend — navigator.clipboard.writeText is
          // unreliable in WebKitGTK (tauri#10835), so copying inside the app
          // would silently not land. Browser preview falls back to the webview.
          pasteLog(`copy.write_start chars=${text.length} tauri=${isTauriRuntime()}`, corrId);
          const wrote = isTauriRuntime()
            ? invoke("clipboard_write_text", { text, corrId })
            : (navigator.clipboard?.writeText(text) ?? Promise.reject("no clipboard"));
          Promise.resolve(wrote)
            .then(() => {
              pasteLog(`copy.write_ok chars=${text.length}`, corrId);
              if (DEBUG_TERM_HUD) bumpHud({ clip: `copy:ok ${text.length}` });
            })
            .catch((err) => {
              pasteLog(`copy.write_error error=${String(err)}`, corrId);
              if (DEBUG_TERM_HUD) bumpHud({ clip: "copy:write-fail" });
              console.error(err);
            });
        } else {
          if (DEBUG_TERM_HUD) bumpHud({ clip: "copy:empty" });
        }
      });
    // Writing to the clipboard can move focus off the hidden textarea; without
    // restoring it, the next keystroke (e.g. Shift+Tab) falls through to the
    // browser's focus traversal and escapes the terminal instead of reaching the
    // PTY. Re-own keyboard focus after every copy.
    focusInput();
  };

  const handlePointerUp = (event: React.PointerEvent) => {
    if (event.button === 0) {
      logDragRoute(
        event,
        "up",
        mouseReportDragPointerRef.current === event.pointerId
          ? "app"
          : selectionPointerIdRef.current === event.pointerId
            ? "local"
            : "none",
      );
    }
    if (mouseReportDragPointerRef.current === event.pointerId) {
      mouseReportDragPointerRef.current = null;
      if (sendPointerMouseReport(event, true)) {
        event.preventDefault();
        event.stopPropagation();
      }
      stopSelectionDrag(event);
      focusInput();
      return;
    }
    const activeSelectionPointerId = selectionPointerIdRef.current;
    if (activeSelectionPointerId !== null) {
      if (activeSelectionPointerId !== event.pointerId) return;
      const pendingClick = pendingMouseReportClickRef.current;
      pendingMouseReportClickRef.current = null;
      stopSelectionDrag(event);
      if (pendingClick && pendingClick.pointerId === event.pointerId) {
        selectionRef.current = null;
        drawSelectionOverlay();
        if (sendPointerMouseReport(event)) {
          sendPointerMouseReport(event, true);
          event.preventDefault();
          event.stopPropagation();
        }
        focusInput();
        return;
      }
      if (hasSelectionExtent(selectionRef.current)) copySelection();
      focusInput();
      return;
    }
    if (modesRef.current.mouseReport) {
      if (sendPointerMouseReport(event, true)) {
        event.preventDefault();
        event.stopPropagation();
      }
      stopSelectionDrag(event);
      focusInput();
      return;
    }
    focusInput();
  };

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: UnlistenFn | null = null;
    let disposed = false;

    listen<{ id: string; kind: "copy" | "paste" }>(
      GTK_TERMINAL_CLIPBOARD_SHORTCUT_EVENT,
      (event) => {
        if (event.payload?.id !== sessionIdRef.current) return;
        focusInput();
        if (event.payload.kind === "paste") {
          void pasteFromClipboardShortcut("gtk");
        } else {
          copySelection();
        }
      },
    )
      .then((dispose) => {
        if (disposed) {
          dispose();
        } else {
          unlisten = dispose;
        }
      })
      .catch(console.error);

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const handleBlur = () => {
      stopSelectionDrag();
    };
    window.addEventListener("blur", handleBlur);
    return () => window.removeEventListener("blur", handleBlur);
  }, []);

  // Translate a wheel event into the cell (1-based col/row) under the pointer.
  // Shared with mouse-wheel reporting so the byte sequence names the right cell.
  const wheelCell = (event: React.WheelEvent): { col: number; row: number } => {
    const buffer = bufferRef.current;
    if (!buffer) return { col: 1, row: 1 };
    const point = clientPointToCell(event.clientX, event.clientY);
    // VT mouse coordinates are 1-based; clamp into the grid.
    return {
      col: Math.min(buffer.cols, Math.max(1, (point?.col ?? 0) + 1)),
      row: Math.min(buffer.rows, Math.max(1, (point?.row ?? 0) + 1)),
    };
  };

  const handleWheel = (event: React.WheelEvent) => {
    event.preventDefault();
    // GTK/WebKit turn Shift+wheel into a horizontal scroll (deltaY 0, deltaX
    // carries the notch), so read the vertical intent from deltaX then —
    // otherwise Shift+wheel-up scrolled DOWN and history was unreachable.
    const wheelDelta = event.deltaY !== 0 ? event.deltaY : event.deltaX;
    if (wheelDelta === 0) return;
    const up = wheelDelta < 0;
    const modes = modesRef.current;

    // A held selection owns the pointer gesture; wheel input should scroll our
    // history and the focus will be rebased when the resulting grid frame arrives.
    const selecting = selectionPointerIdRef.current !== null;
    const wheelAction = selecting ? { kind: "history" as const } : terminalWheelAction(
      event,
      { ...modes, appPageKeys: mapProjection },
      up ? "up" : "down",
    );
    const buffer = bufferRef.current;
    const route = wheelAction.kind === "history" ? "history" : wheelAction.kind === "app-pages"
      ? "appPages"
      : wheelAction.kind === "app-arrows" ? "appArrows" : "mouseReport";
    const remainder = wheelRemaindersRef.current[route];
    const delta = wheelAction.kind === "history"
      ? terminalWheelRowDelta(wheelDelta, event.deltaMode, cellRef.current.height, buffer?.rows ?? 1)
      : terminalWheelNotchDelta(wheelDelta, event.deltaMode);
    const consumed = consumeTerminalWheelRows(delta, remainder);
    wheelRemaindersRef.current[route] = consumed.remainder;
    const scrollCount = consumed.rows;
    recordTerminalWheelRoute({
      id: sessionId,
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      deltaMode: event.deltaMode,
      action: wheelAction.kind,
      rows: scrollCount,
      cellHeight: cellRef.current.height,
      hasHistory: modes.hasHistory === true,
      altScreen: modes.altScreen,
      mouseReport: modes.mouseReport,
    });
    if (DEBUG_TERM_HUD) {
      const k = wheelAction.kind === "mouse-report" ? "mouse" : wheelAction.kind === "app-arrows" ? "arrows" : "history";
      bumpHud({ whN: (hudRef.current.whN + 1) & 0xffff, whKind: `${up ? "up" : "dn"}/${k}` });
    }

    // Mouse-reporting TUIs own wheel input. Apps that explicitly enable
    // alternate-scroll receive arrow-key scroll. Plain alt-screen alone is not
    // enough: Claude-style prompts may use alt-screen without making arrows a
    // reliable scroll primitive, so those fall back to TermFleet history.
    if (wheelAction.kind === "mouse-report") {
      if (scrollCount === 0) return;
      leaveGridHistoryForApp();
      const { col, row } = wheelCell(event);
      const button = up ? 64 : 65;
      const report = encodeMouseReport({
        button,
        col,
        row,
        sgr: modes.sgrMouse,
        modifiers: event,
      });
      send(report.repeat(Math.abs(scrollCount)), nextTerminalInputSequence(), "canvas-wheel");
      return;
    }

    if (wheelAction.kind === "app-arrows") {
      if (scrollCount !== 0) send(wheelAction.sequence.repeat(Math.abs(scrollCount)), nextTerminalInputSequence(), "canvas-wheel");
      return;
    }

    // Nothing in our history and the app never claimed the mouse: give the wheel to
    // the app as its own page keys so the gesture still scrolls its content.
    if (wheelAction.kind === "app-pages") {
      if (scrollCount !== 0) send(wheelAction.sequence.repeat(Math.abs(scrollCount)), nextTerminalInputSequence(), "canvas-wheel");
      return;
    }

    if (scrollCount === 0) return;
    if (up) userViewportLockedRef.current = true;
    invoke("grid_scroll", { id: sessionId, delta: up ? Math.abs(scrollCount) : -Math.abs(scrollCount) }).catch(
      console.error,
    );
  };

  return (
    <div
      ref={shellRef}
      className="terminal-canvas-shell"
      // Paint the pane with the terminal's own background so the sub-cell remainder
      // left by flooring the grid to whole cells (rows×cellHeight is always a hair
      // shorter than the pane, and shorter still right after a resize) reads as the
      // terminal filling the pane edge-to-edge, instead of exposing the lighter card
      // surface behind it as dead space.
      // overflow:hidden makes the map-projection viewport clip work: an alt-screen
      // TUI keeps its working grid size (no destructive reflow) and the canvas is
      // anchored bottom-left at 1:1 instead of down-scaled to tiny text — the
      // overflow past the node edges is clipped, so the node fills with legible
      // text and the live prompt/cursor stays visible. See applyProjectionClip.
      style={{ position: "relative", display: "block", width: "100%", height: "100%", overflow: "hidden", background: theme.background }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onWheel={handleWheel}
    >
      {DEBUG_TERM_HUD ? (
        (() => {
          void hudTick;
          const h = hudRef.current;
          // Red-flag the bug: an alt-screen TUI that is NOT frozen is being
          // reflowed/clipped wrong — that's the fragmentation/wreckage.
          const danger = h.alt && h.layout !== "freeze" && h.layout !== "-";
          return (
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                top: 2,
                left: 2,
                zIndex: 20,
                padding: "2px 6px",
                background: danger ? "rgba(120,0,0,0.82)" : "rgba(0,0,0,0.74)",
                color: danger ? "#ff8a8a" : "#46d369",
                font: "11px/1.35 monospace",
                pointerEvents: "none",
                whiteSpace: "pre",
                borderRadius: 3,
              }}
            >
              {`${h.cols}x${h.rows} grid · ${h.pxW}x${h.pxH}px · box ${h.boxW}x${h.boxH}\n` +
                `alt:${h.alt ? "Y" : "n"} mouse:${h.mouse ? "Y" : "n"} · layout:${h.layout} · off:${h.off} ty:${h.ty} · ${h.frame}\n` +
                `wheel#${h.whN} ${h.whKind} · clip ${h.clip}`}
            </div>
          );
        })()
      ) : null}
      {searchOpen ? (
        <div
          role="search"
          aria-label="Find in terminal"
          data-testid="terminal-buffer-search"
          onPointerDown={(event) => event.stopPropagation()}
          style={{
            position: "absolute",
            top: 8,
            right: 8,
            zIndex: 30,
            display: "flex",
            alignItems: "center",
            gap: 4,
            padding: "5px 6px",
  border: "1px solid transparent",
            borderRadius: 7,
            background: "rgba(23, 27, 30, 0.96)",
            boxShadow: "0 10px 28px rgba(0,0,0,0.36)",
            color: "#d8dce0",
            fontFamily: FONT_FAMILY,
            fontSize: 12,
          }}
        >
          <input
            ref={searchInputRef}
            aria-label="Search terminal buffer"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Escape") {
                event.preventDefault();
                closeSearch();
              } else if (event.key === "Enter") {
                event.preventDefault();
                navigateSearch(event.shiftKey ? -1 : 1);
              }
            }}
            placeholder="Find in terminal"
            style={{
              width: 190,
              border: 0,
              background: "transparent",
              color: "inherit",
              font: "inherit",
            }}
          />
          <span data-testid="terminal-buffer-search-count" aria-live="polite" style={{ minWidth: 40, textAlign: "center", color: "#9ba3aa" }}>
            {searchMatches.length > 0 ? `${activeSearchIndex + 1}/${searchMatches.length}` : "0/0"}
          </span>
          <button type="button" aria-label="Match case" aria-pressed={searchCaseSensitive} onClick={() => setSearchCaseSensitive((value) => !value)} style={{ color: searchCaseSensitive ? "var(--accent-live)" : "#9ba3aa", background: "transparent", border: 0, font: "inherit", cursor: "pointer" }}>Aa</button>
          <button type="button" aria-label="Previous terminal match" onClick={() => navigateSearch(-1)} disabled={searchMatches.length === 0} style={{ color: "inherit", background: "transparent", border: 0, cursor: "pointer" }}>↑</button>
          <button type="button" aria-label="Next terminal match" onClick={() => navigateSearch(1)} disabled={searchMatches.length === 0} style={{ color: "inherit", background: "transparent", border: 0, cursor: "pointer" }}>↓</button>
          <button type="button" aria-label="Close terminal search" onClick={closeSearch} style={{ color: "#9ba3aa", background: "transparent", border: 0, cursor: "pointer" }}>×</button>
        </div>
      ) : null}
      <canvas
        ref={canvasRef}
        className="terminal-canvas"
        data-terminal-renderer="canvas2d"
        style={{
          display: "block",
          imageRendering: terminalCanvasImageRendering(mapProjection),
        }}
      />
      <canvas
        ref={overlayRef}
        className="terminal-canvas-selection"
        aria-hidden="true"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          pointerEvents: "none",
          display: "block",
          imageRendering: terminalCanvasImageRendering(mapProjection),
        }}
      />
      {attachFailure ? (() => {
        const view = presentTerminalAttachFailure(attachFailure);
        return (
        // Quiet look (Noam 2026-11-06) + TF-181 honest stage separation:
        // never declare a live daemon process "not running" on a display/feed error,
        // and let "Try again" genuinely reattach on both the map and focus views.
        <div
          className="terminal-canvas-error terminal-canvas-unreachable"
          role="status"
          data-attach-stage={attachFailure.stage}
          data-session-live={String(attachFailure.sessionLiveInDaemon)}
          title={`${view.stageLabel}: ${attachFailure.detail}`}
          style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "var(--surface-base)", fontFamily: "var(--font-ui)" }}
        >
          <div style={{ display: "grid", justifyItems: "center", gap: 12, maxWidth: 360, textAlign: "center" }}>
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--state-waiting)" }} />
            <span style={{ fontSize: 15, fontWeight: 500, color: "var(--text-primary)" }}>{view.title}</span>
            <span style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: "20px" }}>{view.subtitle}</span>
            <span style={{ fontSize: 11, color: "var(--text-muted, var(--text-secondary))", opacity: 0.8 }}>{view.stageLabel}</span>
            {view.canRetry ? (
              <button
                type="button"
                data-testid="terminal-unreachable-try-again"
                onClick={() => {
                  setAttachFailure(null);
                  setRetryNonce((nonce) => nonce + 1);
                }}
                style={{ height: 32, padding: "0 14px", border: 0, borderRadius: 8, background: "var(--accent-fill)", color: "var(--surface-base)", font: "inherit", fontSize: 13, fontWeight: 500, cursor: "pointer" }}
              >
                Try again
              </button>
            ) : null}
            <button
              type="button"
              data-testid="terminal-unreachable-back-to-map"
              onClick={() => { useWorkspaceStore.getState().exitImmersiveTerminal(); useWorkspaceStore.getState().setWorkspaceMode("canvas"); }}
              style={{ height: 32, padding: "0 14px", border: "1px solid var(--border-strong)", borderRadius: 8, background: "transparent", color: "var(--text-primary)", font: "inherit", fontSize: 13, cursor: "pointer" }}
            >
              Back to map
            </button>
          </div>
        </div>
        );
      })() : feedNotice ? (
        <div
          className="terminal-canvas-error"
          data-testid="terminal-feed-status"
          role="status"
          title={feedNotice}
          style={{
            position: "absolute",
            top: 10,
            left: 10,
            right: 10,
            display: "flex",
            alignItems: "flex-start",
            padding: "8px 10px",
  border: "1px solid transparent",
            borderRadius: 6,
            color: "var(--accent-danger)",
            background: "rgba(29, 32, 34, 0.88)",
            fontFamily: FONT_FAMILY,
            fontSize: 12,
            pointerEvents: "none",
            whiteSpace: "pre-wrap",
          }}
        >
          {feedNotice}
        </div>
      ) : null}
      <textarea
        ref={inputRef}
        className="terminal-canvas-input"
        data-terminal-session-id={sessionId}
        aria-label="Terminal input"
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onInput={handleInput}
        onFocus={syncFocusedTerminal}
        onBlur={handleInputBlur}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: "100%",
          margin: 0,
          padding: 0,
          border: "none",
          outline: "none",
          resize: "none",
          background: "transparent",
          color: "transparent",
          caretColor: "transparent",
          // Keep it interactive but invisible; it owns keyboard focus.
          opacity: 0,
          overflow: "hidden",
          whiteSpace: "pre",
        }}
      />
    </div>
  );
}
