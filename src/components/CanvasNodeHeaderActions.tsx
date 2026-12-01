import {
ArrowUpRight,
Ban,
Bot,
CheckCircle2,
ClipboardCopy,
ListTodo,
Maximize2,
RefreshCw,
Square,
Trash2,
X
} from "lucide-react";
import type {
CanvasNode
} from "../lib/types";
import { styles } from "./magicCanvasStyles";
// A temporary status poll must not erase a pane's last accepted purpose. The key is
// pane-owned, so one terminal can never borrow another terminal's Goal.
import type { MouseEvent } from "react";
import type { Tab,WorkstreamMetadata } from "../lib/types";

export interface CanvasNodeHeaderActionsProps {
  node: CanvasNode;
  workstream: WorkstreamMetadata | undefined;
  linkedTab: Tab | undefined;
  terminalPaneId: string | undefined;
  cancellationPending: boolean;
  canReviewWorkstream: boolean;
  canRequestWorktreeCleanup: boolean;
  canExecuteWorktreeCleanup: boolean;
  onFocusWorkstreamComposer: (event: MouseEvent) => void;
  onInterruptWorkstream: (event: MouseEvent) => void;
  onStopWorkstream: (event: MouseEvent) => void;
  onRestartWorkstream: (event: MouseEvent) => void;
  onReviewWorkstream: (event: MouseEvent) => void;
  onRequestWorktreeCleanup: (event: MouseEvent) => void;
  onExecuteWorktreeCleanup: (event: MouseEvent) => void;
  onCopyWorkstreamBrief: (event: MouseEvent) => void;
  onBindTask: (event: MouseEvent) => void;
  onToggleMaximize?: (node: CanvasNode) => void;
  connectLinkedTerminal: () => void;
  copyPaneLastReply: (paneId: string) => Promise<"copied" | "no-chat" | "no-reply" | "failed">;
  closePane: (tabId: string, paneId: string) => void;
  closeTerminalSession: (tabId: string) => void;
  removeCanvasNode: (nodeId: string) => void;
}

export function CanvasNodeHeaderActions({
  node,
  workstream,
  linkedTab,
  terminalPaneId,
  cancellationPending,
  canReviewWorkstream,
  canRequestWorktreeCleanup,
  canExecuteWorktreeCleanup,
  onFocusWorkstreamComposer,
  onInterruptWorkstream,
  onStopWorkstream,
  onRestartWorkstream,
  onReviewWorkstream,
  onRequestWorktreeCleanup,
  onExecuteWorktreeCleanup,
  onCopyWorkstreamBrief,
  onBindTask,
  onToggleMaximize,
  connectLinkedTerminal,
  copyPaneLastReply,
  closePane,
  closeTerminalSession,
  removeCanvasNode,
}: CanvasNodeHeaderActionsProps) {
  return (
    <>
        {node.type === "terminal" && (
          <div
            data-testid="canvas-terminal-card-actions"
            className="map-card-actions"
            style={{
              ...styles.agentHeaderActions,
              // Column 2 of the identity row (TF-053: never on the Goal line).
            }}
          >
            {workstream?.kind === "agent" && (
              <>
                <button
                  style={styles.headerButton}
                  title="Focus follow-up composer"
                  aria-label="Focus follow-up composer"
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={onFocusWorkstreamComposer}
                >
                  <Bot size={13} strokeWidth={1.8} />
                </button>
                <button
                  style={styles.headerButton}
                  title="Copy agent run brief"
                  aria-label="Copy agent run brief"
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={onCopyWorkstreamBrief}
                >
                  <ClipboardCopy size={13} strokeWidth={1.8} />
                </button>
                <button
                  style={{
                    ...styles.headerButton,
                    opacity: canReviewWorkstream ? undefined : 0.45,
                    cursor: canReviewWorkstream
                      ? styles.headerButton.cursor
                      : "default",
                  }}
                  title={
                    canReviewWorkstream
                      ? "Mark run reviewed"
                      : "Proof and handoff memory are required before review"
                  }
                  aria-label="Mark run reviewed"
                  disabled={!canReviewWorkstream}
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={onReviewWorkstream}
                >
                  <CheckCircle2 size={13} strokeWidth={1.8} />
                </button>
                {workstream.isolationMode === "dedicated-worktree" && (
                  <>
                    <button
                      style={{
                        ...styles.headerButton,
                        opacity: canRequestWorktreeCleanup ? undefined : 0.45,
                        cursor: canRequestWorktreeCleanup
                          ? styles.headerButton.cursor
                          : "default",
                      }}
                      title={
                        canRequestWorktreeCleanup
                          ? "Request worktree cleanup"
                          : "Worktree cleanup already requested"
                      }
                      aria-label="Request worktree cleanup"
                      disabled={!canRequestWorktreeCleanup}
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={onRequestWorktreeCleanup}
                    >
                      <Trash2 size={13} strokeWidth={1.8} />
                    </button>
                    <button
                      style={{
                        ...styles.headerButton,
                        opacity: canExecuteWorktreeCleanup ? undefined : 0.45,
                        cursor: canExecuteWorktreeCleanup
                          ? styles.headerButton.cursor
                          : "default",
                      }}
                      title={
                        canExecuteWorktreeCleanup
                          ? "Execute worktree cleanup"
                          : "Worktree cleanup is complete"
                      }
                      aria-label="Execute worktree cleanup"
                      disabled={!canExecuteWorktreeCleanup}
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={onExecuteWorktreeCleanup}
                    >
                      <X size={13} strokeWidth={1.8} />
                    </button>
                  </>
                )}
                <button
                  style={{
                    ...styles.headerButton,
                    opacity: cancellationPending ? 0.55 : undefined,
                    cursor: cancellationPending
                      ? "default"
                      : styles.headerButton.cursor,
                  }}
                  title={
                    cancellationPending
                      ? "Cancellation already requested"
                      : "Request graceful cancellation"
                  }
                  aria-label="Interrupt agent run"
                  disabled={cancellationPending}
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={onInterruptWorkstream}
                >
                  <Ban size={13} strokeWidth={1.8} />
                </button>
                <button
                  style={styles.headerButton}
                  title="Stop agent run"
                  aria-label="Stop agent run"
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={onStopWorkstream}
                >
                  <Square size={12} strokeWidth={1.8} />
                </button>
                <button
                  style={styles.headerButton}
                  title="Restart agent run"
                  aria-label="Restart agent run"
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={onRestartWorkstream}
                >
                  <RefreshCw size={13} strokeWidth={1.8} />
                </button>
              </>
            )}
            <button
              style={styles.headerButton}
              title={
                node.taskBinding
                  ? "Change task binding"
                  : "Bind MASTER_PLAN task"
              }
              aria-label={
                node.taskBinding
                  ? "Change task binding"
                  : "Bind MASTER_PLAN task"
              }
              onMouseDown={(event) => event.stopPropagation()}
              onClick={onBindTask}
            >
              <ListTodo size={13} strokeWidth={1.8} />
            </button>
            <button
              style={styles.headerButton}
              title="Copy last reply"
              aria-label="Copy last reply"
              data-testid="canvas-terminal-copy-last-reply"
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                const button = event.currentTarget;
                const labels = {
                  copied: "Copied the last reply",
                  "no-chat": "No agent chat found in this terminal",
                  "no-reply": "No reply to copy yet",
                  failed: "Could not copy the last reply",
                } as const;
                if (!terminalPaneId) return;
                void copyPaneLastReply(terminalPaneId).then((outcome) => {
                  button.title = labels[outcome];
                  button.style.color =
                    outcome === "copied" ? "var(--state-running)" : "var(--text-secondary)";
                  window.setTimeout(() => {
                    button.title = "Copy last reply";
                    button.style.color = "";
                  }, 2500);
                });
              }}
            >
              <ClipboardCopy size={13} strokeWidth={1.8} />
            </button>
            {onToggleMaximize && (
              <button
                style={styles.headerButton}
                title="Expand terminal full screen"
                aria-label="Expand terminal full screen"
                data-testid="canvas-terminal-maximize-button"
                onMouseDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleMaximize(node);
                }}
              >
                <Maximize2 size={13} strokeWidth={1.8} />
              </button>
            )}
            <button
              style={styles.headerButton}
              title="Open full terminal"
              aria-label="Open full terminal"
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                      connectLinkedTerminal();
              }}
            >
              <ArrowUpRight size={13} strokeWidth={1.8} />
            </button>
            <button
              style={{ ...styles.closeButton, ...styles.headerButton }}
              title="Close terminal session"
              aria-label={
                linkedTab ? `Close ${linkedTab.title}` : "Remove node"
              }
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                if (linkedTab) {
                  closeTerminalSession(linkedTab.id);
                  return;
                }
                removeCanvasNode(node.id);
              }}
            >
              <X size={13} strokeWidth={1.8} />
            </button>
          </div>
        )}
        {node.type !== "terminal" && (
          <button
            style={{ ...styles.closeButton, ...styles.headerButton }}
            title={
              node.type === "preview"
                ? "Close preview pane"
                : linkedTab
                  ? "Close terminal session"
                  : "Remove node"
            }
            aria-label={
              node.type === "preview"
                ? `Close ${node.title}`
                : linkedTab
                  ? `Close ${linkedTab.title}`
                  : "Remove node"
            }
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              if (node.type === "preview") {
                if (linkedTab && node.previewPaneId) {
                  closePane(linkedTab.id, node.previewPaneId);
                  return;
                }
                removeCanvasNode(node.id);
                return;
              }
              if (linkedTab) {
                closeTerminalSession(linkedTab.id);
                return;
              }
              removeCanvasNode(node.id);
            }}
          >
            <X size={13} strokeWidth={1.8} />
          </button>
        )}
    </>
  );
}
