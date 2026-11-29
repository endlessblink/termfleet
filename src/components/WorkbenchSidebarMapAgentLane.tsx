import type { WorkspaceMode } from "../lib/types";
import {
ArrowsClockwise,
CheckCircle,
ClipboardText,
FileText,
Note,
Prohibit,
Trash
} from "@phosphor-icons/react";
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
isolationBreakdownText,
isReviewItemCloseoutReady,
latestMissionControlAskText,
missionBreakdownText,
missionControlAlternateText,
missionControlDispatchBreakdownText,
providerBreakdownText,
readinessBreakdownText,
riskBreakdownText,
summarizeAgentLane
} from "../lib/agentWorkstreamLane";
import type {
CanvasNode
} from "../lib/types";
import { workstreamActivityText } from "../lib/workstreamActivity";
import {
formatWorkstreamOpsContext
} from "../lib/workstreamOpsContext";
import {
useWorkspaceStore
} from "../stores/workspace";
import './MapUtilities.css';
import {
workstreamAttentionText,
workstreamLabel,
workstreamScanStatus
} from "./workbenchSidebarHelpers";
import { styles } from "./workbenchSidebarStyles";
// The "Agent runs" counter panels were removed as noise (owner, 2026-10-10).


type AgentLaneSummary = ReturnType<typeof summarizeAgentLane>;

export interface WorkbenchSidebarMapAgentLaneProps {
  agentLane: AgentLaneSummary;
  canvasNodes: CanvasNode[];
  activeAgentWorkstreams: AgentLaneSummary["workstreams"];
  restartableAgentWorkstreams: AgentLaneSummary["workstreams"];
  authRetryableAgentWorkstreams: AgentLaneSummary["workstreams"];
  cleanupRequestableAgentWorkstreams: AgentLaneSummary["workstreams"];
  proofRequestItems: AgentLaneSummary["proofItems"];
  memoryRequestItems: AgentLaneSummary["proofItems"];
  riskMitigationItems: AgentLaneSummary["riskItems"];
  closeoutReadyReviewItems: AgentLaneSummary["reviewItems"];
  queueAgentLaneStatusSweep: () => void;
  interruptActiveAgentFleet: () => void;
  restartRecoveryAgentFleet: () => void;
  retryAuthAgentFleet: () => void;
  requestCleanupFromAgentFleet: () => void;
  requestProofFromAgentFleet: () => void;
  requestMemoryFromAgentFleet: () => void;
  requestRiskMitigationFromAgentFleet: () => void;
  reviewReadyAgentCloseouts: () => void;
  setActiveTab: (tabId: string) => void;
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  focusCanvasNode: (node: CanvasNode) => void;
}

export function WorkbenchSidebarMapAgentLane({
  agentLane,
  canvasNodes,
  activeAgentWorkstreams,
  restartableAgentWorkstreams,
  authRetryableAgentWorkstreams,
  cleanupRequestableAgentWorkstreams,
  proofRequestItems,
  memoryRequestItems,
  riskMitigationItems,
  closeoutReadyReviewItems,
  queueAgentLaneStatusSweep,
  interruptActiveAgentFleet,
  restartRecoveryAgentFleet,
  retryAuthAgentFleet,
  requestCleanupFromAgentFleet,
  requestProofFromAgentFleet,
  requestMemoryFromAgentFleet,
  requestRiskMitigationFromAgentFleet,
  reviewReadyAgentCloseouts,
  setActiveTab,
  setWorkspaceMode,
  focusCanvasNode,
}: WorkbenchSidebarMapAgentLaneProps) {
  return (
          <div
            style={{ ...styles.agentLanePanel, order: 4 }}
            data-testid="map-agent-lane-summary"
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
                  data-testid="map-agent-lane-status-sweep"
                  title={agentLaneStatusSweepTitle(agentLane)}
                  aria-label="Request active agent status sweep"
                  disabled={activeAgentWorkstreams.length === 0}
                  onClick={queueAgentLaneStatusSweep}
                >
                  <ArrowsClockwise size={13} weight="duotone" />
                </button>
                <span
                  data-testid="map-agent-lane-status-sweep-plan"
                  title={agentLaneStatusSweepTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneStatusSweepText(agentLane)}
                </span>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="map-agent-lane-interrupt-active"
                  title={agentLaneInterruptTitle(agentLane)}
                  aria-label="Interrupt active agent fleet"
                  disabled={activeAgentWorkstreams.length === 0}
                  onClick={interruptActiveAgentFleet}
                >
                  <Prohibit size={13} weight="duotone" />
                </button>
                <span
                  data-testid="map-agent-lane-interrupt-plan"
                  title={agentLaneInterruptTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneInterruptText(agentLane)}
                </span>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="map-agent-lane-restart-recovery"
                  title={agentLaneRestartTitle(agentLane)}
                  aria-label="Restart recovery agent fleet"
                  disabled={restartableAgentWorkstreams.length === 0}
                  onClick={restartRecoveryAgentFleet}
                >
                  <ArrowsClockwise size={13} weight="duotone" />
                </button>
                <span
                  data-testid="map-agent-lane-restart-plan"
                  title={agentLaneRestartTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneRestartText(agentLane)}
                </span>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="map-agent-lane-retry-auth"
                  title={agentLaneAuthRetryTitle(agentLane)}
                  aria-label="Retry auth-blocked agent fleet"
                  disabled={authRetryableAgentWorkstreams.length === 0}
                  onClick={retryAuthAgentFleet}
                >
                  <ArrowsClockwise size={13} weight="duotone" />
                </button>
                <span
                  data-testid="map-agent-lane-auth-retry-plan"
                  title={agentLaneAuthRetryTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneAuthRetryText(agentLane)}
                </span>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="map-agent-lane-request-cleanup"
                  title={agentLaneCleanupRequestTitle(agentLane)}
                  aria-label="Request cleanup for cleanup-ready agent fleet"
                  disabled={cleanupRequestableAgentWorkstreams.length === 0}
                  onClick={requestCleanupFromAgentFleet}
                >
                  <Trash size={13} weight="duotone" />
                </button>
                <span
                  data-testid="map-agent-lane-cleanup-plan"
                  title={agentLaneCleanupRequestTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneCleanupRequestText(agentLane)}
                </span>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="map-agent-lane-review-ready"
                  title={agentLaneCloseoutTitle(agentLane)}
                  aria-label="Review ready agent closeouts"
                  disabled={closeoutReadyReviewItems.length === 0}
                  onClick={reviewReadyAgentCloseouts}
                >
                  <CheckCircle size={13} weight="duotone" />
                </button>
                <span
                  data-testid="map-agent-lane-closeout-plan"
                  title={agentLaneCloseoutTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneCloseoutText(agentLane)}
                </span>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="map-agent-lane-request-proof"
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
                  data-testid="map-agent-lane-request-memory"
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
                  data-testid="map-agent-lane-mitigate-risk"
                  title={agentLaneRiskMitigationTitle(agentLane)}
                  aria-label="Request risk mitigation from risky agent fleet"
                  disabled={riskMitigationItems.length === 0}
                  onClick={requestRiskMitigationFromAgentFleet}
                >
                  <Prohibit size={13} weight="duotone" />
                </button>
                <span
                  data-testid="map-agent-lane-risk-plan"
                  title={agentLaneRiskMitigationTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneRiskMitigationText(agentLane)}
                </span>
                <span
                  data-testid="map-agent-lane-memory-plan"
                  title={agentLaneMemoryRequestTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneMemoryRequestText(agentLane)}
                </span>
                <span
                  data-testid="map-agent-lane-proof-plan"
                  title={agentLaneProofRequestTitle(agentLane)}
                  style={{ ...styles.rowMeta, marginTop: 0 }}
                >
                  {agentLaneProofRequestText(agentLane)}
                </span>
                <button
                  type="button"
                  style={styles.agentLaneIconButton}
                  data-testid="map-agent-lane-copy-mission"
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
                  data-testid="map-agent-lane-copy-brief"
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
                data-testid="map-agent-lane-total"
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
              data-testid="map-agent-lane-headline"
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
              data-testid="map-agent-lane-health"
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
                data-testid="map-agent-lane-mission-breakdown"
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
                data-testid="map-agent-lane-dispatch-breakdown"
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
                data-testid="map-agent-lane-provider-breakdown"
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
                data-testid="map-agent-lane-isolation-breakdown"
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
                data-testid="map-agent-lane-cleanup-breakdown"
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
                data-testid="map-agent-lane-readiness-breakdown"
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
                data-testid="map-agent-lane-attention-breakdown"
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
                data-testid="map-agent-lane-risk-breakdown"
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
                data-testid="map-agent-lane-closeout-breakdown"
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
                {agentLane.supervisorItems.map((item) => {
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <button
                      key={`${item.tabId}-${item.label}-${item.detail}`}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-supervisor-item"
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
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                        {item.workspaceIdentity} · Now: {item.activity} ·
                        Signal: {item.signalAge} · Source: {item.signalSource} ·{" "}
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
                    data-testid="map-agent-supervisor-overflow"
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
                data-testid="map-agent-lane-attention"
                title={`Focus ${agentLane.primaryAttention.title}`}
                onClick={() => {
                  const node = canvasNodes.find(
                    (candidate) =>
                      candidate.terminalTabId ===
                      agentLane.primaryAttention?.tabId,
                  );
                  setActiveTab(agentLane.primaryAttention!.tabId);
                  setWorkspaceMode("canvas");
                  if (node) focusCanvasNode(node);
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
                {agentLane.attentionItems.slice(0, 3).map((item) => {
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <button
                      key={item.tabId}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-attention-item"
                      title={`Focus ${item.title}`}
                      onClick={() => {
                        setActiveTab(item.tabId);
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                  );
                })}
                {agentLane.attentionItems.length > 3 && (
                  <div
                    style={styles.agentLaneOverflow}
                    data-testid="map-agent-attention-overflow"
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
                const node = canvasNodes.find(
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
                    style={styles.agentLaneItem}
                    data-testid="map-agent-workspace-group"
                    title={`Copy workspace group ${group.label}`}
                    onClick={() => {
                      if (!group.primaryTabId) return;
                      setActiveTab(group.primaryTabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(group.brief);
                      }
                      setWorkspaceMode("canvas");
                      if (node) focusCanvasNode(node);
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
                  data-testid="map-agent-workspace-group-overflow"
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
                {agentLane.recentEvents.slice(0, 3).map((item) => {
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <button
                      key={`${item.tabId}-${item.at}-${item.label}`}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-recent-event"
                      title={`Copy event for ${item.title}`}
                      onClick={() => {
                        setActiveTab(item.tabId);
                        if (navigator.clipboard?.writeText) {
                          void navigator.clipboard.writeText(item.brief);
                        }
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                  );
                })}
                {agentLane.recentEvents.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="map-agent-recent-event-overflow"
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
                {agentLane.inputItems.slice(0, 3).map((item) => {
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <button
                      key={`${item.tabId}-${item.at}-${item.text}`}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-input-item"
                      title={`Copy prompt for ${item.title}`}
                      onClick={() => {
                        setActiveTab(item.tabId);
                        if (navigator.clipboard?.writeText) {
                          void navigator.clipboard.writeText(item.brief);
                        }
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                  );
                })}
                {agentLane.inputItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="map-agent-input-overflow"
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
                {agentLane.outputItems.slice(0, 3).map((item) => {
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <button
                      key={`${item.tabId}-${item.at}-${item.output}`}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-output-item"
                      title={`Copy terminal output for ${item.title}`}
                      onClick={() => {
                        setActiveTab(item.tabId);
                        if (navigator.clipboard?.writeText) {
                          void navigator.clipboard.writeText(item.brief);
                        }
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                  );
                })}
                {agentLane.outputItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="map-agent-output-overflow"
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
                {agentLane.nextItems.slice(0, 3).map((item) => {
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <button
                      key={`${item.tabId}-${item.at}-${item.nextAction}`}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-next-item"
                      title={`Copy next action for ${item.title}`}
                      onClick={() => {
                        setActiveTab(item.tabId);
                        if (navigator.clipboard?.writeText) {
                          void navigator.clipboard.writeText(item.brief);
                        }
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                  );
                })}
                {agentLane.nextItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="map-agent-next-overflow"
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
                {agentLane.extractedItems.slice(0, 4).map((item) => {
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <div
                      key={`${item.tabId}-${item.objectId}`}
                      style={{
                        ...styles.agentLaneItem,
                        gridTemplateColumns: "minmax(0, 1fr) auto",
                        cursor: "default",
                      }}
                      data-testid="map-agent-extracted-item"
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
                            setWorkspaceMode("canvas");
                            if (node) focusCanvasNode(node);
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
                                .queueWorkstreamInput(
                                  item.tabId,
                                  item.request,
                                  {
                                    source: "mission-control",
                                    label: "Request proof",
                                  },
                                );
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
                  );
                })}
                {agentLane.extractedItems.length > 4 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="map-agent-extracted-overflow"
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
                {agentLane.staleItems.slice(0, 3).map((item) => {
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <button
                      key={item.tabId}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-stale-item"
                      title={`Send status check to ${item.title}`}
                      onClick={() => {
                        setActiveTab(item.tabId);
                        useWorkspaceStore
                          .getState()
                          .queueWorkstreamInput(item.tabId, item.prompt, {
                            source: "mission-control",
                            label: "Check in",
                          });
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                  );
                })}
                {agentLane.staleItems.length > 3 && (
                  <div
                    style={styles.agentLaneOverflow}
                    data-testid="map-agent-stale-overflow"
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
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <button
                      key={item.tabId}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-risk-item"
                      title={`Send risk mitigation prompt to ${item.title}`}
                      onClick={() => {
                        setActiveTab(item.tabId);
                        useWorkspaceStore
                          .getState()
                          .queueWorkstreamInput(item.tabId, item.prompt, {
                            source: "mission-control",
                            label: "Mitigate risk",
                          });
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                  );
                })}
                {agentLane.riskItems.length > 3 && (
                  <div
                    style={styles.agentLaneOverflow}
                    data-testid="map-agent-risk-overflow"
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
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <button
                      key={item.tabId}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-auth-item"
                      title={`Copy auth handoff for ${item.title}`}
                      onClick={() => {
                        setActiveTab(item.tabId);
                        if (navigator.clipboard?.writeText) {
                          void navigator.clipboard.writeText(item.brief);
                        }
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                  );
                })}
                {agentLane.authItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="map-agent-auth-overflow"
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
                {agentLane.recoveryItems.slice(0, 3).map((item) => {
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <button
                      key={item.tabId}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-recovery-item"
                      title={`Send recovery prompt to ${item.title}`}
                      onClick={() => {
                        setActiveTab(item.tabId);
                        useWorkspaceStore
                          .getState()
                          .queueWorkstreamInput(item.tabId, item.prompt, {
                            source: "mission-control",
                            label: "Recover",
                          });
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                  );
                })}
                {agentLane.recoveryItems.length > 3 && (
                  <div
                    style={styles.agentLaneOverflow}
                    data-testid="map-agent-recovery-overflow"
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
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <button
                      key={item.tabId}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-proof-item"
                      title={`Send proof request to ${item.title}`}
                      onClick={() => {
                        setActiveTab(item.tabId);
                        useWorkspaceStore
                          .getState()
                          .queueWorkstreamInput(item.tabId, item.request, {
                            source: "mission-control",
                            label: "Request proof",
                          });
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                  );
                })}
                {agentLane.proofItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="map-agent-proof-overflow"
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
                {agentLane.evidenceItems.slice(0, 3).map((item) => {
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <button
                      key={item.tabId}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-evidence-item"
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
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                  );
                })}
                {agentLane.evidenceItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="map-agent-evidence-overflow"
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
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  const canCloseout = isReviewItemCloseoutReady(item);
                  return (
                    <button
                      key={item.tabId}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-review-item"
                      title={
                        canCloseout
                          ? `Mark ${item.title} reviewed`
                          : `Review blocked for ${item.title} until proof and handoff memory are ready`
                      }
                      onClick={() => {
                        setActiveTab(item.tabId);
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                    data-testid="map-agent-review-overflow"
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
                {agentLane.memoryItems.slice(0, 3).map((item) => {
                  const node = canvasNodes.find(
                    (candidate) => candidate.terminalTabId === item.tabId,
                  );
                  return (
                    <button
                      key={item.tabId}
                      type="button"
                      style={styles.agentLaneItem}
                      data-testid="map-agent-lane-memory"
                      title={`Copy memory for ${item.title}`}
                      onClick={() => {
                        setActiveTab(item.tabId);
                        if (navigator.clipboard?.writeText) {
                          void navigator.clipboard.writeText(item.brief);
                        }
                        setWorkspaceMode("canvas");
                        if (node) focusCanvasNode(node);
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
                  );
                })}
                {agentLane.memoryItems.length > 3 && (
                  <div
                    style={styles.agentLaneItem}
                    data-testid="map-agent-memory-overflow"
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
                const node = canvasNodes.find(
                  (candidate) => candidate.terminalTabId === tab.id,
                );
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
                    data-testid="map-agent-run-item"
                    title={`Focus ${title}`}
                    onClick={() => {
                      setActiveTab(tab.id);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(
                          formatAgentRunBrief(tab),
                        );
                      }
                      setWorkspaceMode("canvas");
                      if (node) focusCanvasNode(node);
                    }}
                  >
                    <span
                      style={styles.agentRunTitle}
                      data-testid="map-agent-run-title"
                    >
                      {title}
                    </span>
                    <span
                      style={styles.agentRunMeta}
                      data-testid="map-agent-run-status"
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
                  data-testid="map-agent-run-overflow"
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
  );
}
