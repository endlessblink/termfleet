import {
Globe,
Minimize2,
TerminalSquare
} from "lucide-react";
import {
useCallback,
useEffect,
useLayoutEffect,
useRef,
useState
} from "react";
import { agentBudgetSignal } from "../lib/agentBudget";
import { attentionToAgentState } from "../lib/agentState";
import {
agentStatusSummaryFromWorkstream,
getDisplaySummary,
} from "../lib/agentStatusSummary";
import { openCodexModelPicker } from "../lib/codexModelPicker";
import { presentPaneGoal,presentPaneNow,presentPaneTask } from "../lib/paneContextPresentation";
import { pathTail,projectForTab } from "../lib/projectDisplay";
import { livePaneScreen,paneBadgeAttention } from "../lib/sessionStatus";
import {
calculateHandles,
calculatePaneBounds,
countLeaves,
getAllLeafIds,
getLeafNode,
getPaneCwd,
type Rect
} from "../lib/splitUtils";
import { stableHeader } from "../lib/stableHeader";
import {
visibleTaskLineup as pickVisibleTaskLineup,
terminalOutputClosesTaskLineup
} from "../lib/taskLineup";
import { durableActivityIsLive } from "../lib/terminalActivity";
import {
badgeForAttention,
type AttentionState,
} from "../lib/terminalAttention";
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
qualityCheckUserAskLabel,
} from "../lib/terminalHeaderQuality";
import {
buildTerminalHeaderState,
resolveDistinctHeaderNow,
} from "../lib/terminalHeaderState";
import {
headerTextsEquivalent,
} from "../lib/terminalHeaderViewModel";
import { existingTerminalTopicLabel,terminalTopic,terminalTopicDetails } from "../lib/terminalTopic";
import type {
Tab,
WorkstreamStatusSummary
} from "../lib/types";
import { workstreamActivityText } from "../lib/workstreamActivity";
import { useWorkspaceStore } from "../stores/workspace";
import { StatusDot } from "../ui";
import { TerminalSignifier } from "./AgentProviderIdentity";
import { CockpitSnapshotProbe } from "./CockpitSnapshotProbe";
import { LocalhostPreview } from "./LocalhostPreview";
import { PaneContextPanel } from "./PaneContextPanel";
import {
STATUS_LABELS
} from "./splitPaneHelpers";
import { AgentTaskSidebar,PaneContextMenu,PaneToolbar,ResizeHandle,STATUS_COLORS } from "./SplitPaneParts";
import { TerminalComponent } from "./Terminal";
import { TokenBudgetIndicator } from "./TokenBudgetIndicator";
import { usePluginEnabled } from "../plugins/pluginStore";

interface SplitPaneLayoutProps {
  tab: Tab;
  sessionLabel?: string;
}

function MeasuringFallback() {
  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        border: "1px solid transparent",
        background: "var(--surface-sunken)",
        boxShadow: "var(--shadow-active-pane)",
      }}
    >
      <div
        style={{
          height: 30,
          minHeight: 30,
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "0 8px",
          borderBottom: "1px solid var(--border-subtle)",
          background:
            "var(--surface-raised)" /* TF-015: solid, gradients repaint slowly in software */,
        }}
      >
        <span
          style={{
            width: 7,
            height: 7,
            borderRadius: "50%",
            background: "var(--accent-warning)",
            boxShadow: "0 0 0 3px rgba(212, 164, 79, 0.12)",
          }}
        />
        <span
          style={{
            width: 132,
            height: 9,
            borderRadius: "var(--radius-sm)",
            background: "var(--surface-hover)",
          }}
        />
      </div>
      <div
        style={{
          flex: 1,
          display: "grid",
          alignContent: "start",
          gap: 9,
          padding: "12px 10px",
        }}
      >
        {[42, 64, 28].map((width) => (
          <span
            key={width}
            style={{
              width: `${width}%`,
              height: 10,
              borderRadius: "var(--radius-sm)",
              background:
                "linear-gradient(90deg, rgba(216, 222, 231, 0.42), rgba(216, 222, 231, 0.08))",
              opacity: 0.7,
            }}
          />
        ))}
      </div>
    </div>
  );
}

export function SplitPaneLayout({ tab, sessionLabel }: SplitPaneLayoutProps) {
  const agentProvidersPluginEnabled = usePluginEnabled("agent-providers");
  const groups = useWorkspaceStore((state) => state.groups);
  const panelColor = useWorkspaceStore(
    (state) =>
      state.canvasState.nodes.find(
        (node) => node.type === "terminal" && node.terminalTabId === tab.id,
      )?.labelColor ?? tab.color,
  );
  const liveGitRoots = useWorkspaceStore((state) => state.liveGitRoots);
  const immersiveTerminal = useWorkspaceStore(
    (state) => state.workspaceUiState.immersiveTerminal,
  );
  const exitImmersiveTerminal = useWorkspaceStore(
    (state) => state.exitImmersiveTerminal,
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    paneId: string;
  } | null>(null);
  const [hoveredPaneId, setHoveredPaneId] = useState<string | null>(null);

  const measureContainer = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setContainerSize((current) => {
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);
      if (width <= 0 || height <= 0) return current;
      if (current.width === width && current.height === height) return current;
      return { width, height };
    });
  }, []);

  useLayoutEffect(() => {
    measureContainer();
  }, [measureContainer]);

  // Track container size
  useEffect(() => {
    if (!containerRef.current) return;
    measureContainer();
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        if (entry.contentRect.width <= 0 || entry.contentRect.height <= 0)
          return;
        setContainerSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [measureContainer]);

  const containerRect: Rect = {
    left: 0,
    top: 0,
    width: containerSize.width,
    height: containerSize.height,
  };

  const paneBounds = calculatePaneBounds(tab.splitLayout, containerRect);
  const handles = calculateHandles(tab.splitLayout, containerRect);
  const immersivePaneId =
    immersiveTerminal.enabled && immersiveTerminal.tabId === tab.id
      ? immersiveTerminal.paneId
      : null;
  const leafIds = immersivePaneId
    ? getAllLeafIds(tab.splitLayout).filter(
        (paneId) => paneId === immersivePaneId,
      )
    : getAllLeafIds(tab.splitLayout);
  const multiplePanes = countLeaves(tab.splitLayout) > 1;

  useEffect(() => {
    if (!immersivePaneId) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      exitImmersiveTerminal();
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [exitImmersiveTerminal, immersivePaneId]);

  return (
    <div
      ref={containerRef}
      style={{ position: "relative", width: "100%", height: "100%" }}
    >
      {(containerSize.width <= 0 || containerSize.height <= 0) && (
        <MeasuringFallback />
      )}
      {/* Terminal panes — stable keys, absolute positioning */}
      {leafIds.map((paneId) => {
        const bounds = immersivePaneId ? containerRect : paneBounds.get(paneId);
        if (!bounds || bounds.width <= 0 || bounds.height <= 0) return null;

        const isActive = paneId === tab.activePaneId;
        const isImmersivePane = immersivePaneId === paneId;
        const paneNode = getLeafNode(tab.splitLayout, paneId);
        const isPreviewPane = paneNode?.type === "preview";
        const paneCwd = getPaneCwd(tab.splitLayout, paneId) ?? tab.initialCwd;
        const project = projectForTab(tab, groups);
        const paneContext = project
          ? `${project.name} · ${pathTail(paneCwd)}`
          : (paneCwd ?? sessionLabel ?? tab.title);
        const paneTerminal = tab.terminals.find(
          (terminal) => terminal.paneId === paneId,
        );
        const paneTaskLine = paneTerminal?.taskLine ?? tab.workstream?.taskLine;
        const terminalStatus = paneTerminal?.status ?? "starting";
        const terminalStatusLabel = STATUS_LABELS[terminalStatus];
        const queuedWorkstreamInput = tab.workstream?.inputQueue?.find(
          (input) => !input.sentAt,
        );
        const workstreamInputs = tab.workstream?.inputQueue ?? [];
        const latestWorkstreamInput =
          workstreamInputs[workstreamInputs.length - 1];
        const latestMissionControlInput =
          latestWorkstreamInput?.source === "mission-control"
            ? latestWorkstreamInput
            : undefined;
        const agentWorkstream = tab.workstream;
        const isAgentWorkstream =
          agentWorkstream?.kind === "agent" &&
          (paneTerminal?.statusSummary?.provider ??
            agentWorkstream.statusSummary?.provider) !== "shell";
        const agentStatusSummary =
          isAgentWorkstream && agentWorkstream
            ? agentStatusSummaryFromWorkstream(
                tab.workstream,
                paneTerminal?.statusSummary,
                !paneTerminal,
              )
            : null;
        const agentHeader =
          isAgentWorkstream
            ? buildTerminalHeaderState({
                sessionStateV2:paneTerminal?.sessionStateV2,
                providerSessionId:paneTerminal?.providerSessionId,
                paneId,
                terminalId: paneTerminal?.id ?? paneId,
                runId: paneTerminal?.activeRunId ?? agentWorkstream.runId,
                project,
                liveCwd: paneCwd,
                terminalStatus,
                paneKind: "agent",
                taskLineup:
                  paneTerminal?.taskLineup ?? agentWorkstream.taskLineup,
                activeRunId:
                  paneTerminal?.activeRunId ?? agentWorkstream.activeRunId,
                mainUserAsk:
                  agentStatusSummary?.mainTaskSource === "plan-explanation"
                    ? undefined
                    : paneTerminal?.mainUserAsk,
                statusSummary:
                  agentStatusSummary ??
                  paneTerminal?.statusSummary ??
                  agentWorkstream.statusSummary,
                taskLine: paneTerminal?.taskLine ?? agentWorkstream.taskLine,
                summary:
                  agentStatusSummary ??
                  paneTerminal?.statusSummary ??
                  agentWorkstream.statusSummary,
                workstreamTitle: paneTerminal || multiplePanes
                  ? undefined
                  : agentWorkstream.mission ?? agentWorkstream.prompt,
                activelyWorking:
                  terminalStatus === "running" ||
                  agentWorkstream.status === "running",
              })
            : null;
        const preferredPaneStatusSummary =
          [
            paneTerminal?.statusSummary,
            !paneTerminal ? tab.workstream?.statusSummary : undefined,
          ].find(
            (summary) =>
              summary?.mainTaskSource === "plan-explanation" &&
              Boolean(summary.mainTask?.trim()) &&
              qualityCheckGoalLabel(summary.mainTask, {
                allowAboutWhatVoice: true,
                allowTrustedAboutWhat: true,
                maxLength: 220,
              }).ok,
          ) ??
          (paneTerminal ? paneTerminal.statusSummary : tab.workstream?.statusSummary);
        const shellExtractedSummary =
          !agentStatusSummary && !isPreviewPane && paneTerminal
            ? getDisplaySummary(
                {
                  mission: "Terminal",
                  provider: "shell",
                  status:
                    terminalStatus === "failed"
                      ? "failed"
                      : terminalStatus === "exited"
                        ? "done"
                        : terminalStatus === "running" ||
                            terminalStatus === "reconnected"
                          ? "running"
                          : "ready",
                  cwd: paneCwd,
                  currentActivity: paneTerminal.currentActivity,
                  terminalOutput: paneTerminal.terminalOutput,
                  terminalVisibleText: paneTerminal.terminalVisibleText,
                },
                preferredPaneStatusSummary,
              )
            : null;
        const visibleTaskLineup = pickVisibleTaskLineup(
          paneTerminal?.taskLineup ?? tab.workstream?.taskLineup,
          paneTerminal?.activeRunId,
        );
        const terminalPurpose = terminalPurposeFromContext({
          stored: paneTerminal?.purpose,
          workstreamTitle: paneTerminal
            ? undefined
            : tab.workstream?.mission ?? tab.workstream?.prompt,
          activeTaskTitle:
            visibleTaskLineup.find((item) => item.status === "in_progress")
              ?.content ?? visibleTaskLineup[0]?.content,
          terminalOutput:
            !paneTerminal?.durableActivity ||
            /\bWorking\s+\(|\bImplement this plan\?|\bpress enter to confirm\b|\benter to select\b|\bcodex\s+resume\s+[0-9a-f-]{20,}|\bbackground terminal running\b|\b(?:systemctl|\.service|Loaded:\s+loaded|transient\/run-|--user|Hermes Desktop is running)\b/i.test(
              paneTerminal?.terminalVisibleText ||
                paneTerminal?.terminalOutput ||
                "",
            )
              ? paneTerminal?.terminalVisibleText ||
                paneTerminal?.terminalOutput
              : undefined,
        });
        const shellOutputClosedRaw = terminalOutputClosesTaskLineup(
          paneTerminal?.terminalOutput,
        );
        const shellWaitingForOperator =
          shellExtractedSummary?.status === "waiting" &&
          shellExtractedSummary.now === "Waiting for operator selection";
        const shellAtReadyPrompt = terminalTextLooksReadyPrompt(
          paneTerminal?.terminalVisibleText,
        );
        // A command label that stopped being refreshed has latched, not carried on
        // running — see durableActivityIsLive.
        const shellActivityLive = durableActivityIsLive(
          paneTerminal?.durableActivity,
        );
        const shellHasConcreteVisibleSummary = Boolean(
          shellExtractedSummary?.provider === "shell" &&
          shellExtractedSummary.confidence === "high" &&
          /^(?:Playwright test|Running daily regression hunt|Running Yahav scrape)$/i.test(
            shellExtractedSummary.task,
          ),
        );
        const shellDurableActivityUsable = Boolean(
          paneTerminal?.durableActivity && shellActivityLive,
        );
        const shellOutputClosed =
          shellOutputClosedRaw &&
          !shellDurableActivityUsable &&
          !shellHasConcreteVisibleSummary &&
          !visibleTaskLineup.some((item) => item.source === "todo-write");
        const shellReadyPromptCloses =
          shellAtReadyPrompt &&
          !shellActivityLive &&
          !shellHasConcreteVisibleSummary &&
          !visibleTaskLineup.some((item) => item.source === "todo-write");
        const shellClosedSummary: WorkstreamStatusSummary | null =
          shellOutputClosed || shellReadyPromptCloses
            ? {
                ...(shellExtractedSummary ?? {}),
                task: "Idle",
                path: paneCwd ?? pathTail(paneCwd) ?? "workspace path unknown",
                now: "Idle",
                status: "idle",
                provider: "shell",
                confidence: "high",
                tasksFromTodoWrite: false,
              }
            : null;
        const shellStatusSummaryBaseRaw =
          !agentStatusSummary && !isPreviewPane && paneTerminal
            ? shellClosedSummary
              ? shellClosedSummary
              : shellDurableActivityUsable && paneTerminal.durableActivity
                ? summaryFromDurableActivity(
                    paneTerminal.durableActivity,
                    paneCwd ?? pathTail(paneCwd) ?? "workspace path unknown",
                    shellExtractedSummary ?? undefined,
                    undefined,
                  )
                : shellExtractedSummary
                  ? normalizePersistedShellSummary(
                      shellExtractedSummary,
                      paneCwd ?? pathTail(paneCwd) ?? "workspace path unknown",
                      terminalPurpose,
                    )
                  : null
            : null;
        // A reconnected shell can render before its first status poll. Keep the
        // header mounted in that gap so a persisted user request is still visible;
        // the fallback is deliberately low-confidence and cannot invent Task/Goal.
        const shellStatusSummaryBase =
          shellStatusSummaryBaseRaw ??
          (!agentStatusSummary && !isPreviewPane
            ? {
                task: "Ready",
                path: paneCwd ?? pathTail(paneCwd) ?? "workspace path unknown",
                now: "Awaiting command",
                status: "idle" as const,
                provider: "shell" as const,
                confidence: "low" as const,
                tasksFromTodoWrite: false,
              }
            : null);
        // The agent's real task list (sidecar) wins the title/now over heuristic
        // inference — see preferRealTaskSummary. (TC-033)
        // No real task → show the activity description ONLY while a command is actually
        // running; a finished/stale command must not linger as the title (fall to a clean
        // status word instead).
        const shellNeutralTitle = shellActivityLive
          ? undefined
          : shellStatusSummaryBase?.status === "working"
            ? neutralHeaderTitle(terminalStatus)
            : shellStatusSummaryBase?.status === "blocked"
              ? "Needs attention"
              : shellStatusSummaryBase?.status === "done" ||
                  shellStatusSummaryBase?.status === "idle"
                ? "Idle"
                : neutralHeaderTitle(terminalStatus);
        const storedMainUserAskApplies = Boolean(
          paneTerminal?.mainUserAsk &&
          (!paneTerminal.mainUserAsk.runId ||
            !paneTerminal.activeRunId ||
            paneTerminal.mainUserAsk.runId === paneTerminal.activeRunId ||
            paneTerminal.mainUserAsk.source === "status-sidecar"),
        );
        const linkedProject = projectForTab(
          tab,
          useWorkspaceStore.getState().groups,
        );
        const shellHeader = shellStatusSummaryBase
          ? buildTerminalHeaderState({
              sessionStateV2:paneTerminal?.sessionStateV2,
                providerSessionId:paneTerminal?.providerSessionId,
              paneId,
              terminalId: paneTerminal?.id ?? paneId,
              runId: paneTerminal?.activeRunId,
              project: linkedProject,
              liveCwd: paneCwd,
              liveGitRoot:
                (paneTerminal ? liveGitRoots[paneTerminal.id] : undefined) ||
                tab.workstream?.gitRoot ||
                undefined,
              terminalStatus,
              paneKind: "shell",
              taskLineup:
          paneTerminal?.taskLineup ?? tab.workstream?.taskLineup,
              activeRunId: paneTerminal?.activeRunId,
              mainUserAsk:
                preferredPaneStatusSummary?.mainTaskSource === "plan-explanation"
                  ? undefined
                  : storedMainUserAskApplies
                    ? paneTerminal?.mainUserAsk
                    : undefined,
               statusSummary: preferredPaneStatusSummary,
              taskLine: paneTaskLine,
              summary: shellStatusSummaryBase,
              neutralTitle: shellNeutralTitle ?? null,
              contextPurposeTitle: terminalPurpose?.title,
              contextPurposeSource: terminalPurpose?.source,
              workstreamTitle: paneTerminal
                ? undefined
                : tab.workstream?.mission ?? tab.workstream?.prompt,
              // A visible "Working (…)" / "esc to interrupt" marker means the agent is
              // active right now even without a task list → don't render "Awaiting next
              // action" as the title.
              activelyWorking:
                shellActivityLive ||
                /\bWorking\s+\(|esc to interrupt\b/i.test(
                  paneTerminal?.terminalVisibleText ??
                    paneTerminal?.terminalOutput ??
                    "",
                ),
              trustedActivitySummary:
                shellDurableActivityUsable ||
                shellStatusSummaryBase.task === "Reviewing approval request" ||
                shellStatusSummaryBase.now === "Waiting for operator selection",
            })
          : null;
        const shellStatusSummary =
          shellHeader && shellStatusSummaryBase
            ? {
                ...shellStatusSummaryBase,
                // A sidecar-backed shell can have no trustworthy live transcript
                // activity after reconnect. Preserve its authoritative Now row
                // instead of collapsing the rendered header to an empty string.
                ...(paneTerminal?.statusSummary?.now?.trim()
                  ? { now: paneTerminal.statusSummary.now.trim() }
                  : {}),
                task: shellHeader.currentActivity,
                path:
                  shellDurableActivityUsable &&
                  !/\.(?:tsx?|jsx?|mjs|cjs|rs|md|json|sh|py)$/i.test(
                    shellStatusSummaryBase.path ?? "",
                  )
                    ? shellStatusSummaryBase.path
                    : shellHeader.fullPath,
                now: shellDurableActivityUsable
                  ? shellStatusSummaryBase.now
                  : shellHeader.sources.goal === "task-tool" &&
                      shellHeader.currentActivity === shellHeader.goalLabel
                    ? (shellNeutralTitle ?? shellStatusSummaryBase.now)
                    : paneTerminal?.statusSummary?.now?.trim() ||
                      shellHeader.currentActivity ||
                      shellStatusSummaryBase.now,
              }
            : null;
        const isAgentPane = Boolean(agentStatusSummary);
        const isShellSummaryPane = Boolean(shellStatusSummary);
        const agentTaskCandidate = isAgentPane
          ? [
              {
                text: paneTerminal?.taskLineup?.find(
                (item) =>
                  item.status === "in_progress" &&
                  !/^(?:Working|Thinking|Ready|Idle|Status unavailable|Activity not captured)$/i.test(
                    item.content.trim(),
                ),
                )?.content?.trim(),
                userAsk: false,
              },
              { text: paneTerminal?.statusSummary?.task?.trim(), userAsk: false },
              { text: agentStatusSummary?.task?.trim(), userAsk: false },
              { text: agentStatusSummary?.userTask?.trim(), userAsk: true },
              { text: paneTerminal?.statusSummary?.mainTask?.trim(), userAsk: true },
              { text: paneTerminal?.mainUserAsk?.text?.trim(), userAsk: true },
              { text: agentWorkstream?.mission?.trim(), userAsk: false },
              { text: agentWorkstream?.nextAction?.trim(), userAsk: false },
              { text: agentHeader?.currentActivity?.trim(), userAsk: false },
            ].find(
              (candidate) =>
                candidate.text &&
                (candidate.userAsk
                  ? qualityCheckUserAskLabel(candidate.text, { maxLength: 150 }).ok
                  : qualityCheckAuthoritativeTaskLabel(candidate.text).ok) &&
                !/^Clarify the cockpit header$/i.test(candidate.text) &&
                !/^(?:Working|Thinking|Ready|Idle|Status unavailable|Activity not captured)$/i.test(
                  candidate.text,
                ),
            )?.text
          : undefined;
        const agentTaskLabel = isAgentPane
          ? agentTaskCandidate &&
            !headerTextsEquivalent(agentHeader?.goalLabel, agentTaskCandidate)
            ? agentTaskCandidate
            : undefined
          : undefined;
        const visibleAgentTaskLabel = agentTaskLabel ?? "Task not captured";
        const shellStatusTaskCandidate = paneTerminal?.statusSummary?.task?.trim();
        // The pane's persisted summary is only a candidate while it says something.
        // A junk label there ("Search") used to outrank the composed summary, which
        // carries the live durable activity — so the header showed the junk and the
        // real work disappeared.
        const usableShellStatusTask =
          shellStatusTaskCandidate &&
          qualityCheckAuthoritativeTaskLabel(shellStatusTaskCandidate).ok
            ? shellStatusTaskCandidate
            : undefined;
        const shellTaskCandidate = !isAgentPane
          ? (paneTerminal?.taskLineup ?? tab.workstream?.taskLineup)
              ?.find((item) => item.status === "in_progress")
              ?.content?.trim() ??
            usableShellStatusTask ??
            shellStatusSummary?.task?.trim()
          : undefined;
        const shellTaskLabel = !isAgentPane
          ? shellHeader?.sources.goal === "shell-role"
            ? shellHeader.taskDescription
            : (shellStatusTaskCandidate &&
            qualityCheckAuthoritativeTaskLabel(shellStatusTaskCandidate).ok &&
            !headerTextsEquivalent(shellHeader?.goalLabel, shellStatusTaskCandidate)
              ? shellStatusTaskCandidate
              : resolveDistinctHeaderNow(shellHeader?.goalLabel, shellTaskCandidate)) ||
            "Task not captured"
            : undefined;
        const taskSidebarCollapsed =
          paneTerminal?.taskSidebarCollapsed ?? false;
        const paneActivity = !isPreviewPane
          ? tab.workstream?.kind === "agent"
            ? (agentWorkstream?.taskLineup?.find(
                (item) => item.status === "in_progress",
              )?.content?.trim() ??
              agentStatusSummary?.now ??
              workstreamActivityText(tab.workstream))
            : shellStatusSummary?.now
          : null;
        // Anti-flicker: the title + activity line re-derive on every ~1.2–2s poll and the
        // sidecar `now` changes on every tool call. Hold the displayed pair for a minimum
        // of 5s so the header is readable, not a strobe. A failed/exited pane bypasses the
        // hold so trouble surfaces immediately. (TC-035)
        const stabilizedHeader = stableHeader(
          `split:${tab.id}:${paneId}`,
          {
            title: (
              (isAgentPane ? agentTaskLabel : shellTaskLabel) ?? ""
            ).toString(),
            now: (
              (isAgentPane
                ? agentHeader?.currentActivity
                : (shellStatusSummary?.now ??
                  shellHeader?.currentActivity ??
                  paneActivity)) ?? ""
            ).toString(),
          },
          {
            nowMs: Date.now(),
            holdPlaceholders: true,
          },
        );
        const headerTitle = stabilizedHeader.title;
        const safeStabilizedNow =
          qualityCheckNowLabel(stabilizedHeader.now).ok
            ? stabilizedHeader.now
            : undefined;
        // Keep a concrete current step even when it repeats Task; otherwise an
        // active pane is incorrectly collapsed to an idle placeholder.
        const headerNow =
          shellHeader?.sources.goal === "shell-role"
            ? shellHeader.currentActivity
            : safeStabilizedNow || "Now not captured";
        const trustedPaneGoal =
          preferredPaneStatusSummary &&
    ["about-what", "plan-explanation", "goal-task", "opening-request", "user-prompt"].includes(
            preferredPaneStatusSummary?.mainTaskSource ?? "",
          ) &&
          preferredPaneStatusSummary.mainTask &&
          qualityCheckGoalLabel(
            preferredPaneStatusSummary.mainTaskSource === "opening-request" &&
              preferredPaneStatusSummary.mainTask.trim().endsWith("?")
              ? `${preferredPaneStatusSummary.mainTask.trim().slice(0, -1)}.`
              : preferredPaneStatusSummary.mainTask,
            {
            allowAboutWhatVoice: true,
            allowTrustedAboutWhat: true,
            maxLength: 220,
            },
          ).ok
            ? preferredPaneStatusSummary.mainTask.trim()
            : undefined;
        const capturedHeaderContext = isAgentPane
          ? agentHeader?.contextLabel
          : shellHeader?.contextLabel;
        const rawHeaderContext =
          shellHeader?.sources.context === "shell-role"
            ? shellHeader.contextLabel
            : trustedPaneGoal ||
          (capturedHeaderContext &&
          (isAgentPane ? agentHeader?.hasCapturedContext : shellHeader?.hasCapturedContext) &&
          !/^Make TermFleet (?:a reliable terminal cockpit so people can understand work and resume it safely|show clear tasks, goals, and current activity so work is easy to resume)[.!]?$/i.test(
            capturedHeaderContext,
          ) &&
            qualityCheckGoalLabel(capturedHeaderContext).ok
            ? capturedHeaderContext
            : undefined) ||
          undefined;
        const headerContext =
          rawHeaderContext &&
          !headerTextsEquivalent(
            rawHeaderContext,
            isAgentPane ? agentTaskLabel : shellTaskLabel,
          )
            ? rawHeaderContext
            : "";
        // A Goal is pane evidence, not a product slogan. Keep it absent until
        // the pane supplies a captured, quality-checked purpose.
        const displayedHeaderContext = headerContext;
        // ONE pure render-time translation of the pane's stored status — identical in
        // every view, nothing stored separately that can be dropped and flicker.
        const splitAttentionState: AttentionState = paneBadgeAttention(
          paneTerminal,
          agentStatusSummary?.status,
        );
        const splitAttention = badgeForAttention(splitAttentionState);
        const panelGoal = presentPaneGoal({manualAsk:paneTerminal?.mainUserAsk,capturedGoal:rawHeaderContext,
          summary:paneTerminal?.statusSummary ?? preferredPaneStatusSummary,taskLine:paneTaskLine,
          sessionId:paneTerminal?.providerSessionId,runId:paneTerminal?.activeRunId});
        const panelNow = paneTerminal?.agentProvider || isAgentPane ? presentPaneNow({attention:splitAttentionState,
          reportedNow:headerNow,reportedStatus:paneTerminal?.statusSummary?.status,
          reportedAt:paneTerminal?.statusSummary?.updatedAt,screen:livePaneScreen(paneTerminal),
          screenAt:paneTerminal?.terminalVisibleTextUpdatedAt}) : headerNow;
        const paneTopic = terminalTopic({terminal:paneTerminal,manualTitle:tab.topicLabel,
          savedTitle:existingTerminalTopicLabel(tab.title,paneContext),capturedGoal:panelGoal.text});
        const shellHeaderPath = shellDurableActivityUsable
          ? shellStatusSummaryBase?.path
          : shellHeader?.fullPath;
        const budgetSnapshot =
          paneTerminal?.statusSummary?.budget ?? agentStatusSummary?.budget;
        const budgetSignal = budgetSnapshot
          ? agentBudgetSignal(budgetSnapshot, `${headerTitle} ${headerNow}`)
          : null;
        const paneOutput = !isPreviewPane
          ? tab.workstream?.kind === "agent"
            ? tab.workstream.terminalOutput?.trim()
            : paneTerminal?.terminalOutput?.trim()
          : undefined;
        const chromeHeight = isAgentPane
          ? 68 + (latestMissionControlInput ? 16 : 0) + (paneOutput ? 16 : 0)
          : isShellSummaryPane
            ? 72
            : 24;
        const showActions = hoveredPaneId === paneId || isActive;

        return (
          <div
            key={paneId}
            className="terminal-pane-frame"
            data-active={isActive ? "true" : "false"}
            data-status={terminalStatus}
            data-terminal-kind={isAgentPane ? "agent" : "shell"}
            data-pane-id={shellHeader?.paneId ?? paneId}
            data-run-id={shellHeader?.runId ?? ""}
            data-full-path={shellHeader?.fullPath ?? ""}
            data-goal-source={shellHeader?.sources.goal ?? ""}
            data-activity-source={shellHeader?.sources.activity ?? ""}
            data-path-source={shellHeader?.sources.path ?? ""}
            data-header-version={shellHeader?.version ?? ""}
            style={{
              position: "absolute",
              left: bounds.left,
              top: bounds.top,
              width: bounds.width,
              height: bounds.height,
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              background: "var(--surface-panel)",
              border: isImmersivePane
                ? "none"
                : isActive
                  ? "1px solid var(--accent-fill)"
                  : "1px solid var(--border-default)",
              borderRadius: isImmersivePane ? 0 : "var(--radius-lg)",
              boxShadow: "none",
              transition: isImmersivePane
                ? "none"
                : "box-shadow var(--motion-med), border-color var(--motion-med), background var(--motion-med)",
              animation: isImmersivePane
                ? "none"
                : "workbench-surface-in var(--motion-med)",
            }}
            onClick={() => {
              useWorkspaceStore.getState().setActivePane(tab.id, paneId);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              useWorkspaceStore.getState().setActivePane(tab.id, paneId);
              setContextMenu({ x: e.clientX, y: e.clientY, paneId });
            }}
            onMouseEnter={() => setHoveredPaneId(paneId)}
            onMouseLeave={() =>
              setHoveredPaneId((current) =>
                current === paneId ? null : current,
              )
            }
          >
            {(
              <CockpitSnapshotProbe
                entry={{
                  paneId,
                  terminalId: paneTerminal?.id,
                  tabId: tab.id,
                  groupId: tab.groupId ?? null,
                  cwd: paneCwd ?? undefined,
                  path: isAgentPane
                    ? agentStatusSummary?.path
                    : shellHeader?.fullPath,
                  workspace: isAgentPane
                    ? linkedProject?.name
                    : shellHeader?.workspace,
                  projectEmoji: linkedProject?.emoji,
                  kind: isAgentPane ? "agent" : "shell",
                  task: isAgentPane ? visibleAgentTaskLabel : shellTaskLabel,
                  taskSource: isAgentPane
                    ? agentTaskLabel
                      ? "agent-status"
                      : "missing"
                     : shellHeader?.sources.goal === "shell-role"
                       ? "shell-role"
                       : shellTaskLabel === "Task not captured"
                         ? "missing"
                         : "task-tool",
                  context:
                    shellHeader?.sources.goal === "shell-role"
                      ? "Nothing asked in this pane yet"
                      : displayedHeaderContext || "",
                  contextSource: shellHeader?.sources.goal === "shell-role"
                    ? "shell-role"
                    : displayedHeaderContext
                    ? isAgentPane
                      ? agentHeader?.hasCapturedContext
                        ? "workstream"
                        : "missing"
                      : headerContext
                        ? shellHeader?.sources.context
                        : "missing"
                    : "missing",
                  title:
                    headerNow !== "Waiting for current activity"
                      ? headerNow
                      : displayedHeaderContext || headerNow,
                  titleSource: isAgentPane
                    ? "agent-status"
                    : shellHeader?.sources.activity,
                  now: panelNow,
                  nowSource: isAgentPane
                    ? "agent-status"
                    : shellHeader?.sources.activity,
                  status: terminalStatus,
                  tasksFromTodoWrite: (isAgentPane
                    ? tab.workstream?.statusSummary
                    : paneTerminal?.statusSummary
                  )?.tasksFromTodoWrite,
                  narration: (isAgentPane
                    ? tab.workstream?.statusSummary
                    : paneTerminal?.statusSummary
                  )?.narration,
                  durableActivityTitle: paneTerminal?.durableActivity?.title,
                  currentActivity: paneTerminal?.currentActivity,
                  terminalOutput: paneTerminal?.terminalOutput?.slice(-1800),
                  terminalVisibleText:
                    paneTerminal?.terminalVisibleText?.slice(-1800),
                  terminalVisibleTextUpdatedAt:
                    paneTerminal?.terminalVisibleTextUpdatedAt,
                  statusSummarySource: paneTerminal?.statusSummarySource,
                  statusSummaryError: paneTerminal?.statusSummaryError,
                  statusSummaryUpdatedAt: paneTerminal?.statusSummaryUpdatedAt,
                  statusSummaryNarration: (isAgentPane
                    ? tab.workstream?.statusSummary
                    : paneTerminal?.statusSummary
                  )?.narration,
                  statusSummaryTask: (isAgentPane
                    ? tab.workstream?.statusSummary
                    : paneTerminal?.statusSummary
                  )?.task,
                  statusSummaryGoal: shellHeader?.sources.goal === "shell-role"
                       ? shellHeader.goalLabel
                       : (isAgentPane
                       ? tab.workstream?.statusSummary
                       : paneTerminal?.statusSummary
                     )?.mainTask ??
                        trustedPaneGoal,
                     statusSummaryGoalSource: shellHeader?.sources.goal === "shell-role"
                       ? "shell-role"
                       : (isAgentPane
                       ? tab.workstream?.statusSummary
                       : paneTerminal?.statusSummary
                     )?.mainTaskSource ??
                        (trustedPaneGoal
                         ? "plan-explanation"
                         : rawHeaderContext
                           ? (isAgentPane ? agentHeader?.sources.context : shellHeader?.sources.context)
                          : undefined),
                    statusSummaryConfidence: (isAgentPane
                      ? tab.workstream?.statusSummary
                      : paneTerminal?.statusSummary
                    )?.confidence ??
                      (shellHeader?.sources.context === "shell-role" ? "high" : undefined),
                   statusSummaryNow: (isAgentPane
                    ? tab.workstream?.statusSummary
                    : paneTerminal?.statusSummary
                  )?.now,
                  statusSummaryPath: (isAgentPane
                    ? tab.workstream?.statusSummary
                    : paneTerminal?.statusSummary
                  )?.path,
                  taskLineup: visibleTaskLineup.map((item) => ({
                    content: item.content,
                    status: item.status,
                  })),
                  debug: isAgentPane
                    ? undefined
                    : {
                      ...shellHeader?.debug,
                        waitingForOperator: shellWaitingForOperator,
                        renderStatusNow: paneTerminal?.statusSummary?.now,
                        renderStatusSource: paneTerminal?.statusSummarySource,
                        renderCurrentActivity: shellHeader?.currentActivity,
                        renderDurableActivityUsable: shellDurableActivityUsable,
                        renderShellSummaryNow: shellStatusSummary?.now,
                        renderHeaderNow: panelNow,
                        displayGoalKind:panelGoal.kind,displayGoalSource:panelGoal.source,displayGoalUpdatedAt:panelGoal.updatedAt,
                      },
                }}
              />
            )}
            {budgetSignal?.level === "critical" && !isImmersivePane && (
              <div
                data-testid="terminal-token-budget-rail"
                aria-hidden="true"
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: 0,
                  width: 4,
                  zIndex: 3,
                  background: "var(--accent-danger)",
                  boxShadow:
                    "inset -1px 0 color-mix(in srgb, var(--accent-danger) 45%, var(--surface-sunken))",
                  pointerEvents: "none",
                }}
              />
            )}
            {isImmersivePane && (
              <div
                role="toolbar"
                aria-label="Terminal focus controls"
                style={{
                  position: "absolute",
                  top: 10,
                  right: 10,
                  zIndex: 5,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "7px 8px",
                  borderRadius: 8,
                  background: "var(--surface-raised)",
                  border: "1px solid var(--border-strong)",
                  boxShadow: "var(--elev-menu)",
                  color: "var(--text-primary)",
                  fontFamily: "var(--font-ui)",
                }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={(event) => event.stopPropagation()}
              >
                <span
                  style={{
                    maxWidth: 220,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    color: "var(--text-secondary)",
                    fontSize: 12,
                    fontWeight: 500,
                  }}
                  title={paneContext}
                >
                  Terminal focus
                </span>
                <button
                  type="button"
                  title="Restore workspace chrome"
                  aria-label="Exit terminal focus"
                  onClick={() => exitImmersiveTerminal()}
                  style={{
                    height: 28,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 7,
                    padding: "0 10px",
                    border: "1px solid var(--accent-fill)",
                    borderRadius: 6,
                    background: "var(--accent-tint)",
                    color: "var(--text-primary)",
                    fontSize: 12,
                    fontWeight: 500,
                    cursor: "pointer",
                  }}
                >
                  <Minimize2 size={14} strokeWidth={1.8} />
                  <span>Exit focus</span>
                </button>
              </div>
            )}
            {!isImmersivePane && (
              <div
                style={{
                  height: isPreviewPane ? chromeHeight : undefined,
                  minHeight: isPreviewPane ? chromeHeight : 0,
                  maxHeight: isPreviewPane ? undefined : "55%",
                  overflowY: isPreviewPane ? undefined : "auto",
                  flexShrink: 0,
                  display: !isPreviewPane || isAgentPane || isShellSummaryPane ? "grid" : "flex",
                  gridTemplateRows:
                    isAgentPane || isShellSummaryPane ? "auto auto" : undefined,
                  alignItems:
                    isAgentPane || isShellSummaryPane ? "stretch" : "center",
                  gap: isAgentPane ? 6 : isShellSummaryPane ? 5 : 8,
                  padding: isAgentPane
                    ? "8px 9px 7px"
                    : isShellSummaryPane
                      ? "7px 8px 6px"
                      : "0 7px",
                  borderBottom: "1px solid var(--border-default)",
                  background: panelColor
                    ? `color-mix(in srgb, ${panelColor} var(--identity-wash-pct), var(--surface-panel))`
                    : "var(--surface-panel)",
                  color: "var(--text-secondary)",
                  cursor: "default",
                }}
              >
                {!isPreviewPane ? (
                  <>
                    <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:8,minWidth:0}}>
                      {!paneTopic.inferred && paneTopic.source!=='missing' && <span data-testid="split-terminal-topic" data-topic-source={paneTopic.source} title={terminalTopicDetails(paneTopic)} dir="auto" style={{fontSize:15,fontWeight:500,color:"var(--text-primary)",overflowWrap:"anywhere",flex:"1 1 160px",minWidth:0}}>{paneTopic.text}</span>}
                      <TerminalSignifier provider={paneTerminal?.agentProvider ?? agentStatusSummary?.provider ?? "shell"} />
                      <span data-testid="split-attention" data-attention-state={splitAttentionState} style={{display:"inline-flex",alignItems:"center",gap:6,fontSize:15,fontWeight:500,minHeight:28,color:splitAttention.color}}>
                        <StatusDot state={attentionToAgentState(splitAttentionState)} />{splitAttention.label}
                      </span>
                      {agentProvidersPluginEnabled && budgetSignal && <TokenBudgetIndicator signal={budgetSignal} detailsAlign="left" onOpenModelPicker={()=>openCodexModelPicker(`terminal-${tab.id}-${paneId}`,paneTerminal?.id)} />}
                      <PaneToolbar paneId={paneId} tabId={tab.id} canClose={multiplePanes} visible={showActions} />
                    </div>
                    <PaneContextPanel goal={panelGoal} task={presentPaneTask(paneTerminal?.statusSummary ?? preferredPaneStatusSummary, isAgentPane?visibleAgentTaskLabel:shellTaskLabel ?? "Task not yet known")} now={panelNow} prefix="split-pane" compact title={paneTopic.text} />
                    <div className="split-pane-path" dir="auto" title={agentStatusSummary?.path ?? shellHeaderPath ?? paneCwd} style={{fontSize:12,color:"var(--text-secondary)",overflowWrap:"anywhere",minWidth:0}}>{agentStatusSummary?.path ?? shellHeaderPath ?? paneCwd}</div>
                    {latestMissionControlInput && <details data-testid="split-agent-pane-ask"><summary style={{fontSize:12,color:"var(--text-secondary)"}}>Ask · {latestMissionControlInput.sentAt?"sent":"queued"}</summary><p dir="auto">{latestMissionControlInput.text}</p></details>}
                    {paneOutput && <details data-testid="split-agent-pane-output"><summary style={{fontSize:12,color:"var(--text-secondary)"}}>Latest output</summary><p dir="auto" style={{overflowWrap:"anywhere"}}>{paneOutput}</p></details>}
                  </>
                ) : (
                  <>
                    <span
                      className="terminal-pane-status-dot"
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: "50%",
                        background: STATUS_COLORS[terminalStatus],
                        opacity: isActive ? 1 : 0.7,
                        boxShadow: isActive
                          ? `0 0 0 3px color-mix(in srgb, ${STATUS_COLORS[terminalStatus]} 16%, transparent)`
                          : "none",
                        flexShrink: 0,
                      }}
                      title={
                        isPreviewPane
                          ? "Localhost preview"
                          : `Terminal ${terminalStatusLabel}`
                      }
                    />
                    {isPreviewPane ? (
                      <Globe
                        size={13}
                        strokeWidth={1.8}
                        color={
                          isActive
                            ? "var(--accent-live)"
                            : "var(--text-secondary)"
                        }
                      />
                    ) : (
                      <TerminalSquare
                        size={13}
                        strokeWidth={1.8}
                        color={
                          isActive
                            ? "var(--accent-live)"
                            : "var(--text-secondary)"
                        }
                      />
                    )}
                    <span
                      className="terminal-pane-status-pill"
                      data-testid={
                        agentStatusSummary
                          ? "split-agent-working-on"
                          : paneActivity
                            ? "split-agent-pane-context"
                            : undefined
                      }
                      data-status={terminalStatus}
                      style={{
                        minWidth: 0,
                        flex: paneActivity ? "0 1 45%" : 1,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: isActive
                          ? "var(--text-primary)"
                          : "var(--text-secondary)",
                        fontSize: 12,
                        fontWeight: 500,
                      }}
                      title={
                        agentStatusSummary
                          ? agentStatusSummary.path
                          : isPreviewPane
                            ? paneNode.previewUrl
                            : (project?.projectRoot ?? paneCwd ?? tab.title)
                      }
                    >
                      {agentStatusSummary
                        ? `Task: ${headerTitle}`
                        : isPreviewPane
                          ? (paneNode.previewUrl ?? "Localhost preview")
                          : paneContext}
                    </span>
                    {paneActivity && paneActivity !== headerTitle && (
                      <span
                        data-testid="split-agent-pane-now"
                        style={{
                          minWidth: 0,
                          flex: paneOutput ? "1 1 40%" : "1 1 auto",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          color: isActive
                            ? "var(--text-primary)"
                            : "var(--text-secondary)",
                          fontSize: 11,
                          fontWeight: 500,
                        }}
                        title={headerNow || paneActivity}
                      >
                        Now: {headerNow || paneActivity}
                      </span>
                    )}
                    {latestMissionControlInput && (
                      <span
                        data-testid="split-agent-pane-ask"
                        style={{
                          minWidth: 0,
                          flex: "1 1 28%",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          color: isActive
                            ? "var(--text-primary)"
                            : "var(--text-secondary)",
                          fontSize: 11,
                          fontWeight: 500,
                        }}
                        title={latestMissionControlInput.text}
                      >
                        Ask:{" "}
                        {latestMissionControlInput.label ?? "Mission control"} ·{" "}
                        {latestMissionControlInput.sentAt ? "sent" : "queued"} ·{" "}
                        {latestMissionControlInput.text}
                      </span>
                    )}
                    {paneOutput && (
                      <span
                        data-testid="split-agent-pane-output"
                        style={{
                          minWidth: 0,
                          flex: "1 1 28%",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          color: isActive
                            ? "var(--text-primary)"
                            : "var(--text-secondary)",
                          fontSize: 11,
                          fontWeight: 500,
                        }}
                        title={paneOutput}
                      >
                        Output: {paneOutput}
                      </span>
                    )}
                    <span
                      style={{
                        color: STATUS_COLORS[terminalStatus],
                        fontSize: 11,
                        lineHeight: 1,
                        textTransform: "none",
                        fontWeight: 500,
                        letterSpacing: 0,
                        padding: "0 6px",
                        height: 17,
                        display: "inline-flex",
                        alignItems: "center",
                        border:
                          "1px solid color-mix(in srgb, currentColor 28%, transparent)",
                        borderRadius: 999,
                        background:
                          "color-mix(in srgb, currentColor 10%, transparent)",
                        flexShrink: 0,
                      }}
                      title={
                        isPreviewPane
                          ? "Preview pane"
                          : (paneTerminal?.lastError ??
                            `Terminal ${terminalStatusLabel}${paneTerminal?.recoveryLifecycle ? ` · ${paneTerminal.recoveryLifecycle}` : ""}`)
                      }
                    >
                      {isPreviewPane
                        ? "preview"
                        : paneTerminal?.recoveryLifecycle === "dead-recoverable"
                          ? "dead · recoverable"
                          : paneTerminal?.recoveryLifecycle === "closed-by-user"
                            ? "closed by you"
                            : paneTerminal?.recoveryLifecycle === "unknown"
                              ? "unknown · not restored"
                              : paneTerminal?.recoveryLifecycle === "alive"
                                ? "alive"
                                : terminalStatusLabel}
                    </span>
                    {!isPreviewPane && (
                      <span
                        data-testid="split-terminal-regular-signifier"
                        style={{
                          height: 18,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: "0 6px",
                          border: "1px solid transparent",
                          borderRadius: "var(--radius-sm)",
                          background: "var(--surface-rail)",
                          color: "var(--text-secondary)",
                          fontSize: 11,
                          textTransform: "uppercase",
                          flexShrink: 0,
                        }}
                        title="Regular terminal (shell)"
                      >
                        <TerminalSignifier provider="shell" />
                      </span>
                    )}
                    <PaneToolbar
                      paneId={paneId}
                      tabId={tab.id}
                      canClose={multiplePanes}
                      visible={showActions}
                    />
                  </>
                )}
              </div>
            )}
            <div
              style={{
                flex: 1,
                minHeight: 0,
                minWidth: 0,
                display: "flex",
              }}
            >
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  minWidth: 0,
                  height: "100%",
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                {isPreviewPane ? (
                  <LocalhostPreview
                    previewUrl={paneNode.previewUrl}
                    onPreviewUrlChange={(previewUrl) =>
                      useWorkspaceStore
                        .getState()
                        .updatePreviewPaneUrl(tab.id, paneId, previewUrl)
                    }
                  />
                ) : tab.workstream?.kind === "agent" &&
                  tab.workstream.providerAvailable === false ? (
                  <div
                    role="status"
                    style={{
                      height: "100%",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "center",
                      gap: 8,
                      padding: 24,
                      background: "var(--terminal-bg)",
                      color: "var(--text-secondary)",
                      fontFamily: "var(--font-ui)",
                      fontSize: 13,
                    }}
                  >
                    <strong
                      style={{ color: "var(--text-primary)", fontWeight: 500 }}
                    >
                      {tab.workstream.role} provider unavailable
                    </strong>
                    <span>
                      {tab.workstream.providerAvailabilityMessage ??
                        "Provider command was not found."}
                    </span>
                  </div>
                ) : tab.unstarted ? (
                  <div
                    style={{
                      height: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      background: "var(--terminal-bg)",
                    }}
                  >
                    <button
                      type="button"
                      data-testid="split-start-terminal"
                      onClick={() => useWorkspaceStore.getState().startTab(tab.id)}
                      style={{
                        padding: "8px 16px",
                        borderRadius: 8,
                        border: "none",
                        background: "var(--surface-2, rgba(255,255,255,0.08))",
                        color: "var(--text-primary)",
                        fontFamily: "var(--font-ui)",
                        fontSize: 13,
                        cursor: "pointer",
                      }}
                    >
                      Start terminal
                    </button>
                  </div>
                ) : (
                  <TerminalComponent
                    key={`${tab.id}-${paneId}-${tab.workstream?.generation ?? 0}`}
                    tabId={tab.id}
                    paneId={paneId}
                    cwd={paneCwd}
                    command={tab.workstream?.startupCommand}
                    attachToPtyId={paneTerminal?.id ?? null}
                    queuedInput={queuedWorkstreamInput}
                    onQueuedInputSent={(inputId) =>
                      useWorkspaceStore
                        .getState()
                        .markWorkstreamInputSent(tab.id, inputId)
                    }
                  />
                )}
              </div>
              {isAgentPane &&
                agentStatusSummary &&
                tab.workstream?.kind === "agent" &&
                !isPreviewPane && (
                  <AgentTaskSidebar
                    workstream={tab.workstream}
                    summary={agentStatusSummary}
                    taskLineup={visibleTaskLineup}
                    collapsed={taskSidebarCollapsed}
                    onToggleCollapsed={() =>
                      useWorkspaceStore
                        .getState()
                        .setTerminalTaskSidebarCollapsed(
                          tab.id,
                          paneId,
                          !taskSidebarCollapsed,
                        )
                    }
                  />
                )}
            </div>
          </div>
        );
      })}

      {/* Resize handles */}
      {!immersivePaneId &&
        handles.map((handle, i) => (
          <ResizeHandle key={i} handle={handle} tabId={tab.id} />
        ))}

      {/* Context menu */}
      {!immersivePaneId && contextMenu && (
        <PaneContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          paneId={contextMenu.paneId}
          tabId={tab.id}
          canClose={multiplePanes}
          onDismiss={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}
