import {
ArrowsClockwise,
CaretDown,
CaretRight,
CheckCircle,
ClipboardText,
FileText,
FolderOpen,
MagnifyingGlass,
MapTrifold,
Note,
Plus,
Prohibit,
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
isolationBreakdownText,
isRestartableAgentWorkstream,
isReviewItemCloseoutReady,
latestMissionControlAskText,
missionBreakdownText,
missionControlAlternateText,
missionControlDispatchBreakdownText,
proofRequestPromptForWorkstream,
providerBreakdownText,
readinessBreakdownText,
riskBreakdownText,
statusCheckPromptForWorkstream,
summarizeAgentLane,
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
import { workstreamActivityText } from "../lib/workstreamActivity";
import {
formatWorkstreamOpsContext,
promptWorkstreamIsolation,
promptWorkstreamLaunchProfile,
resolveWorkstreamOpsContext,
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
import {
recoverySessionLabel,
terminalForTab,
workstreamAttentionText,
workstreamLabel,
workstreamScanStatus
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
          <div
            style={styles.agentLanePanel}
            data-testid="sidebar-agent-lane-summary"
            aria-label={agentLaneStatusText(agentLane)}
          >
            <div style={styles.agentLaneHeader}>
              <span>Agent runs</span>
              <span
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="sidebar-agent-lane-status-sweep"
                  title={agentLaneStatusSweepTitle(agentLane)}
                  aria-label="Request active agent status sweep"
                  disabled={activeAgentWorkstreams.length === 0}
                  onClick={queueAgentLaneStatusSweep}
                >
                  <ArrowsClockwise size={13} weight="duotone" />
                </button>
                <span
                  data-testid="sidebar-agent-lane-status-sweep-plan"
                  title={agentLaneStatusSweepTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneStatusSweepText(agentLane)}
                </span>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="sidebar-agent-lane-interrupt-active"
                  title={agentLaneInterruptTitle(agentLane)}
                  aria-label="Interrupt active agent fleet"
                  disabled={activeAgentWorkstreams.length === 0}
                  onClick={interruptActiveAgentFleet}
                >
                  <Prohibit size={13} weight="duotone" />
                </button>
                <span
                  data-testid="sidebar-agent-lane-interrupt-plan"
                  title={agentLaneInterruptTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneInterruptText(agentLane)}
                </span>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="sidebar-agent-lane-restart-recovery"
                  title={agentLaneRestartTitle(agentLane)}
                  aria-label="Restart recovery agent fleet"
                  disabled={restartableAgentWorkstreams.length === 0}
                  onClick={restartRecoveryAgentFleet}
                >
                  <ArrowsClockwise size={13} weight="duotone" />
                </button>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="sidebar-agent-lane-retry-auth"
                  title={agentLaneAuthRetryTitle(agentLane)}
                  aria-label="Retry auth-blocked agent fleet"
                  disabled={authRetryableAgentWorkstreams.length === 0}
                  onClick={retryAuthAgentFleet}
                >
                  <ArrowsClockwise size={13} weight="duotone" />
                </button>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="sidebar-agent-lane-request-cleanup"
                  title={agentLaneCleanupRequestTitle(agentLane)}
                  aria-label="Request cleanup for cleanup-ready agent fleet"
                  disabled={cleanupRequestableAgentWorkstreams.length === 0}
                  onClick={requestCleanupFromAgentFleet}
                >
                  <Trash size={13} weight="duotone" />
                </button>
                <span
                  data-testid="sidebar-agent-lane-restart-plan"
                  title={agentLaneRestartTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneRestartText(agentLane)}
                </span>
                <span
                  data-testid="sidebar-agent-lane-auth-retry-plan"
                  title={agentLaneAuthRetryTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneAuthRetryText(agentLane)}
                </span>
                <span
                  data-testid="sidebar-agent-lane-cleanup-plan"
                  title={agentLaneCleanupRequestTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneCleanupRequestText(agentLane)}
                </span>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="sidebar-agent-lane-review-ready"
                  title={agentLaneCloseoutTitle(agentLane)}
                  aria-label="Review ready agent closeouts"
                  disabled={closeoutReadyReviewItems.length === 0}
                  onClick={reviewReadyAgentCloseouts}
                >
                  <CheckCircle size={13} weight="duotone" />
                </button>
                <span
                  data-testid="sidebar-agent-lane-closeout-plan"
                  title={agentLaneCloseoutTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneCloseoutText(agentLane)}
                </span>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="sidebar-agent-lane-request-proof"
                  title={agentLaneProofRequestTitle(agentLane)}
                  aria-label="Request proof from proof-needed agent fleet"
                  disabled={proofRequestItems.length === 0}
                  onClick={requestProofFromAgentFleet}
                >
                  <FileText size={13} weight="duotone" />
                </button>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="sidebar-agent-lane-request-memory"
                  title={agentLaneMemoryRequestTitle(agentLane)}
                  aria-label="Request handoff memory from memory-needed agent fleet"
                  disabled={memoryRequestItems.length === 0}
                  onClick={requestMemoryFromAgentFleet}
                >
                  <Note size={13} weight="duotone" />
                </button>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="sidebar-agent-lane-mitigate-risk"
                  title={agentLaneRiskMitigationTitle(agentLane)}
                  aria-label="Request risk mitigation from risky agent fleet"
                  disabled={riskMitigationItems.length === 0}
                  onClick={requestRiskMitigationFromAgentFleet}
                >
                  <Prohibit size={13} weight="duotone" />
                </button>
                <span
                  data-testid="sidebar-agent-lane-risk-plan"
                  title={agentLaneRiskMitigationTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneRiskMitigationText(agentLane)}
                </span>
                <span
                  data-testid="sidebar-agent-lane-memory-plan"
                  title={agentLaneMemoryRequestTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneMemoryRequestText(agentLane)}
                </span>
                <span
                  data-testid="sidebar-agent-lane-proof-plan"
                  title={agentLaneProofRequestTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneProofRequestText(agentLane)}
                </span>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="sidebar-agent-lane-copy-mission"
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
                  <ClipboardText size={13} weight="duotone" />
                </button>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="sidebar-agent-lane-copy-brief"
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
                  <ClipboardText size={13} weight="duotone" />
                </button>
                <span>{agentLane.total}</span>
              </span>
            </div>
            <div style={styles.agentLaneStats}>
              <span
                style={styles.agentLaneChip}
                data-testid="sidebar-agent-lane-total"
              >
                {agentLane.total} agents
              </span>
              <span style={styles.agentLaneChip}>
                {agentLane.active} active
              </span>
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
              <span style={styles.agentLaneChip}>
                {agentLane.nextCount} next
              </span>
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
              <span style={styles.agentLaneChip}>
                {agentLane.shared} shared
              </span>
              <span style={styles.agentLaneChip}>
                {agentLane.cleanupRequested} cleanup
              </span>
              <span style={styles.agentLaneChip}>
                {agentLane.attention} attention
              </span>
            </div>
            <div
              style={styles.agentLaneItem}
              data-testid="sidebar-agent-lane-headline"
              aria-label="Agent cockpit headline"
              title={agentLane.cockpitHeadline.detail}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {agentLane.cockpitHeadline.label}
              </span>
              <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                {agentLane.cockpitHeadline.detail}
              </span>
            </div>
            <div
              style={styles.agentLaneItem}
              data-testid="sidebar-agent-lane-health"
              aria-label="Agent lane health"
              title={agentLaneHealthText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                Health
              </span>
              <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                {agentLaneHealthText(agentLane)}
              </span>
            </div>
            {agentLane.missionBreakdown.length > 0 && (
              <div
                style={styles.agentLaneItem}
                data-testid="sidebar-agent-lane-mission-breakdown"
                title={missionBreakdownText(agentLane)}
              >
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  Mission mix
                </span>
                <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                  {missionBreakdownText(agentLane)}
                </span>
              </div>
            )}
            {agentLane.missionControlDispatchBreakdown.length > 0 && (
              <div
                style={styles.agentLaneItem}
                data-testid="sidebar-agent-lane-dispatch-breakdown"
                title={missionControlDispatchBreakdownText(agentLane)}
              >
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  Dispatch mix
                </span>
                <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                  {missionControlDispatchBreakdownText(agentLane)}
                </span>
              </div>
            )}
            {agentLane.providerBreakdown.length > 0 && (
              <div
                style={styles.agentLaneItem}
                data-testid="sidebar-agent-lane-provider-breakdown"
                title={providerBreakdownText(agentLane)}
              >
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  Provider mix
                </span>
                <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                  {providerBreakdownText(agentLane)}
                </span>
              </div>
            )}
            {agentLane.isolationBreakdown.length > 0 && (
              <div
                style={styles.agentLaneItem}
                data-testid="sidebar-agent-lane-isolation-breakdown"
                title={isolationBreakdownText(agentLane)}
              >
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  Isolation mix
                </span>
                <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                  {isolationBreakdownText(agentLane)}
                </span>
              </div>
            )}
            {agentLane.cleanupBreakdown.length > 0 && (
              <div
                style={styles.agentLaneItem}
                data-testid="sidebar-agent-lane-cleanup-breakdown"
                title={cleanupBreakdownText(agentLane)}
              >
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  Cleanup mix
                </span>
                <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                  {cleanupBreakdownText(agentLane)}
                </span>
              </div>
            )}
            {agentLane.readinessBreakdown.length > 0 && (
              <div
                style={styles.agentLaneItem}
                data-testid="sidebar-agent-lane-readiness-breakdown"
                title={readinessBreakdownText(agentLane)}
              >
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  Readiness mix
                </span>
                <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                  {readinessBreakdownText(agentLane)}
                </span>
              </div>
            )}
            {agentLane.attentionBreakdown.length > 0 && (
              <div
                style={styles.agentLaneItem}
                data-testid="sidebar-agent-lane-attention-breakdown"
                title={attentionBreakdownText(agentLane)}
              >
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  Attention mix
                </span>
                <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                  {attentionBreakdownText(agentLane)}
                </span>
              </div>
            )}
            {agentLane.riskBreakdown.length > 0 && (
              <div
                style={styles.agentLaneItem}
                data-testid="sidebar-agent-lane-risk-breakdown"
                title={riskBreakdownText(agentLane)}
              >
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  Risk mix
                </span>
                <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                  {riskBreakdownText(agentLane)}
                </span>
              </div>
            )}
            {agentLane.closeoutBreakdown.length > 0 && (
              <div
                style={styles.agentLaneItem}
                data-testid="sidebar-agent-lane-closeout-breakdown"
                title={closeoutBreakdownText(agentLane)}
              >
                <span
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  Closeout mix
                </span>
                <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                  {closeoutBreakdownText(agentLane)}
                </span>
              </div>
            )}
            {agentLane.supervisorItems.length > 0 && (
              <div
                style={styles.agentLaneList}
                aria-label="Agent mission control"
              >
                {agentLane.supervisorItems.map((item) => (
                  <button
                    key={`${item.tabId}-${item.label}-${item.detail}`}
                    type="button"
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-supervisor-item"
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
                      setWorkspaceMode("split");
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
                      {item.label}
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {item.title} · {item.runIdentity} ·{" "}
                      {item.workspaceIdentity} · Now: {item.activity} · Signal:{" "}
                      {item.signalAge} · Source: {item.signalSource} ·{" "}
                      {item.detail}
                      {missionControlAlternateText(item)
                        ? ` · Also: ${missionControlAlternateText(item)}`
                        : ""}
                    </span>
                  </button>
                ))}
                {agentLane.hiddenMissionItemCount > 0 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-supervisor-overflow"
                    title={`${agentLane.hiddenMissionItemCount} mission rows and ${agentLane.hiddenMissionActionCount} actions hidden below the visible queue${agentLane.hiddenSupervisorItems[0] ? `: ${agentLane.hiddenSupervisorItems[0].title} · ${agentLane.hiddenSupervisorItems[0].label} · ${agentLane.hiddenSupervisorItems[0].detail}${missionControlAlternateText(agentLane.hiddenSupervisorItems[0]) ? ` · Also: ${missionControlAlternateText(agentLane.hiddenSupervisorItems[0])}` : ""}` : ""}`}
                  >
                    <span>
                      +{agentLane.hiddenMissionItemCount} rows ·{" "}
                      {agentLane.hiddenMissionActionCount} actions
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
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
                style={styles.agentLaneItem}
                data-testid="sidebar-agent-lane-attention"
                title={`Open ${agentLane.primaryAttention.title}`}
                onClick={() => {
                  setActiveTab(agentLane.primaryAttention!.tabId);
                  setWorkspaceMode("split");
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
                  {agentLane.primaryAttention.label}
                </span>
                <span style={{ ...styles.rowMeta, marginTop: 0 }}>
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
                {agentLane.attentionItems.slice(0, 3).map((item) => (
                  <button
                    key={item.tabId}
                    type="button"
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-attention-item"
                    title={`Open ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      setWorkspaceMode("split");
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
                      {item.label}
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {item.title} · {item.detail}
                    </span>
                  </button>
                ))}
                {agentLane.attentionItems.length > 3 && (
                  <div
                    style={styles.agentLaneOverflow}
                    data-testid="sidebar-agent-attention-overflow"
                  >
                    +{agentLane.attentionItems.length - 3} more attention ·{" "}
                    {agentLane.attentionItems[3].label} ·{" "}
                    {agentLane.attentionItems[3].title} ·{" "}
                    {agentLane.attentionItems[3].detail}
                  </div>
                )}
              </div>
            )}
            <div
              style={styles.agentLaneList}
              aria-label="Agent workspace groups"
            >
              {agentLane.workspaceGroups.slice(0, 3).map((group) => {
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
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-workspace-group"
                    title={`Copy workspace group ${group.label}`}
                    onClick={() => {
                      if (!group.primaryTabId) return;
                      setActiveTab(group.primaryTabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(group.brief);
                      }
                      setWorkspaceMode("split");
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
                      {group.label}
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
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
                  data-testid="sidebar-agent-workspace-group-overflow"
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
              <div
                style={styles.agentLaneList}
                aria-label="Agent recent events"
              >
                {agentLane.recentEvents.slice(0, 3).map((item) => (
                  <button
                    key={`${item.tabId}-${item.at}-${item.label}`}
                    type="button"
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-recent-event"
                    title={`Copy event for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      setWorkspaceMode("split");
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
                      Copy event
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {item.title} · {item.label}
                      {item.detail ? ` · ${item.detail}` : ""}
                    </span>
                  </button>
                ))}
                {agentLane.recentEvents.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-recent-event-overflow"
                    title={`${agentLane.recentEvents.length - 3} recent events hidden below the visible event list`}
                  >
                    <span>
                      +{agentLane.recentEvents.length - 3} more events
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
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
                {agentLane.inputItems.slice(0, 3).map((item) => (
                  <button
                    key={`${item.tabId}-${item.at}-${item.text}`}
                    type="button"
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-input-item"
                    title={`Copy prompt for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      setWorkspaceMode("split");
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
                      Copy prompt
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {item.title} · {item.state} · {item.text}
                    </span>
                  </button>
                ))}
                {agentLane.inputItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-input-overflow"
                    title={`${agentLane.inputItems.length - 3} operator prompts hidden below the visible prompt list`}
                  >
                    <span>+{agentLane.inputItems.length - 3} more prompts</span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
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
                {agentLane.outputItems.slice(0, 3).map((item) => (
                  <button
                    key={`${item.tabId}-${item.at}-${item.output}`}
                    type="button"
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-output-item"
                    title={`Copy terminal output for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      setWorkspaceMode("split");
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
                      Copy output
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {item.title} · {item.output}
                    </span>
                  </button>
                ))}
                {agentLane.outputItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-output-overflow"
                    title={`${agentLane.outputItems.length - 3} terminal outputs hidden below the visible output list`}
                  >
                    <span>+{agentLane.outputItems.length - 3} more output</span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {agentLane.outputItems[3].title} ·{" "}
                      {agentLane.outputItems[3].output}
                    </span>
                  </div>
                )}
              </div>
            )}
            {agentLane.nextItems.length > 0 && (
              <div style={styles.agentLaneList} aria-label="Agent next actions">
                {agentLane.nextItems.slice(0, 3).map((item) => (
                  <button
                    key={`${item.tabId}-${item.at}-${item.nextAction}`}
                    type="button"
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-next-item"
                    title={`Copy next action for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      setWorkspaceMode("split");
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
                      Copy next
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {item.title} · {item.nextAction}
                    </span>
                  </button>
                ))}
                {agentLane.nextItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-next-overflow"
                    title={`${agentLane.nextItems.length - 3} next actions hidden below the visible next-action list`}
                  >
                    <span>+{agentLane.nextItems.length - 3} more next</span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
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
                {agentLane.extractedItems.slice(0, 4).map((item) => (
                  <div
                    key={`${item.tabId}-${item.objectId}`}
                    style={{
                      ...styles.agentLaneItem,
                      gridTemplateColumns: "minmax(0, 1fr) auto",
                      cursor: "default",
                    }}
                    data-testid="sidebar-agent-extracted-item"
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
                        }}
                      >
                        {item.label} · {item.reviewState}
                      </span>
                      <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                        {item.title} · {item.text} · {item.source}
                      </span>
                    </span>
                    <span style={styles.serviceActions}>
                      <button
                        type="button"
                        style={{
                          ...styles.serviceActionButton,
                          width: "auto",
                          minWidth: 42,
                          padding: "0 6px",
                        }}
                        title={`Focus ${item.title}`}
                        aria-label={`Focus ${item.label}`}
                        onClick={() => {
                          setActiveTab(item.tabId);
                          setWorkspaceMode("split");
                        }}
                      >
                        Focus
                      </button>
                      <button
                        type="button"
                        style={{
                          ...styles.serviceActionButton,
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
                        style={{
                          ...styles.serviceActionButton,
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
                        style={{
                          ...styles.serviceActionButton,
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
                        style={{
                          ...styles.serviceActionButton,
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
                ))}
                {agentLane.extractedItems.length > 4 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-extracted-overflow"
                    title={`${agentLane.extractedItems.length - 4} extracted cockpit objects hidden below the visible list`}
                  >
                    <span>
                      +{agentLane.extractedItems.length - 4} more extracted
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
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
                {agentLane.staleItems.slice(0, 3).map((item) => (
                  <button
                    key={item.tabId}
                    type="button"
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-stale-item"
                    title={`Send status check to ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      useWorkspaceStore
                        .getState()
                        .queueWorkstreamInput(item.tabId, item.prompt, {
                          source: "mission-control",
                          label: "Check in",
                        });
                      setWorkspaceMode("split");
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
                      Check in
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {item.title} · {item.detail}
                    </span>
                  </button>
                ))}
                {agentLane.staleItems.length > 3 && (
                  <div
                    style={styles.agentLaneOverflow}
                    data-testid="sidebar-agent-stale-overflow"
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
                {agentLane.riskItems.slice(0, 3).map((item) => (
                  <button
                    key={item.tabId}
                    type="button"
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-risk-item"
                    title={`Send risk mitigation prompt to ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      useWorkspaceStore
                        .getState()
                        .queueWorkstreamInput(item.tabId, item.prompt, {
                          source: "mission-control",
                          label: "Mitigate risk",
                        });
                      setWorkspaceMode("split");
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
                      Mitigate
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {item.title} · {item.detail}
                    </span>
                  </button>
                ))}
                {agentLane.riskItems.length > 3 && (
                  <div
                    style={styles.agentLaneOverflow}
                    data-testid="sidebar-agent-risk-overflow"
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
                {agentLane.authItems.slice(0, 3).map((item) => (
                  <button
                    key={item.tabId}
                    type="button"
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-auth-item"
                    title={`Copy auth handoff for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      setWorkspaceMode("split");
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
                      Copy auth
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {item.title} · {item.reason} · {item.nextAction}
                    </span>
                  </button>
                ))}
                {agentLane.authItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-auth-overflow"
                    title={`${agentLane.authItems.length - 3} auth blockers hidden below the visible auth queue`}
                  >
                    <span>+{agentLane.authItems.length - 3} more auth</span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {agentLane.authItems[3].title} ·{" "}
                      {agentLane.authItems[3].reason} ·{" "}
                      {agentLane.authItems[3].nextAction}
                    </span>
                  </div>
                )}
              </div>
            )}
            {agentLane.recoveryItems.length > 0 && (
              <div
                style={styles.agentLaneList}
                aria-label="Agent recovery queue"
              >
                {agentLane.recoveryItems.slice(0, 3).map((item) => (
                  <button
                    key={item.tabId}
                    type="button"
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-recovery-item"
                    title={`Send recovery prompt to ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      useWorkspaceStore
                        .getState()
                        .queueWorkstreamInput(item.tabId, item.prompt, {
                          source: "mission-control",
                          label: "Recover",
                        });
                      setWorkspaceMode("split");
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
                      Recover
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {item.title} · {item.reason} · {item.prompt}
                    </span>
                  </button>
                ))}
                {agentLane.recoveryItems.length > 3 && (
                  <div
                    style={styles.agentLaneOverflow}
                    data-testid="sidebar-agent-recovery-overflow"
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
                {agentLane.proofItems.slice(0, 3).map((item) => (
                  <button
                    key={item.tabId}
                    type="button"
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-proof-item"
                    title={`Send proof request to ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      useWorkspaceStore
                        .getState()
                        .queueWorkstreamInput(item.tabId, item.request, {
                          source: "mission-control",
                          label: "Request proof",
                        });
                      setWorkspaceMode("split");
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
                      Request proof
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {item.title} · {item.summary} · {item.request}
                    </span>
                  </button>
                ))}
                {agentLane.proofItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-proof-overflow"
                    title={`${agentLane.proofItems.length - 3} proof requests hidden below the visible proof queue`}
                  >
                    <span>+{agentLane.proofItems.length - 3} more proof</span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {agentLane.proofItems[3].title} ·{" "}
                      {agentLane.proofItems[3].summary} ·{" "}
                      {agentLane.proofItems[3].request}
                    </span>
                  </div>
                )}
              </div>
            )}
            {agentLane.evidenceItems.length > 0 && (
              <div
                style={styles.agentLaneList}
                aria-label="Agent evidence queue"
              >
                {agentLane.evidenceItems.slice(0, 3).map((item) => (
                  <button
                    key={item.tabId}
                    type="button"
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-evidence-item"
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
                      setWorkspaceMode("split");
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
                      {item.artifactPath ? "Open proof" : "Copy proof"}
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {item.title} · {item.evidence}
                      {item.artifact ? ` · ${item.artifact}` : ""}
                    </span>
                  </button>
                ))}
                {agentLane.evidenceItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-evidence-overflow"
                    title={`${agentLane.evidenceItems.length - 3} evidence rows hidden below the visible evidence queue`}
                  >
                    <span>
                      +{agentLane.evidenceItems.length - 3} more evidence
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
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
                  const canCloseout = isReviewItemCloseoutReady(item);
                  return (
                    <button
                      key={item.tabId}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="sidebar-agent-review-item"
                      title={
                        canCloseout
                          ? `Mark ${item.title} reviewed`
                          : `Review blocked for ${item.title} until proof and handoff memory are ready`
                      }
                      onClick={() => {
                        setActiveTab(item.tabId);
                        setWorkspaceMode("split");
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
                        }}
                      >
                        {canCloseout ? "Review" : "Blocked review"}
                      </span>
                      <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                        {item.title} · {item.proofStatus} · {item.handoffStatus}{" "}
                        · {item.summary} · {item.detail}
                      </span>
                    </button>
                  );
                })}
                {agentLane.reviewItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-review-overflow"
                    title={`${agentLane.reviewItems.length - 3} review items hidden below the visible review queue`}
                  >
                    <span>+{agentLane.reviewItems.length - 3} more review</span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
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
                {agentLane.memoryItems.slice(0, 3).map((item) => (
                  <button
                    key={item.tabId}
                    type="button"
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-lane-memory"
                    title={`Copy memory for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      setWorkspaceMode("split");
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
                      Copy memory
                    </span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {item.title} · {item.memory}
                    </span>
                  </button>
                ))}
                {agentLane.memoryItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="sidebar-agent-memory-overflow"
                    title={`${agentLane.memoryItems.length - 3} memory rows hidden below the visible handoff-memory list`}
                  >
                    <span>+{agentLane.memoryItems.length - 3} more memory</span>
                    <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                      {agentLane.memoryItems[3].title} ·{" "}
                      {agentLane.memoryItems[3].memory}
                    </span>
                  </div>
                )}
              </div>
            )}
            <div style={styles.agentLaneList}>
              {agentLane.workstreams.slice(0, 3).map(({ tab, workstream }) => {
                const askText = latestMissionControlAskText(workstream);
                const title =
                  workstream.mission ?? workstream.prompt ?? tab.title;
                const scanStatus = workstreamScanStatus(workstream);
                const attention = workstreamAttentionText(workstream);
                return (
                  <button
                    key={tab.id}
                    type="button"
                    style={styles.agentRunItem}
                    data-testid="sidebar-agent-run-item"
                    title={`Focus ${title}`}
                    onClick={() => {
                      setActiveTab(tab.id);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(
                          formatAgentRunBrief(tab),
                        );
                      }
                      setWorkspaceMode("split");
                    }}
                  >
                    <span
                      style={styles.agentRunTitle}
                      data-testid="sidebar-agent-run-title"
                    >
                      {title}
                    </span>
                    <span
                      style={styles.agentRunMeta}
                      data-testid="sidebar-agent-run-status"
                    >
                      {scanStatus} ·{" "}
                      {workstreamLabel(workstream.provider).toLowerCase()} ·{" "}
                      {workstreamActivityText(workstream)} · {attention} ·{" "}
                      {formatWorkstreamOpsContext(workstream)}
                      {askText ? ` · ${askText}` : ""}
                    </span>
                  </button>
                );
              })}
              {agentLane.workstreams.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="sidebar-agent-run-overflow"
                  title={`${agentLane.workstreams.length - 3} agent runs hidden below the visible run list`}
                >
                  <span>+{agentLane.workstreams.length - 3} more agents</span>
                  <span style={{ ...styles.rowMeta, marginTop: 0 }}>
                    {workstreamScanStatus(agentLane.workstreams[3].workstream)}{" "}
                    ·{" "}
                    {workstreamLabel(
                      agentLane.workstreams[3].workstream.provider,
                    ).toLowerCase()}{" "}
                    ·{" "}
                    {workstreamActivityText(
                      agentLane.workstreams[3].workstream,
                    )}{" "}
                    ·{" "}
                    {workstreamAttentionText(
                      agentLane.workstreams[3].workstream,
                    )}{" "}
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

