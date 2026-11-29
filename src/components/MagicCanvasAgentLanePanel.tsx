import {
Ban,
Bot,
CheckCircle2,
ClipboardCopy,
FileText,
ListTodo,
NotebookText,
RefreshCw,
RotateCcw,
Trash2,
X
} from "lucide-react";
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
isReviewItemCloseoutReady,
isolationBreakdownText,
latestMissionControlAskText,
missionBreakdownText,
missionControlAlternateText,
missionControlDispatchBreakdownText,
providerBreakdownText,
readinessBreakdownText,
riskBreakdownText,
summarizeAgentLane
} from "../lib/agentWorkstreamLane";
import type { CanvasNode } from "../lib/types";
import {
workstreamActivityText
} from "../lib/workstreamActivity";
import {
formatWorkstreamOpsContext
} from "../lib/workstreamOpsContext";
import { useWorkspaceStore } from "../stores/workspace";
import {
FOCUS_TERMINAL_ZOOM,
workstreamLabel
} from "./magicCanvasHelpers";
import { styles } from "./magicCanvasStyles";
// The "Agent runs" counter panels were removed as noise (owner, 2026-10-10).

type AgentLaneSummary = ReturnType<typeof summarizeAgentLane>;

export interface MagicCanvasAgentLanePanelProps {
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
  hideAgentLane: () => void;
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
  centerNode: (node: CanvasNode, zoom: number) => void;
}

export function MagicCanvasAgentLanePanel({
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
  hideAgentLane,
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
  centerNode,
}: MagicCanvasAgentLanePanelProps) {
  return (
        <div
          style={styles.agentLaneOverlay}
          data-testid="canvas-agent-lane-summary"
          aria-label={agentLaneStatusText(agentLane)}
        >
          <div style={styles.agentLaneHeader}>
            <span
              style={{ display: "inline-flex", alignItems: "center", gap: 7 }}
            >
              <Bot size={13} strokeWidth={1.8} />
              Agent runs
            </span>
            <span
              style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            >
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-close"
                title="Close this panel"
                aria-label="Close agent runs panel"
                onClick={hideAgentLane}
              >
                <X size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-status-sweep"
                title={agentLaneStatusSweepTitle(agentLane)}
                aria-label="Request active agent status sweep"
                disabled={activeAgentWorkstreams.length === 0}
                onClick={queueAgentLaneStatusSweep}
              >
                <RefreshCw size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-interrupt-active"
                title={agentLaneInterruptTitle(agentLane)}
                aria-label="Interrupt active agent fleet"
                disabled={activeAgentWorkstreams.length === 0}
                onClick={interruptActiveAgentFleet}
              >
                <Ban size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-restart-recovery"
                title={agentLaneRestartTitle(agentLane)}
                aria-label="Restart recovery agent fleet"
                disabled={restartableAgentWorkstreams.length === 0}
                onClick={restartRecoveryAgentFleet}
              >
                <RotateCcw size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-retry-auth"
                title={agentLaneAuthRetryTitle(agentLane)}
                aria-label="Retry auth-blocked agent fleet"
                disabled={authRetryableAgentWorkstreams.length === 0}
                onClick={retryAuthAgentFleet}
              >
                <RefreshCw size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-request-cleanup"
                title={agentLaneCleanupRequestTitle(agentLane)}
                aria-label="Request cleanup for cleanup-ready agent fleet"
                disabled={cleanupRequestableAgentWorkstreams.length === 0}
                onClick={requestCleanupFromAgentFleet}
              >
                <Trash2 size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-request-proof"
                title={agentLaneProofRequestTitle(agentLane)}
                aria-label="Request proof from proof-needed agent fleet"
                disabled={proofRequestItems.length === 0}
                onClick={requestProofFromAgentFleet}
              >
                <FileText size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-request-memory"
                title={agentLaneMemoryRequestTitle(agentLane)}
                aria-label="Request handoff memory from memory-needed agent fleet"
                disabled={memoryRequestItems.length === 0}
                onClick={requestMemoryFromAgentFleet}
              >
                <NotebookText size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-mitigate-risk"
                title={agentLaneRiskMitigationTitle(agentLane)}
                aria-label="Request risk mitigation from risky agent fleet"
                disabled={riskMitigationItems.length === 0}
                onClick={requestRiskMitigationFromAgentFleet}
              >
                <Ban size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-review-ready"
                title={agentLaneCloseoutTitle(agentLane)}
                aria-label="Review ready agent closeouts"
                disabled={closeoutReadyReviewItems.length === 0}
                onClick={reviewReadyAgentCloseouts}
              >
                <CheckCircle2 size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-copy-mission"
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
                <ListTodo size={13} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                className="magic-canvas-button"
                style={{ ...styles.button, width: 24, height: 24 }}
                data-testid="canvas-agent-lane-copy-brief"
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
                <ClipboardCopy size={13} strokeWidth={1.8} />
              </button>
              <span>{agentLane.total}</span>
            </span>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            <span
              data-testid="canvas-agent-lane-status-sweep-plan"
              title={agentLaneStatusSweepTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneStatusSweepText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-interrupt-plan"
              title={agentLaneInterruptTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneInterruptText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-restart-plan"
              title={agentLaneRestartTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneRestartText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-auth-retry-plan"
              title={agentLaneAuthRetryTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneAuthRetryText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-cleanup-plan"
              title={agentLaneCleanupRequestTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneCleanupRequestText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-closeout-plan"
              title={agentLaneCloseoutTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneCloseoutText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-proof-plan"
              title={agentLaneProofRequestTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneProofRequestText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-memory-plan"
              title={agentLaneMemoryRequestTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneMemoryRequestText(agentLane)}
            </span>
            <span
              data-testid="canvas-agent-lane-risk-plan"
              title={agentLaneRiskMitigationTitle(agentLane)}
              style={styles.agentLaneChip}
            >
              {agentLaneRiskMitigationText(agentLane)}
            </span>
          </div>
          <div style={styles.agentLaneStats}>
            <span
              style={styles.agentLaneChip}
              data-testid="canvas-agent-lane-total"
            >
              {agentLane.total} agents
            </span>
            <span style={styles.agentLaneChip}>{agentLane.active} active</span>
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
            <span style={styles.agentLaneChip}>{agentLane.nextCount} next</span>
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
            <span style={styles.agentLaneChip}>{agentLane.shared} shared</span>
            <span style={styles.agentLaneChip}>
              {agentLane.cleanupRequested} cleanup
            </span>
            <span style={styles.agentLaneChip}>
              {agentLane.attention} attention
            </span>
          </div>
          <div
            style={styles.agentLaneItem}
            data-testid="canvas-agent-lane-headline"
            aria-label="Agent cockpit headline"
            title={agentLane.cockpitHeadline.detail}
          >
            <span
              style={{
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                color: "var(--text-primary)",
              }}
            >
              {agentLane.cockpitHeadline.label}
            </span>
            <span
              style={{
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {agentLane.cockpitHeadline.detail}
            </span>
          </div>
          <div
            style={styles.agentLaneItem}
            data-testid="canvas-agent-lane-health"
            aria-label="Agent lane health"
            title={agentLaneHealthText(agentLane)}
          >
            <span
              style={{
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                color: "var(--text-primary)",
              }}
            >
              Health
            </span>
            <span
              style={{
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {agentLaneHealthText(agentLane)}
            </span>
          </div>
          {agentLane.missionBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-mission-breakdown"
              title={missionBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Mission mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {missionBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.missionControlDispatchBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-dispatch-breakdown"
              title={missionControlDispatchBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Dispatch mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {missionControlDispatchBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.providerBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-provider-breakdown"
              title={providerBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Provider mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {providerBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.isolationBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-isolation-breakdown"
              title={isolationBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Isolation mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {isolationBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.cleanupBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-cleanup-breakdown"
              title={cleanupBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Cleanup mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {cleanupBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.readinessBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-readiness-breakdown"
              title={readinessBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Readiness mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {readinessBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.attentionBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-attention-breakdown"
              title={attentionBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Attention mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {attentionBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.riskBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-risk-breakdown"
              title={riskBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Risk mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {riskBreakdownText(agentLane)}
              </span>
            </div>
          )}
          {agentLane.closeoutBreakdown.length > 0 && (
            <div
              style={styles.agentLaneItem}
              data-testid="canvas-agent-lane-closeout-breakdown"
              title={closeoutBreakdownText(agentLane)}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                Closeout mix
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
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
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-supervisor-item"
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
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      {item.label}
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.runIdentity} ·{" "}
                      {item.workspaceIdentity} · Now: {item.activity} · Signal:{" "}
                      {item.signalAge} · Source: {item.signalSource} ·{" "}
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
                  data-testid="canvas-agent-supervisor-overflow"
                  title={`${agentLane.hiddenMissionItemCount} mission rows and ${agentLane.hiddenMissionActionCount} actions hidden below the visible queue${agentLane.hiddenSupervisorItems[0] ? `: ${agentLane.hiddenSupervisorItems[0].title} · ${agentLane.hiddenSupervisorItems[0].label} · ${agentLane.hiddenSupervisorItems[0].detail}${missionControlAlternateText(agentLane.hiddenSupervisorItems[0]) ? ` · Also: ${missionControlAlternateText(agentLane.hiddenSupervisorItems[0])}` : ""}` : ""}`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.hiddenMissionItemCount} rows ·{" "}
                    {agentLane.hiddenMissionActionCount} actions
                  </span>
                  <span>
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
              className="magic-canvas-button"
              style={{
                ...styles.agentLaneItem,
                background: "transparent",
                border: "none",
                padding: "3px 0",
                textAlign: "left",
                cursor: "pointer",
              }}
              data-testid="canvas-agent-lane-attention"
              title={`Focus ${agentLane.primaryAttention.title}`}
              onClick={() => {
                const attention = agentLane.primaryAttention;
                if (!attention) return;
                const node = canvasNodes.find(
                  (candidate) => candidate.terminalTabId === attention.tabId,
                );
                setActiveTab(attention.tabId);
                if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
              }}
            >
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--text-primary)",
                }}
              >
                {agentLane.primaryAttention.label}
              </span>
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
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
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-attention-item"
                    title={`Send status check to ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      {item.label}
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.detail}
                    </span>
                  </button>
                );
              })}
              {agentLane.attentionItems.length > 3 && (
                <div
                  style={styles.agentLaneOverflow}
                  data-testid="canvas-agent-attention-overflow"
                >
                  +{agentLane.attentionItems.length - 3} more attention ·{" "}
                  {agentLane.attentionItems[3].label} ·{" "}
                  {agentLane.attentionItems[3].title} ·{" "}
                  {agentLane.attentionItems[3].detail}
                </div>
              )}
            </div>
          )}
          <div style={styles.agentLaneList} aria-label="Agent workspace groups">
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
                  className="magic-canvas-button"
                  style={{
                    ...styles.agentLaneItem,
                    background: "transparent",
                    border: "none",
                    padding: "3px 0",
                    textAlign: "left",
                    cursor: node ? "pointer" : "default",
                  }}
                  data-testid="canvas-agent-workspace-group"
                  title={`Copy workspace group ${group.label}`}
                  onClick={() => {
                    if (!group.primaryTabId) return;
                    setActiveTab(group.primaryTabId);
                    if (navigator.clipboard?.writeText) {
                      void navigator.clipboard.writeText(group.brief);
                    }
                    if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                  }}
                >
                  <span
                    style={{
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      color: "var(--text-primary)",
                    }}
                  >
                    {group.label}
                  </span>
                  <span>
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
                data-testid="canvas-agent-workspace-group-overflow"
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
            <div style={styles.agentLaneList} aria-label="Agent recent events">
              {agentLane.recentEvents.slice(0, 3).map((item) => {
                const node = canvasNodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={`${item.tabId}-${item.at}-${item.label}`}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-recent-event"
                    title={`Copy event for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Copy event
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.label}
                      {item.detail ? ` · ${item.detail}` : ""}
                    </span>
                  </button>
                );
              })}
              {agentLane.recentEvents.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-recent-event-overflow"
                  title={`${agentLane.recentEvents.length - 3} recent events hidden below the visible event list`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.recentEvents.length - 3} more events
                  </span>
                  <span>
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
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-input-item"
                    title={`Copy prompt for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Copy prompt
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.state} · {item.text}
                    </span>
                  </button>
                );
              })}
              {agentLane.inputItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-input-overflow"
                  title={`${agentLane.inputItems.length - 3} operator prompts hidden below the visible prompt list`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.inputItems.length - 3} more prompts
                  </span>
                  <span>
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
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-output-item"
                    title={`Copy terminal output for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Copy output
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.output}
                    </span>
                  </button>
                );
              })}
              {agentLane.outputItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-output-overflow"
                  title={`${agentLane.outputItems.length - 3} terminal outputs hidden below the visible output list`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.outputItems.length - 3} more output
                  </span>
                  <span>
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
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-next-item"
                    title={`Copy next action for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Copy next
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.nextAction}
                    </span>
                  </button>
                );
              })}
              {agentLane.nextItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-next-overflow"
                  title={`${agentLane.nextItems.length - 3} next actions hidden below the visible next-action list`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.nextItems.length - 3} more next
                  </span>
                  <span>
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
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      gridTemplateColumns: "minmax(0, 1fr) auto",
                    }}
                    data-testid="canvas-agent-extracted-item"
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
                          color: "var(--text-primary)",
                        }}
                      >
                        {item.label} · {item.reviewState}
                      </span>
                      <span
                        style={{
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          display: "block",
                        }}
                      >
                        {item.title} · {item.text} · {item.source}
                      </span>
                    </span>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                      }}
                    >
                      <button
                        type="button"
                        className="magic-canvas-button"
                        style={{
                          ...styles.agentLaneIconButton,
                          width: "auto",
                          minWidth: 42,
                          padding: "0 6px",
                        }}
                        title={`Focus ${item.title}`}
                        aria-label={`Focus ${item.label}`}
                        onClick={() => {
                          setActiveTab(item.tabId);
                          if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                        }}
                      >
                        Focus
                      </button>
                      <button
                        type="button"
                        className="magic-canvas-button"
                        style={{
                          ...styles.agentLaneIconButton,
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
                        className="magic-canvas-button"
                        style={{
                          ...styles.agentLaneIconButton,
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
                        className="magic-canvas-button"
                        style={{
                          ...styles.agentLaneIconButton,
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
                        className="magic-canvas-button"
                        style={{
                          ...styles.agentLaneIconButton,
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
                  data-testid="canvas-agent-extracted-overflow"
                  title={`${agentLane.extractedItems.length - 4} extracted cockpit objects hidden below the visible list`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.extractedItems.length - 4} more extracted
                  </span>
                  <span>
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
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-stale-item"
                    title={`Focus ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      useWorkspaceStore
                        .getState()
                        .queueWorkstreamInput(item.tabId, item.prompt, {
                          source: "mission-control",
                          label: "Check in",
                        });
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Check in
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.detail}
                    </span>
                  </button>
                );
              })}
              {agentLane.staleItems.length > 3 && (
                <div
                  style={styles.agentLaneOverflow}
                  data-testid="canvas-agent-stale-overflow"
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
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-risk-item"
                    title={`Send risk mitigation prompt to ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      useWorkspaceStore
                        .getState()
                        .queueWorkstreamInput(item.tabId, item.prompt, {
                          source: "mission-control",
                          label: "Mitigate risk",
                        });
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Mitigate
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.detail}
                    </span>
                  </button>
                );
              })}
              {agentLane.riskItems.length > 3 && (
                <div
                  style={styles.agentLaneOverflow}
                  data-testid="canvas-agent-risk-overflow"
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
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-auth-item"
                    title={`Copy auth handoff for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Copy auth
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.reason} · {item.nextAction}
                    </span>
                  </button>
                );
              })}
              {agentLane.authItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-auth-overflow"
                  title={`${agentLane.authItems.length - 3} auth blockers hidden below the visible auth queue`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.authItems.length - 3} more auth
                  </span>
                  <span>
                    {agentLane.authItems[3].title} ·{" "}
                    {agentLane.authItems[3].reason} ·{" "}
                    {agentLane.authItems[3].nextAction}
                  </span>
                </div>
              )}
            </div>
          )}
          {agentLane.recoveryItems.length > 0 && (
            <div style={styles.agentLaneList} aria-label="Agent recovery queue">
              {agentLane.recoveryItems.slice(0, 3).map((item) => {
                const node = canvasNodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={item.tabId}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-recovery-item"
                    title={`Send recovery prompt to ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      useWorkspaceStore
                        .getState()
                        .queueWorkstreamInput(item.tabId, item.prompt, {
                          source: "mission-control",
                          label: "Recover",
                        });
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Recover
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.reason} · {item.prompt}
                    </span>
                  </button>
                );
              })}
              {agentLane.recoveryItems.length > 3 && (
                <div
                  style={styles.agentLaneOverflow}
                  data-testid="canvas-agent-recovery-overflow"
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
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-proof-item"
                    title={`Send proof request to ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      useWorkspaceStore
                        .getState()
                        .queueWorkstreamInput(item.tabId, item.request, {
                          source: "mission-control",
                          label: "Request proof",
                        });
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Request proof
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.summary} · {item.request}
                    </span>
                  </button>
                );
              })}
              {agentLane.proofItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-proof-overflow"
                  title={`${agentLane.proofItems.length - 3} proof requests hidden below the visible proof queue`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.proofItems.length - 3} more proof
                  </span>
                  <span>
                    {agentLane.proofItems[3].title} ·{" "}
                    {agentLane.proofItems[3].summary} ·{" "}
                    {agentLane.proofItems[3].request}
                  </span>
                </div>
              )}
            </div>
          )}
          {agentLane.evidenceItems.length > 0 && (
            <div style={styles.agentLaneList} aria-label="Agent evidence queue">
              {agentLane.evidenceItems.slice(0, 3).map((item) => {
                const node = canvasNodes.find(
                  (candidate) => candidate.terminalTabId === item.tabId,
                );
                return (
                  <button
                    key={item.tabId}
                    type="button"
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-evidence-item"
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
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      {item.artifactPath ? "Open proof" : "Copy proof"}
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.evidence}
                      {item.artifact ? ` · ${item.artifact}` : ""}
                    </span>
                  </button>
                );
              })}
              {agentLane.evidenceItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-evidence-overflow"
                  title={`${agentLane.evidenceItems.length - 3} evidence rows hidden below the visible evidence queue`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.evidenceItems.length - 3} more evidence
                  </span>
                  <span>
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
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-review-item"
                    title={
                      canCloseout
                        ? `Mark ${item.title} reviewed`
                        : `Review blocked for ${item.title} until proof and handoff memory are ready`
                    }
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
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
                        color: "var(--text-primary)",
                      }}
                    >
                      {canCloseout ? "Review" : "Blocked review"}
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.proofStatus} · {item.handoffStatus} ·{" "}
                      {item.summary} · {item.detail}
                    </span>
                  </button>
                );
              })}
              {agentLane.reviewItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-review-overflow"
                  title={`${agentLane.reviewItems.length - 3} review items hidden below the visible review queue`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.reviewItems.length - 3} more review
                  </span>
                  <span>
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
                    className="magic-canvas-button"
                    style={{
                      ...styles.agentLaneItem,
                      background: "transparent",
                      border: "none",
                      padding: "3px 0",
                      textAlign: "left",
                      cursor: node ? "pointer" : "default",
                    }}
                    data-testid="canvas-agent-lane-memory"
                    title={`Copy memory for ${item.title}`}
                    onClick={() => {
                      setActiveTab(item.tabId);
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(item.brief);
                      }
                      if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: "var(--text-primary)",
                      }}
                    >
                      Copy memory
                    </span>
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title} · {item.memory}
                    </span>
                  </button>
                );
              })}
              {agentLane.memoryItems.length > 3 && (
                <div
                  style={styles.agentLaneItem}
                  data-testid="canvas-agent-memory-overflow"
                  title={`${agentLane.memoryItems.length - 3} memory rows hidden below the visible handoff-memory list`}
                >
                  <span style={{ color: "var(--text-primary)" }}>
                    +{agentLane.memoryItems.length - 3} more memory
                  </span>
                  <span>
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
              return (
                <button
                  key={tab.id}
                  type="button"
                  className="magic-canvas-button"
                  style={{
                    ...styles.agentLaneItem,
                    background: "transparent",
                    border: "none",
                    padding: "3px 0",
                    textAlign: "left",
                    cursor: node ? "pointer" : "default",
                  }}
                  data-testid="canvas-agent-run-item"
                  title={`Copy run brief for ${tab.title}`}
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (navigator.clipboard?.writeText) {
                      void navigator.clipboard.writeText(
                        formatAgentRunBrief(tab),
                      );
                    }
                    if (node) centerNode(node, FOCUS_TERMINAL_ZOOM);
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
                    Copy run
                  </span>
                  <span>
                    {workstreamLabel(workstream.provider)} ·{" "}
                    {workstream.phase ?? workstream.status} ·{" "}
                    {workstreamActivityText(workstream)} ·{" "}
                    {formatWorkstreamOpsContext(workstream)}
                    {askText ? ` · ${askText}` : ""}
                  </span>
                </button>
              );
            })}
            {agentLane.workstreams.length > 3 && (
              <div
                style={styles.agentLaneItem}
                data-testid="canvas-agent-run-overflow"
                title={`${agentLane.workstreams.length - 3} agent runs hidden below the visible run list`}
              >
                <span style={{ color: "var(--text-primary)" }}>
                  +{agentLane.workstreams.length - 3} more agents
                </span>
                <span>
                  {workstreamLabel(
                    agentLane.workstreams[3].workstream.provider,
                  )}{" "}
                  ·{" "}
                  {agentLane.workstreams[3].workstream.phase ??
                    agentLane.workstreams[3].workstream.status}{" "}
                  ·{" "}
                  {workstreamActivityText(agentLane.workstreams[3].workstream)}{" "}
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
