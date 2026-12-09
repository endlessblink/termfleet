import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

// Optional read: returns "" when the file is absent so the verifier can run in
// a standalone checkout (e.g. the parent-monorepo DESIGN.md may not be present).
const readOptional = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");

const root = process.cwd();
// Source-contract checks assert on code SHAPE, not line wrapping: an editor or
// prettier pass that rewraps untouched code must not turn these gates red.
// Collapsing whitespace runs to a single space keeps the assertions meaningful
// (identifiers, order, and punctuation still have to match) while surviving
// reformatting. Block slicing below needs real newlines, so it reads raw text
// and flattens the slice.
const flattenSource = (text) => text.replace(/\s+/g, " ");
const readSource = (path) => flattenSource(readFileSync(join(root, path), "utf8"));
const readSources = (paths) => paths.map((p) => readOptionalSource(p)).filter(Boolean).join(" ");
const readRawSource = (path) => readFileSync(join(root, path), "utf8");
const readOptionalSource = (path) => flattenSource(readOptional(join(root, path)));

const magicCanvas = readSources([
  "src/components/MagicCanvas.tsx",
  "src/components/CanvasNodeView.tsx",
  "src/components/CanvasNodeShellParts.tsx",
  "src/components/CanvasNodeHeaderActions.tsx",
  "src/components/CanvasNodeAgentCockpit.tsx",
  "src/components/CanvasNodeTaskBindingModal.tsx",
  "src/components/MagicCanvasAgentLanePanel.tsx",
  "src/components/MagicCanvasChildLinks.tsx",
  "src/components/MagicCanvasContextMenu.tsx",
  "src/components/MagicCanvasToolbar.tsx",
  "src/components/TerminalMapPreview.tsx",
  "src/components/TerminalBodyTaskSidebar.tsx",
  "src/components/magicCanvasHelpers.ts",
  "src/components/magicCanvasStyles.ts",
]);
const canvasSidebar = readSource("src/components/CanvasSidebar.tsx");
const workbenchHeader = readSources([
  "src/components/WorkbenchHeader.tsx",
  "src/components/workbenchHeaderHelpers.ts",
  "src/components/workbenchHeaderStyles.ts",
]);
const workbenchSidebar = readSources([
  "src/components/WorkbenchSidebar.tsx",
  "src/components/WorkbenchSidebarMap.tsx",
  "src/components/WorkbenchSidebarMapAgentLane.tsx",
  "src/components/WorkbenchSidebarMapUtilities.tsx",
  "src/components/WorkbenchSidebarMenus.tsx",
  "src/components/WorkbenchSidebarRail.tsx",
  "src/components/WorkbenchSidebarRecovery.tsx",
  "src/components/WorkbenchSidebarSessions.tsx",
  "src/components/WorkbenchSidebarSessionsAgentLane.tsx",
  "src/components/WorkbenchSidebarShared.tsx",
  "src/components/workbenchSidebarHelpers.ts",
  "src/components/workbenchSidebarStyles.ts",
]);
const statusBar = readSource("src/components/StatusBar.tsx");
const workspaceStore = readSources([
  "src/stores/workspace.ts",
  "src/stores/workspaceCanvasHelpers.ts",
  "src/stores/workspaceProjectReconcile.ts",
  "src/stores/workspacePureHelpers.ts",
  "src/stores/workspaceRecoveryHelpers.ts",
  "src/stores/workspaceTabHelpers.ts",
  "src/stores/workspaceWorkstreamHelpers.ts",
]);
const usePty = readSource("src/hooks/usePty.ts");
const daemonInputQueue = readSource("src/lib/daemonInputQueue.ts");
const useNativeTerminalPane = readSource("src/hooks/useNativeTerminalPane.ts");
const terminalComponent = readSources([
  "src/components/Terminal.tsx",
  "src/components/terminalHelpers.ts",
  "src/components/terminalPureHelpers.ts",
]);
const terminalCanvas = readSources([
  "src/components/TerminalCanvas.tsx",
  "src/components/TerminalCanvasHud.tsx",
  "src/components/TerminalCanvasOverlays.tsx",
  "src/components/terminalCanvasHelpers.ts",
]);
const mapRenderCadence = readSource("src/lib/mapRenderCadence.ts");
const workspaceSurface = readSource("src/components/WorkspaceSurface.tsx");
const splitPane = readSources([
  "src/components/SplitPane.tsx",
  "src/components/SplitPaneParts.tsx",
  "src/components/splitPaneHelpers.ts",
]);
const types = readSource("src/lib/types.ts");
const masterPlanTasks = readSource("src/lib/masterPlanTasks.ts");
const gridBuffer = readSource("src/lib/gridBuffer.ts");
const gridRenderer = readSource("src/lib/gridRenderer.ts");
const gridDiff = readSource("src/lib/gridDiff.ts");
const snapshotPreviewRows = readSource("src/lib/snapshotPreviewRows.ts");
const gridDiffSpec = readSource("tests/grid-diff.spec.ts");
const boxGlyphSpec = readSource("tests/box-glyph.spec.ts");
const mapTerminalRenderingSpec = readSource("tests/map-terminal-rendering.spec.ts");
const terminalMouse = readSource("src/lib/terminalMouse.ts");
const mapNodeFilters = readSource("src/lib/mapNodeFilters.ts");
const localServices = readSource("src/lib/localServices.ts");
const projectEmoji = readSource("src/lib/projectEmoji.ts");
const terminalMouseSpec = readSource("tests/terminal-mouse.spec.ts");
const legacyPromptRepair = readSource("src/lib/legacyPromptRepair.ts");
const legacyPromptRepairSpec = readSource("tests/legacy-prompt-repair.spec.ts");
const cargoToml = readSource("src-tauri/Cargo.toml");
const cargoBuild = readSource("src-tauri/build.rs");
const ptyBackend = readSource("src-tauri/src/pty.rs");
const ptyCommands = readSources([
  "src-tauri/src/commands.rs",
  "src-tauri/src/pty_commands.rs",
  "src-tauri/src/daemon_commands.rs",
  "src-tauri/src/latency_trace_commands.rs",
  "src-tauri/src/layout_commands.rs",
  "src-tauri/src/agent_ops_commands.rs",
  "src-tauri/src/clipboard_commands.rs",
  "src-tauri/src/fs_commands.rs",
  "src-tauri/src/git_worktree_commands.rs",
  "src-tauri/src/grid_commands.rs",
  "src-tauri/src/system_pressure_commands.rs",
]);
const platformPaths = readSource("src-tauri/src/platform_paths.rs");
const nativeTerminalBackend = readSource("src-tauri/src/native_terminal.rs");
const daemonBackend = readSource("src-tauri/src/daemon.rs");
const daemonIpc = readSource("src-tauri/src/daemon_ipc.rs");
const vtGrid = readSources([
  "src-tauri/src/vt_grid.rs",
  "src-tauri/src/grid_commands.rs",
]);
const daemonBin = readSource("src-tauri/src/bin/terminal-workspace-daemon.rs");
const tauriLib = readSource("src-tauri/src/lib.rs");
const tauriMain = readSource("src-tauri/src/main.rs");
const packageJson = readSource("package.json");
const readme = readSource("README.md");
const runDev = readSource("run-dev.sh");
const runNativeDev = readSource("run-native-vte-dev.sh");
const canvasTerminalSmoke = readSource("scripts/verify-canvas-terminal.sh");
const terminalReliabilityGate = readSource("scripts/verify-terminal-reliability.sh");
const releaseGate = readSource("scripts/verify-release.sh");
const standaloneDaemonSmoke = readSource("scripts/verify-standalone-daemon-smoke.sh");
const evidenceBundle = readSource("scripts/export-evidence-bundle.mjs");
const evidenceBundleSpec = readSource("scripts/verify-evidence-bundle.mjs");
const latencyTraceSummary = readSource("scripts/summarize-terminal-latency-trace.mjs");
const mapTerminalLatencyVerifier = readSource("scripts/verify-map-terminal-latency.mjs");
const mapTerminalLatencyLive = readSource("scripts/verify-map-terminal-latency-live.sh");
const canvasLiveSmoke = readSource("scripts/verify-canvas-live.sh");
const askUserQuestionLiveSmoke = readSource("scripts/verify-ask-user-question-live.sh");
const realDevWindowSmoke = readSource("scripts/verify-real-dev-window.sh");
const bracketedPasteSmoke = readSource("scripts/verify-bracketed-paste.sh");
const legacyPromptLiveSmoke = readSource("scripts/verify-legacy-prompt-repair.sh");
const mapShellAnchorSmoke = readSource("scripts/verify-map-shell-anchor.sh");
const resizeStormSmoke = readSource("scripts/verify-resize-storm.sh");
const scrollbackReattachSmoke = readSource("scripts/verify-scrollback-reattach.sh");
const tauriPerformanceSmoke = readSource("scripts/verify-tauri-performance.sh");
const zellijMapSmoke = readSource("scripts/verify-zellij-map.sh");
const zellijShortcutSmoke = readSource("scripts/verify-zellij-shortcuts.sh");
const visualEvidenceSmoke = readSource("scripts/verify-visual-evidence.sh");
const visualQaReview = readSource("docs/visual-qa-review.md");
const app = readSource("src/App.tsx");
const design = readOptionalSource("../DESIGN.md");
const workspaceStoreRaw = readRawSource("src/stores/workspace.ts");
const terminalCanvasRaw = readRawSource("src/components/TerminalCanvas.tsx");
const switchProjectBody = flattenSource(workspaceStoreRaw.match(
  /switchProject: \(groupId: string \| null\) => \{([\s\S]*?)\n  \},\n\n  setProjectRoot:/
)?.[1] ?? "");
const terminalProjectionGuard = flattenSource(terminalCanvasRaw.match(
  /const preservesProjectionSize = \(\) =>[\s\S]*?;\n\n    channel\.onmessage/
)?.[0] ?? "");
const liveHarnesses = [
  canvasLiveSmoke,
  askUserQuestionLiveSmoke,
  canvasTerminalSmoke,
  bracketedPasteSmoke,
  legacyPromptLiveSmoke,
  mapShellAnchorSmoke,
  resizeStormSmoke,
  standaloneDaemonSmoke,
  scrollbackReattachSmoke,
  tauriPerformanceSmoke,
  zellijMapSmoke,
  zellijShortcutSmoke,
];
const devLaunchers = [runDev, runNativeDev];

const checks = [
  {
    ok: /immersiveTerminal: \{\s*enabled: false,\s*tabId: null,\s*paneId: null,\s*\}/.test(workspaceStore) &&
      /enterImmersiveTerminal: \(tabId: string, paneId: string\) => void;/.test(workspaceStore) &&
      /exitImmersiveTerminal: \(\) => void;/.test(workspaceStore) &&
      /toggleImmersiveTerminal: \(tabId: string, paneId: string\) => void;/.test(workspaceStore) &&
      /data-immersive-terminal=\{immersiveTerminal\.enabled \? "true" : "false"\}/.test(app) &&
      /\{!immersiveTerminal\.enabled && <WorkbenchHeader \/>}/.test(app) &&
      /\{!immersiveTerminal\.enabled && <WorkbenchSidebar \/>}/.test(app) &&
      /\{!immersiveTerminal\.enabled && <StatusBar \/>}/.test(app) &&
      /const effectiveWorkspaceMode = (?:restoredPanelMode === "factory"\s*\?\s*"factory"\s*:\s*)?restoredPanelMode === "tasks"\s*\? "tasks"\s*:\s*(?:restoredPanelMode === "agents"\s*\? "agents"\s*:\s*)?immersiveTerminal\.enabled\s*\? "split"\s*:\s*restoredPanelMode;/.test(workspaceSurface) &&
      /!immersiveTerminal\.enabled && !sidebarMapPanelOpen && <CanvasSidebar \/>/.test(workspaceSurface) &&
      /const immersivePaneId =[\s\S]*immersiveTerminal\.enabled && immersiveTerminal\.tabId === tab\.id/.test(splitPane) &&
      /window\.addEventListener\("keydown", onKeyDown, true\);/.test(splitPane) &&
      /event\.key !== "Escape"/.test(splitPane) &&
      /exitImmersiveTerminal\(\);/.test(splitPane) &&
      /const bounds = immersivePaneId\s*\?\s*containerRect\s*:\s*paneBounds\.get\(paneId\);/.test(splitPane) &&
      /\{\s*!isImmersivePane\s*&&\s*\(/.test(splitPane) &&
      /\{\s*!immersivePaneId\s*&&\s*handles\.map/.test(splitPane),
    message: "Immersive terminal mode must hide app/sidebar/status/pane chrome, render only the targeted pane, and reserve Escape as the exit path.",
  },
  {
    ok: /"verify:terminal-reliability": "scripts\/verify-terminal-reliability\.sh"/.test(packageJson) &&
      /"verify:terminal-reliability:live": "TERMFLEET_TERMINAL_RELIABILITY_LIVE=1 scripts\/verify-terminal-reliability\.sh"/.test(packageJson) &&
      /"verify:daemon-survival":/.test(packageJson) &&
      /TERMFLEET_TERMINAL_RELIABILITY_LIVE/.test(terminalReliabilityGate) &&
      /verify:map-terminals/.test(terminalReliabilityGate) &&
      /verify:canvas-all/.test(terminalReliabilityGate) &&
      /vt_grid::tests/.test(terminalReliabilityGate) &&
      /pty::tests/.test(terminalReliabilityGate) &&
      /verify:daemon-survival/.test(terminalReliabilityGate) &&
      /verify:legacy-prompt-live/.test(terminalReliabilityGate) &&
      /verify:scrollback-reattach/.test(terminalReliabilityGate) &&
      /verify:map-shell-anchor/.test(terminalReliabilityGate) &&
      /verify:zellij-map/.test(terminalReliabilityGate) &&
      /verify:bracketed-paste/.test(terminalReliabilityGate) &&
      /verify:resize-storm/.test(terminalReliabilityGate) &&
      /verify:zellij-shortcuts/.test(terminalReliabilityGate) &&
      /verify:canvas-live/.test(terminalReliabilityGate) &&
      /verify:standalone-daemon/.test(terminalReliabilityGate) &&
      /verify:restart-restore/.test(terminalReliabilityGate) &&
      /TERMFLEET_TERMINAL_RELIABILITY_OK/.test(terminalReliabilityGate),
    message: "A single terminal reliability gate must cover fast invariants and the full live shell/zellij/map/restart matrix.",
  },
  {
    ok: /"verify:release": "scripts\/verify-release\.sh"/.test(packageJson) &&
      /verify:terminal-reliability/.test(releaseGate) &&
      /verify:restart-restore/.test(releaseGate) &&
      /verify:daemon-latency/.test(releaseGate) &&
      /verify:standalone-daemon/.test(releaseGate) &&
      /TERMFLEET_RELEASE_CHECK_OK/.test(releaseGate),
    message: "Release verification must block on terminal process-survival, restart/restore, latency, and standalone daemon smoke gates.",
  },
  {
    ok: /import \{ TerminalComponent \} from "\.\/Terminal";/.test(magicCanvas),
    message: "MagicCanvas must import the real terminal renderer.",
  },
  {
    ok: /const linkedTerminal = linkedTab\?\.terminals\.find\(\s*\(terminal\) => terminal\.id === node\.terminalPtyId,?/.test(magicCanvas) &&
      /terminal\.paneId === node\.id/.test(magicCanvas) &&
      !/terminal\.paneId === linkedTab\.activePaneId/.test(magicCanvas),
    message: "Map terminals must attach only to the live PTY represented by each map card, never a sibling active pane.",
  },
  {
    ok: /const terminalTabId = linkedTab\?\.id \?\? `canvas-\$\{node\.id\}`;/.test(magicCanvas),
    message: "Standalone map terminals must use a stable browser/runtime session id.",
  },
  {
    // The card's own pane may be spelled three ways (the raw node id, the
    // `recovered-pane-` form, or an explicit saved link), so the fallback is
    // allowed to be `node.id` or a value derived only from those. What must
    // never appear is the tab's active pane: that is the switch-to-a-sibling
    // bug this gate exists for, and it is asserted separately below.
    // A single-pane tab's one recorded layout pane is also the card's own pane (there
    // is no sibling to switch to); Ctrl+Z restore relies on it (TF-044 follow-up).
    ok: /const terminalPaneId =\s*linkedTerminal\?\.paneId \?\? (node\.id|exactNodePaneId);/.test(magicCanvas) &&
      (
        /const exactNodePaneId =\s*node\.linkedTerminalPaneId \?\? restoredNodePaneId \?\? node\.id;/.test(magicCanvas) ||
        (
          /const singleLayoutPaneId =\s*linkedTab\?\.splitLayout\?\.type === "terminal" \? linkedTab\.splitLayout\.id : undefined;/.test(magicCanvas) &&
          /const exactNodePaneId =\s*node\.linkedTerminalPaneId \?\?\s*\(restoredNodePaneId !== node\.id \? restoredNodePaneId : undefined\) \?\?\s*singleLayoutPaneId \?\?\s*node\.id;/.test(magicCanvas)
        )
      ) &&
      !/const exactNodePaneId =[^;]*activePaneId/.test(magicCanvas) &&
      !/const terminalPaneId =[^;]*activePaneId/.test(magicCanvas) &&
      /const targetPaneId = currentTerminal\?\.paneId \?\? terminalPaneId;/.test(magicCanvas),
    message: "Connect must preserve the map card's pane identity instead of silently switching to the active pane.",
  },
  {
    ok: /<TerminalComponent[\s\S]*tabId=\{terminalTabId\}[\s\S]*paneId=\{terminalPaneId\}[\s\S]*attachToPtyId=\{connectedTerminalId \?\? linkedTerminalId \?\? null\}[\s\S]*standalone/.test(magicCanvas),
    message: "Terminal map nodes must render a live TerminalComponent.",
  },
  {
    ok: /export type MapFilter = "all" \| "active" \| "failed" \| "waiting" \| "done" \| "idle";/.test(mapNodeFilters) &&
      /export function nodeMatchesMapFilter/.test(mapNodeFilters) &&
      /terminal\?\.status === "failed"/.test(mapNodeFilters) &&
      /paneBadgeAttention/.test(mapNodeFilters) &&
      /badgeAttention === "running"/.test(mapNodeFilters) &&
      /badgeAttention === "waiting"/.test(mapNodeFilters) &&
      /badgeAttention === "idle"/.test(mapNodeFilters) &&
      /statusSummaryMarksDone\(terminal\?\.statusSummary\)/.test(mapNodeFilters) &&
      /summary\?\.completedByCommand === true/.test(mapNodeFilters) &&
      /workstream\?\.phase === "complete"/.test(mapNodeFilters) &&
      /data-testid=\{`map-filter-\$\{filter\.id\}`\}/.test(canvasSidebar) &&
      /nodeMatchesMapFilter\(node, nodeTab\(node\), mapFilter\)/.test(canvasSidebar) &&
      /data-testid=\{`map-filter-\$\{filter\.id\}`\}/.test(workbenchSidebar) &&
      /nodeMatchesMapFilter\(node, nodeTab\(node\), mapFilter\)/.test(workbenchSidebar) &&
      /data-testid="map-node-list"/.test(workbenchSidebar),
    message: "Map sidebar must provide active/failed/waiting/done/idle filters derived from terminal and workstream state.",
  },
  {
    ok: /function summarizeMapNodes/.test(workbenchSidebar) &&
      /workspaceLabelFor/.test(workbenchSidebar) &&
      /gitBranch/.test(workbenchSidebar) &&
      /previewUrl/.test(workbenchSidebar) &&
      /data-testid="map-workspace-summary"/.test(workbenchSidebar) &&
      /data-testid="map-workspace-group"/.test(workbenchSidebar) &&
      /data-testid="map-workspace-summary-facets"/.test(workbenchSidebar),
    message: "Map panel must explain visible nodes through workspace, branch, role, and service group summaries.",
  },
  {
    ok: /export function summarizeLocalServices/.test(localServices) &&
      /LocalServiceSummary/.test(localServices) &&
      /normalizeLocalUrl/.test(localServices) &&
      /trimServiceLogs/.test(localServices) &&
      /formatLocalServiceBrief/.test(localServices) &&
      /serviceStatus/.test(localServices) &&
      /summarizeLocalServices\(visibleTabs, groupVisibleNodes\)/.test(workbenchSidebar) &&
      /data-testid="map-local-services"/.test(workbenchSidebar) &&
      /data-testid="map-local-service-row"/.test(workbenchSidebar) &&
      /data-testid="map-local-services-toggle"/.test(workbenchSidebar) &&
      /data-testid="map-workspace-summary-toggle"/.test(workbenchSidebar) &&
      /data-testid="map-local-service-action-status"/.test(workbenchSidebar) &&
      /Copy logs for/.test(workbenchSidebar) &&
      /formatLocalServiceBrief\(service\)/.test(workbenchSidebar) &&
      /copyServiceText\(service\.url, "URL"\)/.test(workbenchSidebar) &&
      /openServiceOnMap\(service\)/.test(workbenchSidebar) &&
      /addCanvasNode\(previewNode\)/.test(workbenchSidebar) &&
      /type: "preview"/.test(workbenchSidebar) &&
      /setServiceActionStatus\("Map window opened"\)/.test(workbenchSidebar) &&
      /navigator\.clipboard\.writeText\(text\)/.test(workbenchSidebar) &&
      /terminalOutput: "VITE ready at http:\/\/localhost:5177\\nGET \/ 200"/.test(mapTerminalRenderingSpec) &&
      /__termfleetCopied/.test(mapTerminalRenderingSpec) &&
      /Open http:\/\/localhost:5177 on map/.test(mapTerminalRenderingSpec) &&
      /Map window opened/.test(mapTerminalRenderingSpec) &&
      /service-preview-tab-preview-5177/.test(mapTerminalRenderingSpec) &&
      /localStorage\.getItem\("terminal-workspace\.v1"\)/.test(mapTerminalRenderingSpec) &&
      /page\.reload\(\{ waitUntil: "domcontentloaded" \}\)/.test(mapTerminalRenderingSpec) &&
      /not\.toContainText\("localhost:5177:5177"\)/.test(mapTerminalRenderingSpec) &&
      /map-local-service-row/.test(mapTerminalRenderingSpec) &&
      /map-local-services-toggle/.test(mapTerminalRenderingSpec),
    message: "Map sidebar must summarize local preview services with owner/status plus focus, copy, collapse, persisted restore, and map-window actions.",
  },
  {
    ok: /getDisplaySummary/.test(magicCanvas) &&
      /getDisplaySummary/.test(splitPane) &&
      /terminalDisplaySummary/.test(magicCanvas) &&
      /shellStatusSummary/.test(splitPane),
    message: "Map and split terminal headers must render from the shared display-summary helper.",
  },
  {
    ok: /onMouseDown=\{\s*node\.type === "terminal"[\s\S]*event\.stopPropagation\(\);[\s\S]*activateTerminalNode\(\);/.test(magicCanvas) &&
      /onClick=\{\s*node\.type === "terminal" \? \(event\) => event\.stopPropagation\(\) : undefined\s*\}/.test(magicCanvas),
    message: "Terminal map node bodies must stop canvas/node mouse events so terminal focus and input are not stolen.",
  },
  {
    ok: /"verify:terminal-mouse": "playwright test terminal-mouse"/.test(packageJson) &&
      /encodeMouseReport/.test(terminalCanvas) &&
      /pointerButtonToTerminalButton/.test(terminalCanvas) &&
      /terminalWheelAction\( event, \{ \.\.\.modes, appPageKeys: mapProjection \}/.test(terminalCanvas) &&
      /kind: "app-pages"/.test(terminalMouse) &&
      /appPageKeys\?: boolean/.test(terminalMouse) &&
      /mapNoHistoryWheelUp/.test(terminalMouseSpec) &&
      /invoke\("grid_scroll"/.test(terminalCanvas) &&
      /sendPointerMouseReport\(event/.test(terminalCanvas) &&
      /modesRef\.current\.mouseReport/.test(terminalCanvas) &&
      /release \? "m" : "M"/.test(terminalMouse) &&
      /export function shouldSendWheelToTerminalApp/.test(terminalMouse) &&
      /export function terminalWheelAction/.test(terminalMouse) &&
      /pointerButtonToTerminalButton\(0\)/.test(terminalMouseSpec) &&
      /leftReleaseSgr/.test(terminalMouseSpec) &&
      /wheelDownLegacyHex/.test(terminalMouseSpec) &&
      /plainWheelUsesTerminalHistory/.test(terminalMouseSpec) &&
      /plainAltScreenWheelUsesTerminalHistory/.test(terminalMouseSpec) &&
      /altScreenAppCursorWheelDownAction/.test(terminalMouseSpec) &&
      /mouseReportWheelAction/.test(terminalMouseSpec),
    message: "Canvas terminals must route primary-buffer and plain alt-screen wheel to history, explicit alternate-scroll to app arrows, and mouse-reporting wheel to VT mouse events.",
  },
  {
    ok: /function TerminalMapPreview/.test(magicCanvas) &&
      /data-terminal-map-preview="state-shape"/.test(magicCanvas) &&
      /const READABLE_TERMINAL_ZOOM = 1;/.test(magicCanvas) &&
      /const connectionActive = connectedTerminalId !== null;/.test(magicCanvas) &&
      /node\.type === "terminal" &&[\s\S]*zoom < READABLE_TERMINAL_ZOOM[\s\S]*!connectionActive/.test(magicCanvas) &&
      // Viewport culling: a terminal node mounts a live renderer only when it is
      // readable-zoom AND in the live set (in viewport / selected, capped). The
      // rest fall back to the truthful preview even at readable zoom. The live
      // set must be computed and threaded to each node.
      /const shouldMountTerminal = node\.type === "terminal" &&[\s\S]*\(live \|\| connectionActive\)[\s\S]*!showTerminalPreview;/.test(magicCanvas) &&
      /const MAX_LIVE_TERMINALS = \d+;/.test(magicCanvas) &&
      /const liveNodeIds = useMemo\(/.test(magicCanvas) &&
      /const selectedTerminalNodeId = selectedIds\.find/.test(magicCanvas) &&
      /const primaryLiveNodeId = selectedTerminalNodeId \?\? activeTabNodeId;/.test(magicCanvas) &&
      /const isAlwaysLive = node\.id === primaryLiveNodeId;/.test(magicCanvas) &&
      !/node\.id === primarySelectedNodeId\s*\|\|/.test(magicCanvas) &&
      /const shouldUseNativeSplitForInteraction = false;/.test(magicCanvas) &&
      /terminal cards must not degrade into split-pane activation cards/.test(magicCanvas) &&
      /data-testid="canvas-terminal-overlay-layer"/.test(magicCanvas) &&
      /data-testid="canvas-terminal-live-overlay"/.test(magicCanvas) &&
      /data-testid="canvas-terminal-overlay-placeholder"/.test(magicCanvas) &&
      /window\.dispatchEvent\(new Event\("termfleet-map-terminal-overlay-sync"\)\);/.test(magicCanvas) &&
      !/summarizeAgentStatus\(\{/.test(magicCanvas) &&
      !/const statusEndpointConfigured/.test(magicCanvas) &&
      /if \(standalone\) return;/.test(terminalComponent) &&
      /if \(canvasMode\) return;/.test(terminalComponent) &&
      !/if \(canvasMode \|\| !containerRef\.current\) return;/.test(terminalComponent) &&
      /fn spawn_shared_emitter/.test(vtGrid) &&
      /fn run_shared_emitter/.test(vtGrid) &&
      !/name\(format!\("vt-emit-\{id\}"\)\)/.test(vtGrid) &&
      /live=\{liveNodeIds\.has\(node\.id\)\}/.test(magicCanvas) &&
      /<TerminalMapPreview[\s\S]*preview=\{terminalPreview\}/.test(magicCanvas) &&
      /onSnapshot=\{\(snapshot\) => onTerminalSnapshot\(node\.id, snapshot\)\}/.test(magicCanvas) &&
      /onSnapshot\?: \(snapshot: GridSnapshot\) => void;/.test(terminalCanvas) &&
      /onSnapshotRef\.current\?\.\(snapshot\)/.test(terminalCanvas) &&
      /const char = cell\?\.c && cell\.c !== "\\u0000" \? cell\.c : " ";/.test(snapshotPreviewRows) &&
      /segments: \[\{ text: " "\.repeat\(maxCols\)/.test(snapshotPreviewRows) &&
      /\{segment\.text\}/.test(magicCanvas) &&
      !/background: cell\.color/.test(magicCanvas) &&
      !/live session/.test(magicCanvas) &&
      /<TerminalComponent[\s\S]*onSnapshot=\{\(snapshot\) => onTerminalSnapshot\(node\.id, snapshot\)\}[\s\S]*mapProjection[\s\S]*\/>/.test(magicCanvas) &&
      !/<TerminalComponent[\s\S]*mapProjection=\{false\}/.test(magicCanvas) &&
      !/READABLE_LIVE_TERMINAL_SIZE/.test(magicCanvas) &&
      // TC-042: the task list is an in-flow inner COLUMN of the card (not a floated
      // slab) — no longer pinned outside via right:-320; the body grid sizes the
      // column inline by collapsed/expanded state (rail 44px / list 224px).
      !/right: -320/.test(magicCanvas) &&
      /gridTemplateColumns: taskSidebarCollapsed/.test(magicCanvas) &&
      /"minmax\(0, 1fr\) 224px"/.test(magicCanvas) &&
      /"minmax\(0, 1fr\) 44px"/.test(magicCanvas) &&
      !/projectionMinScale/.test(magicCanvas) &&
      !/projectionMinScale/.test(terminalCanvas) &&
      /preservesProjectionSize/.test(terminalCanvas) &&
      /applyProjectionClip/.test(terminalCanvas) &&
      /Math\.min\(0, shell\.clientHeight - logicalH\)/.test(terminalCanvas) &&
      // The 1:1 clip still guards alt-screen map nodes, through the named
      // predicate: map projection + alt screen, MINUS agent TUIs that repaint
      // themselves on resize (OpenCode), which must reflow to the node instead of
      // freezing at a stale size. See src/lib/agentTui.ts.
      /syncOverlaySize\(\);\s*if \(preservesProjectionSize\(\)\)/.test(terminalCanvas) &&
      /const preservesProjectionSize = \(\) =>\s*mapProjection && modesRef\.current\.altScreen && !reflowSafeTuiRef\.current;/.test(terminalCanvas) &&
      /reflowSafeTui: reflowSafeTuiRef\.current,/.test(terminalCanvas) &&
      !/Math\.max\(projectionMinScale/.test(terminalCanvas) &&
      !/modesRef\.current\.mouseReport/.test(terminalProjectionGuard) &&
      /AskUserQuestion-style primary-screen\s+\/\/ prompts/.test(terminalCanvas) &&
      /strip_unsupported_control_sequences/.test(vtGrid) &&
      /SYNC_OUTPUT_ON: &\[u8\] = b"\\x1b\[\?2026h"/.test(vtGrid) &&
      /split_synchronized_output_markers_never_render_as_text/.test(vtGrid) &&
      !/mapSurface/.test(magicCanvas),
    message: "Map terminal nodes must use truthful previews below 100% zoom, preserve alternate-screen terminals with a 1:1 viewport clip (no down-scale), and suppress unsupported sync-output control markers.",
  },
  {
    ok: !/sparsePrimaryMapAnchorRows|applySparseMapAnchor|mapSurface|MAP_SHELL_ANCHOR_TOO_HIGH|MAP_SHELL_ANCHOR_OK/.test(terminalCanvas) &&
      !/mapSurface/.test(terminalComponent) &&
      /"verify:map-shell-anchor": "scripts\/verify-map-shell-anchor\.sh"/.test(packageJson) &&
      /MAP_SHELL_PROMPT_TOP_OK/.test(mapShellAnchorSmoke) &&
      /MAP_SHELL_PROMPT_TOO_LOW/.test(mapShellAnchorSmoke) &&
      /VITE_WORKSPACE_MODE=canvas/.test(mapShellAnchorSmoke) &&
      /VITE_WORKSPACE_RESET_STATE=1/.test(mapShellAnchorSmoke),
    message: "Selected map terminals must keep sparse/fresh shell prompts at the real top row, matching normal terminal semantics.",
  },
  {
    ok: /ctx\.fillStyle = theme\.background/.test(terminalCanvas) &&
      /forceSnapshotRefresh/.test(terminalCanvas) &&
      /invoke<string>\("grid_snapshot"/.test(terminalCanvas) &&
      /visibleContentSeen/.test(terminalCanvas) &&
      !/failIfStillBlank/.test(terminalCanvas) &&
      !/No visible terminal content was received/.test(terminalCanvas) &&
      /terminal-canvas-error/.test(terminalCanvas),
    message: "Canvas terminals must retry their initial snapshot and show actual attach failures without mislabeling a valid blank grid as a dead stream.",
  },
  {
    ok: /const DEFAULT_TERMINAL_MODES = \{/.test(terminalCanvas) &&
      /sessionEpochRef/.test(terminalCanvas) &&
      /sessionEpochRef\.current \+= 1;/.test(terminalCanvas) &&
      /firstFrameRef\.current = false;/.test(terminalCanvas) &&
      /firstFrameWaitersRef\.current = \[\];/.test(terminalCanvas) &&
      /modesRef\.current = \{ \.\.\.DEFAULT_TERMINAL_MODES \};/.test(terminalCanvas) &&
      /selectionRef\.current = null;/.test(terminalCanvas) &&
      /if \(epoch !== sessionEpochRef\.current\) return;/.test(terminalCanvas) &&
      /const syncFocusedTerminal = useCallback/.test(terminalCanvas) &&
      /set_focused_terminal/.test(terminalCanvas) &&
      /useEffect\(\(\) => \{\s*syncFocusedTerminal\(\);\s*\}, \[sessionId, syncFocusedTerminal\]\);/.test(terminalCanvas),
    message: "Canvas terminal remounts/session switches must reset mode, first-frame, selection, paste, and focused-terminal ownership state.",
  },
  {
    ok: /pub fn scroll_to_bottom\(&self, id: &str\) -> Result<\(\), String>/.test(vtGrid) &&
      /pub fn grid_scroll_to_bottom/.test(ptyCommands) &&
      /commands::grid_scroll_to_bottom/.test(tauriLib) &&
      /await invoke\("grid_scroll_to_bottom", \{ id: sessionId \}\);/.test(terminalCanvas) &&
      /invoke\("grid_scroll_to_bottom", \{ id: sessionId \}\)/.test(terminalCanvas) &&
      /const scheduleScrollToBottom = \(\) => \{[\s\S]*scrollToBottomPendingRef\.current[\s\S]*requestAnimationFrame/.test(terminalCanvas) &&
      /const send = \(data: string, seqId = nextTerminalInputSequence\(\), source = "canvas-send"\) => \{[\s\S]*?scheduleScrollToBottom\(\);[\s\S]*?queue\.queue\(data, seqId\);/.test(terminalCanvas) &&
      /send\(bytes, seqId, "canvas-capture-keydown"\)/.test(terminalCanvas) &&
      /createDaemonInputQueue/.test(terminalCanvas) &&
      /send\(bytes, seqId, "canvas-keydown"\)/.test(terminalCanvas) &&
      /send\(bytes, seqId, "canvas-capture-keydown"\)/.test(terminalCanvas) &&
      /trace_pty\("grid\.scroll"/.test(ptyCommands) &&
      /trace_pty\("grid\.scroll_to_bottom"/.test(ptyCommands) &&
      /cursor_visible: offset == 0 && mode\.contains\(TermMode::SHOW_CURSOR\)/.test(vtGrid) &&
      /this\.cursorVisible = frame\.displayOffset === 0 && frame\.cursorVisible;/.test(gridBuffer) &&
      /if \(!snapshot\.cursorVisible \|\| snapshot\.displayOffset > 0\) return;/.test(gridRenderer) &&
      /scrolled_history_hides_cursor_until_bottom_reset/.test(vtGrid),
    message: "Canvas input must return scrolled-back grid viewports to live bottom, and scrolled history must not render the live cursor.",
  },
  {
    ok: /export function needsLegacyPromptRepair/.test(legacyPromptRepair) &&
      /"verify:legacy-prompt-repair": "playwright test legacy-prompt-repair"/.test(packageJson) &&
      /"verify:legacy-prompt-live": "scripts\/verify-legacy-prompt-repair\.sh"/.test(packageJson) &&
      /"verify:canvas-all": "playwright test canvas-renderer grid-diff legacy-prompt-repair keymap terminal-mouse grid-resize selection box-glyph(?: [a-z0-9-]+)* map-terminal-rendering(?: [a-z0-9-]+)*"/.test(packageJson) &&
      /snapshot\.altScreen/.test(legacyPromptRepair) &&
      legacyPromptRepair.includes("/@[^:]+:.+[$#]$/") &&
      /currentPrompt\.row !== snapshot\.cursor\.line/.test(legacyPromptRepair) &&
      /betweenIsBlank/.test(legacyPromptRepair) &&
      /needsLegacyPromptRepair\(snapshot\)/.test(terminalCanvas) &&
      /reusedSession &&/.test(terminalCanvas) &&
      /firstFrame &&/.test(terminalCanvas) &&
      terminalCanvas.includes('invoke("daemon_write_session", { id: sessionId, data: "\\x0c" })') &&
      /legacy duplicate prompt detector repairs only stale plain-shell prompt stacks/.test(legacyPromptRepairSpec) &&
      /altScreenNeverRepairs/.test(legacyPromptRepairSpec),
    message: "Reused legacy plain-shell sessions with duplicate prompt stacks must self-repair once, while alternate-screen sessions stay untouched.",
  },
  {
    ok: /LEGACY_PROMPT_REPAIR_OUT/.test(legacyPromptLiveSmoke) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(legacyPromptLiveSmoke) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(legacyPromptLiveSmoke) &&
      /CARGO_TARGET_DIR="\$OUT_DIR\/target"/.test(legacyPromptLiveSmoke) &&
      /TRACE_FILE="\$OUT_DIR\/pty-trace\.log"/.test(legacyPromptLiveSmoke) &&
      /LEGACY-PROMPT-SEED/.test(legacyPromptLiveSmoke) &&
      /LEGACY-PROMPT-SWITCH-GRAPH/.test(legacyPromptLiveSmoke) &&
      /LEGACY-PROMPT-REATTACH/.test(legacyPromptLiveSmoke) &&
      /legacy@host:\/tmp/.test(legacyPromptLiveSmoke) &&
      /TF_LEGACY_PROMPT_LIVE_OK/.test(legacyPromptLiveSmoke) &&
      /LEGACY_PROMPT_REPAIR_REUSED_PTY/.test(legacyPromptLiveSmoke) &&
      /LEGACY_PROMPT_REPAIR_CTRL_L_SENT/.test(legacyPromptLiveSmoke) &&
      /LEGACY_PROMPT_REPAIR_VISUAL_REPAINT/.test(legacyPromptLiveSmoke) &&
      /LEGACY_PROMPT_REPAIR_OK/.test(legacyPromptLiveSmoke) &&
      /magick compare -metric AE/.test(legacyPromptLiveSmoke),
    message: "Verification scripts must reproduce old reused plain-shell prompt stacks and prove Ctrl-L repair, daemon input, and visual repaint.",
  },
  {
    ok: /"verify:scrollback-reattach": "scripts\/verify-scrollback-reattach\.sh"/.test(packageJson) &&
      /SCROLLBACK_REATTACH_OUT/.test(scrollbackReattachSmoke) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(scrollbackReattachSmoke) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(scrollbackReattachSmoke) &&
      /CARGO_TARGET_DIR="\$OUT_DIR\/target"/.test(scrollbackReattachSmoke) &&
      /TRACE_FILE="\$OUT_DIR\/pty-trace\.log"/.test(scrollbackReattachSmoke) &&
      /SCROLL-REATTACH-SCROLL-UP/.test(scrollbackReattachSmoke) &&
      /SCROLL-REATTACH-SWITCH-MAP/.test(scrollbackReattachSmoke) &&
      /SCROLL-REATTACH-SWITCH-SPLIT/.test(scrollbackReattachSmoke) &&
      /SCROLL-REATTACH-LIVE-INPUT/.test(scrollbackReattachSmoke) &&
      /SCROLLBACK_RESET_TO_BOTTOM_BEFORE_INPUT/.test(scrollbackReattachSmoke) &&
      /SCROLLBACK_REATTACH_SESSION_CHANGED/.test(scrollbackReattachSmoke) &&
      /SCROLLBACK_REATTACH_VISUAL_REPAINT/.test(scrollbackReattachSmoke) &&
      /magick compare -metric AE/.test(scrollbackReattachSmoke),
    message: "Verification scripts must reproduce regular-shell scrollback reattach and prove bottom reset, daemon input, and visual repaint.",
  },
  {
    ok: /const FOCUS_TERMINAL_ZOOM = 1;/.test(magicCanvas) &&
      /const MAP_TERMINAL_MAX_RENDER_SCALE = 2;/.test(magicCanvas) &&
      /function mapTerminalRenderScaleForZoom\(zoom: number\)/.test(magicCanvas) &&
      /Math\.min\(MAP_TERMINAL_MAX_RENDER_SCALE, Math\.max\(1, zoom\)\)/.test(magicCanvas) &&
      /renderScale=\{\s*shouldOverlayTerminal \? 1 : mapTerminalRenderScaleForZoom\(zoom\)\s*\}/.test(magicCanvas) &&
      !/activeTerminalContent/.test(magicCanvas) &&
      // The map caps the backing store at 1.25x while the viewport CSS-scales the
      // canvas by the full zoom, so a zoomed node upscales its bitmap. That upscale
      // must be nearest-neighbour or the glyphs smear into doubled, overlapping text.
      // The split pane is never CSS-scaled, so it keeps smooth `auto`.
      /imageRendering: terminalCanvasImageRendering\(mapProjection\)/.test(terminalCanvas) &&
      /terminalCanvasImageRendering/.test(mapRenderCadence) &&
      /mapProjection \? "pixelated" : "auto"/.test(mapRenderCadence) &&
      /const MAP_PROJECTION_MAX_DPR = 1\.25;/.test(terminalCanvas) &&
      /const requestedDpr = \(window\.devicePixelRatio \|\| 1\) \* Math\.max\(1, renderScale\);/.test(terminalCanvas) &&
      /const dpr = mapProjection \? Math\.min\(requestedDpr, MAP_PROJECTION_MAX_DPR\) : requestedDpr;/.test(terminalCanvas) &&
      /frontend\.canvas\.after_paint/.test(terminalCanvas) &&
      /"verify:map-terminal-latency": "node scripts\/verify-map-terminal-latency\.mjs"/.test(packageJson) &&
      /"verify:map-terminal-latency:live": "scripts\/verify-map-terminal-latency-live\.sh"/.test(packageJson) &&
      /process\.argv\.slice\(2\)/.test(mapTerminalLatencyVerifier) &&
      /MAP_TERMINAL_PIXEL_LATENCY/.test(mapTerminalLatencyLive) &&
      /pixel-latency-report\.json/.test(mapTerminalLatencyLive) &&
      /TERMINAL_WORKSPACE_TRACE_LATENCY=1/.test(mapTerminalLatencyLive) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(mapTerminalLatencyLive) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(mapTerminalLatencyLive) &&
      /canvas_keydown_to_after_paint/.test(latencyTraceSummary) &&
      !/willChange: "transform"/.test(magicCanvas) &&
      /function snapTerminalPixel/.test(magicCanvas) &&
      /snapTerminalPixel\(nextX, node\.type, nextZoom\)/.test(magicCanvas) &&
      /snapTerminalPixel\(nextY, node\.type, nextZoom\)/.test(magicCanvas) &&
      /const zoom = node\.type === "terminal" \? 1 : canvasState\.viewport\.zoom;/.test(canvasSidebar) &&
      /Math\.round\(nextX\)/.test(canvasSidebar) &&
      /const zoom = 1;/.test(workbenchHeader) &&
      /Math\.round\(nextX\)/.test(workbenchHeader) &&
      /const zoom = 1;/.test(workbenchSidebar) &&
      /const zoom = node\.type === "terminal" \? 1 : canvasState\.viewport\.zoom;/.test(workbenchSidebar) &&
      /Math\.round\(nextX\)/.test(workbenchSidebar),
    message: "Focused map terminals must preserve map geometry and use fixed backing-store supersampling without permanent transform promotion that keeps WebKitGTK busy on large maps.",
  },
  {
    // Pan perf regression: dragging the map must NOT write canvasState.viewport on
    // every mousemove (that re-rendered the whole canvas tree and recomputed the
    // liveNodeIds memo per move — the pan lag). The drag updates the stage
    // transform via an rAF-coalesced DOM write and commits the viewport to the
    // store only once on mouseup.
    ok: /const panRafRef = useRef<number \| null>\(null\);/.test(magicCanvas) &&
      /panRafRef\.current = requestAnimationFrame\(applyPanToDom\);/.test(magicCanvas) &&
      /stageRef\.current\.style\.transform =/.test(magicCanvas) &&
      /if \(pan && moved\) \{\s*changeCanvasViewport\("manual-pan", \{ x: pan\.nextX, y: pan\.nextY \}\);/.test(magicCanvas) &&
      !/updateCanvasViewport\(\{\s*x: pan\.viewportX \+ moveEvent\.clientX - pan\.x,/.test(magicCanvas),
    message: "Canvas panning must update the stage transform via rAF/DOM during drag and commit the viewport to the store only on mouseup (never per mousemove).",
  },
  {
    ok: existsSync(join(root, "src/lib/powerlineGlyph.ts")) &&
      /import \{ drawPowerlineGlyph, isPowerlineGlyph \} from "\.\/powerlineGlyph";/.test(gridRenderer) &&
      /isPowerlineGlyph\(cp\) && drawPowerlineGlyph\(ctx, cp, x, y, cellW, cellH, fg\)/.test(gridRenderer) &&
      /isPowerlineGlyph\(0xe0b0\)/.test(boxGlyphSpec) &&
      /powerRight/.test(boxGlyphSpec) &&
      /powerLeft/.test(boxGlyphSpec),
    message: "Powerline separator glyphs used by zellij/tmux themes must render geometrically instead of falling back to missing-character boxes.",
  },
  {
    ok: /const NODE_MIN_SIZE = \{[\s\S]*terminal: \{ width: 1180, height: 720 \}/.test(magicCanvas),
    message: "Map terminal nodes must have enough room for a usable terminal.",
  },
  {
    ok: /const TERMINAL_MAP_NODE_SIZE = \{ width: 1180, height: 720 \};/.test(workspaceStore),
    message: "Store terminal map node size must support live terminals.",
  },
  {
    ok: /function terminalNodeForTab/.test(workspaceStore) && /missingTerminalNodes/.test(workspaceStore),
    message: "Workspace restore must reconcile one terminal map node per terminal tab.",
  },
  {
    ok: !/node\.id\.startsWith\("terminal-map-"\)/.test(workspaceStore),
    message: "Persisted terminal-map nodes must not be filtered out.",
  },
  {
    ok: /canvasState: normalizeCanvasState\(state\.canvasState, state\.tabs\)/.test(workspaceStore),
    message: "Switching to the map must reconcile terminal nodes before rendering.",
  },
  {
    ok: /projectRoot: nextRoot/.test(switchProjectBody) &&
      !/canvasState|viewport|updateCanvasViewport|selectCanvasNode|selectedNodeId|306 -/.test(switchProjectBody),
    message: "Selecting a project must not recenter or zoom the canvas viewport; explicit map-focus actions own that behavior.",
  },
  {
    ok: /"verify:bracketed-paste": "scripts\/verify-bracketed-paste\.sh"/.test(packageJson) &&
      /BRACKETED_PASTE_OUT/.test(bracketedPasteSmoke) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(bracketedPasteSmoke) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(bracketedPasteSmoke) &&
      /CARGO_TARGET_DIR="\$OUT_DIR\/target"/.test(bracketedPasteSmoke) &&
      /TRACE_FILE="\$OUT_DIR\/pty-trace\.log"/.test(bracketedPasteSmoke) &&
      /xclip -selection clipboard/.test(bracketedPasteSmoke) &&
      /BRACKETED-PASTE-VIM/.test(bracketedPasteSmoke) &&
      /BRACKETED-PASTE-DISABLED/.test(bracketedPasteSmoke) &&
      /AGENT_TUI_LONG_PASTE_/.test(bracketedPasteSmoke) &&
      /BRACKETED_PASTE_MARKERS_IN_VIM/.test(bracketedPasteSmoke) &&
      /BRACKETED_PASTE_NO_STALE_MARKERS_AFTER_DISABLE/.test(bracketedPasteSmoke) &&
      /BRACKETED_PASTE_NOT_REPLAYED_AFTER_VIM_KEY/.test(bracketedPasteSmoke) &&
      /BRACKETED_PASTE_NOT_REPLAYED_AFTER_DISABLED_KEY/.test(bracketedPasteSmoke) &&
      /BRACKETED_PASTE_OK/.test(bracketedPasteSmoke),
    message: "Verification scripts must prove real clipboard paste follows current bracketed-paste mode, preserves long agent-TUI payload handling, and does not replay on later keys.",
  },
  {
    ok: /"verify:ask-user-question-live": "scripts\/verify-ask-user-question-live\.sh"/.test(packageJson) &&
      /ASK_USER_QUESTION_LIVE_OUT/.test(askUserQuestionLiveSmoke) &&
      /xvfb-run -a/.test(askUserQuestionLiveSmoke) &&
      /VITE_WORKSPACE_MODE=canvas/.test(askUserQuestionLiveSmoke) &&
      /VITE_TERMINAL_RENDERER_MODE=canvas2d/.test(askUserQuestionLiveSmoke) &&
      /How should the extension authenticate to your arthouse backend/.test(askUserQuestionLiveSmoke) &&
      /\\033\[\?1000h\\033\[\?1006h/.test(askUserQuestionLiveSmoke) &&
      /ASK-USER-QUESTION-LIVE-INPUT/.test(askUserQuestionLiveSmoke) &&
      /snapshotSession/.test(askUserQuestionLiveSmoke) &&
      /ASK_USER_QUESTION_LIVE_TEXT_ONCE_IN_SNAPSHOT/.test(askUserQuestionLiveSmoke) &&
      /ASK_USER_QUESTION_LIVE_SCREENSHOT_OK/.test(askUserQuestionLiveSmoke) &&
      /ASK_USER_QUESTION_LIVE_OK/.test(askUserQuestionLiveSmoke),
    message: "AskUserQuestion live smoke must drive a real Tauri map terminal PTY, verify one-time prompt text in the daemon snapshot, and save screenshot evidence.",
  },
  {
    ok: /"verify:real-dev-window": "scripts\/verify-real-dev-window\.sh"/.test(packageJson) &&
      /REAL_DEV_WINDOW_STALE_BINARY/.test(realDevWindowSmoke) &&
      /REAL_DEV_WINDOW_STALE_FRONTEND/.test(realDevWindowSmoke) &&
      /buildShellTerminalHeaderViewModel/.test(realDevWindowSmoke) &&
      /data-header-workspace-source/.test(realDevWindowSmoke) &&
      /xdotool search --pid/.test(realDevWindowSmoke) &&
      /import -window/.test(realDevWindowSmoke) &&
      /REAL_DEV_WINDOW_OK/.test(realDevWindowSmoke),
    message: "Real dev window verifier must reject stale app/daemon binaries, ensure current header code is served, and save screenshot evidence from the visible Tauri window.",
  },
  {
    ok: /"verify:resize-storm": "scripts\/verify-resize-storm\.sh"/.test(packageJson) &&
      /RESIZE_STORM_OUT/.test(resizeStormSmoke) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(resizeStormSmoke) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(resizeStormSmoke) &&
      /CARGO_TARGET_DIR="\$OUT_DIR\/target"/.test(resizeStormSmoke) &&
      /TRACE_FILE="\$OUT_DIR\/pty-trace\.log"/.test(resizeStormSmoke) &&
      /zellij -s tf-resize-storm/.test(resizeStormSmoke) &&
      /RESIZE-STORM-BEGIN/.test(resizeStormSmoke) &&
      /RESIZE-STORM-END/.test(resizeStormSmoke) &&
      /RESIZE-STORM-INPUT/.test(resizeStormSmoke) &&
      /RESIZE_STORM_MULTIPLE_SIZES/.test(resizeStormSmoke) &&
      /RESIZE_STORM_GRID_PTY_MATCH/.test(resizeStormSmoke) &&
      /RESIZE_STORM_INPUT_REACHED_DAEMON/.test(resizeStormSmoke) &&
      /RESIZE_STORM_VISUAL_CONTENT/.test(resizeStormSmoke) &&
      /RESIZE_STORM_VISUAL_REPAINT/.test(resizeStormSmoke) &&
      /RESIZE_STORM_OK/.test(resizeStormSmoke) &&
      /magick compare -metric AE/.test(resizeStormSmoke),
    message: "Verification scripts must stress repeated TUI resizes and prove grid/PTY sync, visual content, repaint, and input after the storm.",
  },
  {
    ok: /pub fn pty_trace_path/.test(platformPaths) &&
      /TERMINAL_WORKSPACE_TRACE_PTY_FILE/.test(platformPaths) &&
      /pty_trace_path_uses_env_override_or_temp_default/.test(platformPaths) &&
      /platform_paths::pty_trace_path\(\)/.test(daemonBackend) &&
      /platform_paths::pty_trace_path\(\)/.test(ptyBackend) &&
      /TRACE_FILE="\$OUT_DIR\/pty-trace\.log"/.test(zellijMapSmoke) &&
      /TRACE_FILE="\$OUT_DIR\/pty-trace\.log"/.test(zellijShortcutSmoke) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(zellijMapSmoke) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(zellijMapSmoke) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(zellijShortcutSmoke) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(zellijShortcutSmoke) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(canvasLiveSmoke) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(canvasLiveSmoke) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(bracketedPasteSmoke) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(bracketedPasteSmoke) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(resizeStormSmoke) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(resizeStormSmoke) &&
      /TRACE_FILE="\$OUT_DIR\/pty-trace\.log"/.test(canvasLiveSmoke) &&
      /TRACE_FILE="\$OUT_DIR\/pty-trace\.log"/.test(bracketedPasteSmoke) &&
      /TRACE_FILE="\$OUT_DIR\/pty-trace\.log"/.test(resizeStormSmoke) &&
      /TRACE_FILE="\$OUT_DIR\/pty-trace\.log"/.test(scrollbackReattachSmoke) &&
      /CANVAS-LIVE-SHELL-INPUT/.test(canvasLiveSmoke) &&
      /TF_CANVAS_LIVE_INPUT_OK/.test(canvasLiveSmoke) &&
      /CANVAS_LIVE_INPUT_REACHED_DAEMON/.test(canvasLiveSmoke) &&
      /CANVAS_LIVE_OUTPUT_IN_SNAPSHOT/.test(canvasLiveSmoke) &&
      /06a-htop-wheel-down\.png/.test(canvasLiveSmoke) &&
      /CANVAS_LIVE_VISUAL_REPAINT/.test(canvasLiveSmoke) &&
      /htop-wheel-down/.test(canvasLiveSmoke) &&
      /TMUX_SOCKET="\$OUT_DIR\/tmux\.sock"/.test(canvasLiveSmoke) &&
      /tmux -S \$TMUX_SOCKET new -s canvas/.test(canvasLiveSmoke) &&
      /tmux -S \$TMUX_SOCKET kill-server/.test(canvasLiveSmoke) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(canvasTerminalSmoke) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(canvasTerminalSmoke) &&
      /xvfb-run -a/.test(canvasTerminalSmoke) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(standaloneDaemonSmoke) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(standaloneDaemonSmoke) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(scrollbackReattachSmoke) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(scrollbackReattachSmoke) &&
      /xvfb-run -a/.test(standaloneDaemonSmoke) &&
      /XDG_RUNTIME_DIR="\$RUN_DIR"/.test(tauriPerformanceSmoke) &&
      /XDG_DATA_HOME="\$DATA_DIR"/.test(tauriPerformanceSmoke) &&
      /CARGO_TARGET_DIR="(?:\$OUT_DIR\/target|\$\{CANVAS_LIVE_CARGO_TARGET_DIR:-\$OUT_DIR\/target\})"/.test(canvasLiveSmoke) &&
      /CARGO_TARGET_DIR="\$OUT_DIR\/target"/.test(bracketedPasteSmoke) &&
      /CARGO_TARGET_DIR="\$OUT_DIR\/target"/.test(resizeStormSmoke) &&
      /CARGO_TARGET_DIR="\$OUT_DIR\/target"/.test(zellijMapSmoke) &&
      /CARGO_TARGET_DIR="\$OUT_DIR\/target"/.test(zellijShortcutSmoke) &&
      /CARGO_TARGET_DIR="\$OUT_DIR\/target"/.test(scrollbackReattachSmoke) &&
      /CARGO_TARGET_DIR="\$OUT_DIR\/target"/.test(standaloneDaemonSmoke) &&
      /APP_BIN="\$CARGO_TARGET_DIR\/release\/terminal-workspace"/.test(standaloneDaemonSmoke),
    message: "Live verifiers must use isolated runtime/data dirs and private PTY trace files, never the user's daemon or global trace.",
  },
  {
    ok: liveHarnesses.every((source) =>
      !/pkill(?:\s+-\S+)*\s+-f\s+["']?terminal-workspace/.test(source) &&
      !/fuser\s+-k\s+1420\/tcp/.test(source) &&
      !/rm\s+-f\s+\/tmp\/terminal-workspace-(?:pty|latency)-trace/.test(source)
    ) &&
      /private_daemon_pid/.test(zellijMapSmoke) &&
      /private_daemon_pid/.test(zellijShortcutSmoke) &&
      /private_daemon_pid/.test(canvasLiveSmoke) &&
      /private_daemon_pid/.test(bracketedPasteSmoke) &&
      /private_daemon_pid/.test(resizeStormSmoke) &&
      /private_daemon_pid/.test(scrollbackReattachSmoke) &&
      /kill "\$daemon_pid"/.test(zellijMapSmoke) &&
      /kill "\$daemon_pid"/.test(zellijShortcutSmoke) &&
      /kill "\$daemon_pid"/.test(canvasLiveSmoke) &&
      /kill "\$daemon_pid"/.test(bracketedPasteSmoke) &&
      /kill "\$daemon_pid"/.test(resizeStormSmoke) &&
      /kill "\$daemon_pid"/.test(scrollbackReattachSmoke) &&
      /setsid timeout/.test(zellijMapSmoke) &&
      /setsid timeout/.test(zellijShortcutSmoke) &&
      /setsid timeout/.test(canvasLiveSmoke) &&
      /setsid timeout/.test(bracketedPasteSmoke) &&
      /setsid timeout/.test(resizeStormSmoke) &&
      /setsid timeout/.test(scrollbackReattachSmoke) &&
      /MAP-PROBE-MAP-INPUT/.test(zellijMapSmoke) &&
      /MAP_INPUT_REACHED_DAEMON/.test(zellijMapSmoke) &&
      /MAP_INPUT_MISSING/.test(zellijMapSmoke) &&
      /MAP-PROBE-ZOOM-CHURN/.test(zellijMapSmoke) &&
      /MAP_ZOOM_VISUAL_ONLY/.test(zellijMapSmoke) &&
      /MAP_ZOOM_CAUSED_TERMINAL_RESIZE/.test(zellijMapSmoke) &&
      /MAP_MOUSE_REPORT_REACHED_DAEMON/.test(zellijMapSmoke) &&
      /MAP_MOUSE_REPORT_MISSING/.test(zellijMapSmoke) &&
      /VERIFY_STATUS=\$\?/.test(zellijMapSmoke) &&
      /assert_terminal_image_signal/.test(zellijMapSmoke) &&
      /760x430\+520\+80/.test(zellijMapSmoke) &&
      /ZELLIJ_MAP_VISUAL_CONTENT/.test(zellijMapSmoke) &&
      /ZELLIJ_MAP_VISUAL_BLANK_OR_FLAT/.test(zellijMapSmoke) &&
      /assert_visual_change/.test(zellijMapSmoke) &&
      /ZELLIJ_MAP_VISUAL_REPAINT/.test(zellijMapSmoke) &&
      /ZELLIJ_MAP_VISUAL_CHANGE_TOO_SMALL/.test(zellijMapSmoke) &&
      /kill -- "-\$APP_RUN_PID"/.test(zellijMapSmoke) &&
      /kill -- "-\$APP_RUN_PID"/.test(zellijShortcutSmoke) &&
      /kill -- "-\$APP_RUN_PID"/.test(canvasLiveSmoke) &&
      /kill -- "-\$APP_RUN_PID"/.test(bracketedPasteSmoke) &&
      /kill -- "-\$APP_RUN_PID"/.test(resizeStormSmoke) &&
      /kill -- "-\$APP_RUN_PID"/.test(scrollbackReattachSmoke) &&
      /TERMINAL_WORKSPACE_ALLOW_SHARED_DEV_CLEANUP/.test(tauriPerformanceSmoke) &&
      devLaunchers.every((source) =>
        !/fuser\s+-k\s+1420\/tcp/.test(source) &&
        /port_in_use\(\)/.test(source) &&
        /refusing to kill an unknown owner/.test(source) &&
        /grep -v -- "--terminal-workspace-daemon"/.test(source)
      ),
    message: "Live verifier cleanup must kill only verifier-owned process groups/private daemon PIDs, and unsafe dev cleanup must be opt-in.",
  },
  {
    ok: /id: `terminal-map-\$\{tab\.id\}`/.test(workbenchSidebar),
    message: "Sessions panel must focus the canonical live terminal map node.",
  },
  {
    ok: /width: 1180,[\s\S]*height: 720/.test(workbenchSidebar),
    message: "Show-on-map must create live-terminal-sized nodes.",
  },
  {
    ok: /export interface CanvasTaskBinding/.test(types) &&
      /taskBinding\?: CanvasTaskBinding;/.test(types) &&
      /parseMasterPlanTasks/.test(masterPlanTasks) &&
      /masterPlanPath/.test(masterPlanTasks),
    message: "Canvas terminal nodes must support durable MASTER_PLAN task bindings parsed from the project plan.",
  },
  {
    ok: /Bind MASTER_PLAN task/.test(magicCanvas) &&
      /taskStatusColor/.test(magicCanvas) &&
      /node\.taskBinding\.taskId/.test(magicCanvas),
    message: "Map terminal node chrome must expose and render task bindings outside the terminal buffer.",
  },
  {
    ok: /emoji\?: string;/.test(types) &&
      /FALLBACK_PROJECT_EMOJIS/.test(projectEmoji) &&
      /export function projectEmojiFor/.test(projectEmoji) &&
      /projectEmojiFor/.test(workspaceStore) &&
      /Project emoji/.test(workbenchSidebar) &&
      /data-testid="project-emoji-picker"/.test(workbenchSidebar) &&
      /data-testid="project-row-emoji"/.test(workbenchSidebar) &&
      /data-testid="map-node-project-emoji"/.test(workbenchSidebar) &&
      /const projectEmoji = linkedProject\?\.emoji;/.test(magicCanvas) &&
      /data-testid="canvas-terminal-project-emoji"/.test(magicCanvas) &&
      /data-testid="canvas-terminal-project-emoji-zoom"/.test(magicCanvas) &&
      /project emojis identify map terminals by path without using task colors/.test(mapTerminalRenderingSpec),
    message: "Project identity on the map must use project-owned emoji badges, with colors left for terminal task labels.",
  },
  {
    ok: /"evidence:bundle": "node scripts\/export-evidence-bundle\.mjs"/.test(packageJson) &&
      /"verify:evidence-bundle": "node scripts\/verify-evidence-bundle\.mjs"/.test(packageJson) &&
      /function redactString/.test(evidenceBundle) &&
      /collectPreviewUrls/.test(evidenceBundle) &&
      /collectTaskBindings/.test(evidenceBundle) &&
      /TermFleet Evidence Bundle/.test(evidenceBundle) &&
      /createEvidenceBundle/.test(evidenceBundle) &&
      /<redacted-token>/.test(evidenceBundleSpec) &&
      /http:\/\/localhost:3000/.test(evidenceBundleSpec),
    message: "Evidence bundle export must capture commands, previews, task bindings, sessions, agents, and redact local paths/tokens.",
  },
  {
    ok: /useMasterPlanTasks/.test(workbenchSidebar) &&
      /taskInlineBadge/.test(workbenchSidebar) &&
      /node\.taskBinding\.taskId/.test(workbenchSidebar),
    message: "Map sidebar rows must mirror bound MASTER_PLAN task badges.",
  },
  {
    ok: /reconcileCanvasState\(\)/.test(app),
    message: "App must reconcile persisted terminal map nodes at startup.",
  },
  {
    ok: design === "" ||
      (/The map is a live workspace/.test(design) && /Map terminal nodes render live TerminalComponent panes/.test(design)),
    message: "DESIGN.md must document live terminal map behavior.",
  },
  {
    ok: !/else if \(ptyIdRef\.current && ownsPtyRef\.current\)[\s\S]*pty_kill/.test(usePty),
    message: "Terminal component unmounts must not kill session PTYs; only explicit close actions should.",
  },
  {
    ok: /const runtimeSessionId = `terminal-\$\{tabId\}-\$\{paneId\}`;/.test(terminalComponent) &&
      /runtimeSessionId,/.test(terminalComponent) &&
      /let id = attachToPtyId \?\? runtimeSessionId \?\? crypto\.randomUUID\(\);/.test(usePty),
    message: "Terminal panes must use stable tab/pane runtime session ids instead of random mount ids.",
  },
  {
    ok: ptyBackend.includes("entry.ended.load(Ordering::Acquire)") &&
      ptyBackend.includes("return Ok((id, true));") &&
      ptyBackend.includes("if ptys.contains_key(&id)") &&
      /loser\.shutdown\([\s\S]*duplicate stable session lost creation race/.test(ptyBackend) &&
      ptyBackend.includes("self.child.lock().unwrap().kill()") &&
      /replace naturally ended session/.test(ptyBackend),
    message: "Backend PTY spawn must reuse live stable ids, replace ended children, and close concurrent attach races.",
  },
  {
    ok: !/if \(cancelled\) \{[\s\S]*pty_kill/.test(usePty),
    message: "Cancelled terminal mounts must detach without killing stable backend sessions.",
  },
  {
    ok: /export function destroyBrowserPtys\(ids: string\[\]\)/.test(usePty) &&
      /destroyBrowserPtys\(ptyIds\);/.test(workspaceStore),
    message: "Explicit close must destroy browser PTY sessions as well as Tauri PTYs.",
  },
  {
    ok: ptyBackend.includes("MAX_SCROLLBACK_BYTES") &&
      ptyBackend.includes("trait PtyEventSink") &&
      ptyBackend.includes("TauriPtyEventSink") &&
      ptyBackend.includes("fn ensure_with_sink") &&
      ptyBackend.includes("struct PtyOutputBuffer") &&
      ptyBackend.includes("append_pty_output(&output_reader, &data)") &&
      ptyBackend.includes("pub fn snapshot(&self, id: &str)") &&
      ptyBackend.includes("pub fn read_since(&self, id: &str, offset: u64)") &&
      ptyBackend.includes("pub subscriber_count: usize") &&
      ptyBackend.includes("pub struct PtyOutputChunk"),
    message: "Tauri PTY ownership must keep bounded backend scrollback and subscriber counts behind a daemon-ready event sink.",
  },
  {
    ok: /pub struct PtyEnsureResult/.test(ptyCommands) &&
      /pub fn pty_ensure/.test(ptyCommands) &&
      /pub fn pty_snapshot/.test(ptyCommands) &&
      /commands::pty_ensure/.test(tauriLib) &&
      /commands::pty_snapshot/.test(tauriLib),
    message: "Tauri commands must expose stable-session ensure and scrollback snapshot APIs.",
  },
  {
    ok: /pub struct DaemonStatus/.test(daemonBackend) &&
      /pub enum DaemonMode/.test(daemonBackend) &&
      /daemon_ipc::connect/.test(daemonBackend) &&
      /pub type LocalStream = std::os::unix::net::UnixStream;/.test(daemonIpc) &&
      /STATUS_COMMAND/.test(daemonBackend) &&
      /protocol_version/.test(daemonBackend) &&
      /daemon_socket_path/.test(daemonBackend) &&
      /pub fn daemon_ensure_running\(\) -> DaemonStatus/.test(daemonBackend) &&
      /fn should_reuse_running_daemon_with_fresh_request/.test(daemonBackend) &&
      /status\.protocol_version == PROTOCOL_VERSION/.test(daemonBackend) &&
      !/status\.build_id == current_build_id\(\)/.test(daemonBackend) &&
      /let status = daemon_ensure_running\(\);[\s\S]*if !status\.reachable/.test(daemonBackend) &&
      /terminal daemon became reachable but request connect still failed/.test(daemonBackend) &&
      /use crate::daemon::\{(?:daemon_ensure_running,\s*)?daemon_socket_path, DaemonRequest, DaemonResponse\};/.test(vtGrid) &&
      /use crate::daemon_ipc;/.test(vtGrid) &&
      /feed_grid_from_daemon|terminal daemon became reachable but grid stream connect still failed/.test(vtGrid) &&
      /const daemonStatus = await invoke<\{ reachable: boolean; message: string \}>\("daemon_ensure_running"\);/.test(terminalCanvas) &&
      /if \(!daemonStatus\.reachable\) \{[\s\S]*throw new Error\(daemonStatus\.message\);/.test(terminalCanvas) &&
      /spawn_current_binary_as_daemon/.test(daemonBackend) &&
      /DAEMON_ARG/.test(daemonBackend) &&
      /terminal_workspace_lib::daemon::DAEMON_ARG/.test(tauriMain) &&
      /terminal_workspace_lib::daemon::run_daemon_forever/.test(tauriMain) &&
      /pub fn send_daemon_request\(request: DaemonRequest\)/.test(daemonBackend) &&
      /pub fn daemon_status\(\) -> DaemonStatus/.test(ptyCommands) &&
      /pub fn daemon_ensure_running\(\) -> DaemonStatus/.test(ptyCommands) &&
      /commands::daemon_status/.test(tauriLib),
    message: "Tauri startup surface must expose protocol-backed user-local daemon detection and auto-launch before daemon ownership migration.",
  },
  {
    ok: /\[\[bin\]\][\s\S]*name = "terminal-workspace-daemon"/.test(cargoToml) &&
      /default-run = "terminal-workspace"/.test(cargoToml) &&
      /pub fn run_daemon_forever\(\) -> Result<\(\), String>/.test(daemonBackend) &&
      /daemon_ipc::bind/.test(daemonBackend) &&
      /pub type LocalListener = std::os::unix::net::UnixListener;/.test(daemonIpc) &&
      /handle_daemon_client/.test(daemonBackend) &&
      /terminal_workspace_lib::daemon::run_daemon_forever/.test(daemonBin),
    message: "Rust package must include a terminal-workspace-daemon binary that serves the Unix socket status protocol.",
  },
  {
    ok: /pub enum DaemonRequest/.test(daemonBackend) &&
      /EnsureSession/.test(daemonBackend) &&
      /ListSessions/.test(daemonBackend) &&
      /WriteSession/.test(daemonBackend) &&
      /ResizeSession/.test(daemonBackend) &&
      /SnapshotSession/.test(daemonBackend) &&
      /ReadSession/.test(daemonBackend) &&
      /GetSessionCwd/.test(daemonBackend) &&
      /KillSession/.test(daemonBackend) &&
      /pty_manager\.ensure_detached/.test(daemonBackend) &&
      /pty_manager\.write/.test(daemonBackend) &&
      /pty_manager\.resize/.test(daemonBackend) &&
      /pty_manager\.snapshot/.test(daemonBackend) &&
      /pty_manager\.read_since/.test(daemonBackend) &&
      /pty_manager\.get_cwd/.test(daemonBackend) &&
      /pty_manager\.kill/.test(daemonBackend) &&
      /pty_manager\.list_sessions\(\)/.test(daemonBackend) &&
      /pub fn ensure_detached/.test(ptyBackend) &&
      /pub fn list_sessions/.test(ptyBackend) &&
      /next_offset/.test(ptyBackend),
    message: "Daemon protocol must own the session control plane, not only status.",
  },
  {
    ok: /fn detached_spawn_records_requested_winsize/.test(ptyBackend) &&
      /fn resize_storm_tracks_final_winsize_and_reuse_does_not_shrink/.test(ptyBackend) &&
      /manager\.session_size\(&id\),\s*Some\(\(132,\s*42\)\)/.test(ptyBackend) &&
      /Some\(\(157,\s*52\)\)/.test(ptyBackend) &&
      /reattach must report the live PTY size/.test(ptyBackend),
    message: "PTY manager tests must lock requested spawn size, resize-storm final winsize, and no-shrink reuse semantics.",
  },
  {
    ok: /function normalizeRow/.test(gridBuffer) &&
      /private reset\(cols: number, rows: number\): void/.test(gridBuffer) &&
      /if \(frame\.full \|\| frame\.cols !== this\.cols \|\| frame\.rows !== this\.rows\)/.test(gridBuffer) &&
      /this\.reset\(frame\.cols, frame\.rows\)/.test(gridBuffer) &&
      /normalizeRow\(row\.cells, this\.cols\)/.test(gridBuffer) &&
      /full sync is authoritative and clears stale same-size buffer state/.test(gridDiffSpec) &&
      /expect\(result\.rowText\[1\]\)\.toBe\("\s+"\)/.test(gridDiffSpec),
    message: "Frontend grid buffer must treat full sync as authoritative and clear stale same-size rows before rendering.",
  },
  {
    ok: /function requireAvailable/.test(gridDiff) &&
      /unknown message type/.test(gridDiff) &&
      /invalid dimensions/.test(gridDiff) &&
      /cursor \$\{cursorCol\},\$\{cursorLine\} outside/.test(gridDiff) &&
      /dirty row \$\{index\} outside/.test(gridDiff) &&
      /has \$\{cellCount\} cells for/.test(gridDiff) &&
      /invalid codepoint/.test(gridDiff) &&
      /trailing bytes after frame payload/.test(gridDiff) &&
      /Terminal grid diff failed/.test(terminalCanvas) &&
      /onStatusRef\.current\?\.\("failed", \{ error: message \}\)/.test(terminalCanvas) &&
      /malformed binary frames fail explicitly before mutating the grid buffer/.test(gridDiffSpec) &&
      /expect\(result\.text\)\.toEqual\(\["safe", "\s+"\]\)/.test(gridDiffSpec),
    message: "Malformed binary grid frames must fail explicitly, preserve the current buffer, and surface a visible terminal failure state.",
  },
  {
    ok: /pub fn daemon_ensure_session/.test(ptyCommands) &&
      /pub fn daemon_write_session/.test(ptyCommands) &&
      /pub fn daemon_resize_session/.test(ptyCommands) &&
      /pub fn daemon_read_session/.test(ptyCommands) &&
      /pub fn daemon_get_session_cwd/.test(ptyCommands) &&
      /pub fn daemon_kill_session/.test(ptyCommands) &&
      /commands::daemon_ensure_session/.test(tauriLib) &&
      /commands::daemon_ensure_running/.test(tauriLib) &&
      /commands::daemon_write_session/.test(tauriLib) &&
      /commands::daemon_resize_session/.test(tauriLib) &&
      /commands::daemon_read_session/.test(tauriLib) &&
      /commands::daemon_get_session_cwd/.test(tauriLib) &&
      /commands::daemon_kill_session/.test(tauriLib) &&
      /commands::daemon_list_sessions/.test(tauriLib) &&
      /commands::daemon_list_session_events/.test(tauriLib),
    message: "Tauri commands must bridge frontend terminal transport to the external daemon control plane.",
  },
  {
    ok: /invoke<DaemonStatus>\("daemon_ensure_running"/.test(usePty) &&
      /invoke<PtyEnsureResult>\("daemon_ensure_session"/.test(usePty) &&
      /invoke\("daemon_subscribe_session"/.test(usePty) &&
      /snapshot: event\.snapshot/.test(usePty),
    message: "Frontend Tauri terminals must replay the canonical daemon snapshot when a stable session is reused.",
  },
  {
    ok: /const daemonStatus(?::\s*DaemonStatus\s*\|\s*null)?\s*=[\s\S]*?await invoke<DaemonStatus>\("daemon_ensure_running"\)/.test(usePty) &&
      /transportRef\.current = "daemon";/.test(usePty) &&
      /invoke<PtyEnsureResult>\("daemon_ensure_session"/.test(usePty) &&
      /new Channel<PtyStreamEvent>/.test(usePty) &&
      /invoke\("daemon_subscribe_session"/.test(usePty) &&
      /invoke\("daemon_unsubscribe_session"/.test(usePty) &&
      /daemonOutputChannelRef\.current = outputChannel/.test(usePty) &&
      /daemonSubscriberIdRef/.test(usePty) &&
      /DAEMON_INPUT_EVENT = "terminal-workspace-daemon-input";/.test(daemonInputQueue) &&
      /sendEvent\(DAEMON_INPUT_EVENT, \{ id, data, seqIds \}\)/.test(daemonInputQueue) &&
      /createDaemonInputQueue/.test(usePty) &&
      /source: "xterm-onData"/.test(usePty) &&
      /activeInputListeners/.test(usePty) &&
      /nextTerminalInputSequence/.test(usePty) &&
      /daemon_resize_session/.test(usePty),
    message: "Frontend terminal hook must use daemon-backed ensure/subscribe/unsubscribe/event-input/resize when the daemon is reachable.",
  },
  {
    ok: /pub const DAEMON_INPUT_EVENT: &str = "terminal-workspace-daemon-input";/.test(ptyCommands) &&
      /pub fn start_daemon_input_worker/.test(ptyCommands) &&
      /mpsc::channel::<DaemonInputEvent>/.test(ptyCommands) &&
      /seq_ids: Option<Vec<u64>>/.test(ptyCommands) &&
      /HashMap::<String, LocalStream>::new/.test(ptyCommands) &&
      /fn open_daemon_input_stream/.test(ptyCommands) &&
      /daemon_ipc::connect/.test(ptyCommands) &&
      /DaemonRequest::InputStream/.test(ptyCommands) &&
      /InputStream/.test(daemonBackend) &&
      /handle_daemon_input_stream/.test(daemonBackend) &&
      /pub fn handle_daemon_input_event/.test(ptyCommands) &&
      /commands::start_daemon_input_worker\(\);/.test(tauriLib) &&
      /app\.listen_any\(commands::DAEMON_INPUT_EVENT/.test(tauriLib),
    message: "Tauri runtime must receive daemon terminal input through a one-way event and persistent daemon input stream, not per-key command responses.",
  },
  {
    ok: /TERMINAL_LATENCY_TRACE_EVENT/.test(ptyCommands) &&
      /terminal_latency_trace_enabled/.test(ptyCommands) &&
      /handle_terminal_latency_trace_event/.test(ptyCommands) &&
      /platform_paths::latency_trace_path/.test(ptyCommands) &&
      /std::thread::current\(\)\.id\(\)/.test(ptyCommands) &&
      /platform_paths::latency_trace_path/.test(ptyBackend) &&
      /std::thread::current\(\)\.id\(\)/.test(ptyBackend) &&
      /pub fn latency_trace_path/.test(platformPaths) &&
      /terminal-workspace-latency-trace-\{pid\}-\{thread_id\}\.jsonl/.test(platformPaths) &&
      /latency_trace_path_keeps_linux_temp_file_shape/.test(platformPaths) &&
      /traceTerminalLatency/.test(usePty) &&
      /frontend\.xterm\.write\.callback/.test(usePty) &&
      /frontend\.xterm\.render/.test(terminalComponent) &&
      /summarize-terminal-latency-trace/.test(packageJson),
    message: "Latency tracing must capture frontend, Tauri, daemon, PTY, and xterm render checkpoints with a summary script.",
  },
  {
    ok: /pub struct NativeTerminalCapabilities/.test(nativeTerminalBackend) &&
      /pub fn native_terminal_capabilities/.test(nativeTerminalBackend) &&
      /pub fn native_terminal_create/.test(nativeTerminalBackend) &&
      /pub fn native_terminal_update/.test(nativeTerminalBackend) &&
      /pub fn native_terminal_destroy/.test(nativeTerminalBackend) &&
      /native_terminal::native_terminal_capabilities/.test(tauriLib) &&
      /native_terminal::native_terminal_create/.test(tauriLib) &&
      /native_terminal::native_terminal_update/.test(tauriLib) &&
      /native_terminal::native_terminal_destroy/.test(tauriLib) &&
      /useNativeTerminalPane/.test(terminalComponent) &&
      /native_terminal_capabilities/.test(useNativeTerminalPane) &&
      /terminalRendererMode/.test(types) &&
      /terminalRendererMode/.test(workspaceStore) &&
      /runtime_detected/.test(nativeTerminalBackend) &&
      /development_headers_detected/.test(nativeTerminalBackend) &&
      /runtime_symbols_available/.test(nativeTerminalBackend) &&
      /backend_compiled/.test(nativeTerminalBackend) &&
      /libvte-2\.91-0/.test(nativeTerminalBackend) &&
      // Native VTE/GTK is retired (TC-017): the capability surface stays as an
      // honest "unavailable" probe, but no `native-vte` cargo feature, GTK/WebKit
      // deps, or native-vte verifier scripts may exist anymore.
      /tauri:dev/.test(packageJson) &&
      !/native-vte/.test(packageJson) &&
      !/native-vte/.test(cargoToml) &&
      !/dep:gtk|dep:webkit2gtk/.test(cargoToml) &&
      /crate-type = \["rlib"\]/.test(cargoToml),
    message: "Native terminal capability surface must remain, but the retired native-vte feature/deps/scripts must be fully removed.",
  },
  {
    ok: /"verify:standalone-daemon": "scripts\/verify-standalone-daemon-smoke\.sh"/.test(packageJson) &&
      /npm run tauri -- build --no-bundle/.test(standaloneDaemonSmoke) &&
      /"beforeBuildCommand":"npm run build"/.test(standaloneDaemonSmoke) &&
      /APP_BIN="\$CARGO_TARGET_DIR\/release\/terminal-workspace"/.test(standaloneDaemonSmoke) &&
      /App did not auto-launch the daemon/.test(standaloneDaemonSmoke) &&
      /Daemon did not survive app restart/.test(standaloneDaemonSmoke) &&
      /Standalone daemon restart reattach passed/.test(standaloneDaemonSmoke) &&
      /xdotool type --clearmodifiers --delay 0 "\$command"/.test(standaloneDaemonSmoke) &&
      /snapshotSession/.test(standaloneDaemonSmoke) &&
      /01-before-app-restart\.png/.test(standaloneDaemonSmoke) &&
      /02-after-app-restart\.png/.test(standaloneDaemonSmoke) &&
      /03-after-daemon-restart-before-input\.png/.test(standaloneDaemonSmoke) &&
      /04-after-daemon-restart-input\.png/.test(standaloneDaemonSmoke) &&
      /STANDALONE_COLD_RESTORE_OK_682/.test(standaloneDaemonSmoke) &&
      /wait_for_daemon_down/.test(standaloneDaemonSmoke) &&
      /Standalone daemon cold restore passed/.test(standaloneDaemonSmoke) &&
      /cold restore did not replay prior marker/.test(standaloneDaemonSmoke) &&
      /assert_terminal_image_signal/.test(standaloneDaemonSmoke) &&
      /1050x680\+300\+80/.test(standaloneDaemonSmoke) &&
      /STANDALONE_RESTART_VISUAL_CONTENT/.test(standaloneDaemonSmoke) &&
      /STANDALONE_RESTART_VISUAL_BLANK_OR_FLAT/.test(standaloneDaemonSmoke) &&
      /assert_visual_change/.test(standaloneDaemonSmoke) &&
      /STANDALONE_RESTART_VISUAL_REPAINT/.test(standaloneDaemonSmoke) &&
      /STANDALONE_RESTART_VISUAL_CHANGE_TOO_SMALL/.test(standaloneDaemonSmoke) &&
      /Standalone daemon smoke passed/.test(standaloneDaemonSmoke),
    message: "Verification scripts must include repeatable daemon-backed terminal smoke with direct typed input, visual app restart, and visual cold restore evidence.",
  },
  {
    ok: /"verify:visual": "scripts\/verify-visual-evidence\.sh"/.test(packageJson) &&
      /tc-014-standalone-daemon-terminal-section\.png/.test(visualEvidenceSmoke) &&
      /tc-015-standalone-map-terminal\.png/.test(visualEvidenceSmoke) &&
      /Visual QA Review/.test(visualQaReview) &&
      /Remaining Visual Debt/.test(visualQaReview),
    message: "Verification scripts must include durable browser and standalone visual QA evidence.",
  },
  {
    ok: /"verify:readme-recovery": "node scripts\/verify-readme-recovery\.mjs"/.test(packageJson) &&
      /## Restore Workspace Proof/.test(readme) &&
      /npm run verify:restart-restore/.test(readme) &&
      /npm run verify:standalone-daemon/.test(readme) &&
      /restartable stale sessions/.test(readme),
    message: "README must expose a reproducible restore-workspace proof path.",
  },
  {
    ok: /export type TerminalRuntimeStatus =\s*\|?\s*"starting" \| "running" \| "reconnected" \| "stale" \| "failed" \| "exited";/.test(types) &&
      /status\?: TerminalRuntimeStatus;/.test(types) &&
      /lastError\?: string;/.test(types),
    message: "Terminal state must record explicit runtime status metadata for recovery UI.",
  },
  {
    ok: /onStatus\?: \(status: TerminalRuntimeStatus/.test(usePty) &&
      /onStatus\?\.\("starting"/.test(usePty) &&
      /onStatus\?\.\("failed"/.test(usePty),
    message: "PTY hook must publish starting/running/reconnected/stale/failed/exited runtime states.",
  },
  {
    ok: /function usePty/.test(usePty) &&
      /const stopBrokenTransport = \(error: unknown, operation: "read" \| "write"\)/.test(usePty) &&
      /transportFailedRef\.current/.test(usePty) &&
      /isTransientPtyAttachError/.test(usePty) &&
      !/\[pty write failed\]|\[pty read failed\]|\[pty spawn failed\]/.test(usePty),
    message: "PTY transport and spawn failures must become runtime status updates, never terminal-buffer error lines.",
  },
  {
    ok: /function isTransientAttachError/.test(terminalCanvas) &&
      /TRANSIENT_ATTACH_RETRY_DELAYS_MS/.test(terminalCanvas) &&
      /attachWithRetry/.test(terminalCanvas) &&
      /Terminal attach failed:/.test(terminalCanvas) === false,
    message: "Canvas terminal attach must retry transient resource failures and render failures as runtime chrome, not terminal text.",
  },
  {
    ok: /updateTerminalRuntime/.test(terminalComponent) &&
      /status: statusForAttach\(ptyId, details\.reused\)/.test(terminalComponent) &&
      /lastStatusAt: Date\.now\(\)/.test(terminalComponent),
    message: "Terminal component must persist runtime status updates into workspace state.",
  },
  {
    ok: /STATUS_LABELS/.test(splitPane) &&
      /Terminal \$\{terminalStatusLabel\}/.test(splitPane) &&
      /\{terminalStatusLabel\}/.test(splitPane),
    message: "Split pane chrome must expose terminal runtime status without replacing the live terminal.",
  },
  {
    ok: /const recoveryCounts = tabs\.reduce/.test(statusBar) &&
      /statusbar-recovery-summary/.test(statusBar) &&
      /reconnected/.test(statusBar) &&
      /stale/.test(statusBar) &&
      /failed/.test(statusBar) &&
      /exited/.test(statusBar),
    message: "Status bar must summarize durable recovery states across all terminal records.",
  },
  {
    ok: /function persistedTerminalSnapshot\(terminal: TerminalState\): TerminalState/.test(workspaceStore) &&
      /status: "starting"/.test(workspaceStore) &&
      /function withRestartableTerminals\(tab: Tab\): Tab/.test(workspaceStore) &&
      /(?:Array\.isArray\(persisted\.tabs\)|persisted\.tabs) && persisted\.tabs\.length > 0/.test(workspaceStore) &&
      /withoutLegacyRecoveredTabs\(persisted\.tabs\)\.map\(withRestartableTerminals\)/.test(workspaceStore),
    message: "Workspace persistence must restore terminal metadata as restartable sessions, not erase it.",
  },
  {
    ok: /tabs: state\.tabs\.map\(\(tab\) => \(\{[\s\S]*terminals: tab\.terminals\.map\(persistedTerminalSnapshot\)/.test(workspaceStore),
    message: "Workspace persistence must store bounded terminal metadata instead of dropping all terminal records.",
  },
  {
    ok: /let shouldAttachBrowser = Boolean\(attachToPtyId\);/.test(usePty) &&
      /onStatus\?\.\("stale", \{ id: attachToPtyId \}\);[\s\S]*id = runtimeSessionId;[\s\S]*shouldAttachBrowser = false/.test(usePty),
    message: "Browser preview must restart stale persisted terminal links through the stable runtime session id.",
  },
];

const failures = checks.filter((check) => !check.ok);
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`FAIL: ${failure.message}`);
  }
  process.exit(1);
}

console.log("Live map terminal source checks passed.");
