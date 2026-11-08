import {authoritativeSessionView,pendingSessionQuestionView} from "./sessionStateAdapter";
import type {SessionState} from "../../shared/sessionState.mjs";
import type {
  Group,
  TaskLineupItem,
  TerminalMainUserAsk,
  TerminalPurposeSource,
  TerminalRuntimeStatus,
  WorkstreamStatusSummary,
} from "./types";
import {
  buildShellTerminalHeaderViewModel,
  headerTextsEquivalent,
  type HeaderFieldSource,
} from "./terminalHeaderViewModel";
import { type AttentionState } from "./terminalAttention";
import { reconcileSessionStatus } from "./sessionStatus";
import {
  preferPaneTaskLine,
  resolvePaneTaskLine,
  type PaneTaskLine,
} from "./taskLine";
import {
  isSupervisedMetaProcessTask,
  labelIsMangled,
  qualityCheckAuthoritativeTaskLabel,
  qualityCheckGoalLabel,
  qualityCheckNowLabel,
  qualityCheckUserAskLabel,
  stripComposerChrome,
} from "./terminalHeaderQuality";

export type TerminalHeaderStatus =
  | "idle"
  | "working"
  | "waiting"
  | "blocked"
  | "done"
  | "unavailable"
  | "ended"
  | "interrupted";

export type TerminalHeaderWorkspaceSource = "workspace";
export type TerminalHeaderGoalSource =
  | "task-tool"
  | "user-prompt"
  | "plan-binding"
  | "plan-explanation"
  | "goal-task"
  | "agent-goal"
  | "sidecar-todo"
  | "manual"
  | "workstream"
  | "shell-role"
  // TC-060: derived from the vendor's own session record or the running process.
  | "task-line"
  | "missing"
  | "none";
export type TerminalHeaderActivitySource =
  | "task-tool"
  | "durable-command"
  | "shell-marker"
  | "status-summary"
  | "missing"
  | "neutral";
export type TerminalHeaderPathSource =
  | "live-cwd"
  | "spawn-cwd"
  | "project-root"
  | "unknown";

export interface TerminalHeaderState {
  paneId: string;
  terminalId: string;
  runId?: string;
  workspace: string;
  contextLabel: string;
  hasCapturedContext: boolean;
  userGoal: string | null;
  goalLabel: string;
  taskDescription: string;
  hasCapturedGoal: boolean;
  currentActivity: string;
  fullPath: string;
  status: TerminalHeaderStatus;
  /** Viewer-facing attention state: does this pane need me / is it busy / idle. */
  attention: AttentionState;
  sources: {
    workspace: TerminalHeaderWorkspaceSource;
    goal: TerminalHeaderGoalSource;
    context: HeaderFieldSource;
    activity: TerminalHeaderActivitySource;
    path: TerminalHeaderPathSource;
  };
  version: number;
  updatedAt: number;
  debug: Record<string, string | boolean | number | undefined>;
}

/** Return a current step only when it adds information beyond Task/Goal. */
export function resolveDistinctHeaderNow(
  task: string | null | undefined,
  now: string | null | undefined,
): string | undefined {
  const candidate = now?.trim();
  if (!candidate || !qualityCheckNowLabel(candidate).ok) return undefined;
  if (isSupervisedMetaProcessTask(candidate)) return undefined;
  const normalize = (value: string) =>
    value
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const normalizedCandidate = normalize(candidate);
  if (!normalizedCandidate) return undefined;
  if (normalizedCandidate === normalize(task ?? "")) return undefined;
  if (/^(?:Working|Running|Running\s*\.{3}|Processing|Processing\s*\.{3}|Ready|Idle|Awaiting next action|Working on the current task|Working on the current request|Status unavailable|Activity not captured)$/i.test(candidate)) {
    return undefined;
  }
  return candidate;
}

/**
 * The map card's Task row. Each candidate must add something beyond the Goal; an
 * in-progress checklist item still beats the placeholder even when it matches the
 * Goal. Only when nothing else spoke does the status request get the task gate.
 */
export function resolveMapCardTaskRow(input: {
  goal?: string | null;
  lineupTask?: string | null;
  taskLine?: string | null;
  durableActivityTask?: string | null;
  statusTask?: string | null;
  // TF-089: a chat with no task list (or whose only known task IS the Goal) used to
  // fall to "Task not captured" even though its latest request or the agent's own
  // latest plain step was known. These are the last real candidates before it.
  latestRequest?: string | null;
  narration?: string | null;
}): string | undefined {
  return (
    resolveDistinctHeaderNow(input.goal, input.lineupTask) ??
    resolveDistinctHeaderNow(input.goal, input.taskLine) ??
    resolveDistinctHeaderNow(input.goal, input.durableActivityTask) ??
    (input.statusTask && /\{[^{}]+\}/.test(input.statusTask)
      ? undefined
      : resolveDistinctHeaderNow(input.goal, input.statusTask)) ??
    (input.lineupTask?.trim() || undefined) ??
    distinctStatusTask(input.goal, input.statusTask) ??
    distinctStatusTask(input.goal, input.latestRequest) ??
    distinctNarrationTask(input.goal, input.narration)
  );
}

// The agent's own latest plain-language step ("Logging this in the issue tracker
// before I fix the cause."). Agent prose, so only the task gate applies, not the
// user-ask gate.
function distinctNarrationTask(goal?: string | null, value?: string | null) {
  const candidate = value?.trim();
  if (
    !candidate ||
    !qualityCheckAuthoritativeTaskLabel(candidate, { maxLength: 150 }).ok ||
    isSupervisedMetaProcessTask(candidate) ||
    headerTextsEquivalent(goal, candidate)
  ) {
    return undefined;
  }
  return candidate;
}

// The status summary's task is the pane's latest request or declared step, so it is
// judged by the same task gate as the split view (TF-065), not the current-step gate
// that rejected ordinary requests. It may be the operator's raw prompt, so the
// user-ask gate must also pass: no commands, paths, or shell syntax. The map Task
// row is a two-line box.
function distinctStatusTask(goal?: string | null, value?: string | null) {
  const candidate = value?.trim();
  if (
    !candidate ||
    !qualityCheckAuthoritativeTaskLabel(candidate, { maxLength: 150 }).ok ||
    !qualityCheckUserAskLabel(candidate, { maxLength: 150 }).ok ||
    isSupervisedMetaProcessTask(candidate) ||
    headerTextsEquivalent(goal, candidate)
  ) {
    return undefined;
  }
  return candidate;
}

function goalSourceFrom(
  fieldSource: HeaderFieldSource,
  mainUserAsk?: TerminalMainUserAsk | null,
): TerminalHeaderGoalSource {
  if (fieldSource === "task-list") return "task-tool";
  if (fieldSource === "task-tool") return "task-tool";
  if (fieldSource === "manual") return "manual";
  if (fieldSource === "user-prompt") return "user-prompt";
  if (fieldSource === "plan-binding") return "plan-binding";
  if (fieldSource === "sidecar-todo") return "sidecar-todo";
  if (fieldSource === "plan-explanation") return "plan-explanation";
  if (fieldSource === "goal-task") return "goal-task";
  if (fieldSource === "agent-goal") return "agent-goal";
  if (fieldSource === "workstream") return "workstream";
  if (fieldSource === "shell-role") return "shell-role";
  if (fieldSource === "task-line") return "task-line";
  if (fieldSource === "missing") return "missing";
  if (fieldSource === "status-summary") return "missing";
  if (fieldSource !== "user-task") return "none";
  switch (mainUserAsk?.source) {
    case "terminal-prompt":
      return "user-prompt";
    case "status-sidecar":
      return "sidecar-todo";
    case "manual":
      return "manual";
    case "workstream":
      return "workstream";
    case "task-tool":
      return "task-tool";
    default:
      return "missing";
  }
}

function isPaneGoalCandidate(
  value: string,
  task?: string | null,
  allowTrustedAboutWhat = false,
) {
  const text = value.trim();
  if (!qualityCheckGoalLabel(text, {
    allowAboutWhatVoice: true,
    allowTrustedAboutWhat,
    maxLength: 150,
  }).ok) return false;
  if (task && text.localeCompare(task.trim(), undefined, { sensitivity: "accent" }) === 0) return false;
  if (/^(?:works?\.?|run|running|testing|checking|verifying|fixing)\b/i.test(text)) return false;
  if (/\bcommit and push\b.*\b(?:regression tests?|test suite)\b/i.test(text)) return false;
  if (/^Make (?:[A-Z][\w-]*|this project|the project) work clear and dependable so people can resume it confidently[.!]?$/i.test(text)) return false;
  return true;
}

function activitySourceFrom(
  fieldSource: HeaderFieldSource,
  trustedActivitySummary?: boolean,
): TerminalHeaderActivitySource {
  if (fieldSource === "missing") return "missing";
  if (fieldSource === "task-list") return "task-tool";
  if (trustedActivitySummary) return "durable-command";
  if (fieldSource === "status-summary") return "status-summary";
  return "neutral";
}

function statusFromSummary(
  summary?: WorkstreamStatusSummary | null,
  terminalStatus?: TerminalRuntimeStatus | null,
): TerminalHeaderStatus {
  if (summary?.status === "waiting") return "waiting";
  if (summary?.status === "blocked") return "blocked";
  if (summary?.status === "done") return "done";
  if (summary?.status === "working") return "working";
  if (terminalStatus === "failed") return "blocked";
  if (terminalStatus === "exited") return "done";
  if (terminalStatus === "running" || terminalStatus === "reconnected")
    return "working";
  return "idle";
}

function pathSource(input: {
  liveCwd?: string | null;
  spawnCwd?: string | null;
  project?: Pick<Group, "projectRoot"> | null;
}): TerminalHeaderPathSource {
  if (input.liveCwd) return "live-cwd";
  if (input.spawnCwd) return "spawn-cwd";
  if (input.project?.projectRoot) return "project-root";
  return "unknown";
}

/**
 * The last line each pane actually displayed, so a render that arrives without one
 * repeats the pane's own words instead of falling to the placeholder. Bounded, and
 * every entry is replaced by the next poll.
 */
const lastKnownTaskLine = new Map<string, PaneTaskLine>();
const LAST_KNOWN_LIMIT = 400;
const HEADER_ROW_STABILITY_MS = 5_000;
const lastRenderedHeaderRows = new Map<
  string,
  { goal: string; context: string; activity: string; changedAt: number }
>();

function rememberTaskLine(key: string, line: PaneTaskLine) {
  const known = lastKnownTaskLine.get(key);
  if (known === line) return;
  // Rank-aware: a momentary line (the tool of the second) must not become the pane's
  // remembered answer once its goal is known, or the row flips between them.
  const best = preferPaneTaskLine(known, line) ?? line;
  lastKnownTaskLine.delete(key);
  lastKnownTaskLine.set(key, best);
  if (lastKnownTaskLine.size > LAST_KNOWN_LIMIT) {
    const oldest = lastKnownTaskLine.keys().next();
    if (!oldest.done) lastKnownTaskLine.delete(oldest.value);
  }
}

/** Tests only: the memory is process-wide by design. */
export function resetKnownTaskLines() {
  lastKnownTaskLine.clear();
  lastRenderedHeaderRows.clear();
}

function stabilizeHeaderRows(
  key: string,
  candidate: { goal: string; context: string; activity: string },
  now: number,
  allowGoalChange = false,
) {
  const previous = lastRenderedHeaderRows.get(key);
  if (!previous) {
    const first = { ...candidate, changedAt: now };
    lastRenderedHeaderRows.set(key, first);
    return first;
  }
  const stableCandidate = allowGoalChange
    ? candidate
    : { ...candidate, goal: previous.goal, context: previous.context };
  const changed =
    previous.goal !== stableCandidate.goal ||
    previous.context !== stableCandidate.context ||
    previous.activity !== candidate.activity;
  if (changed && now - previous.changedAt < HEADER_ROW_STABILITY_MS) {
    return previous;
  }
  const next = { ...stableCandidate, activity: candidate.activity, changedAt: changed ? now : previous.changedAt };
  lastRenderedHeaderRows.set(key, next);
  return next;
}

export function buildTerminalHeaderState(input: {
  sessionStateV2?:SessionState;
  providerSessionId?:string;
  sessionStateNow?:number;
  paneId: string;
  /** The pane's own name; names the pane when no folder is known. */
  paneName?: string | null;
  terminalId: string;
  runId?: string;
  project?: Pick<Group, "id" | "name" | "projectRoot"> | null;
  liveCwd?: string | null;
  spawnCwd?: string | null;
  liveGitRoot?: string | null;
  terminalStatus?: TerminalRuntimeStatus | null;
  taskLineup?: TaskLineupItem[];
  activeRunId?: string;
  mainUserAsk?: TerminalMainUserAsk | null;
  statusSummary?: WorkstreamStatusSummary | null;
  summary?: WorkstreamStatusSummary | null;
  neutralTitle?: string | null;
  trustedActivitySummary?: boolean;
  contextPurposeTitle?: string | null;
  contextPurposeSource?: TerminalPurposeSource | null;
  workstreamTitle?: string | null;
  paneKind?: "agent" | "shell";
  activelyWorking?: boolean;
  updatedAt?: number;
  version?: number;
  // TC-060: the always-true line from the vendor's own session record / process.
  taskLine?: PaneTaskLine | null;
}): TerminalHeaderState {
  const effectiveLiveCwd =
    input.liveCwd ?? input.spawnCwd ?? input.project?.projectRoot;
  const effectiveSummary = input.statusSummary?.tasksFromTodoWrite
    ? undefined
    : input.summary;
  // The sidecar keeps the validated about-what answer independently of the transient
  // run id. Recover it after restart/continuation before the poll loop restores
  // mainUserAsk; internal Codex goal-task values are filtered before this point.
  const persistedMainTask = input.statusSummary?.mainTask?.trim();
  const statusSummaryHasAboutWhat =
    input.statusSummary?.mainTaskSource === "about-what" ||
    /^\$about-what$/i.test(input.statusSummary?.userTask?.trim() ?? "");
  const persistedOpeningAsk: TerminalMainUserAsk | undefined =
    !input.mainUserAsk &&
    persistedMainTask &&
    qualityCheckGoalLabel(persistedMainTask, {
      allowAboutWhatVoice: true,
      allowTrustedAboutWhat: statusSummaryHasAboutWhat,
      maxLength: 150,
    }).ok
      ? {
          text: persistedMainTask,
           source: "terminal-prompt",
          updatedAt: input.statusSummary?.updatedAt ?? Date.now(),
        }
      : undefined;
  // A legacy sidecar ask is agent metadata, not a manually pinned operator Goal.
  // Validate its complete text before compacting away paths or protocol instructions.
  const sidecarAskIsUsable = input.mainUserAsk?.source !== "status-sidecar" ||
    !/(?:^|\s)\/(?:tmp|home|media|var|usr|opt)\//i.test(input.mainUserAsk.text);
  const effectiveMainUserAsk = sidecarAskIsUsable ? input.mainUserAsk ?? persistedOpeningAsk : persistedOpeningAsk;
  // TC-060 R1: a pane that has not polled yet — or one only ever drawn in the
  // sidebar, never mounted — still gets a true line. The last rung needs no I/O,
  // so nothing can fall through to "Task not captured".
  // Everything this caller ALREADY knows has to be offered to the ladder. Passing only
  // the folder guaranteed the last rung, which is how a pane whose own task list was
  // visible on screen still rendered "Sitting at a command prompt in hermes"
  // (live report 2026-07-25). Filler is only ever legitimate when nothing is known.
  // Deliberately narrow: the in-progress todo and the status summary have their OWN
  // paths through the view model, and feeding them here stole their provenance. Only
  // the two facts nothing else offers the ladder are passed — the last FINISHED step,
  // and the operator's ask for THIS run (an ask from a previous run is not the plan).
  const lastCompletedLineupItem = [...(input.taskLineup ?? [])]
    .reverse()
    .find((item) => item.status === "completed");
  const currentRunId = input.activeRunId ?? input.runId;
  const askIsForThisRun =
    !effectiveMainUserAsk?.runId ||
    !currentRunId ||
    effectiveMainUserAsk.runId === currentRunId;
  // A STORED line that is itself the folder template must not outrank what this caller
  // knows. `Terminal.tsx` re-stores the resolver's line on every poll, so a template
  // computed from a thin status file was permanently winning here — the enrichment
  // below could never run. Treat that one source as "nothing known" and re-resolve.
  const storedTaskLine =
    input.taskLine?.source === "shell-state" && !input.taskLine.rejected
      ? null
      : input.taskLine;
  const summaryTaskLine =
    input.statusSummary?.tasksFromTodoWrite &&
    input.statusSummary.task.trim() &&
    !/^(?:Task not captured|Activity not captured|Idle|Working|Ready|Unknown)$/i.test(
      input.statusSummary.task.trim(),
    ) &&
    // A "declared" task line must be readable work, not a command echo. A sidecar
    // whose summary.task was the operator's "$done" otherwise won the ladder and
    // blanked a pane whose real plan-explanation goal was sitting right there
    // (2026-09-16 sweep: 13bec681, b88b36b6, e4e8a069, f29e5ba3).
    qualityCheckAuthoritativeTaskLabel(input.statusSummary.task.trim()).ok
      ? {
          text: input.statusSummary.task.trim(),
          source: "declared" as const,
          capturedAt: input.statusSummary.updatedAt ?? Date.now(),
          expiresAt: null,
        }
      : null;
  // A pane's line arrives from several routes (the central poll, the pane's own poll,
  // the persisted snapshot) and any single render can arrive before or between them —
  // a reattach, a pane-id switch on the map, a store rebuild. The row then flipped
  // between the real task and "No task declared" every few seconds (operator report
  // 2026-07-28). Remembering the pane's OWN last resolved line makes that flap
  // impossible: a render with nothing in hand repeats what this pane last said instead
  // of announcing that nothing is known. Nothing is invented — it is the same line the
  // ladder produced for this pane, and the next poll overwrites it.
  const memoryKey = input.paneId ?? input.terminalId ?? null;
  const rememberedTaskLine = memoryKey
    ? lastKnownTaskLine.get(memoryKey)
    : undefined;
  // The in-progress item is normally the summary path's to own (`tasksFromTodoWrite`),
  // and feeding it here stole that provenance — two tests catch it. But when the summary
  // CANNOT use it, withholding it just loses the task: 26 panes whose list named their
  // work still rendered "No task declared" on first draw (live report 2026-07-26). So it
  // is offered only in exactly that case.
  // Offered unconditionally. The earlier guard withheld it whenever the summary CLAIMED
  // the list (`tasksFromTodoWrite`), but claiming is not producing: 6 panes whose only
  // item named their work still rendered "No task declared" because the summary then
  // yielded no task row either. Provenance is safe without the guard — the view model
  // takes the summary's description FIRST and only falls back to this line.
  const activeLineupItem = (input.taskLineup ?? []).find(
    (item) => item.status === "in_progress",
  );
  const effectiveTaskLine =
    storedTaskLine ??
    summaryTaskLine ??
    rememberedTaskLine ??
    resolvePaneTaskLine({
      now: Date.now(),
      currentStep: activeLineupItem?.content ?? null,
      lastCompletedTask: lastCompletedLineupItem?.content ?? null,
      facts:
        effectiveMainUserAsk?.text && askIsForThisRun
          ? { operatorRequest: effectiveMainUserAsk.text }
          : null,
      folder: effectiveLiveCwd?.split("/").filter(Boolean).pop() ?? null,
      busy:
        input.terminalStatus === "running" || input.activelyWorking === true,
    });
  if (memoryKey && effectiveTaskLine && effectiveTaskLine.source !== "shell-state") {
    rememberTaskLine(memoryKey, effectiveTaskLine);
  }
  const view = buildShellTerminalHeaderViewModel({
    project: input.project,
    paneName: input.paneName,
    liveCwd: effectiveLiveCwd,
    liveGitRoot: input.liveGitRoot,
    terminalStatus: input.terminalStatus,
    taskLineup: input.taskLineup,
    activeRunId: input.activeRunId ?? input.runId,
    mainUserAsk: effectiveMainUserAsk,
    statusSummary: input.statusSummary,
    summary: effectiveSummary,
    neutralTitle: input.neutralTitle,
    trustedActivitySummary: input.trustedActivitySummary,
    contextPurposeTitle: input.contextPurposeTitle,
    contextPurposeSource: input.contextPurposeSource,
    workstreamTitle: input.workstreamTitle,
    paneKind: input.paneKind,
    activelyWorking: input.activelyWorking,
    taskLine: effectiveTaskLine,
  });
  const shellRoleContext =
    input.paneKind === "shell" && view.taskDescription.source === "shell-role"
      ? "Nothing asked in this pane yet"
      : undefined;
  const goalTaskSource =
    input.statusSummary?.mainTaskSource === "goal-task" ||
    input.statusSummary?.mainTaskSource === "agent-goal";
  const explicitGoalText =
    shellRoleContext
      ? shellRoleContext
      : view.context.source === "shell-role"
        ? view.context.text
      : (input.statusSummary?.mainTaskSource === "plan-explanation" ||
          input.statusSummary?.mainTaskSource === "opening-request" ||
          input.statusSummary?.mainTaskSource === "about-what" ||
          goalTaskSource) &&
        input.statusSummary?.mainTask &&
        (input.statusSummary.mainTaskSource === "opening-request" ||
          qualityCheckGoalLabel(input.statusSummary.mainTask, {
            allowAboutWhatVoice: true,
            // A goal declared through the provider's goal tool is pane-owned by
            // construction, so it does not need the 8-word durable-goal bar that an
            // auto-derived summary does ("Make goal workflow reliable" is real).
            allowTrustedAboutWhat: statusSummaryHasAboutWhat || goalTaskSource,
            maxLength: 150,
          }).ok) &&
        (input.statusSummary.mainTaskSource === "opening-request" ||
          isPaneGoalCandidate(
            input.statusSummary.mainTask,
            view.taskDescription.text,
            statusSummaryHasAboutWhat || goalTaskSource,
          ))
        // An opening request keeps its conversational wording, but a pasted link or
        // absolute path is still Class C2 chrome, never part of the goal — strip it
        // rather than let `https://…` / `file:///home/…` stand as the pane's Task.
        // Visibly damaged text (Class D3) is refused outright, never rendered.
        ? (() => {
            const cleaned = stripComposerChrome(input.statusSummary.mainTask);
            return cleaned && !labelIsMangled(cleaned) ? cleaned : undefined;
          })()
        : undefined;
  const goalSource = explicitGoalText
    ? shellRoleContext || view.context.source === "shell-role"
      ? "shell-role"
      : input.statusSummary?.mainTaskSource === "goal-task"
      ? "goal-task"
      : input.statusSummary?.mainTaskSource === "agent-goal"
      ? "agent-goal"
      : input.statusSummary?.mainTaskSource === "opening-request"
      ? "user-prompt"
      : input.statusSummary?.mainTaskSource === "plan-explanation"
      ? "plan-explanation"
      : goalSourceFrom("user-task", effectiveMainUserAsk)
    : goalSourceFrom(view.taskDescription.source, effectiveMainUserAsk);
  const goalLabel = explicitGoalText ?? view.taskDescription.text;
  const normalizedContext = view.context.text.trim().toLowerCase();
  const normalizedActivity = view.now.text.trim().toLowerCase();
  const contextIsCaptured =
    view.context.text.trim() !== "" &&
    view.context.text.trim() !== "Goal not captured" &&
    view.context.text.trim() !== "Context not captured" &&
    normalizedContext !== normalizedActivity;
  const sidecarGoalText = undefined;
  const taskLineCarriesDurableIdentity = Boolean(
    effectiveTaskLine &&
      /^(?:declared|context-summary|opening-request|plan-purpose|session-title|operator-request)$/.test(
        effectiveTaskLine.source,
      ),
  );
  const resolvedContextLabel =
    explicitGoalText ??
    sidecarGoalText ??
    (contextIsCaptured ? view.context.text : "Goal not captured");
  const resolvedContextSource: HeaderFieldSource = explicitGoalText || sidecarGoalText
    ? shellRoleContext || view.context.source === "shell-role"
      ? "shell-role"
      : "sidecar-todo"
    : contextIsCaptured
    ? input.statusSummary?.userTask &&
      view.context.text.trim() === input.statusSummary.userTask.trim()
      ? "sidecar-todo"
      : input.statusSummary?.mainTask &&
          view.context.text.trim() === input.statusSummary.mainTask.trim()
        ? "sidecar-todo"
      : effectiveMainUserAsk?.text &&
          view.context.text.trim() === effectiveMainUserAsk.text.trim()
        ? effectiveMainUserAsk.source === "terminal-prompt"
          ? "user-prompt"
          : effectiveMainUserAsk.source === "status-sidecar"
            ? "sidecar-todo"
            : view.context.source
        : view.context.source
    : "missing";
  // TC-060: the fallback line always fills the Task row, but it is NOT a declared
  // goal — the activity line must keep treating those panes as goal-less, or a
  // visibly busy terminal stops saying so.
  // `task-line` is a transport wrapper, not a provenance category. A recovered
  // opening request/session title is a real Task even though it crossed the
  // task-line ladder; a running command or recent activity is still only Now.
  const hasCapturedGoal =
    goalSource !== "none" &&
    goalSource !== "missing" &&
    (goalSource !== "task-line" || taskLineCarriesDurableIdentity) ||
    Boolean(sidecarGoalText);
  const headerStatus = statusFromSummary(
    input.summary ?? input.statusSummary,
    input.terminalStatus,
  );
  // Badge from the agent's reported status ONLY (pure event state — no clock, no
  // scrollback). Views render paneBadgeAttention(terminal) from the store; this field
  // mirrors the same computation for consumers of the header state.
  const reconcileSummary = input.summary ?? input.statusSummary;
  const attention = reconcileSessionStatus({
    summaryStatus: reconcileSummary?.status,
  }).attention;
  // The view model has already quality-gated the Now line. Preserve its concrete
  // current step even when it happens to match the Task text; replacing it with
  // "Working" loses the pane's only useful description of what is happening.
  const currentActivity = view.now.text;
  const activitySource =
    currentActivity === "Working" && view.now.text !== "Working"
      ? "missing"
      : currentActivity === view.now.text
        ? activitySourceFrom(view.now.source, input.trustedActivitySummary)
        : "missing";

  const stableRows = input.terminalId.startsWith("terminal-")
    ? stabilizeHeaderRows(
        input.paneId ?? input.terminalId,
      {
        goal: goalLabel,
        context: resolvedContextLabel,
        activity: currentActivity,
      },
      Date.now(),
      Boolean(explicitGoalText || sidecarGoalText || input.mainUserAsk?.source === "status-sidecar"),
    )
    : {
        goal: goalLabel,
        context: resolvedContextLabel,
        activity: currentActivity,
      };

  const authority=authoritativeSessionView(input.sessionStateV2,input.sessionStateNow);
  const pendingQuestion=pendingSessionQuestionView(input.sessionStateV2,{paneId:input.paneId,
    sessionId:input.providerSessionId ?? input.statusSummary?.sessionId},input.sessionStateNow);
  const authorityStatus:TerminalHeaderStatus=authority?.lifecycle==='working' ? 'working' : authority?.lifecycle==='waiting' ? 'waiting'
    : authority?.lifecycle==='finished' ? 'done' : authority?.lifecycle==='crashed' ? 'blocked' : authority?.lifecycle==='unknown' ? 'unavailable' : authority?.lifecycle==='ended' ? 'ended' : authority?.lifecycle==='interrupted' ? 'interrupted' : 'idle';
  return {
    paneId: input.paneId,
    terminalId: input.terminalId,
    runId: input.runId ?? input.activeRunId,
    workspace: view.workspace.text,
    contextLabel: stableRows.context,
    hasCapturedContext:
      (contextIsCaptured || Boolean(explicitGoalText) || Boolean(sidecarGoalText)) &&
      stableRows.context === resolvedContextLabel,
    userGoal: hasCapturedGoal ? stableRows.goal : null,
    goalLabel: stableRows.goal,
    taskDescription: view.taskDescription.text,
    hasCapturedGoal,
    currentActivity: stableRows.activity,
    fullPath: view.path.text,
    status: headerStatus,
    attention,
    sources: {
      workspace: "workspace",
      goal: goalSource,
      context: resolvedContextSource,
      activity: activitySource,
      path: pathSource(input),
    },
    version: input.version ?? 1,
    updatedAt: input.updatedAt ?? Date.now(),
    debug: view.debug,
    ...(pendingQuestion ? {status:'waiting' as const,attention:'waiting' as const,currentActivity:'Waiting for you',
      debug:{...view.debug,statusAuthority:'question-v2',statusRule:pendingQuestion.reason}} : {}),
    ...(authority ? {
      userGoal:authority.goal?.text ?? null,goalLabel:authority.goal?.label ?? "Goal not captured",
      contextLabel:authority.goal?.label ?? "Goal not captured",hasCapturedContext:Boolean(authority.goal),hasCapturedGoal:Boolean(authority.goal),
      taskDescription:authority.task?.label ?? "Task not captured",currentActivity:authority.now?.text ?
        `${authority.now.stale ? "Last: " : ""}${authority.now.label}` :
        (authority.lifecycle==='finished' ? "Finished — awaiting review" : authority.lifecycle==='unknown' ? "Status unavailable" : authority.lifecycle==='working' ? "Working" : authority.lifecycle==='waiting' ? "Waiting for you" : authority.lifecycle==='interrupted' ? "Interrupted" : authority.lifecycle==='ended' ? "Ended" : "Idle"),
      status:authorityStatus,attention:authority.attention==='needs-attention' ? "waiting" as const : authority.attention,
      sources:{workspace:"workspace" as const,goal:authority.goal?.source==='manual' ? "manual" as const : authority.goal ? "plan-explanation" as const : "missing" as const,
        context:authority.goal ? "status-summary" as const : "missing" as const,activity:authority.now ? "status-summary" as const : "missing" as const,path:pathSource(input)},
      debug:{...view.debug,statusAuthority:"v2",statusRule:authority.reason,goalProvenance:authority.goal?.source,confidence:authority.confidence},
    } : {}),
  };
}
