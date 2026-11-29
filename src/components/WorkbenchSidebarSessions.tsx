import {
ArrowsClockwise,
CaretDown,
CaretRight,
FolderOpen,
MagnifyingGlass,
MapTrifold,
Plus,
TerminalWindow,
Trash,
X
} from "@phosphor-icons/react";
import {
useEffect,
useMemo,
useRef,
useState
} from "react";
import { agentProviderIdentity } from "../lib/agentProviderIdentity";
import { checkAgentProvider } from "../lib/agentProviders";
import { formatAgentReconnectResult } from "../lib/agentReconnect";
import { reconnectSavedAgentPanes } from "../lib/agentReconnectRuntime";
import { attentionToAgentState } from "../lib/agentState";
import {
handoffMemoryPromptForWorkstream,
isActiveAgentWorkstream,
isAuthRetryableAgentWorkstream,
isCleanupRequestableAgentWorkstream,
isRestartableAgentWorkstream,
isReviewItemCloseoutReady,
proofRequestPromptForWorkstream,
statusCheckPromptForWorkstream,
summarizeAgentLane
} from "../lib/agentWorkstreamLane";
import { isDeclaredOnlyPane,presentPaneTask } from '../lib/paneContextPresentation';
import {
pathTail,
projectNameFor
} from "../lib/projectDisplay";
import {
buildProjectSidebarModel,
type ProjectSidebarItem,
} from "../lib/projectSidebarModel";
import { paneBadgeAttention } from "../lib/sessionStatus";
import { badgeForAttention } from "../lib/terminalAttention";
import { existingTerminalTopicLabel,terminalTopic,terminalTopicDetails } from '../lib/terminalTopic';
import type {
Tab
} from "../lib/types";
import {
promptWorkstreamIsolation,
promptWorkstreamLaunchProfile,
resolveWorkstreamOpsContext
} from "../lib/workstreamOpsContext";
import {
createAgentWorkstream,
createAgentWorkstreamRunId,
createNewTab,
currentAgentWorkstreamCwd,
liveTerminalTabs,
recoverySessionReviewKey,
recoverySessionsForReview,
useWorkspaceStore,
} from "../stores/workspace";
import { StatusDot } from "../ui";
import { AgentProviderIdentity,TerminalSignifier } from "./AgentProviderIdentity";
import { BotsSidebarSection } from "./BotsSidebarSection";
import { FolderPicker } from "./FolderPicker";
import './MapUtilities.css';
import { NewTerminalLaunchMenu } from "./WorkbenchSidebarMenus";
import { TerminalAvatar } from "./WorkbenchSidebarRail";
import { WorkbenchSidebarSessionsAgentLane } from "./WorkbenchSidebarSessionsAgentLane";
import {
recoverySessionLabel,
terminalForTab
} from "./workbenchSidebarHelpers";
import { styles } from "./workbenchSidebarStyles";
// The "Agent runs" counter panels were removed as noise (owner, 2026-10-10).
import { ProjectRailRow,SHOW_AGENT_RUN_COUNTERS,sidebarHeaderForTerminal } from "./WorkbenchSidebarShared";

export function SessionsPanel({
  onOpenTerminalMenu,
  onOpenProjectMenu,
}: {
  onOpenTerminalMenu: (event: React.MouseEvent, tab: Tab) => void;
  onOpenProjectMenu: (
    event: React.MouseEvent,
    project: { id: string; name: string; emoji?: string },
  ) => void;
}) {
  const tabs = useWorkspaceStore((state) => state.tabs);
  const groups = useWorkspaceStore((state) => state.groups);
  const pinnedProjects = useWorkspaceStore((state) => state.pinnedProjects);
  const activeGroupFilter = useWorkspaceStore(
    (state) => state.activeGroupFilter,
  );
  const projectRoot = useWorkspaceStore((state) => state.projectRoot);
  const liveCwds = useWorkspaceStore((state) => state.liveCwds);
  const liveSessionIds = useWorkspaceStore((state) => state.liveSessionIds);
  const liveGitRoots = useWorkspaceStore((state) => state.liveGitRoots);
  const recoverySessions = useWorkspaceStore((state) => state.recoverySessions);
  const dismissedRecoverySessionKeys = useWorkspaceStore((state) => state.dismissedRecoverySessionKeys);
  const activeTabId = useWorkspaceStore((state) => state.activeTabId);
  const canvasState = useWorkspaceStore((state) => state.canvasState);
  const addTab = useWorkspaceStore((state) => state.addTab);
  const addGroup = useWorkspaceStore((state) => state.addGroup);
  const switchProject = useWorkspaceStore((state) => state.switchProject);
  const setActiveTab = useWorkspaceStore((state) => state.setActiveTab);
  const setWorkspaceMode = useWorkspaceStore((state) => state.setWorkspaceMode);
  const selectCanvasNode = useWorkspaceStore((state) => state.selectCanvasNode);
  const updateCanvasViewport = useWorkspaceStore(
    (state) => state.updateCanvasViewport,
  );
  const addCanvasNode = useWorkspaceStore((state) => state.addCanvasNode);
  const closeTerminalSession = useWorkspaceStore(
    (state) => state.closeTerminalSession,
  );
  const restoreRecoverySession = useWorkspaceStore(
    (state) => state.restoreRecoverySession,
  );
  const dismissRecoverySessions = useWorkspaceStore((state) => state.dismissRecoverySessions);
  const pinProject = useWorkspaceStore((state) => state.pinProject);
  const unpinProject = useWorkspaceStore((state) => state.unpinProject);
  const updateWorkspaceUiState = useWorkspaceStore(
    (state) => state.updateWorkspaceUiState,
  );
  const expandedProjectSections = useWorkspaceStore(
    (state) => state.workspaceUiState.projectSidebarExpandedSections,
  );
  const [showLauncher, setShowLauncher] = useState(false);
  const [newTerminalMenu, setNewTerminalMenu] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [projectName, setProjectName] = useState("");
  const [projectPath, setProjectPath] = useState(projectRoot ?? "");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [projectBrowserOpen, setProjectBrowserOpen] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [projectSearchOpen, setProjectSearchOpen] = useState(false);
  const [projectQuery, setProjectQuery] = useState("");
  const [reconnectingAgents, setReconnectingAgents] = useState(false);
  const [reconnectAgentsStatus, setReconnectAgentsStatus] = useState("");
  const reconnectDisposedRef = useRef(false);
  useEffect(() => {
    reconnectDisposedRef.current = false;
    return () => {
      reconnectDisposedRef.current = true;
    };
  }, []);
  const liveTabs = useMemo(
    () => liveTerminalTabs(tabs, liveSessionIds),
    [liveSessionIds, tabs],
  );
  const visibleTabs =
    activeGroupFilter === null
      ? liveTabs
      : liveTabs.filter((tab) => tab.groupId === activeGroupFilter);
  const recoverySessionsForDisplay = useMemo(
    () => recoverySessionsForReview(recoverySessions, liveTabs, dismissedRecoverySessionKeys),
    [dismissedRecoverySessionKeys, liveTabs, recoverySessions],
  );
  const activeProjectName = projectNameFor(activeGroupFilter, groups);
  const activeProjectRoot =
    activeGroupFilter !== null
      ? (groups.find((group) => group.id === activeGroupFilter)?.projectRoot ??
        null)
      : null;
  const reconnectPaneIds = useMemo(
    () => {
      const intentionallyClosed = new Set(
        recoverySessions
          .filter((session) => session.lifecycle === "intentional-kill")
          .map((session) => session.id),
      );
      return tabs.flatMap((tab) =>
        tab.terminals
          .map((terminal) => terminal.id)
          .filter((paneId) => !intentionallyClosed.has(paneId)),
      );
    },
    [recoverySessions, tabs],
  );
  const hasTauriRuntime =
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>);

  async function reconnectAgentPanes() {
    if (
      reconnectDisposedRef.current ||
      reconnectingAgents ||
      !hasTauriRuntime
    )
      return;
    setReconnectingAgents(true);
    setReconnectAgentsStatus("Checking saved conversations…");
    try {
      const intentionallyClosed = recoverySessions
        .filter((session) => session.lifecycle === "intentional-kill")
        .map((session) => session.id);
      const result = await reconnectSavedAgentPanes(
        tabs,
        intentionallyClosed,
        useWorkspaceStore.getState().closedProviderSessionIds,
      );
      if (reconnectDisposedRef.current) return;
      setReconnectAgentsStatus(formatAgentReconnectResult(result));
    } catch (error) {
      if (reconnectDisposedRef.current) return;
      setReconnectAgentsStatus(
        error instanceof Error ? error.message : "Reconnect failed",
      );
    } finally {
      if (reconnectDisposedRef.current) return;
      setReconnectingAgents(false);
    }
  }

  const hasProjects = groups.length > 0;
  const projectModel = useMemo(
    () =>
      buildProjectSidebarModel({
        groups,
        tabs,
        activeGroupFilter,
        pinnedProjects,
        query: projectQuery,
      }),
    [activeGroupFilter, groups, pinnedProjects, projectQuery, tabs],
  );
  const agentLane = summarizeAgentLane(visibleTabs);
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
  const queueAgentLaneStatusSweep = () => {
    if (activeAgentWorkstreams.length === 0) return;
    const store = useWorkspaceStore.getState();
    for (const { tab, workstream } of activeAgentWorkstreams) {
      store.queueWorkstreamInput(
        tab.id,
        statusCheckPromptForWorkstream(workstream),
        {
          source: "mission-control",
          label: "Status sweep",
        },
      );
    }
    focusTabOnMap(activeAgentWorkstreams[0].tab);
  };
  const interruptActiveAgentFleet = () => {
    if (activeAgentWorkstreams.length === 0) return;
    const store = useWorkspaceStore.getState();
    void Promise.all(
      activeAgentWorkstreams.map(({ tab }) =>
        store.interruptWorkstream(tab.id),
      ),
    );
    focusTabOnMap(activeAgentWorkstreams[0].tab);
  };
  const restartRecoveryAgentFleet = () => {
    if (restartableAgentWorkstreams.length === 0) return;
    const store = useWorkspaceStore.getState();
    void Promise.all(
      restartableAgentWorkstreams.map(({ tab }) =>
        store.restartWorkstream(tab.id, {
          source: "mission-control",
          label: "Restart recovery",
        }),
      ),
    );
    focusTabOnMap(restartableAgentWorkstreams[0].tab);
  };
  const retryAuthAgentFleet = () => {
    if (authRetryableAgentWorkstreams.length === 0) return;
    const store = useWorkspaceStore.getState();
    void Promise.all(
      authRetryableAgentWorkstreams.map(({ tab }) =>
        store.restartWorkstream(tab.id, {
          source: "mission-control",
          label: "Retry auth",
        }),
      ),
    );
    focusTabOnMap(authRetryableAgentWorkstreams[0].tab);
  };
  const requestCleanupFromAgentFleet = () => {
    if (cleanupRequestableAgentWorkstreams.length === 0) return;
    const store = useWorkspaceStore.getState();
    for (const { tab } of cleanupRequestableAgentWorkstreams) {
      store.requestWorktreeCleanup(tab.id, {
        source: "mission-control",
        label: "Request cleanup",
      });
    }
    focusTabOnMap(cleanupRequestableAgentWorkstreams[0].tab);
  };
  const reviewReadyAgentCloseouts = () => {
    if (closeoutReadyReviewItems.length === 0) return;
    const store = useWorkspaceStore.getState();
    for (const item of closeoutReadyReviewItems) {
      store.reviewWorkstream(item.tabId, {
        source: "mission-control",
        label: "Review",
      });
    }
    const firstTab = visibleTabs.find(
      (tab) => tab.id === closeoutReadyReviewItems[0].tabId,
    );
    if (firstTab) focusTabOnMap(firstTab);
  };
  const requestProofFromAgentFleet = () => {
    const targets = proofRequestItems
      .map((item) => visibleTabs.find((tab) => tab.id === item.tabId))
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
    focusTabOnMap(targets[0]);
  };
  const requestMemoryFromAgentFleet = () => {
    const targets = memoryRequestItems
      .map((item) => visibleTabs.find((tab) => tab.id === item.tabId))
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
    focusTabOnMap(targets[0]);
  };
  const requestRiskMitigationFromAgentFleet = () => {
    const targets = riskMitigationItems
      .map((item) => ({
        item,
        tab: visibleTabs.find((tab) => tab.id === item.tabId),
      }))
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
    focusTabOnMap(targets[0].tab);
  };

  useEffect(() => {
    if (projectRoot) {
      setProjectPath(projectRoot);
      return;
    }
    if (!showLauncher) setProjectPath("");
  }, [projectRoot, showLauncher]);

  // Apply a folder chosen in the themed in-app picker to the launcher fields.
  const applyPickedPath = (selected: string) => {
    setProjectPath(selected);
    if (!projectName.trim()) {
      setProjectName(selected.split("/").filter(Boolean).pop() ?? selected);
    }
    setPickerOpen(false);
  };

  const openProjectLauncher = () => {
    setShowLauncher(true);
    setPickerOpen(true);
  };

  const createProjectSession = () => {
    const cwd = projectPath.trim();
    if (!cwd) {
      // Nothing chosen yet — open the picker instead of failing silently.
      setPickerOpen(true);
      return;
    }

    const name =
      projectName.trim() || cwd.split("/").filter(Boolean).pop() || "Project";
    const groupId = addGroup(name, undefined, cwd);
    addTab({
      title: name,
      emoji: "\u{1F4C1}",
      initialCwd: cwd,
      groupId,
    });
    switchProject(groupId);
    setWorkspaceMode("split");
    setShowLauncher(false);
    setProjectName("");
  };

  useEffect(() => {
    function openLauncherFromHeader() {
      setShowLauncher(true);
      setProjectPath(projectRoot ?? "");
      setWorkspaceMode("split");
    }
    window.addEventListener(
      "terminal-workspace:open-project-launcher",
      openLauncherFromHeader,
    );
    return () =>
      window.removeEventListener(
        "terminal-workspace:open-project-launcher",
        openLauncherFromHeader,
      );
  }, [projectRoot, setWorkspaceMode]);

  const focusTabOnMap = (tab: Tab) => {
    const terminalNodeCount = canvasState.nodes.filter(
      (candidate) => candidate.type === "terminal",
    ).length;
    const node = canvasState.nodes.find(
      (candidate) => candidate.terminalTabId === tab.id,
    ) ?? {
      id: `terminal-map-${tab.id}`,
      type: "terminal" as const,
      title: tab.title,
      x: 120 + (terminalNodeCount % 3) * 1260,
      y: 100 + Math.floor(terminalNodeCount / 3) * 800,
      width: 1180,
      height: 720,
      terminalTabId: tab.id,
      terminalCwd: tab.initialCwd,
    };
    setActiveTab(tab.id);
    setWorkspaceMode("canvas");
    if (!canvasState.nodes.some((candidate) => candidate.id === node.id)) {
      addCanvasNode(node);
    }
    const zoom = 1;
    const nextX = 445 - (node.x + node.width / 2) * zoom;
    const nextY = 330 - (node.y + node.height / 2) * zoom;
    selectCanvasNode(node.id);
    updateCanvasViewport({
      zoom,
      x: Math.round(nextX),
      y: Math.round(nextY),
    }, "sidebar-focus");
  };

  const createAgentWorkstreamOnMap = async () => {
    const availability = await checkAgentProvider("codex");
    const mission = window.prompt(
      `Task for ${availability.label} agent`,
      "Supervised workstream",
    );
    if (mission === null) return;
    const isolationMode = promptWorkstreamIsolation(availability.label);
    if (isolationMode === null) return;
    const launchProfile = promptWorkstreamLaunchProfile(availability.label);
    if (launchProfile === null) return;
    const createdAt = Date.now();
    const runId = createAgentWorkstreamRunId("codex", createdAt);
    const opsContext = await resolveWorkstreamOpsContext(
      currentAgentWorkstreamCwd(),
      isolationMode,
      runId,
      createdAt,
    );
    createAgentWorkstream(
      "codex",
      mission,
      availability,
      opsContext,
      launchProfile,
    );
    requestAnimationFrame(() => {
      const nextTab = useWorkspaceStore.getState().getActiveTab();
      if (nextTab) focusTabOnMap(nextTab);
    });
  };

  const toggleProjectSection = (sectionId: string) => {
    const nextSections = expandedProjectSections.includes(sectionId)
      ? expandedProjectSections.filter((candidate) => candidate !== sectionId)
      : [...expandedProjectSections, sectionId];
    updateWorkspaceUiState({ projectSidebarExpandedSections: nextSections });
  };

  const renderProjectRow = (project: ProjectSidebarItem) => (
    <ProjectRailRow
      key={project.id}
      project={project}
      onSwitch={() => {
        switchProject(project.id);
        setProjectBrowserOpen(false);
        setProjectSearchOpen(false);
        setProjectQuery("");
      }}
      onContextMenu={(event) =>
        onOpenProjectMenu(event, {
          id: project.id,
          name: project.name,
          emoji: project.emoji,
        })
      }
      onTogglePin={() => {
        if (!project.projectRoot) return;
        if (project.pinned) unpinProject(project.projectRoot);
        else pinProject(project.projectRoot);
      }}
    />
  );

  return (
    <>
      <div style={styles.header}>
        <div style={styles.title}>
          <TerminalWindow size={14} weight="duotone" />
          <span style={styles.titleStack}>
            <h2 style={{ ...styles.titleName, margin: 0 }}>{activeProjectName}</h2>
            <span
              style={styles.titlePath}
              title={
                activeProjectRoot ??
                (hasProjects ? undefined : "No project path set")
              }
              dir="auto"
            >
              {activeProjectRoot
                ? pathTail(activeProjectRoot, 3)
                : hasProjects
                  ? "all sessions"
                  : "no project set"}
            </span>
          </span>
        </div>
        <span style={styles.headerActions}>
          <span
            style={styles.countPill}
            title={`${visibleTabs.length} visible sessions`}
          >
            {visibleTabs.length}
          </span>
          <button
            className="workspace-header-create-button"
            data-menu-open={newTerminalMenu ? "true" : "false"}
            style={styles.headerNewTerminalButton}
            title="New terminal session (Ctrl+Shift+T). Right-click for launch configurations."
            aria-label="New terminal"
            aria-haspopup="menu"
            aria-expanded={newTerminalMenu ? "true" : "false"}
            aria-controls={
              newTerminalMenu ? "new-terminal-launch-menu" : undefined
            }
            onClick={() => {
              createNewTab();
              setWorkspaceMode("split");
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              setNewTerminalMenu({ x: event.clientX, y: event.clientY });
            }}
            onKeyDown={(event) => {
              const opensMenu =
                event.key === "ArrowDown" ||
                event.key === "ContextMenu" ||
                (event.shiftKey && event.key === "F10");
              if (!opensMenu) return;
              event.preventDefault();
              const rect = event.currentTarget.getBoundingClientRect();
              setNewTerminalMenu({ x: rect.left, y: rect.bottom + 4 });
            }}
          >
            <Plus size={13} weight="bold" />
          </button>
        </span>
      </div>
      {newTerminalMenu && (
        <NewTerminalLaunchMenu
          x={newTerminalMenu.x}
          y={newTerminalMenu.y}
          onClose={() => setNewTerminalMenu(null)}
          onProjectLauncher={() => {
            openProjectLauncher();
            setNewTerminalMenu(null);
          }}
          onAgentWorkstream={createAgentWorkstreamOnMap}
        />
      )}
      {showLauncher && (
        <div className="workspace-launcher" style={styles.launcher}>
          <div style={styles.launcherHeader}>
            <span style={styles.launcherTitle}>
              <TerminalWindow
                size={13}
                weight="duotone"
                color="var(--accent-live)"
              />
              Launch config
            </span>
            <span style={styles.launcherHint}>Enter to create</span>
          </div>
          <label>
            <span style={styles.launcherLabel}>Project name</span>
            <input
              className="workspace-launcher-input"
              style={styles.contextInput}
              value={projectName}
              placeholder="FlowState, Botson, Inner Dialogue..."
              onChange={(event) => setProjectName(event.target.value)}
            />
          </label>
          <label>
            <span style={styles.launcherLabel}>Project path</span>
            <input
              className="workspace-launcher-input"
              style={styles.contextInput}
              dir="auto"
              value={projectPath}
              placeholder="/media/.../project"
              onChange={(event) => setProjectPath(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") createProjectSession();
                if (event.key === "Escape") setShowLauncher(false);
              }}
            />
          </label>
          <div style={styles.launcherActions}>
            <button
              className="workspace-secondary-button"
              style={styles.secondaryButton}
              onClick={() => setPickerOpen(true)}
            >
              <FolderOpen size={14} />
              Browse
            </button>
            <button
              className="workspace-secondary-button"
              style={styles.secondaryButton}
              onClick={() => setShowLauncher(false)}
            >
              Cancel
            </button>
            <button
              className="workspace-primary-button"
              style={styles.primaryButton}
              onClick={createProjectSession}
            >
              <Plus size={14} />
              Create
            </button>
          </div>
        </div>
      )}
      <div style={styles.projectList} data-testid="project-rail">
        <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
          <button
            type="button"
            style={styles.projectBrowserToggle}
            aria-label="Projects"
            aria-expanded={projectBrowserOpen}
            onClick={() => {
              setProjectBrowserOpen((open) => !open);
              if (projectBrowserOpen) {
                setProjectSearchOpen(false);
                setProjectQuery("");
              }
            }}
          >
            {projectBrowserOpen ? (
              <CaretDown size={12} />
            ) : (
              <CaretRight size={12} />
            )}
            <span>Projects</span>
            <span style={styles.projectSectionCount}>{projectModel.total}</span>
          </button>
          <span style={styles.projectHeaderActions}>
            {projectBrowserOpen && hasProjects && (
              <button
                type="button"
                style={styles.projectHeaderButton}
                title={
                  projectSearchOpen ? "Close project search" : "Search projects"
                }
                aria-label={
                  projectSearchOpen ? "Close project search" : "Search projects"
                }
                aria-pressed={projectSearchOpen}
                onClick={() => {
                  setProjectSearchOpen((open) => !open);
                  if (projectSearchOpen) setProjectQuery("");
                }}
              >
                <MagnifyingGlass size={13} />
              </button>
            )}
            <button
              type="button"
              style={styles.projectHeaderButton}
              title="Open a project"
              aria-label="Project"
              onClick={openProjectLauncher}
            >
              <Plus size={13} weight="bold" />
            </button>
          </span>
        </div>
        {projectBrowserOpen && (
          <div style={styles.projectBrowserContent}>
            {projectSearchOpen && (
              <input
                autoFocus
                data-testid="project-search"
                style={styles.projectSearch}
                value={projectQuery}
                placeholder="Search projects"
                aria-label="Search projects"
                onChange={(event) => setProjectQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Escape") return;
                  setProjectQuery("");
                  setProjectSearchOpen(false);
                }}
              />
            )}
            {!hasProjects ? (
              <div style={styles.onboard}>
                <span style={styles.onboardTitle}>No project open</span>
                <span style={styles.onboardText}>
                  Open a folder to set your project path. New terminals will
                  start there instead of your home directory.
                </span>
                <button
                  className="workspace-primary-button"
                  style={styles.primaryButton}
                  onClick={openProjectLauncher}
                >
                  <FolderOpen size={14} />
                  Open a project
                </button>
              </div>
            ) : projectQuery.trim() ? (
              <div
                style={styles.projectGrid}
                aria-label="Project search results"
              >
                <h2 style={styles.projectSectionLabel}>
                  <span>Results</span>
                  <span>{projectModel.searchResults.length}</span>
                </h2>
                {projectModel.searchResults.length > 0 ? (
                  projectModel.searchResults.map(renderProjectRow)
                ) : (
                  <span
                    style={{ ...styles.onboardText, padding: "8px 6px 10px" }}
                  >
                    No matching projects
                  </span>
                )}
              </div>
            ) : (
              <div style={styles.projectGrid}>
                <BotsSidebarSection />
                {projectModel.inUse.length > 0 && (
                  <section aria-labelledby="project-section-in-use">
                    <div
                      id="project-section-in-use"
                      style={styles.projectSectionLabel}
                    >
                      <span>In use</span>
                      <span>{projectModel.inUse.length}</span>
                    </div>
                    <div style={styles.projectGrid}>
                      {projectModel.inUse.map(renderProjectRow)}
                    </div>
                  </section>
                )}
                {projectModel.sections.map((section) => {
                  const expanded = expandedProjectSections.includes(section.id);
                  const contentId = `project-section-${section.id}`;
                  return (
                    <section
                      key={section.id}
                      style={styles.projectSection}
                      data-testid={contentId}
                    >
                      <button
                        type="button"
                        data-testid="project-section-toggle"
                        style={styles.projectSectionToggle}
                        aria-expanded={expanded}
                        aria-controls={contentId}
                        onClick={() => toggleProjectSection(section.id)}
                      >
                        {expanded ? (
                          <CaretDown size={12} />
                        ) : (
                          <CaretRight size={12} />
                        )}
                        <span
                          style={{
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {section.label}
                        </span>
                        <span style={styles.projectSectionCount}>
                          {section.projects.length}
                        </span>
                      </button>
                      {expanded && (
                        <div id={contentId} style={styles.projectGrid}>
                          {section.projects.map(renderProjectRow)}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
      <div style={styles.list}>
        <div style={styles.sectionLabel}>
          <span>Sessions</span>
          <button
            type="button"
            data-testid="sidebar-reconnect-agents"
            style={{
              ...styles.reconnectAgentsButton,
              opacity:
                reconnectingAgents ||
                !hasTauriRuntime ||
                reconnectPaneIds.length === 0
                  ? 0.5
                  : 1,
            }}
            title={
              hasTauriRuntime
                ? "Resume stopped agents in their original panes"
                : "Available in the desktop app"
            }
            disabled={
              reconnectingAgents ||
              !hasTauriRuntime ||
              reconnectPaneIds.length === 0
            }
            onClick={() => void reconnectAgentPanes()}
          >
            <ArrowsClockwise
              size={15}
              aria-hidden="true"
            />
            <span className="sr-only">
              {reconnectingAgents ? "Reconnecting…" : "Reconnect agents"}
            </span>
          </button>
        </div>
        {reconnectAgentsStatus && (
          <div
            data-testid="sidebar-reconnect-agents-status"
            style={styles.reconnectAgentsStatus}
            role="status"
            title={activeProjectName}
          >
            {reconnectAgentsStatus}
          </div>
        )}
        {recoverySessionsForDisplay.length > 0 && (
          <div
            data-testid="sidebar-recovery-list"
            data-open={recoveryOpen ? "true" : "false"}
            style={{
              display: "grid",
              gap: 1,
              margin: "0 0 8px",
              maxHeight: recoveryOpen ? 260 : undefined,
              overflowY: recoveryOpen ? "auto" : undefined,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
              <button
                type="button"
                data-testid="sidebar-recovery-toggle"
                style={styles.projectSectionToggle}
                aria-expanded={recoveryOpen}
                title="Recovery review: closed-by-you sessions stay listed for clarity and cannot be restored."
                onClick={() => setRecoveryOpen((open) => !open)}
              >
                {recoveryOpen ? <CaretDown size={12} /> : <CaretRight size={12} />}
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {recoverySessionsForDisplay.length === 1
                    ? "1 closed session"
                    : `${recoverySessionsForDisplay.length} closed sessions`}
                </span>
                <span aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => dismissRecoverySessions(recoverySessionsForDisplay.map(recoverySessionReviewKey))}
                style={styles.projectHeaderButton}
                title="Clear all recovery review entries"
                aria-label="Clear all recovery review entries"
                data-testid="sidebar-recovery-clear-all"
              >
                <Trash size={13} />
              </button>
            </div>
            {recoveryOpen &&
              recoverySessionsForDisplay.map((session) => {
                const title = session.cwd?.split("/").filter(Boolean).pop() ?? "Unknown folder";
                const canRestore = session.lifecycle !== "intentional-kill";
                return (
                  <div
                    key={session.id}
                    style={{
                      minWidth: 0,
                      height: 28,
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "0 0 0 27px",
                    }}
                    title={`${recoverySessionLabel(session)} · ${session.id}${session.providerSessionId ? ` · conversation ${session.providerSessionId}` : ""}`}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        flex: 1,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-secondary)",
                        fontSize: 12,
                      }}
                    >
                      {title}
                    </span>
                    <button
                      type="button"
                      disabled={!canRestore || !hasTauriRuntime}
                      onClick={() => void restoreRecoverySession(session.id)}
                      style={{
                        height: 22,
                        padding: "0 6px",
                        border: "none",
                        borderRadius: "var(--radius-sm)",
                        background: "transparent",
                        color: "var(--text-secondary)",
                        fontFamily: "var(--font-ui)",
                        fontSize: 11,
                        fontWeight: 500,
                        cursor: canRestore && hasTauriRuntime ? "pointer" : "default",
                        opacity: canRestore && hasTauriRuntime ? 1 : 0.45,
                      }}
                      title={canRestore ? "Restore this exact session by its durable id" : "Closed by you; restoration is disabled"}
                    >
                      {canRestore ? "Review" : "Closed"}
                    </button>
                    <button
                      type="button"
                      onClick={() => dismissRecoverySessions([recoverySessionReviewKey(session)])}
                      style={{ ...styles.projectHeaderButton, flexShrink: 0 }}
                      title={`Clear recovery entry for ${title}`}
                      aria-label={`Clear recovery entry for ${title}`}
                      data-testid="sidebar-recovery-clear-entry"
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })}
          </div>
        )}
        {SHOW_AGENT_RUN_COUNTERS && agentLane.total > 0 && (
          <WorkbenchSidebarSessionsAgentLane
            agentLane={agentLane}
            activeAgentWorkstreams={activeAgentWorkstreams}
            restartableAgentWorkstreams={restartableAgentWorkstreams}
            authRetryableAgentWorkstreams={authRetryableAgentWorkstreams}
            cleanupRequestableAgentWorkstreams={cleanupRequestableAgentWorkstreams}
            proofRequestItems={proofRequestItems}
            memoryRequestItems={memoryRequestItems}
            riskMitigationItems={riskMitigationItems}
            closeoutReadyReviewItems={closeoutReadyReviewItems}
            queueAgentLaneStatusSweep={queueAgentLaneStatusSweep}
            interruptActiveAgentFleet={interruptActiveAgentFleet}
            restartRecoveryAgentFleet={restartRecoveryAgentFleet}
            retryAuthAgentFleet={retryAuthAgentFleet}
            requestCleanupFromAgentFleet={requestCleanupFromAgentFleet}
            requestProofFromAgentFleet={requestProofFromAgentFleet}
            requestMemoryFromAgentFleet={requestMemoryFromAgentFleet}
            requestRiskMitigationFromAgentFleet={requestRiskMitigationFromAgentFleet}
            reviewReadyAgentCloseouts={reviewReadyAgentCloseouts}
            setActiveTab={setActiveTab}
            setWorkspaceMode={setWorkspaceMode}
          />
        )}
        {visibleTabs.length === 0 ? (
          <div
            style={{
              ...styles.empty,
              display: "grid",
              gap: 8,
              justifyItems: "center",
            }}
          >
            <span>No terminals in this project yet.</span>
            <button
              className="workspace-primary-button"
              style={styles.primaryButton}
              onClick={() => {
                addTab({
                  title:
                    activeGroupFilter === null ? "Terminal" : activeProjectName,
                  emoji: "\u{1F4C1}",
                  initialCwd: projectRoot ?? undefined,
                  groupId: activeGroupFilter,
                });
                setWorkspaceMode("split");
              }}
            >
              <Plus size={14} />
              New terminal in project
            </button>
          </div>
        ) : (
          visibleTabs.map((tab) => {
            const active = tab.id === activeTabId;
            const group = tab.groupId
              ? groups.find((candidate) => candidate.id === tab.groupId)
              : null;
            const terminal = terminalForTab(tab);
            const liveCwd = terminal?.id ? liveCwds[terminal.id] : undefined;
            const liveGitRoot = terminal?.id
              ? liveGitRoots[terminal.id]
              : undefined;
            const header = sidebarHeaderForTerminal({
              tab,
              terminal,
              project: group,
              liveCwd,
              liveGitRoot,
              spawnCwd: tab.initialCwd,
            });
            const panelColor =
              canvasState.nodes.find(
                (node) =>
                  node.type === "terminal" && node.terminalTabId === tab.id,
              )?.labelColor ?? tab.color;
            const topic = terminalTopic({terminal,manualTitle:tab.topicLabel,savedTitle:existingTerminalTopicLabel(tab.title,header.workspace),capturedGoal:header.contextLabel});
            const sessionSummary = topic.text;
            const agentProvider =
              tab.workstream?.provider ??
              terminal?.agentProvider ??
              terminal?.statusSummary?.provider;
            const agentLabel = agentProviderIdentity(agentProvider);
            return (
              <div
                key={tab.id}
                className="workspace-sidebar-row session-sidebar-row"
                role="button"
                tabIndex={0}
                aria-label={`Open session ${tab.title}`}
                aria-current={active ? "true" : undefined}
                data-active={active ? "true" : "false"}
                data-pane-id={header.paneId}
                data-terminal-id={header.terminalId}
                data-goal-source={header.sources.goal}
                data-activity-source={header.sources.activity}
                data-header-version={header.version}
                data-panel-color={panelColor ?? ""}
                style={{
                  ...styles.row,
                  ...(active ? styles.activeRow : null),
                  ...(panelColor
                    ? {
                        ["--session-panel-color" as string]: panelColor,
                      }
                    : null),
                }}
                title={`${header.workspace} · ${header.hasCapturedGoal ? `Task: ${header.goalLabel}` : `Now: ${header.currentActivity}`} · ${header.fullPath}`}
                onClick={() => {
                  setActiveTab(tab.id);
                  setWorkspaceMode("split");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setActiveTab(tab.id);
                    setWorkspaceMode("split");
                  }
                }}
                onMouseDown={(event) => {
                  // Do not cancel the native click sequence for the row's
                  // action buttons. WebKitGTK can suppress the button click
                  // when an ancestor prevents its mousedown (the sidebar X
                  // then appears to work but never closes the session).
                  if (
                    event.target instanceof HTMLElement &&
                    event.target.closest("button, a, input, [role=button]")
                  ) {
                    return;
                  }
                  event.preventDefault();
                }}
                onContextMenu={(event) => onOpenTerminalMenu(event, tab)}
              >
                <TerminalAvatar tab={tab} active={active} />
                <span
                  className="session-sidebar-content"
                  style={styles.sessionContent}
                >
                  <div
                    data-testid="sidebar-session-title"
                    style={{
                      ...styles.rowTitle,
                      color: active
                        ? "var(--text-primary)"
                        : "var(--text-secondary)",
                    }}
                  >
                    {isDeclaredOnlyPane(terminal?.statusSummary) ? header.workspace : header.hasCapturedGoal ? header.goalLabel : header.workspace}
                  </div>
                  {isDeclaredOnlyPane(terminal?.statusSummary) && (
                    <div
                      style={styles.sessionSummaryText}
                      data-testid="sidebar-session-goal"
                      title={terminalTopicDetails(topic)}
                    >
                      {sessionSummary}
                    </div>
                  )}
                  <div
                    style={styles.sessionSummary}
                    data-testid="sidebar-session-summary"
                  >
                    <span
                      data-testid="sidebar-session-attention"
                      data-attention-state={
                        badgeForAttention(paneBadgeAttention(terminal)).state
                      }
                      style={{
                        color: badgeForAttention(paneBadgeAttention(terminal))
                          .color,
                        fontWeight: 500,
                        flexShrink: 0,
                      }}
                    >
                      <StatusDot
                        state={attentionToAgentState(
                          badgeForAttention(paneBadgeAttention(terminal)).state,
                        )}
                        className="session-state-glyph"
                      />
                      {badgeForAttention(paneBadgeAttention(terminal)).label}
                    </span>
                    {agentLabel ? (
                      <span data-testid="sidebar-session-agent-provider">
                        {" "}
                        · <AgentProviderIdentity provider={agentProvider} />
                      </span>
                    ) : (
                      <span data-testid="sidebar-session-regular-signifier">
                        {" "}
                        · <TerminalSignifier provider={agentProvider} />
                      </span>
                    )}
                    <span
                      aria-hidden="true"
                      style={{ color: "var(--text-tertiary)", flexShrink: 0 }}
                    >
                      ·
                    </span>
                    <span
                      style={styles.sessionSummaryText}
                      title={terminalTopicDetails(topic)}
                      data-testid="sidebar-session-topic"
                      data-topic-source={topic.source}
                    >
                      {isDeclaredOnlyPane(terminal?.statusSummary) ? presentPaneTask(terminal?.statusSummary, sessionSummary) : sessionSummary}
                    </span>
                  </div>
                </span>
                <span
                  className="workspace-sidebar-actions"
                  style={styles.sessionRowActions}
                >
                  <button
                    className="workspace-sidebar-action"
                    style={{
                      ...styles.rowActionButton,
                      color: active
                        ? "var(--accent-live)"
                        : "var(--text-secondary)",
                    }}
                    title="Open terminal surface"
                    aria-label={`Open ${tab.title} terminal surface`}
                    onClick={(event) => {
                      event.stopPropagation();
                      setActiveTab(tab.id);
                      setWorkspaceMode("split");
                    }}
                  >
                    <TerminalWindow size={13} weight="duotone" />
                  </button>
                  <button
                    className="workspace-sidebar-action"
                    style={styles.rowActionButton}
                    title="Show same terminal on map"
                    aria-label={`Show ${tab.title} on map`}
                    onClick={(event) => {
                      event.stopPropagation();
                      focusTabOnMap(tab);
                    }}
                  >
                    <MapTrifold size={13} weight="duotone" />
                  </button>
                  <button
                    className="workspace-sidebar-action workspace-sidebar-action--danger"
                    style={styles.rowActionButton}
                    title="Close terminal session"
                    aria-label={`Close ${tab.title} terminal session`}
                    onClick={(event) => {
                      event.stopPropagation();
                      closeTerminalSession(tab.id, "sidebar-x");
                    }}
                  >
                    <X size={13} />
                  </button>
                </span>
              </div>
            );
          })
        )}
      </div>
      {pickerOpen && (
        <FolderPicker
          initialPath={projectPath || projectRoot || null}
          onSelect={applyPickedPath}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </>
  );
}

