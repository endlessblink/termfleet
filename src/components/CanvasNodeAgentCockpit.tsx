import {
ClipboardCopy,
FileText,
NotebookText,
RefreshCw,
SendHorizontal
} from "lucide-react";
import { badgeForAttention } from "../lib/terminalAttention";
import {
workstreamActivityMeta
} from "../lib/workstreamActivity";
import {
formatWorkstreamBranch,
formatWorkstreamIsolation
} from "../lib/workstreamOpsContext";
import {
runTimestamp,
shortEventTime,
shortRunId
} from "./magicCanvasHelpers";
import { styles } from "./magicCanvasStyles";
// A temporary status poll must not erase a pane's last accepted purpose. The key is
// pane-owned, so one terminal can never borrow another terminal's Goal.
import type { FormEvent,MouseEvent,ReactNode,RefObject } from "react";
import type { WorkstreamInput,WorkstreamMetadata } from "../lib/types";

export interface CanvasNodeAgentCockpitProps {
  workstream: WorkstreamMetadata;
  terminalHeaderAttention: ReturnType<typeof badgeForAttention>;
  agentCardTask: string | null | undefined;
  canvasTaskFallback: string;
  agentCardNow: string | undefined;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  operatorDraft: string;
  setOperatorDraft: (val: string) => void;
  onSubmitWorkstreamInput: (event: FormEvent) => void;
  queueOperatorDraft: () => void;
  saveOperatorMemory: () => void;
  canDraftStatusCheck: boolean;
  onDraftStatusCheck: (event: MouseEvent) => void;
  canDraftRecovery: boolean;
  onDraftRecoveryPrompt: (event: MouseEvent) => void;
  canDraftProofRequest: boolean;
  onDraftProofRequest: (event: MouseEvent) => void;
  latestInput: WorkstreamInput | undefined;
  latestMissionControlInput: WorkstreamInput | undefined;
  body: ReactNode;
}

export function CanvasNodeAgentCockpit({
  workstream,
  terminalHeaderAttention,
  agentCardTask,
  canvasTaskFallback,
  agentCardNow,
  composerRef,
  operatorDraft,
  setOperatorDraft,
  onSubmitWorkstreamInput,
  queueOperatorDraft,
  saveOperatorMemory,
  canDraftStatusCheck,
  onDraftStatusCheck,
  canDraftRecovery,
  onDraftRecoveryPrompt,
  canDraftProofRequest,
  onDraftProofRequest,
  latestInput,
  latestMissionControlInput,
  body,
}: CanvasNodeAgentCockpitProps) {
  return (
              <div style={styles.agentCockpit}>
                <div
                  style={styles.agentMissionPanel}
                  data-testid="agent-cockpit-panel"
                >
                  <div style={styles.agentMissionHeader}>
                    <span style={{ minWidth: 0 }}>
                      <div style={styles.agentMissionLabel}>Task</div>
                      <div
                        style={{
                          ...styles.agentMissionText,
                          // Map.dc.html: the line turns warm only when it needs the owner.
                          ...(terminalHeaderAttention.state === "waiting" ? { color: "var(--accent)" } : null),
                        }}
                        title={agentCardTask ?? canvasTaskFallback}
                      >
                        {agentCardTask ?? canvasTaskFallback}
                      </div>
                    </span>
                    <span style={styles.agentStatusPill} title={terminalHeaderAttention.label}>
                      <span aria-hidden="true" style={{ ...styles.attentionDot, background: terminalHeaderAttention.color }} />
                      {workstream.phase ?? workstream.status}
                    </span>
                  </div>
                  <form
                    style={styles.agentComposer}
                    aria-label="Agent operator composer"
                    onSubmit={onSubmitWorkstreamInput}
                  >
                    <textarea
                      ref={composerRef}
                      style={styles.agentComposerInput}
                      aria-label="Agent follow-up prompt"
                      placeholder="Prompt the agent..."
                      value={operatorDraft}
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => setOperatorDraft(event.target.value)}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (
                          (event.metaKey || event.ctrlKey) &&
                          event.key === "Enter"
                        ) {
                          event.preventDefault();
                          queueOperatorDraft();
                        }
                      }}
                    />
                    <button
                      type="button"
                      style={{
                        ...styles.agentComposerButton,
                        display: canDraftRecovery
                          ? styles.agentComposerButton.display
                          : "none",
                      }}
                      aria-label="Draft recovery prompt"
                      title="Draft recovery prompt"
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={onDraftRecoveryPrompt}
                    >
                      <RefreshCw size={14} strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      style={{
                        ...styles.agentComposerButton,
                        display: canDraftProofRequest
                          ? styles.agentComposerButton.display
                          : "none",
                      }}
                      aria-label="Draft proof request"
                      title="Draft proof request"
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={onDraftProofRequest}
                    >
                      <FileText size={14} strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      style={{
                        ...styles.agentComposerButton,
                        display: canDraftStatusCheck
                          ? styles.agentComposerButton.display
                          : "none",
                      }}
                      aria-label="Draft status check"
                      title="Draft status check"
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={onDraftStatusCheck}
                    >
                      <NotebookText size={14} strokeWidth={2} />
                    </button>
                    <button
                      type="button"
                      style={{
                        ...styles.agentComposerButton,
                        opacity: operatorDraft.trim() ? undefined : 0.45,
                        cursor: operatorDraft.trim() ? "pointer" : "default",
                      }}
                      aria-label="Save operator memory"
                      title="Save handoff memory"
                      disabled={!operatorDraft.trim()}
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={saveOperatorMemory}
                    >
                      <ClipboardCopy size={14} strokeWidth={2} />
                    </button>
                    <button
                      type="submit"
                      style={{
                        ...styles.agentComposerButton,
                        ...(terminalHeaderAttention.state === "waiting"
                          ? { background: "var(--btn-primary-bg)", border: "1px solid var(--btn-primary-border)", color: "var(--btn-primary-fg)" }
                          : null),
                        opacity: operatorDraft.trim() ? undefined : 0.45,
                        cursor: operatorDraft.trim() ? "pointer" : "default",
                      }}
                      aria-label="Queue follow-up prompt"
                      title="Send prompt to agent"
                      disabled={!operatorDraft.trim()}
                      onMouseDown={(event) => event.stopPropagation()}
                    >
                      <SendHorizontal size={14} strokeWidth={1.8} />
                    </button>
                  </form>
                  <details style={styles.agentDetails}>
                    <summary style={styles.agentDetailsSummary}>
                      Details
                    </summary>
                    <div style={styles.agentDetailsBody}>
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent current activity"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={agentCardNow}
                        >
                          <span style={styles.agentProviderCellLabel}>Now</span>
                          <span style={styles.agentProviderCellValue}>
                            {agentCardNow}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={workstreamActivityMeta(workstream)}
                        >
                          <span style={styles.agentProviderCellLabel}>Signal</span>
                          <span style={styles.agentProviderCellValue}>
                            {workstreamActivityMeta(workstream)}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent operator guidance"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={workstream.lastSummary ?? "No summary yet"}
                        >
                          <span style={styles.agentProviderCellLabel}>Summary</span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.lastSummary ?? "Starting workstream"}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={workstream.nextAction ?? "Watch provider response"}
                        >
                          <span style={styles.agentProviderCellLabel}>Next</span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.nextAction ?? "Watch provider response"}
                          </span>
                        </div>
                      </div>
                      {latestMissionControlInput && (
                        <div
                          style={styles.agentDecisionRow}
                          aria-label="Agent cockpit ask"
                          data-testid="canvas-agent-cockpit-ask"
                        >
                          <div
                            style={styles.agentDecisionCell}
                            title={latestMissionControlInput.text}
                          >
                            <span style={styles.agentProviderCellLabel}>
                              Cockpit ask
                            </span>
                            <span style={styles.agentProviderCellValue}>
                              {latestMissionControlInput.text}
                            </span>
                          </div>
                          <div
                            style={styles.agentDecisionCell}
                            title={
                              latestMissionControlInput.sentAt
                                ? "Mission-control ask was sent to the provider"
                                : "Mission-control ask is queued for dispatch"
                            }
                          >
                            <span style={styles.agentProviderCellLabel}>
                              Ask state
                            </span>
                            <span style={styles.agentProviderCellValue}>
                              {latestMissionControlInput.label ?? "Mission control"}{" "}
                              ·{" "}
                              {latestMissionControlInput.sentAt ? "sent" : "queued"}
                            </span>
                          </div>
                        </div>
                      )}
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent memory"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.memory ?? "No agent memory reported yet."
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>Memory</span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.memory ?? "No agent memory reported yet."}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentInputStrip}
                        aria-label="Agent input history"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            latestInput?.text ?? "No operator input queued yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Latest input
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {latestInput?.text ?? "None"}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            latestInput?.sentAt
                              ? "Prompt has been sent to the provider"
                              : latestInput
                                ? "Prompt is queued for dispatch"
                                : "No prompt yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Input
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {latestInput
                              ? latestInput.sentAt
                                ? "sent"
                                : "queued"
                              : "none"}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent local context"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={workstream.cwd ?? "No launch cwd recorded"}
                        >
                          <span style={styles.agentProviderCellLabel}>Cwd</span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.cwdLabel ?? "workspace root unknown"}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.gitRoot ?? "No git repository detected"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>Git</span>
                          <span style={styles.agentProviderCellValue}>
                            {formatWorkstreamBranch(workstream)}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent workspace isolation"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.worktreePath ??
                            "No worktree path recorded"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Worktree
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.worktreePath ?? "unknown"}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.isolationNote ??
                            "Worktree isolation policy"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Isolation
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {formatWorkstreamIsolation(
                              workstream.isolationMode,
                              workstream.isolationStatus,
                            )}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent worktree cleanup"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.worktreeCleanupNote ??
                            "No cleanup status recorded"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Cleanup
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.worktreeCleanupStatus ?? "unknown"}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.worktreeCleanupNote ??
                            "No cleanup note recorded"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Cleanup note
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.worktreeCleanupNote ?? "pending"}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentDecisionRow}
                        aria-label="Agent output details"
                      >
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.evidence ?? "No evidence reported yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Evidence
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.evidence ?? "pending"}
                          </span>
                        </div>
                        <div
                          style={styles.agentDecisionCell}
                          title={
                            workstream.artifact ?? "No artifact reported yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Artifact
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.artifact ?? "pending"}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentProviderGrid}
                        aria-label="Agent provider control surface"
                      >
                        <div
                          style={styles.agentProviderCell}
                          title={workstream.launchMode ?? "Terminal command"}
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Launch
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.launchMode ?? "terminal"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.readinessCheck ??
                            workstream.providerAvailabilityMessage
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Readiness
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.providerAvailable === false
                              ? "unavailable"
                              : (workstream.readiness ?? "unknown")}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.authCheck ??
                            "Auth inferred from provider output"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Auth
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.readiness === "auth-required"
                              ? "required"
                              : workstream.readiness === "provider-ready"
                                ? "ready"
                                : "watching"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.structuredStatus
                              ? "Provider-native status"
                              : "Status inferred from terminal output"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Status
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.structuredStatus
                              ? "structured"
                              : "terminal inferred"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.controlProtocol ??
                            workstream.stopBehavior ??
                            "PTY interrupt/kill"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Control
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.structuredStatus
                              ? "markers + pty"
                              : "pty fallback"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.stage ??
                            "Provider has not reported a work stage"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Stage
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.stage ?? "pending"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.confidence ??
                            "Provider has not reported confidence"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Confidence
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.confidence ?? "pending"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.risk ?? "Provider has not reported risk"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Risk
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.risk ?? "pending"}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentRunRecordRow}
                        aria-label="Agent run record"
                      >
                        <div
                          style={styles.agentProviderCell}
                          title={workstream.runId ?? "Run id pending"}
                        >
                          <span style={styles.agentProviderCellLabel}>Run</span>
                          <span style={styles.agentProviderCellValue}>
                            {shortRunId(workstream.runId)} · g
                            {workstream.generation ?? 0}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title="Queued prompts"
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Prompts
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.promptCount ?? 0}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title="Prompts sent to the provider"
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Sent
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.sentCount ?? 0}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title="Structured provider signals"
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Signals
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.signalCount ?? 0}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title="Operator control actions"
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Control
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.controlCount ?? 0}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.outcome ??
                            workstream.lastSummary ??
                            "No outcome yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Outcome
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {workstream.outcome ?? "Pending"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            typeof workstream.exitCode === "number"
                              ? `Provider exited with code ${workstream.exitCode}`
                              : "Provider has not exited"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Exit
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {typeof workstream.exitCode === "number"
                              ? workstream.exitCode
                              : "pending"}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.completedAt
                              ? `Completed ${new Date(workstream.completedAt).toLocaleString()}`
                              : "Run not complete yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Done
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {runTimestamp(workstream.completedAt)}
                          </span>
                        </div>
                        <div
                          style={styles.agentProviderCell}
                          title={
                            workstream.reviewedAt
                              ? `Reviewed ${new Date(workstream.reviewedAt).toLocaleString()}`
                              : "Run not reviewed yet"
                          }
                        >
                          <span style={styles.agentProviderCellLabel}>
                            Reviewed
                          </span>
                          <span style={styles.agentProviderCellValue}>
                            {runTimestamp(workstream.reviewedAt)}
                          </span>
                        </div>
                      </div>
                      <div
                        style={styles.agentTimeline}
                        aria-label="Agent run timeline"
                      >
                        {(workstream.events ?? []).slice(-3).map((event) => (
                          <div
                            key={event.id}
                            style={styles.agentEvent}
                            title={event.detail ?? event.label}
                          >
                            <div style={styles.agentEventTop}>
                              <span style={styles.agentEventKind}>
                                {event.kind}
                              </span>
                              <span style={styles.agentEventTime}>
                                {shortEventTime(event.at)}
                              </span>
                            </div>
                            <div style={styles.agentEventLabel}>
                              {event.label}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </details>
                </div>
                <div
                  className="agent-terminal-slot"
                  style={styles.agentTerminalSlot}
                >
                  {body}
                </div>
              </div>
  );
}
