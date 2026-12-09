import type { PaneTaskLine } from "./taskLine";

export type TerminalRuntimeStatus =
  | "starting"
  | "running"
  | "reconnected"
  | "stale"
  | "failed"
  | "exited";
export type TerminalRecoveryLifecycle =
  | "alive"
  | "dead-recoverable"
  | "closed-by-user"
  | "unknown";
export type TerminalActivityStatus =
  | "idle"
  | "running"
  | "success"
  | "error"
  | "cancelled";
export type TerminalActivitySource =
  | "shell-integration"
  | "command"
  | "output"
  | "system";
export type TaskLineupStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "cancelled";
export type TaskLineupPriority = "high" | "medium" | "low";
export type TaskLineupSource =
  | "todo-write"
  | "structured-signal"
  | "summary"
  | "lane-checklist"
  | "operator";

export interface TaskLineupItem {
  id: string;
  runId?: string;
  content: string;
  status: TaskLineupStatus;
  priority?: TaskLineupPriority;
  source: TaskLineupSource;
  updatedAt: number;
}

export interface TerminalActivitySummary {
  title: string;
  subtitle?: string;
  targetPath?: string;
  status: TerminalActivityStatus;
  progress?: number;
  command?: string;
  startedAt?: number;
  completedAt?: number;
  exitCode?: number;
  source: TerminalActivitySource;
  updatedAt: number;
}

export type TerminalPurposeSource =
  | "task-binding"
  | "workstream"
  | "manual"
  | "inferred"
  | "missing";

export interface TerminalPurpose {
  title: string;
  source: TerminalPurposeSource;
  updatedAt?: number;
}

export type TerminalMainUserAskSource =
  | "task-tool"
  | "status-sidecar"
  | "terminal-prompt"
  | "workstream"
  | "manual";

export interface TerminalMainUserAsk {
  text: string;
  source: TerminalMainUserAskSource;
  updatedAt: number;
  runId?: string;
}

export interface TerminalState {
  /** Shadow event authority; deliberately not persisted across browser clock epochs. */
  /** Explicit v2 publisher events; ephemeral and identity-fenced, never inferred from polling. */
  sessionSnapshotV2?: import("../../shared/sessionSnapshot.mjs").SessionSnapshot;
  statusEventPaneId?: string;
  sessionEventsV2?: import("../../shared/sessionEnvelope.mjs").SessionEnvelope[];
  sessionStateV2?: import("../../shared/sessionState.mjs").SessionState;
  /** Completion explicitly opened for review by the operator, persisted per pane. */
  reviewedCompletionAt?: number;
  reviewedCompletionSessionId?: string;
  id: string; // PTY ID
  paneId: string; // Which split pane this belongs to
  cols: number;
  rows: number;
  status?: TerminalRuntimeStatus;
  /** Provenance used for recovery decisions; never infer it from scrollback. */
  recoveryLifecycle?: TerminalRecoveryLifecycle;
  /** Provider conversation identity; never substitute cwd/title for this. */
  providerSessionId?: string;
  /** Set before an operator-issued kill so exit handling cannot auto-recover it. */
  manualStopRequested?: boolean;
  reused?: boolean;
  agentProvider?: AgentProvider;
  previewUrl?: string;
  currentActivity?: string;
  activityKind?: WorkstreamActivityKind;
  activityUpdatedAt?: number;
  durableActivity?: TerminalActivitySummary;
  activeRunId?: string;
  runClosed?: boolean;
  taskLineup?: TaskLineupItem[];
  purpose?: TerminalPurpose;
  mainUserAsk?: TerminalMainUserAsk;
  taskSidebarCollapsed?: boolean;
  terminalOutput?: string;
  terminalVisibleText?: string;
  terminalVisibleTextUpdatedAt?: number;
  /** Exact identity and live-bottom provenance of the rendered excerpt. */
  terminalVisibleTextPaneId?: string;
  terminalVisibleTextSessionId?: string;
  terminalVisibleTextRunId?: string;
  terminalVisibleTextDisplayOffset?: number;
  statusSummary?: WorkstreamStatusSummary;
  statusSummaryUpdatedAt?: number;
  statusSummarySource?: WorkstreamStatusSummarySource;
  statusSummaryError?: string;
  // TC-060: the always-true task line for this pane (vendor session record /
  // running process). Never blank, so the header never says "Task not captured".
  taskLine?: PaneTaskLine;
  // The second header row: what this pane is doing right now, under its goal.
  nowLine?: PaneTaskLine | null;
  lastStatusAt?: number;
  lastError?: string;
}

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  isHidden: boolean;
}

export interface SplitNode {
  id: string;
  type: "terminal" | "preview" | "split";
  direction?: "horizontal" | "vertical";
  children?: SplitNode[];
  sizes?: number[]; // percentage for each child (should sum to 100)
  cwd?: string; // initial CWD for terminal nodes
  previewUrl?: string;
  linkedTerminalPaneId?: string;
}

export interface Tab {
  /** Exact native scoped run; restores attach only and never recreate a shell. */
  scopedRuntime?: import("./scopedRuntime").ScopedRuntimeBinding | import("./scopedRuntime").ExclusiveOwnerRuntimeBinding;
  id: string;
  title: string;
  /** Operator-set topic, independent of status and automatic project titles. */
  topicLabel?: string;
  emoji: string;
  color: string;
  groupId: string | null;
  workstream?: WorkstreamMetadata;
  terminals: TerminalState[];
  initialCwd?: string;
  /** When the operator last opened this card (drives the "Latest use" order). */
  lastUsedAt?: number;
  /** Folder that decides this card's project when it differs from where its shell starts (a handover keeps its predecessor's). */
  projectCwd?: string;
  /** Stable name from an external restore manifest, when one exists. */
  restoreName?: string;
  splitLayout: SplitNode;
  activePaneId: string;
  /** Set when a parent agent's terminal opened this one as its helper (FEATURE-64). */
  childOf?: { parentPaneId: string; parentTabId: string; requestId: string };
  /** Explicit origin when opened by a bot or agent outside a parent pane. */
  openedBy?: { kind: "bot" | "agent" | "operator"; label?: string };
  /** Idempotent explicit project launch, independent of any parent terminal. */
  launchRequestId?: string;
  /** Sessions that handed over to this card's current one; their agents have stopped. */
  earlierSessions?: EarlierSession[];
  /** A blank placeholder card (the first one, or the one left when the last card is closed). It starts no shell until the operator clicks Start terminal. */
  unstarted?: boolean;
}

export interface EarlierSession {
  /** Daemon sessions still held (not killed) until the operator clears them. */
  ptyIds: string[];
  title: string;
  endedAt: number;
  /** The session's text, saved at the moment of handover so it never depends on the old terminal. */
  savedText?: string;
}

export type WorkstreamKind = "terminal" | "agent";
export type AgentProvider = "codex" | "claude" | "opencode" | "agy" | "shell";
export interface ManagedAgentLaunch {
  version: 1;
  provider: Exclude<AgentProvider, "shell">;
  task: string;
  model?: string;
  effort?: string;
}
export type WorkstreamStatus =
  | "ready"
  | "running"
  | "waiting"
  | "failed"
  | "done"
  | "stopped";
export type WorkstreamEventKind =
  | "created"
  | "provider"
  | "prompt"
  | "sent"
  | "status"
  | "control"
  | "signal";
export type WorkstreamPhase =
  | "queued"
  | "launching"
  | "active"
  | "needs-input"
  | "complete"
  | "reviewed"
  | "cancelling"
  | "interrupted"
  | "blocked";
export type WorkstreamReadiness =
  | "path-checked"
  | "provider-ready"
  | "auth-required"
  | "unknown";
export type WorkstreamActivityKind =
  | "starting"
  | "running"
  | "thinking"
  | "testing"
  | "editing"
  | "waiting"
  | "blocked"
  | "complete"
  | "idle";
export type WorkstreamActivitySource =
  | "structured"
  | "terminal"
  | "operator"
  | "system";
export type WorkstreamIsolationMode =
  | "shared-worktree"
  | "dedicated-worktree"
  | "unknown";
export type WorkstreamIsolationStatus =
  | "shared"
  | "requested"
  | "ready"
  | "unavailable"
  | "unknown";
export type WorktreeCleanupStatus =
  | "not-needed"
  | "available"
  | "requested"
  | "manual"
  | "removed"
  | "blocked";
export type WorkstreamLaunchProfile = "terminal" | "headless";
export type WorkstreamStatusSummaryLifecycle =
  | "working"
  | "unavailable"
  | "idle"
  | "waiting"
  | "blocked"
  | "stopped"
  | "done";
export type WorkstreamStatusSummaryConfidence = "low" | "medium" | "high";
export type WorkstreamStatusSummarySource = "fallback" | "process" | "sidecar";
export type WorkstreamExtractionProvenance =
  | "terminal-output"
  | "structured-signal"
  | "operator-prompt"
  | "summary";
export type WorkstreamCockpitObjectKind =
  | "task"
  | "blocker"
  | "evidence"
  | "next-action";
export type WorkstreamCockpitObjectStatus = "open" | "accepted" | "dismissed";
export type WorkstreamCockpitObjectReviewState =
  | "new"
  | "accepted"
  | "dismissed"
  | "prompted"
  | "proof-requested";

export interface WorkstreamExtractedItem {
  id: string;
  text: string;
  provenance: WorkstreamExtractionProvenance;
  at: number;
  excerpt: string;
  sourceHash: string;
}

export interface WorkstreamCockpitObject {
  id: string;
  kind: WorkstreamCockpitObjectKind;
  text: string;
  status: WorkstreamCockpitObjectStatus;
  reviewState: WorkstreamCockpitObjectReviewState;
  source: WorkstreamExtractionProvenance;
  sourceExcerpt: string;
  sourceHash: string;
  ownerTabId: string;
  createdAt: number;
  updatedAt: number;
  resolvedAt?: number;
}

export interface WorkstreamStatusSummary {
  /** Provider conversation owning these labels; never carry text across sessions. */
  sessionId?: string;
  task: string;
  // The status hook's own last-write time (ms epoch). It fires on prompt/tool/turn-end
  // events and STOPS when the turn ends, so the badge reconciler uses it to tell a live
  // turn from a finished one — unlike terminal output, which a ticking status bar keeps
  // fresh forever.
  updatedAt?: number;
  // Main operator/user ask for this terminal or agent run. This is distinct from
  // `task`, which is the current activity/title summary.
  userTask?: string;
  /** The operator's most recent request, verbatim from this pane's hook (TF-094).
   *  Only a Goal fallback when the opening request is refused; never authority. */
  latestRequest?: string;
  /** TF-091: the only Goal a card shows — the operator's goal command, else the agent's
   *  newest "Goal:" line, else a helper brief's goal. Absent = "No goal yet". */
  statedGoal?: string;
  /** TF-091: the agent's newest "Task:" line. Absent = "No task yet". */
  statedTask?: string;
  /** Explicit sidecar goal, kept separate from the current task/activity line. */
  mainTask?: string;
  mainTaskSource?: "about-what" | "plan-explanation" | "goal-task" | "agent-goal" | "opening-request" | "user-prompt";
  // True when `status` came from the agent's OWN live session log (TF-044). That is
  // stronger evidence than lifecycle words left on the screen from an earlier turn.
  statusFromAgentLog?: boolean;
  // True only when the status hook observed a completed `$done` or `/done` turn.
  // Kept separate from lifecycle because a completed turn is also correctly Idle.
  completedByCommand?: boolean;
  /** Explicit provider turn-end event, distinct from process exit or silence. */
  completedAt?: number;
  completionSource?: "hook-stop" | "vendor-turn-complete" | "done-command";
  questionId?: string;
  reportedEventKind?: "turn-started" | "turn-completed";
  waitingReason?: "approval" | "input" | "blocked";
  path: string;
  now: string;
  status: WorkstreamStatusSummaryLifecycle;
  provider?: AgentProvider;
  confidence?: WorkstreamStatusSummaryConfidence;
  proof?: string;
  blocker?: string;
  tasks?: WorkstreamExtractedItem[];
  blockers?: WorkstreamExtractedItem[];
  evidence?: WorkstreamExtractedItem[];
  nextActions?: WorkstreamExtractedItem[];
  // True when `tasks` is the agent's real Claude TodoWrite list (from the status
  // sidecar), not heuristic summary extraction → render as the `todo-write` source.
  tasksFromTodoWrite?: boolean;
  // Rolling log of the agent's recent actions (what it actually did), newest last.
  // Shown when there's no task list — reliable, not inferred.
  recent?: Array<{ text: string; at: number }>;
  // The agent's own last words (captured by the Stop hook from the turn transcript).
  // Used as the header title when there's no task list — what the model SAID it's doing,
  // not a heuristic scrape of terminal output.
  narration?: string;
  /** Provider-reported model and token pressure for this exact conversation. */
  budget?: import("./agentBudget").AgentBudgetSnapshot;
}

export interface WorkstreamMetadata {
  kind: WorkstreamKind;
  canonicalTaskId?: string;
  provider?: AgentProvider;
  providerAvailable?: boolean;
  providerAvailabilityMessage?: string;
  role?: string;
  mission?: string;
  prompt?: string;
  cwd?: string;
  cwdLabel?: string;
  gitRoot?: string;
  gitBranch?: string;
  gitDirty?: boolean;
  worktreePath?: string;
  isolationMode?: WorkstreamIsolationMode;
  isolationStatus?: WorkstreamIsolationStatus;
  isolationNote?: string;
  worktreeCleanupStatus?: WorktreeCleanupStatus;
  worktreeCleanupNote?: string;
  startupCommand?: string;
  launchProfile?: WorkstreamLaunchProfile;
  providerSessionId?: string;
  restoreStatus?:
    | "live-attached"
    | "resuming"
    | "resume-failed"
    | "reconstructed"
    | "needs-auth";
  restoreFailureReason?: string;
  phase?: WorkstreamPhase;
  launchMode?: string;
  readinessCheck?: string;
  authCheck?: string;
  readiness?: WorkstreamReadiness;
  stopBehavior?: string;
  controlProtocol?: string;
  structuredStatus?: boolean;
  currentActivity?: string;
  activityKind?: WorkstreamActivityKind;
  activitySource?: WorkstreamActivitySource;
  activityUpdatedAt?: number;
  lastSummary?: string;
  nextAction?: string;
  evidence?: string;
  memory?: string;
  stage?: string;
  artifact?: string;
  confidence?: string;
  risk?: string;
  terminalOutput?: string;
  terminalOutputUpdatedAt?: number;
  statusSummary?: WorkstreamStatusSummary;
  statusSummaryUpdatedAt?: number;
  statusSummarySource?: WorkstreamStatusSummarySource;
  statusSummaryError?: string;
  // TC-060: the always-true task line for this pane (vendor session record /
  // running process). Never blank, so the header never says "Task not captured".
  taskLine?: PaneTaskLine;
  taskLineup?: TaskLineupItem[];
  activeRunId?: string;
  extractedTasks?: WorkstreamExtractedItem[];
  extractedBlockers?: WorkstreamExtractedItem[];
  extractedEvidence?: WorkstreamExtractedItem[];
  extractedNextActions?: WorkstreamExtractedItem[];
  cockpitObjects?: WorkstreamCockpitObject[];
  promptCount?: number;
  sentCount?: number;
  signalCount?: number;
  processedStructuredSignals?: string[];
  controlCount?: number;
  outcome?: string;
  runId?: string;
  exitCode?: number;
  inputQueue?: WorkstreamInput[];
  events?: WorkstreamEvent[];
  generation?: number;
  status: WorkstreamStatus;
  createdAt: number;
  completedAt?: number;
  reviewedAt?: number;
  lastActivityAt?: number;
}

export interface WorkstreamInput {
  id: string;
  text: string;
  createdAt: number;
  sentAt?: number;
  source?: "operator" | "mission-control";
  label?: string;
}

export interface WorkstreamEvent {
  id: string;
  kind: WorkstreamEventKind;
  label: string;
  detail?: string;
  status?: WorkstreamStatus;
  at: number;
}

export interface Group {
  id: string;
  name: string;
  color: string;
  emoji?: string;
  emojiSource?: "generated" | "user";
  projectRoot?: string;
  lastActiveTabId?: string;
}

export interface OpenFile {
  path: string;
  name: string;
  dirty: boolean;
}

export type WorkspaceMode = "canvas" | "split" | "graph" | "tasks" | "agents" | "factory";
export type TerminalRendererMode =
  | "auto"
  | "web-xterm"
  | "native-vte"
  | "native-gpu"
  | "canvas2d";

export interface WorkspaceUiState {
  workspaceMode: WorkspaceMode;
  terminalRendererMode: TerminalRendererMode;
  immersiveTerminal: {
    enabled: boolean;
    tabId: string | null;
    paneId: string | null;
  };
  fileExplorerWidth: number;
  fileExplorerCollapsed: boolean;
  canvasSidebarCollapsed: boolean;
  canvasSidebarSortMode: "manual" | "project";
  /** How the Manual list is ordered: your own drag order, or automatically by latest use / name. */
  canvasSidebarManualOrderBy: "custom" | "recent" | "name";
  /** Sidebar-only order for Manual mode; never controls map geometry. */
  canvasSidebarManualOrder: string[];
  /** Order of project groups in the By-project list: creation order, new at the end, user-rearrangeable. */
  canvasSidebarGroupOrder: string[];
  terminalSidebarCollapsed: boolean;
  primarySidebarCollapsed: boolean;
  primarySidebarPanel: "sessions" | "map" | "tasks";
  projectSidebarExpandedSections: string[];
  previewUrl: string;
  /** Workstream Quest is opt-in (public preview); on for anyone who already used it. */
  workstreamQuestEnabled: boolean;
}

export type CanvasNodeType = "terminal" | "file" | "note" | "preview" | "board";

export type MasterPlanTaskStatus =
  | "todo"
  | "in-progress"
  | "blocked"
  | "done"
  | "unknown";

export interface CanvasTaskBinding {
  taskId: string;
  planPath?: string;
}

export interface CanvasNode {
  id: string;
  type: CanvasNodeType;
  title: string;
  /** Operator-set terminal topic; inference never writes this field. */
  topicLabel?: string;
  labelColor?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  filePath?: string;
  terminalTabId?: string;
  terminalPtyId?: string;
  userSized?: boolean;
  content?: string;
  terminalCwd?: string;
  previewUrl?: string;
  previewPaneId?: string;
  linkedTerminalPaneId?: string;
  taskBinding?: CanvasTaskBinding;
  taskSidebarCollapsed?: boolean;
}

export interface CanvasState {
  nodes: CanvasNode[];
  selectedNodeId: string | null;
  selectedNodeIds?: string[];
  viewport: {
    x: number;
    y: number;
    zoom: number;
  };
}
