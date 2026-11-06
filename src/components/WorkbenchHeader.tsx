import { terminalAttentionTargets } from "../lib/terminalNavigation";
import { NewAgentTerminalDialog } from "./NewAgentTerminalDialog";
import { cycleRecentTerminal, focusNextAttentionTerminal, recentTerminalCycle } from "../lib/terminalNavigationActions";
import { CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AtSign,
  Bot,
  CirclePlay,
  Copy,
  FileText,
  FolderTree,
  GitBranch,
  Globe,
  ListTodo,
  ListTree,
  Map,
  Maximize2,
  PanelBottom,
  PanelRight,
  Plus,
  Rocket,
  RotateCcw,
  Search,
  Terminal,
  X,
} from "lucide-react";
import { CONNECT_AGENTS_EVENT } from "../lib/agentConnect";
import {
  closeActivePane,
  createAgentWorkstream,
  createAgentWorkstreamRunId,
  createNewTab,
  createTerminalTab,
  currentAgentWorkstreamCwd,
  resetPersistedWorkspace,
  splitActivePane,
  splitActivePreviewPane,
  useWorkspaceStore,
} from "../stores/workspace";
import { getAllLeafIds } from "../lib/splitUtils";
import { headerProjectLabel, pathTail, projectNameFor, projectRootFor } from "../lib/projectDisplay";
import { terminalHasKeyboardFocus } from "../lib/terminalFocus";
import { checkAgentProvider } from "../lib/agentProviders";
import { promptWorkstreamIsolation, promptWorkstreamLaunchProfile, resolveWorkstreamOpsContext } from "../lib/workstreamOpsContext";
import type { AgentProvider } from "../lib/types";
import { GamificationPanel } from "./GamificationPanel";
import { copyCockpitPaneDetails } from "../lib/cockpitSnapshot";

const styles: Record<string, CSSProperties> = {
  header: {
    height: "var(--commandbar-height)",
    flexShrink: 0,
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    gap: 4,
    padding: "0 12px",
    background: "var(--surface-chrome)",
    borderBottom: "1px solid var(--border-default)",
    position: "relative",
  },
  contextCrumb: {
    position: "absolute",
    left: 12,
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "0 10px",
    maxWidth: "min(280px, calc(50vw - 340px))",
    minWidth: 0,
    overflow: "hidden",
    fontSize: 13,
    color: "var(--text-secondary)",
    whiteSpace: "nowrap",
  },
  contextCrumbName: {
    color: "var(--text-primary)",
    fontWeight: 500,
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  contextCrumbPath: {
    color: "var(--text-secondary)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    opacity: 0.8,
  },
  search: {
    width: "min(440px, 100%)",
    minWidth: 0,
    height: 32,
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "0 8px 0 12px",
    border: "1px solid var(--border-default)",
    borderRadius: 10,
    background: "transparent",
    color: "var(--text-tertiary)",
    fontSize: 13,
    transition: "background var(--motion-fast), border-color var(--motion-fast)",
  },
  searchActive: {
    borderColor: "var(--border-strong)",
  },
  projectTabs: {
    width: "100%",
    minWidth: 0,
    height: 30,
    display: "flex",
    alignItems: "center",
    gap: 4,
    padding: 3,
    border: "1px solid transparent",
    borderRadius: "var(--radius-md)",
    background: "var(--surface-rail)",
    overflowX: "auto",
    overflowY: "hidden",
    scrollbarWidth: "none",
  },
  projectTab: {
    minWidth: 0,
    maxWidth: 118,
    height: 22,
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    padding: "0 6px",
    border: "1px solid transparent",
    borderRadius: "var(--radius-sm)",
    background: "transparent",
    color: "var(--text-primary)",
    fontFamily: "var(--font-ui)",
    fontSize: 11,
    cursor: "pointer",
    flexShrink: 0,
  },
  projectTabActive: {
    borderColor: "var(--border-focus)",
    background: "var(--command-chip-active-bg)",
    color: "var(--accent-live)",
  },
  projectTabLabel: {
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontWeight: 500,
  },
  projectTabCount: {
    minWidth: 16,
    height: 16,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "0 4px",
    border: "1px solid transparent",
    borderRadius: "var(--radius-sm)",
    color: "var(--text-secondary)",
    fontSize: 11,
    flexShrink: 0,
  },
  projectCreateButton: {
    width: 24,
    height: 22,
    display: "grid",
    placeItems: "center",
    border: "1px solid transparent",
    borderRadius: "var(--radius-sm)",
    background: "var(--surface-wash)",
    color: "var(--accent-live)",
    cursor: "pointer",
    padding: 0,
    flexShrink: 0,
  },
  projectMenu: {
    position: "fixed",
    top: 38,
    left: "max(48px, calc(50vw - 345px))",
    width: 342,
    maxHeight: 420,
    overflow: "auto",
    padding: 5,
    border: "1px solid var(--border-strong)",
    borderRadius: "var(--radius-md)",
    background: "var(--surface-raised)",
    boxShadow: "var(--elev-menu)",
    zIndex: 60,
    animation: "workbench-popover-in var(--motion-med)",
  },
  projectMenuRow: {
    width: "100%",
    minHeight: 44,
    display: "grid",
    gridTemplateColumns: "24px minmax(0, 1fr) auto",
    alignItems: "center",
    gap: 8,
    padding: "6px 8px",
    border: "1px solid transparent",
    borderRadius: "var(--radius-md)",
    background: "transparent",
    color: "var(--text-primary)",
    cursor: "pointer",
    textAlign: "left",
  },
  projectMenuRowActive: {
    borderColor: "var(--border-focus)",
    background: "var(--command-chip-active-bg)",
  },
  commandInput: {
    flex: 1,
    minWidth: 0,
    height: "100%",
    border: "none",
    outline: "none",
    background: "transparent",
    color: "var(--text-primary)",
    fontFamily: "var(--font-ui)",
    fontSize: 13,
  },
  toolbelt: {
    height: 22,
    display: "flex",
    alignItems: "center",
    gap: 3,
    paddingLeft: 4,
    borderLeft: "1px solid var(--border-subtle)",
    flexShrink: 0,
  },
  toolButton: {
    width: 22,
    height: 20,
    display: "grid",
    placeItems: "center",
    border: "1px solid transparent",
    borderRadius: "var(--radius-sm)",
    background: "transparent",
    color: "var(--text-secondary)",
    cursor: "pointer",
    padding: 0,
  },
  activeToolButton: {
    borderColor: "var(--command-chip-active-border)",
    background: "var(--command-chip-active-bg)",
    color: "var(--accent-live)",
  },
  commandShortcut: {
    height: 18,
    display: "flex",
    alignItems: "center",
    padding: "0 6px",
    border: "1px solid var(--border-strong)",
    borderRadius: 5,
    background: "transparent",
    color: "var(--text-secondary)",
    fontFamily: "var(--font-mono)",
    fontSize: 11,
  },
  scopeRow: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    padding: "4px 8px 0",
    marginBottom: 2,
    borderBottom: "1px solid var(--border-subtle)",
  },
  contextRow: {
    display: "flex",
    alignItems: "center",
    gap: 14,
    padding: "6px 12px 6px",
    marginBottom: 2,
    overflow: "hidden",
  },
  contextChip: {
    height: 18,
    maxWidth: 160,
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    padding: 0,
    border: "none",
    borderRadius: 0,
    background: "transparent",
    color: "var(--text-tertiary)",
    fontSize: 12,
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    flexShrink: 1,
  },
  scopeButton: {
    height: 30,
    display: "flex",
    alignItems: "center",
    padding: "0 10px",
    border: "none",
    borderRadius: 0,
    background: "transparent",
    color: "var(--text-secondary)",
    fontFamily: "var(--font-ui)",
    fontSize: 12,
    cursor: "pointer",
    transition: "box-shadow var(--motion-fast), color var(--motion-fast)",
  },
  menuScopeTag: {
    height: 18,
    display: "inline-flex",
    alignItems: "center",
    padding: "0 6px",
    border: "1px solid var(--border-strong)",
    borderRadius: 5,
    color: "var(--text-secondary)",
    fontFamily: "var(--font-mono)",
    fontSize: 11,
    lineHeight: 1,
    background: "transparent",
    flexShrink: 0,
  },
  menuFooter: {
    minHeight: 28,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    padding: "8px 12px 4px",
    marginTop: 4,
    borderTop: "1px solid var(--border-subtle)",
    color: "var(--text-tertiary)",
    fontSize: 12,
  },
  keyHints: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    minWidth: 0,
    overflow: "hidden",
  },
  keyHint: {
    height: 17,
    minWidth: 17,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "0 6px",
    border: "1px solid var(--border-strong)",
    borderRadius: 5,
    background: "transparent",
    color: "var(--text-secondary)",
    fontFamily: "var(--font-mono)",
    fontSize: 11,
    lineHeight: 1,
  },
  resultCount: {
    flexShrink: 0,
    color: "var(--text-tertiary)",
    fontFamily: "var(--font-mono)",
    fontSize: 11,
  },
  menu: {
    position: "absolute",
    left: 16,
    right: 16,
    top: "calc(100% + 8px)",
    width: "auto",
    maxWidth: "none",
    minWidth: 0,
    maxHeight: "min(520px, calc(100vh - 60px))",
    overflowY: "auto",
    overflowX: "hidden",
    padding: "4px 0",
    border: "1px solid var(--border-strong)",
    borderRadius: 12,
    background: "var(--surface-panel)",
    boxShadow: "var(--elev-menu)",
    zIndex: "var(--z-menu)",
    boxSizing: "border-box",
    animation: "workbench-popover-in var(--motion-med)",
  },
  menuRow: {
    minHeight: 40,
    display: "grid",
    gridTemplateColumns: "24px minmax(0, 1fr) auto",
    alignItems: "center",
    gap: 12,
    padding: "0 14px",
    border: "none",
    borderBottom: "1px solid var(--border-subtle)",
    borderRadius: 0,
    color: "var(--text-secondary)",
    cursor: "pointer",
    boxShadow: "none",
    transition: "background var(--motion-fast)",
  },
  menuRowActive: {
    background: "var(--surface-selected)",
    boxShadow: "inset 2px 0 0 var(--accent-fill)",
    color: "var(--text-primary)",
  },
  emptyResult: {
    minHeight: 86,
    display: "grid",
    placeItems: "center",
    padding: "14px 18px",
    color: "var(--text-secondary)",
    fontSize: 12,
    textAlign: "center",
  },
  menuIcon: {
    width: 24,
    height: 24,
    display: "grid",
    placeItems: "center",
    borderRadius: 0,
    background: "transparent",
    color: "var(--text-secondary)",
  },
  menuLabel: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: 13,
    fontWeight: 400,
  },
  menuDetail: {
    marginTop: 2,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-secondary)",
    fontSize: 11,
  },
  searchIcon: {
    color: "var(--text-secondary)",
    display: "grid",
    placeItems: "center",
  },
  searchText: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: "50%",
    background: "var(--accent-live)",
    flexShrink: 0,
  },
  right: {
    gridColumn: "2",
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 10,
    color: "var(--text-secondary)",
    fontSize: 11,
    minWidth: 0,
    zIndex: 1,
  },
  context: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--text-primary)",
    fontSize: "var(--font-size-ui-label)",
    fontWeight: "var(--font-weight-ui-status)",
  },
  stat: {
    color: "var(--text-secondary)",
    whiteSpace: "nowrap",
    fontSize: "var(--font-size-ui-meta)",
    fontWeight: "var(--font-weight-ui-status)",
  },
  live: {
    color: "var(--accent-live)",
    fontSize: "var(--font-size-ui-meta)",
    fontWeight: "var(--font-weight-ui-status)",
  },
};

function normalizeCommand(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

type CommandAction = {
  id: string;
  label: string;
  detail: string;
  keywords: string[];
  scope: "actions" | "sessions" | "files" | "panes" | "launch_configs";
  shortcut?: string;
  Icon: typeof Terminal;
  run: () => void;
};

const COMMAND_SCOPES = [
  { id: "actions", label: "actions", prefix: "actions:" },
  { id: "sessions", label: "sessions", prefix: "sessions:" },
  { id: "files", label: "files", prefix: "files:" },
  { id: "panes", label: "panes", prefix: "panes:" },
  { id: "launch_configs", label: "launch", prefix: "launch_configs:" },
] as const;

function actionMatches(action: CommandAction, query: string) {
  if (!query) return true;
  const scope = COMMAND_SCOPES.find((candidate) => query.startsWith(candidate.prefix));
  if (scope && action.scope !== scope.id) return false;
  const scopedQuery = scope ? normalizeCommand(query.slice(scope.prefix.length)) : query;
  if (!scopedQuery) return true;
  const haystack = normalizeCommand(
    [action.label, action.detail, ...action.keywords].join(" ")
  );
  return haystack.includes(scopedQuery);
}

export function WorkbenchHeader() {
  const tabs = useWorkspaceStore((state) => state.tabs);
  const groups = useWorkspaceStore((state) => state.groups);
  const openFiles = useWorkspaceStore((state) => state.openFiles);
  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const activeGroupFilter = useWorkspaceStore((state) => state.activeGroupFilter);
  const projectRoot = useWorkspaceStore((state) => state.projectRoot);
  const activeTerminalId = useWorkspaceStore((state) => state.activeTerminalId);
  const liveCwds = useWorkspaceStore((state) => state.liveCwds);
  const setWorkspaceMode = useWorkspaceStore((state) => state.setWorkspaceMode);
  const setActiveTab = useWorkspaceStore((state) => state.setActiveTab);
  const switchProject = useWorkspaceStore((state) => state.switchProject);
  const addOpenFile = useWorkspaceStore((state) => state.addOpenFile);
  const updateUiState = useWorkspaceStore((state) => state.updateWorkspaceUiState);
  const workstreamQuestEnabled = useWorkspaceStore(
    (state) => state.workspaceUiState.workstreamQuestEnabled,
  );
  const [newAgentOpen, setNewAgentOpen] = useState(false);
  const closeNewAgent = useCallback(() => setNewAgentOpen(false), []);
  useEffect(() => {
    const open = () => setNewAgentOpen(true);
    window.addEventListener("workspace:new-agent-terminal", open);
    return () => window.removeEventListener("workspace:new-agent-terminal", open);
  }, []);
  const [commandValue, setCommandValue] = useState("");
  const [commandStatus, setCommandStatus] = useState("");
  const [commandOpen, setCommandOpen] = useState(false);
  // TF-075: the command bar must only keep focus when the user asked for it
  // (click, Ctrl+K / Ctrl+Shift+P / Ctrl+; / F6). Any other focus grab (browser
  // default focus at launch, a stray focus request) hands the keyboard back to
  // the active terminal instead of swallowing its keystrokes.
  const commandIntentUntilRef = useRef(0);
  useEffect(() => {
    const markIntent = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const asks =
        event.key === "F6" ||
        (event.ctrlKey && (event.key === ";" || event.code === "Semicolon")) ||
        ((event.ctrlKey || event.metaKey) && key === "k") ||
        (event.ctrlKey && event.shiftKey && key === "p");
      if (asks) commandIntentUntilRef.current = Date.now() + 800;
    };
    window.addEventListener("keydown", markIntent, true);
    return () => window.removeEventListener("keydown", markIntent, true);
  }, []);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [copyStatus, setCopyStatus] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const activeTab = tabs.find((tab) => tab.id === activeTabId);
  const commandQuery = normalizeCommand(commandValue);
  const activePaneCount = activeTab ? getAllLeafIds(activeTab.splitLayout).length : 0;
  const immersiveTerminal = useWorkspaceStore((state) => state.workspaceUiState.immersiveTerminal);
  const toggleImmersiveTerminal = useWorkspaceStore((state) => state.toggleImmersiveTerminal);
  const selectedProjectName = projectNameFor(activeGroupFilter, groups);
  const selectedProjectRoot = projectRootFor(activeGroupFilter, groups, activeTab) ?? projectRoot;
  // The path crumb follows the focused terminal's live cwd (where you actually
  // are after a `cd`/`z`); the project label keeps the project's identity.
  const liveActiveCwd = activeTerminalId ? liveCwds[activeTerminalId] : undefined;
  const crumbRoot = liveActiveCwd ?? selectedProjectRoot;
  const projectLabel = headerProjectLabel({
    groupFilter: activeGroupFilter,
    groups,
    cwd: liveActiveCwd ?? selectedProjectRoot ?? activeTab?.initialCwd,
    projectRoot: selectedProjectRoot,
  });

  const setScopedCommand = useCallback((prefix: string) => {
    setCommandValue(prefix);
    setCommandOpen(true);
    commandIntentUntilRef.current = Date.now() + 800;
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const focusActiveTerminalOnMap = useCallback(() => {
    const store = useWorkspaceStore.getState();
    if (!store.activeTabId) return;
    const node = store.canvasState.nodes.find((candidate) => candidate.terminalTabId === store.activeTabId);
    if (!node) return;
    const zoom = 1;
    const nextX = 445 - (node.x + node.width / 2) * zoom;
    const nextY = 330 - (node.y + node.height / 2) * zoom;
    store.selectCanvasNode(node.id);
    store.updateCanvasViewport({
      zoom,
      x: Math.round(nextX),
      y: Math.round(nextY),
    }, "header-focus");
  }, []);

  const launchAgentWorkstream = useCallback(async (provider: AgentProvider, initialMission = "Supervised workstream") => {
    setCommandStatus(`checking ${provider}`);
    const availability = await checkAgentProvider(provider);
    const mission = window.prompt(`Task for ${availability.label} agent`, initialMission);
    if (mission === null) {
      setCommandStatus("agent launch cancelled");
      return;
    }
    const isolationMode = promptWorkstreamIsolation(availability.label);
    if (isolationMode === null) {
      setCommandStatus("agent launch cancelled");
      return;
    }
    const launchProfile = promptWorkstreamLaunchProfile(availability.label);
    if (launchProfile === null) {
      setCommandStatus("agent launch cancelled");
      return;
    }
    const createdAt = Date.now();
    const runId = createAgentWorkstreamRunId(provider, createdAt);
    const opsContext = await resolveWorkstreamOpsContext(currentAgentWorkstreamCwd(), isolationMode, runId, createdAt);
    createAgentWorkstream(provider, mission, availability, opsContext, launchProfile);
    setWorkspaceMode("canvas");
    updateUiState({ primarySidebarCollapsed: false, primarySidebarPanel: "map" });
    requestAnimationFrame(focusActiveTerminalOnMap);
    setCommandStatus(availability.available ? `${availability.label} agent` : `${availability.label} unavailable`);
  }, [focusActiveTerminalOnMap, setWorkspaceMode, updateUiState]);

  const actions = useMemo<CommandAction[]>(() => {
    const attentionCount = terminalAttentionTargets(tabs).length;
    const baseActions: CommandAction[] = [
      { id: "new-agent-terminal", label: "New agent terminal", detail: "Choose an agent and project folder", keywords: ["agent", "new", "folder", "project"], scope: "actions", shortcut: "Ctrl Alt N", Icon: Bot, run: () => setNewAgentOpen(true) },
      { id: "recent-terminal-next", label: "Next recently used terminal", detail: "Follow your focus history", keywords: ["recent", "next", "terminal"], scope: "actions", shortcut: "Ctrl Alt PageDown", Icon: Terminal, run: () => {recentTerminalCycle.reset();cycleRecentTerminal(1);recentTerminalCycle.reset();} },
      { id: "recent-terminal-previous", label: "Previous recently used terminal", detail: "Follow your focus history backwards", keywords: ["recent", "previous", "terminal"], scope: "actions", shortcut: "Ctrl Alt PageUp", Icon: Terminal, run: () => {recentTerminalCycle.reset();cycleRecentTerminal(-1);recentTerminalCycle.reset();} },
      { id: "attention-terminal-next", label: `Next terminal needing you (${attentionCount})`, detail: "Reported approvals, questions or completed work awaiting review", keywords: ["attention", "approval", "completed", "waiting"], scope: "actions", shortcut: "Ctrl Alt Home", Icon: ListTodo, run: () => { if (!focusNextAttentionTerminal()) setCommandStatus("No reported work needs your attention"); } },
      {
        id: "new-terminal",
        label: "New terminal",
        detail: "Create a linked terminal session",
        keywords: ["new", "session", "shell", "terminal"],
        scope: "actions",
        shortcut: "Ctrl Shift T",
        Icon: Terminal,
        run: () => {
          createNewTab();
          setWorkspaceMode("split");
          setCommandStatus("new terminal");
        },
      },
      {
        id: "new-agent-workstream",
        label: "New agent run",
        detail: "Start a supervised local agent",
        keywords: ["agent", "codex", "claude", "opencode", "workstream", "supervise"],
        scope: "actions",
        Icon: Bot,
        run: () => {
          void launchAgentWorkstream("codex");
        },
      },
      {
        id: "immersive-terminal",
        label: immersiveTerminal.enabled ? "Exit immersive terminal" : "Immersive terminal",
        detail: activeTab ? "Let the active terminal own the viewport" : "No active terminal",
        keywords: ["immersive", "full", "fullscreen", "focus", "tui", "terminal"],
        scope: "actions",
        shortcut: "Ctrl Shift F",
        Icon: Maximize2,
        run: () => {
          if (!activeTab) return;
          toggleImmersiveTerminal(activeTab.id, activeTab.activePaneId);
          setWorkspaceMode("split");
          setCommandStatus(immersiveTerminal.enabled ? "exit immersive" : "immersive terminal");
        },
      },
      {
        id: "show-terminal",
        label: "Show terminal",
        detail: activeTab?.title ?? "Focus the active terminal surface",
        keywords: ["terminal", "split", "shell", "surface"],
        scope: "actions",
        Icon: Terminal,
        run: () => {
          setWorkspaceMode("split");
          setCommandStatus("terminal");
        },
      },
      {
        id: "show-map",
        label: "Show map",
        detail: "Open the strategic operations map",
        keywords: ["map", "canvas", "overview", "operations"],
        scope: "actions",
        Icon: Map,
        run: () => {
          setWorkspaceMode("canvas");
          focusActiveTerminalOnMap();
          updateUiState({ primarySidebarCollapsed: false, primarySidebarPanel: "map" });
          setCommandStatus("map");
        },
      },
      {
        id: "show-tasks",
        label: "Open project board",
        detail: "Open the canonical agent-ops work board",
        keywords: ["tasks", "task board", "kanban", "agent-ops", "queue", "shared"],
        scope: "actions",
        Icon: ListTodo,
        run: () => {
          setWorkspaceMode("tasks");
          setCommandStatus("shared tasks");
        },
      },
      {
        id: "show-files",
        label: "Show files",
        detail: "Open the file explorer panel",
        keywords: ["files", "file", "explorer", "tree"],
        scope: "actions",
        Icon: FolderTree,
        run: () => {
          updateUiState({
            fileExplorerCollapsed: false,
          });
          setCommandStatus("files");
        },
      },
      {
        id: "show-sessions",
        label: "Show sessions",
        detail: "Open the sessions panel",
        keywords: ["sessions", "session list", "terminals"],
        scope: "actions",
        Icon: ListTree,
        run: () => {
          updateUiState({ primarySidebarCollapsed: false, primarySidebarPanel: "sessions" });
          setCommandStatus("sessions");
        },
      },
      {
        id: "show-links",
        label: "Monitor Git work",
        detail: "See whether agent work is under control and ready to combine",
        keywords: ["git", "work", "branches", "worktrees", "merge", "combine", "monitor"],
        scope: "actions",
        Icon: GitBranch,
        run: () => {
          setWorkspaceMode("graph");
          setCommandStatus("git monitor");
        },
      },
      {
        id: "show-preview",
        label: "Show preview",
        detail: "Open an in-app localhost site preview",
        keywords: ["preview", "localhost", "browser", "site", "web", "app"],
        scope: "actions",
        Icon: Globe,
        run: () => {
          const opened = splitActivePreviewPane();
          setCommandStatus(opened ? "preview" : "no preview port");
        },
      },
      {
        id: "preview-localhost-3000",
        label: "Preview localhost:3000",
        detail: "Open http://127.0.0.1:3000 inside TermFleet",
        keywords: ["preview", "localhost", "3000", "next"],
        scope: "actions",
        Icon: Globe,
        run: () => {
          splitActivePreviewPane("http://127.0.0.1:3000");
          setCommandStatus("preview :3000");
        },
      },
      {
        id: "preview-localhost-5173",
        label: "Preview localhost:5173",
        detail: "Open http://127.0.0.1:5173 inside TermFleet",
        keywords: ["preview", "localhost", "5173", "vite"],
        scope: "actions",
        Icon: Globe,
        run: () => {
          splitActivePreviewPane("http://127.0.0.1:5173");
          setCommandStatus("preview :5173");
        },
      },
      {
        id: "split-right",
        label: "Split right",
        detail: "Split the active pane side by side",
        keywords: ["split", "right", "horizontal", "pane"],
        scope: "actions",
        shortcut: "Ctrl Shift E",
        Icon: PanelRight,
        run: () => {
          splitActivePane("horizontal");
          setWorkspaceMode("split");
          setCommandStatus("split right");
        },
      },
      {
        id: "split-down",
        label: "Split down",
        detail: "Split the active pane vertically",
        keywords: ["split", "down", "vertical", "pane"],
        scope: "actions",
        shortcut: "Ctrl Shift O",
        Icon: PanelBottom,
        run: () => {
          splitActivePane("vertical");
          setWorkspaceMode("split");
          setCommandStatus("split down");
        },
      },
      {
        id: "close-pane",
        label: "Close pane",
        detail: "Close the active pane or session",
        keywords: ["close", "remove", "pane"],
        scope: "actions",
        shortcut: "Ctrl Shift W",
        Icon: X,
        run: () => {
          closeActivePane();
          setCommandStatus("close pane");
        },
      },
      {
        id: "connect-agents",
        label: "Connect agents",
        detail: "Let Claude Code, Codex, and OpenCode report their task and status",
        keywords: ["connect", "agents", "claude", "codex", "opencode", "hooks", "status"],
        scope: "actions",
        Icon: Bot,
        run: () => {
          window.dispatchEvent(new Event(CONNECT_AGENTS_EVENT));
          setCommandStatus("connecting agents");
        },
      },
      {
        id: "toggle-workstream-quest",
        label: workstreamQuestEnabled ? "Hide Workstream Quest" : "Show Workstream Quest",
        detail: "Experimental focus timer and quests",
        keywords: ["quest", "workstream", "game", "timer", "experimental"],
        scope: "actions",
        Icon: CirclePlay,
        run: () => {
          updateUiState({ workstreamQuestEnabled: !workstreamQuestEnabled });
          setCommandStatus(workstreamQuestEnabled ? "quest hidden" : "quest shown");
        },
      },
      {
        id: "reset-layout",
        label: "Reset layout",
        detail: "Clear persisted workspace state and reload",
        keywords: ["reset", "layout", "workspace", "state"],
        scope: "actions",
        Icon: RotateCcw,
        run: () => {
          resetPersistedWorkspace();
          window.location.reload();
        },
      },
    ];

    const sessionActions = tabs.map<CommandAction>((tab) => ({
      id: `session-${tab.id}`,
      label: `Open ${tab.title}`,
      detail: tab.initialCwd ?? "interactive shell",
      keywords: ["open", "switch", "session", "terminal", tab.title, tab.initialCwd ?? ""],
      scope: "sessions",
      Icon: Terminal,
      run: () => {
        switchProject(tab.groupId);
        setActiveTab(tab.id);
        setWorkspaceMode("split");
        setCommandStatus(tab.title);
      },
    }));

    const paneActions = activeTab
      ? getAllLeafIds(activeTab.splitLayout).map<CommandAction>((paneId, index) => ({
          id: `pane-${paneId}`,
          label: `Focus pane ${index + 1}`,
          detail: activeTab.title,
          keywords: ["focus", "pane", "terminal", `${index + 1}`],
          scope: "panes",
          Icon: Search,
          run: () => {
            useWorkspaceStore.getState().setActivePane(activeTab.id, paneId);
            setWorkspaceMode("split");
            setCommandStatus(`pane ${index + 1}`);
          },
        }))
      : [];

    const launchActions: CommandAction[] = [
      {
        id: "launch-codex-workstream",
        label: "Launch Codex agent",
        detail: "Start a supervised Codex run in this project",
        keywords: ["launch", "config", "agent", "codex", "workstream", projectLabel, activeTab?.initialCwd ?? ""],
        scope: "launch_configs",
        Icon: Bot,
        run: () => {
          void launchAgentWorkstream("codex");
        },
      },
      {
        id: "launch-claude-workstream",
        label: "Launch Claude agent",
        detail: "Start a supervised Claude Code run in this project",
        keywords: ["launch", "config", "agent", "claude", "workstream", projectLabel, activeTab?.initialCwd ?? ""],
        scope: "launch_configs",
        Icon: Bot,
        run: () => {
          void launchAgentWorkstream("claude");
        },
      },
      {
        id: "launch-project-shell",
        label: `Launch ${projectLabel} shell`,
        detail: activeTab?.initialCwd ?? "Open a fresh project terminal",
        keywords: ["launch", "config", "project", "shell", "terminal", projectLabel, activeTab?.initialCwd ?? ""],
        scope: "launch_configs",
        shortcut: "launch_configs:",
        Icon: Rocket,
        run: () => {
          createTerminalTab(activeTab?.initialCwd);
          setWorkspaceMode("split");
          setCommandStatus(`${projectLabel} shell`);
        },
      },
      {
        id: "launch-clean-terminal",
        label: "Launch clean terminal",
        detail: "Create a new session from the active terminal context",
        keywords: ["launch", "config", "clean", "new", "session", "terminal"],
        scope: "launch_configs",
        Icon: Terminal,
        run: () => {
          createNewTab();
          setWorkspaceMode("split");
          setCommandStatus("clean terminal");
        },
      },
      {
        id: "launch-split-workbench",
        label: "Launch split workbench",
        detail: "Open a side-by-side pane from the active terminal",
        keywords: ["launch", "config", "split", "workbench", "pane", "side by side"],
        scope: "launch_configs",
        Icon: PanelRight,
        run: () => {
          splitActivePane("horizontal");
          setWorkspaceMode("split");
          setCommandStatus("split workbench");
        },
      },
    ];

    const fileActions = openFiles.map<CommandAction>((file) => ({
      id: `file-${file.path}`,
      label: `Open ${file.name}`,
      detail: file.path,
      keywords: ["open", "file", "search", file.name, file.path],
      scope: "files",
      Icon: FileText,
      run: () => {
        addOpenFile(file);
        updateUiState({
          fileExplorerCollapsed: false,
        });
        setCommandStatus(file.name);
      },
    }));

    return [...baseActions, ...sessionActions, ...paneActions, ...launchActions, ...fileActions];
  }, [activeTab, addOpenFile, focusActiveTerminalOnMap, immersiveTerminal.enabled, launchAgentWorkstream, openFiles, projectLabel, setActiveTab, setWorkspaceMode, switchProject, tabs, toggleImmersiveTerminal, updateUiState, workstreamQuestEnabled]);

  const visibleActions = useMemo(() => {
    return actions.filter((action) => actionMatches(action, commandQuery)).slice(0, 9);
  }, [actions, commandQuery]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [commandQuery]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const key = event.key.toLowerCase();
      const opensGitMonitor = event.ctrlKey && event.altKey && key === "g";
      if (opensGitMonitor) {
        event.preventDefault();
        event.stopPropagation();
        setWorkspaceMode("graph");
        setCommandStatus("git monitor");
        return;
      }
      // A focused terminal owns the keyboard — let zellij/vim/the shell have every
      // key (Ctrl+K, Ctrl+Shift+P/T included) instead of opening the command bar.
      if (terminalHasKeyboardFocus()) return;
      const opensPrimaryPalette = (event.ctrlKey || event.metaKey) && key === "k";
      const opensTerminalPalette = event.ctrlKey && event.shiftKey && key === "p";
      const createsNewTerminal = event.ctrlKey && event.shiftKey && key === "t";
      const togglesImmersiveTerminal = event.ctrlKey && event.shiftKey && key === "f";
      if (togglesImmersiveTerminal) {
        const active = useWorkspaceStore.getState().getActiveTab();
        if (active) {
          event.preventDefault();
          event.stopPropagation();
          useWorkspaceStore.getState().toggleImmersiveTerminal(active.id, active.activePaneId);
          setCommandStatus("immersive terminal");
        }
        return;
      }
      if (opensPrimaryPalette || opensTerminalPalette) {
        event.preventDefault();
        event.stopPropagation();
        inputRef.current?.focus();
        setCommandOpen(true);
      }
      if (createsNewTerminal) {
        event.preventDefault();
        event.stopPropagation();
        createNewTab();
        setWorkspaceMode("split");
        setCommandStatus("new terminal");
      }
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [setWorkspaceMode]);

  const executeAction = (action: CommandAction | undefined) => {
    if (!action) {
      setCommandStatus(commandValue.trim() ? "no command" : "");
      return;
    }

    action.run();
    setCommandValue("");
    setCommandOpen(false);
    inputRef.current?.blur();
  };

  const copyPaneDetails = async () => {
    try {
      const count = await copyCockpitPaneDetails();
      setCopyStatus(`${count} pane${count === 1 ? "" : "s"} copied`);
      window.setTimeout(() => setCopyStatus(""), 2400);
    } catch {
      setCopyStatus("copy unavailable");
    }
  };


  return (
    <header className="workbench-header" style={styles.header}>
      {newAgentOpen && <NewAgentTerminalDialog onClose={closeNewAgent} />}
      <span
        className="workbench-header-context"
        style={styles.contextCrumb}
        title={crumbRoot ?? "No project selected"}
      >
        <FolderTree size={15} strokeWidth={1.8} color="var(--text-secondary)" />
        <span style={styles.contextCrumbName}>{projectLabel}</span>
        {crumbRoot && (
          <span className="sr-only" style={styles.contextCrumbPath}>{pathTail(crumbRoot)}</span>
        )}
      </span>
      <div
        className="workbench-command-search"
        style={{ ...styles.search, ...(commandOpen ? styles.searchActive : null) }}
        onPointerDownCapture={() => {
          commandIntentUntilRef.current = Date.now() + 800;
        }}
      >
        <span style={styles.searchIcon} aria-hidden="true">
          {commandOpen ? (
            <span className="workbench-command-prompt">›</span>
          ) : (
            <Search size={15} strokeWidth={1.8} />
          )}
        </span>
        <input
          ref={inputRef}
          style={styles.commandInput}
          value={commandValue}
          placeholder={commandStatus || "Search or run anything"}
          aria-label="Workspace command"
          onFocus={(event) => {
            if (Date.now() > commandIntentUntilRef.current) {
              const activeId = useWorkspaceStore.getState().activeTerminalId;
              const terminalInput = activeId
                ? document.querySelector<HTMLTextAreaElement>(
                    `.terminal-canvas-input[data-terminal-session-id="${CSS.escape(activeId)}"]`,
                  )
                : null;
              if (terminalInput) {
                terminalInput.focus({ preventScroll: true });
              } else {
                event.currentTarget.blur();
              }
              return;
            }
            setCommandOpen(true);
          }}
          onBlur={() => window.setTimeout(() => setCommandOpen(false), 120)}
          onChange={(event) => {
            setCommandValue(event.target.value);
            setCommandOpen(true);
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") {
              event.preventDefault();
              executeAction(visibleActions[selectedIndex] ?? visibleActions[0]);
            }
            if (event.key === "Escape") {
              setCommandValue("");
              setCommandStatus("");
              setCommandOpen(false);
              inputRef.current?.blur();
            }
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setCommandOpen(true);
              setSelectedIndex((index) => Math.min(index + 1, Math.max(visibleActions.length - 1, 0)));
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              setSelectedIndex((index) => Math.max(index - 1, 0));
            }
          }}
        />
        <span className="workbench-command-shortcut" style={styles.commandShortcut}>Ctrl K</span>
      </div>
      <button
        type="button"
        className="workbench-copy-pane-details workbench-new-agent workbench-icon-button"
        title="New agent (Ctrl Alt N)"
        aria-label="New agent"
        onClick={() => setNewAgentOpen(true)}
      >
        <Plus size={18} strokeWidth={1.7} />
      </button>
      <button
        type="button"
        className="workbench-copy-pane-details workbench-icon-button"
        title={copyStatus || "Copy panes: details from every visible pane"}
        aria-label="Copy details from every visible pane"
        data-copy-status={copyStatus ? "shown" : undefined}
        onClick={() => void copyPaneDetails()}
      >
        <Copy size={16} strokeWidth={1.7} />
        {copyStatus && <span className="workbench-copy-status" aria-live="polite">{copyStatus}</span>}
      </button>
      {workstreamQuestEnabled && <GamificationPanel />}
      {commandOpen && (
        <div className="workbench-command-menu" style={styles.menu}>
          <div style={styles.scopeRow}>
            {COMMAND_SCOPES.map((scope) => {
              const active = commandQuery.startsWith(scope.prefix);
              return (
                <button
                  key={scope.id}
                  type="button"
                  style={{
                    ...styles.scopeButton,
                    boxShadow: active ? "inset 0 -2px 0 var(--accent-fill)" : "none",
                    color: active ? "var(--text-primary)" : "var(--text-secondary)",
                  }}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    setScopedCommand(scope.prefix);
                  }}
                >
                  {scope.label}
                </button>
              );
            })}
          </div>
          <div style={styles.contextRow} aria-label="Input context">
            <span style={styles.contextChip} title={activeTab?.title ?? "No active session"}>
              <Terminal size={11} strokeWidth={1.8} />
              {activeTab?.title ?? "no session"}
            </span>
            <span style={styles.contextChip} title={selectedProjectRoot ?? "Workspace"}>
              <FolderTree size={11} strokeWidth={1.8} />
              {selectedProjectName}
            </span>
            <span style={styles.contextChip} title="Active pane count">
              <PanelRight size={11} strokeWidth={1.8} />
              <span className="workbench-mono">{activePaneCount}</span> panes
            </span>
            <span style={styles.contextChip} title="Open file context">
              <AtSign size={11} strokeWidth={1.8} />
              <span className="workbench-mono">{openFiles.length}</span> files
            </span>
          </div>
          {visibleActions.length === 0 && (
            <div style={styles.emptyResult}>
              No matching entries.
            </div>
          )}
          {visibleActions.map((action, index) => {
            const active = index === selectedIndex;
            const Icon = action.Icon;
            return (
              <div
                key={action.id}
                className="workbench-command-result"
                style={{ "--result-index": index } as CSSProperties}
                data-active={active ? "true" : "false"}
              >
                <div
                  style={{
                    ...styles.menuRow,
                    ...(active ? styles.menuRowActive : null),
                  }}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    executeAction(action);
                  }}
                  onMouseEnter={() => setSelectedIndex(index)}
                  title={action.detail}
                >
                  <span style={{ ...styles.menuIcon, ...(active ? { color: "var(--text-primary)" } : null) }}>
                    <Icon size={16} strokeWidth={1.8} />
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <div style={{ ...styles.menuLabel, ...(active ? { fontWeight: 500 } : null) }}>{action.label}</div>
                    <div className="sr-only">{action.detail}</div>
                  </span>
                  <span style={styles.menuScopeTag}>{action.shortcut ?? action.scope}</span>
                </div>
              </div>
            );
          })}
          <div style={styles.menuFooter}>
            <div style={styles.keyHints}>
              <span style={styles.keyHint} title="Move up and down">↑↓</span>
              <span className="sr-only">navigate</span>
              <span style={styles.keyHint} title="Run the selected entry">Enter</span>
              <span className="sr-only">run</span>
              <span style={styles.keyHint} title="Close">Esc</span>
              <span className="sr-only">close</span>
            </div>
            <span style={styles.resultCount}>
              {visibleActions.length === 0 ? "0 results" : `${selectedIndex + 1}/${visibleActions.length}`}
            </span>
          </div>
        </div>
      )}
    </header>
  );
}
