import {
ClipboardCopy,
ListTodo,
PanelBottom,
PanelRight,
PanelRightClose,
X
} from "lucide-react";
import {
CSSProperties,
useCallback,
useEffect,
useRef
} from "react";
import { agentReconnectCommand } from "../lib/agentReconnect";
import { processStatusColor } from "../lib/agentState";
import {
resizeSizes,
SPLIT_GAP,
type HandleInfo
} from "../lib/splitUtils";
import {
taskLineupNextLabel,
taskLineupStats
} from "../lib/taskLineup";
import type {
TaskLineupItem,
TerminalRuntimeStatus,
WorkstreamMetadata,
WorkstreamStatusSummary
} from "../lib/types";
import { closeActivePane,splitActivePane,useWorkspaceStore } from "../stores/workspace";
import {
mapTaskLineupToSplitRows,
type SplitTaskRow
} from "./splitPaneHelpers";
import { TaskProgressBar } from "./TaskProgressBar";


export const STATUS_COLORS: Record<TerminalRuntimeStatus, string> = {
  starting: processStatusColor("starting"),
  running: processStatusColor("running"),
  reconnected: processStatusColor("reconnected"),
  stale: processStatusColor("stale"),
  failed: processStatusColor("failed"),
  exited: processStatusColor("exited"),
};

export function AgentTaskSidebar({
  workstream,
  summary,
  taskLineup,
  collapsed,
  onToggleCollapsed,
}: {
  workstream: WorkstreamMetadata;
  summary: WorkstreamStatusSummary;
  taskLineup?: TaskLineupItem[];
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const rows: SplitTaskRow[] = mapTaskLineupToSplitRows(taskLineup, taskLineupNextLabel);
  void workstream;
  void summary;
  const stats = taskLineupStats(
    rows.map((row) => ({
      id: row.id,
      content: row.task,
      status:
        row.state === "Done"
          ? "completed"
          : row.state === "Working"
            ? "in_progress"
            : "pending",
      source: "summary",
      updatedAt: 0,
    })),
  );

  if (collapsed) {
    return (
      <button
        type="button"
        data-testid="split-agent-task-rail"
        aria-label={
          stats.total > 0
            ? `Agent terminal tasks: ${stats.open} open, ${stats.done} done. Expand tasks.`
            : "Agent terminal tasks: no task list captured for this run. Expand tasks."
        }
        title={
          stats.total > 0
            ? `${stats.open} open · ${stats.done} done`
            : "No task list captured"
        }
        onClick={(event) => {
          event.stopPropagation();
          onToggleCollapsed();
        }}
        style={{
          width: 46,
          minWidth: 46,
          height: "100%",
          display: "grid",
          gridTemplateRows: "auto auto auto auto 1fr",
          justifyItems: "center",
          alignItems: "start",
          gap: 7,
          padding: "12px 6px",
          border: "none",
          borderLeft: "1px solid var(--border-subtle)",
          background:
            "color-mix(in srgb, var(--surface-rail) 78%, var(--surface-sunken))",
          color: "var(--text-secondary)",
          fontFamily: "var(--font-ui)",
          cursor: "pointer",
        }}
      >
        <ListTodo size={14} strokeWidth={1.8} />
        <span
          style={{
            writingMode: "vertical-rl",
            textTransform: "uppercase",
            color: "var(--text-primary)",
            fontSize: 11,
    fontWeight: 500,
            letterSpacing: 0,
          }}
        >
          Tasks
        </span>
        {stats.total > 0 ? (
          <>
            <span
              style={{
                minWidth: 22,
                height: 22,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 6,
                background: "var(--accent-tint)",
                color: "var(--text-primary)",
                fontSize: 11,
    fontWeight: 500,
              }}
            >
              {stats.total}
            </span>
            <span
              style={{
                writingMode: "vertical-rl",
                color: "var(--text-tertiary)",
                fontSize: 11,
                lineHeight: 1,
                whiteSpace: "nowrap",
              }}
            >
              {stats.open} open
            </span>
            <span
              style={{
                writingMode: "vertical-rl",
                color: "var(--text-tertiary)",
                fontSize: 11,
                lineHeight: 1,
                whiteSpace: "nowrap",
              }}
            >
              {stats.done} done
            </span>
          </>
        ) : (
          <span
            style={{
              writingMode: "vertical-rl",
              color: "var(--text-tertiary)",
              fontSize: 11,
              lineHeight: 1,
              whiteSpace: "nowrap",
            }}
          >
            No list
          </span>
        )}
      </button>
    );
  }

  return (
    <aside
      data-testid="split-agent-task-sidebar"
      aria-label="Agent terminal tasks"
      style={{
        width: "min(240px, 34%)",
        minWidth: 176,
        maxWidth: 260,
        height: "100%",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        padding: "10px 10px 11px",
        borderLeft: "1px solid var(--border-subtle)",
        background:
          "color-mix(in srgb, var(--surface-rail) 72%, var(--surface-sunken))",
        color: "var(--text-secondary)",
        fontFamily: "var(--font-ui)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          minHeight: 18,
        }}
      >
        <span
          style={{
            color: "var(--text-primary)",
            fontSize: 11,
            fontWeight: 500,
          }}
        >
          Tasks
        </span>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            color: "var(--text-tertiary)",
            fontSize: 11,
          }}
        >
          <span>{rows.length > 0 ? rows.length : "No list"}</span>
          <button
            type="button"
            aria-label="Minimize tasks"
            title="Minimize tasks"
            onClick={(event) => {
              event.stopPropagation();
              onToggleCollapsed();
            }}
            style={{
              width: 22,
              height: 22,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 0,
    border: "1px solid transparent",
              borderRadius: 6,
              background:
                "color-mix(in srgb, var(--surface-raised) 82%, transparent)",
              color: "var(--text-secondary)",
              cursor: "pointer",
            }}
          >
            <PanelRightClose size={13} strokeWidth={1.8} />
          </button>
        </span>
      </div>
      <TaskProgressBar items={taskLineup ?? []} testId="split-agent-task-progress" />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 7,
          minHeight: 0,
          overflow: "hidden",
        }}
      >
        {rows.map((row) => {
          const done = row.state === "Done";
          return (
            <div
              key={row.id}
              data-testid="split-agent-task-row"
              title={`${row.task} · ${row.state} · Next: ${row.next}`}
              style={{
                display: "grid",
                gap: 4,
                minWidth: 0,
                padding: "7px 0 8px",
                borderTop: "1px solid var(--border-subtle)",
                opacity: done ? 0.62 : 1,
              }}
            >
              {row.meta && (
                <div
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    color:
                      "color-mix(in srgb, var(--text-secondary) 70%, transparent)",
                    fontSize: 11,
                    fontWeight: 500,
                  }}
                >
                  {row.meta}
                </div>
              )}
              <div
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: done
                    ? "color-mix(in srgb, var(--text-secondary) 68%, transparent)"
                    : "var(--text-primary)",
                  fontSize: 12,
                  fontWeight: 500,
                  textDecoration: done ? "line-through" : "none",
                  textDecorationThickness: done ? 1 : undefined,
                  textDecorationColor: done
                    ? "color-mix(in srgb, var(--text-tertiary) 58%, transparent)"
                    : undefined,
                }}
              >
                {row.task}
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  minWidth: 0,
                  color: "var(--text-secondary)",
                  fontSize: 11,
                  textDecoration: done ? "line-through" : "none",
                  textDecorationColor: done
                    ? "color-mix(in srgb, var(--text-tertiary) 58%, transparent)"
                    : undefined,
                }}
              >
                <span
                  data-testid="split-agent-task-state"
                  style={{
                    flexShrink: 0,
                    color:
                      row.state === "Blocked"
                        ? "var(--accent-danger)"
                        : row.state === "Waiting"
                          ? "var(--accent-warning)"
                          : "var(--text-secondary)",
                  }}
                >
                  {row.state}
                </span>
                <span style={{ color: "var(--text-tertiary)" }}>·</span>
                <span
                  data-testid="split-agent-task-next"
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  Next: {row.next}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}

// ── PaneToolbar ──────────────────────────────────────────────────────────────

interface PaneToolbarProps {
  paneId: string;
  tabId: string;
  canClose: boolean;
  visible: boolean;
}

export function PaneToolbar({ paneId, tabId, canClose, visible }: PaneToolbarProps) {
  const tab = useWorkspaceStore((state) =>
    state.tabs.find((candidate) => candidate.id === tabId),
  );
  const reconnectProvider =
    tab?.workstream?.kind === "agent" &&
    (tab.workstream.provider === "codex" ||
      tab.workstream.provider === "claude")
      ? tab.workstream.provider
      : null;
  const reconnectTarget =
    reconnectProvider &&
    tab?.workstream?.providerSessionId
      ? {
          provider: reconnectProvider,
          sessionId: tab.workstream.providerSessionId,
        }
      : null;
  const toolbarStyle: CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: 3,
    opacity: visible ? 1 : 0,
    transform: visible ? "translateY(0)" : "translateY(-2px)",
    transition: "opacity var(--motion-fast), transform var(--motion-fast)",
    pointerEvents: visible ? "auto" : "none",
  };

  const btnStyle: CSSProperties = {
    width: 24,
    height: 24,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "transparent",
    border: "1px solid transparent",
    borderRadius: 4,
    color: "var(--text-secondary)",
    cursor: "pointer",
    lineHeight: 1,
    padding: 0,
    transition:
      "color var(--motion-fast), background var(--motion-fast), border-color var(--motion-fast)",
  };

  return (
    <div className="terminal-pane-toolbar" style={toolbarStyle}>
      {reconnectTarget && (
        <button
          className="terminal-pane-action"
          style={btnStyle}
          title={`Copy ${reconnectTarget.provider} reconnect command`}
          aria-label={`Copy ${reconnectTarget.provider} reconnect command`}
          onClick={(e) => {
            e.stopPropagation();
            void navigator.clipboard?.writeText(
              agentReconnectCommand(reconnectTarget),
            );
          }}
        >
          <ClipboardCopy size={13} strokeWidth={1.8} />
        </button>
      )}
      <button
        className="terminal-pane-action"
        style={btnStyle}
        title="Split Right (Ctrl+Shift+E)"
        aria-label="Split right"
        onClick={(e) => {
          e.stopPropagation();
          useWorkspaceStore.getState().setActivePane(tabId, paneId);
          splitActivePane("horizontal");
        }}
      >
        <PanelRight size={13} strokeWidth={1.8} />
      </button>
      <button
        className="terminal-pane-action"
        style={btnStyle}
        title="Split Down (Ctrl+Shift+O)"
        aria-label="Split down"
        onClick={(e) => {
          e.stopPropagation();
          useWorkspaceStore.getState().setActivePane(tabId, paneId);
          splitActivePane("vertical");
        }}
      >
        <PanelBottom size={13} strokeWidth={1.8} />
      </button>
      {canClose && (
        <button
          className="terminal-pane-action terminal-pane-action--danger"
          style={{ ...btnStyle, color: "var(--accent-danger)" }}
          title="Close Pane (Ctrl+Shift+W)"
          aria-label="Close pane"
          onClick={(e) => {
            e.stopPropagation();
            useWorkspaceStore.getState().setActivePane(tabId, paneId);
            closeActivePane();
          }}
        >
          <X size={13} strokeWidth={1.8} />
        </button>
      )}
    </div>
  );
}

// ── PaneContextMenu ──────────────────────────────────────────────────────────

interface PaneContextMenuProps {
  x: number;
  y: number;
  paneId: string;
  tabId: string;
  canClose: boolean;
  onDismiss: () => void;
}

export function PaneContextMenu({
  x,
  y,
  paneId,
  tabId,
  canClose,
  onDismiss,
}: PaneContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const tab = useWorkspaceStore((state) =>
    state.tabs.find((candidate) => candidate.id === tabId),
  );
  const reconnectProvider =
    tab?.workstream?.kind === "agent" &&
    (tab.workstream.provider === "codex" ||
      tab.workstream.provider === "claude")
      ? tab.workstream.provider
      : null;
  const reconnectTarget =
    reconnectProvider &&
    tab?.workstream?.providerSessionId
      ? {
          provider: reconnectProvider,
          sessionId: tab.workstream.providerSessionId,
        }
      : null;

  useEffect(() => {
    function handle(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onDismiss();
      }
    }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [onDismiss]);

  function MenuItem({
    label,
    shortcut,
    danger,
    onClick,
  }: {
    label: string;
    shortcut?: string;
    danger?: boolean;
    onClick: () => void;
  }) {
    return (
      <div
        className={`terminal-pane-menu-item${danger ? " terminal-pane-menu-item--danger" : ""}`}
        style={{
          minHeight: 28,
          padding: "4px 8px",
          margin: "0 4px",
          fontSize: 12,
          cursor: "pointer",
          color: danger ? "var(--accent-danger)" : "var(--text-primary)",
          fontFamily: "var(--font-ui)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          borderRadius: "var(--radius-sm)",
          background: "transparent",
          transition: "background var(--motion-fast), color var(--motion-fast)",
        }}
        onClick={onClick}
      >
        <span>{label}</span>
        {shortcut && (
          <span
            style={{
              height: 18,
              padding: "0 5px",
              border: "1px solid var(--border-strong)",
              borderRadius: "var(--radius-xs)",
              background: "transparent",
              color: "var(--text-secondary)",
              fontSize: 11,
              lineHeight: "16px",
              fontFamily: "var(--font-mono)",
            }}
          >
            {shortcut}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      ref={ref}
      className="terminal-pane-context-menu"
      style={{
        position: "fixed",
        top: y,
        left: x,
        background: "var(--surface-raised)",
        border: "1px solid var(--border-strong)",
        borderRadius: "var(--radius-md)",
        padding: 4,
        minWidth: 180,
        zIndex: "var(--z-splash)",
        boxShadow: "var(--elev-menu)",
        animation: "workbench-popover-in var(--motion-med)",
      }}
    >
      <MenuItem
        label="Split Right"
        shortcut="Ctrl+Shift+E"
        onClick={() => {
          useWorkspaceStore.getState().setActivePane(tabId, paneId);
          splitActivePane("horizontal");
          onDismiss();
        }}
      />
      <MenuItem
        label="Split Down"
        shortcut="Ctrl+Shift+O"
        onClick={() => {
          useWorkspaceStore.getState().setActivePane(tabId, paneId);
          splitActivePane("vertical");
          onDismiss();
        }}
      />
      {reconnectProvider && (
        <>
          <div
            style={{
              borderTop: "1px solid var(--border-subtle)",
              margin: "4px 4px",
            }}
          />
          <div
            style={{
              padding: "5px 9px 3px",
              color: "var(--text-tertiary)",
              fontSize: 11,
              fontWeight: 500,
              letterSpacing: "var(--label-caps-tracking)",
              textTransform: "uppercase",
            }}
          >
            Reconnect this chat
          </div>
          <MenuItem
            label={
              reconnectTarget
                ? `Copy exact ${reconnectProvider} command`
                : "Conversation ID not captured"
            }
            onClick={() => {
              if (!reconnectTarget) return;
              void navigator.clipboard?.writeText(
                agentReconnectCommand(reconnectTarget),
              );
              onDismiss();
            }}
          />
          <div
            style={{
              padding: "0 9px 4px",
              color: "var(--text-tertiary)",
              fontSize: 11,
            }}
          >
            {reconnectTarget
              ? "Paste it into a terminal to reopen this chat"
              : "This chat cannot produce an exact command yet"}
          </div>
        </>
      )}
      {canClose && (
        <>
          <div
            style={{
              borderTop: "1px solid var(--border-subtle)",
              margin: "4px 4px",
            }}
          />
          <MenuItem
            label="Close Pane"
            shortcut="Ctrl+Shift+W"
            danger
            onClick={() => {
              useWorkspaceStore.getState().setActivePane(tabId, paneId);
              closeActivePane();
              onDismiss();
            }}
          />
        </>
      )}
    </div>
  );
}

// ── ResizeHandle ─────────────────────────────────────────────────────────────

interface ResizeHandleProps {
  handle: HandleInfo;
  tabId: string;
}

export function ResizeHandle({ handle, tabId }: ResizeHandleProps) {
  const isH = handle.direction === "horizontal";
  const updateSplitSizes = useWorkspaceStore((s) => s.updateSplitSizes);

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const startPos = isH ? e.clientX : e.clientY;
      const startSizes = [...handle.splitNodeSizes];
      const available = handle.availableSize;

      function onMouseMove(ev: MouseEvent) {
        const currentPos = isH ? ev.clientX : ev.clientY;
        const delta = currentPos - startPos;
        const deltaPercent = (delta / available) * 100;
        const newSizes = resizeSizes(
          startSizes,
          handle.handleIndex,
          deltaPercent,
        );
        updateSplitSizes(tabId, handle.splitNodeId, newSizes);
      }

      function onMouseUp() {
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
        document.body.style.cursor = "";
        document.body.classList.remove("no-select");
      }

      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);
      document.body.style.cursor = isH ? "col-resize" : "row-resize";
      document.body.classList.add("no-select");
    },
    [isH, handle, tabId, updateSplitSizes],
  );

  // Expand the hit area for easier grabbing
  const hitPad = 4;

  return (
    <div
      style={{
        position: "absolute",
        left: handle.rect.left - (isH ? hitPad : 0),
        top: handle.rect.top - (isH ? 0 : hitPad),
        width: isH ? SPLIT_GAP + hitPad * 2 : handle.rect.width,
        height: isH ? handle.rect.height : SPLIT_GAP + hitPad * 2,
        cursor: isH ? "col-resize" : "row-resize",
        zIndex: 5,
      }}
      onMouseDown={onMouseDown}
    >
      {/* Visible line */}
      <div
        style={{
          position: "absolute",
          left: isH ? hitPad : 0,
          top: isH ? 0 : hitPad,
          width: isH ? SPLIT_GAP : "100%",
          height: isH ? "100%" : SPLIT_GAP,
          background: "var(--border-strong)",
          opacity: 0.4,
          transition:
            "opacity var(--motion-fast), background var(--motion-fast)",
          borderRadius: 1,
        }}
        onMouseEnter={(e) => {
          (e.target as HTMLElement).style.opacity = "1";
        }}
        onMouseLeave={(e) => {
          (e.target as HTMLElement).style.opacity = "0.4";
        }}
      />
    </div>
  );
}

// ── SplitPaneLayout ──────────────────────────────────────────────────────────

