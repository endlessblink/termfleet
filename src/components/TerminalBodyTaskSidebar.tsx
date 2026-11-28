import { ListTodo, PanelRightClose } from "lucide-react";
import { taskLineupStats } from "../lib/taskLineup";
import type { TaskLineupItem } from "../lib/types";
import { activityAgo, type TerminalBodyTaskRow } from "./magicCanvasHelpers";
import { styles } from "./magicCanvasStyles";
import { TaskProgressBar } from "./TaskProgressBar";

export function TerminalBodyTaskSidebar({
  rows,
  testIdPrefix,
  ariaLabel,
  emptyText,
  recent,
  collapsed,
  onToggleCollapsed,
}: {
  rows: TerminalBodyTaskRow[];
  testIdPrefix: "canvas-terminal" | "canvas-agent";
  ariaLabel: string;
  emptyText: string;
  recent?: Array<{ text: string; at: number }>;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const progressItems: TaskLineupItem[] = rows.map((row) => ({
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
  }));
  const stats = taskLineupStats(progressItems);
  if (collapsed) {
    return (
      <button
        type="button"
        style={styles.terminalBodyTaskRail}
        data-testid={`${testIdPrefix}-task-rail`}
        aria-label={
          stats.total > 0
            ? `${ariaLabel}: ${stats.open} open, ${stats.done} done. Expand tasks.`
            : `${ariaLabel}: no task list captured for this run. Expand tasks.`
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
        onMouseDown={(event) => event.stopPropagation()}
        onWheel={(event) => event.stopPropagation()}
      >
        <ListTodo size={14} strokeWidth={1.8} />
        <span style={styles.terminalBodyTaskRailText}>Tasks</span>
        {stats.total > 0 ? (
          <>
            <span style={styles.terminalBodyTaskRailCount}>{stats.total}</span>
            <span style={styles.terminalBodyTaskRailMeta}>
              {stats.open} open
            </span>
            <span style={styles.terminalBodyTaskRailMeta}>
              {stats.done} done
            </span>
          </>
        ) : (
          <span style={styles.terminalBodyTaskRailMeta}>No list</span>
        )}
      </button>
    );
  }

  return (
    <aside
      style={styles.terminalBodyTaskSidebar}
      data-testid={`${testIdPrefix}-task-sidebar`}
      aria-label={ariaLabel}
      onWheel={(event) => event.stopPropagation()}
    >
      <div style={styles.agentTaskHeader}>
        <span>Tasks</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <span>{rows.length > 0 ? rows.length : "No list"}</span>
          <button
            type="button"
            aria-label="Minimize tasks"
            title="Minimize tasks"
            style={styles.iconButtonSm}
            onClick={(event) => {
              event.stopPropagation();
              onToggleCollapsed();
            }}
          >
            <PanelRightClose size={13} strokeWidth={1.8} />
          </button>
        </span>
      </div>
      <TaskProgressBar
        items={progressItems}
        compact
        testId={`${testIdPrefix}-task-progress`}
      />
      {rows.length === 0 ? (
        recent && recent.length > 0 ? (
          <div
            data-testid={`${testIdPrefix}-recent`}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 5,
              minWidth: 0,
            }}
          >
            <div
              style={{
                color: "var(--text-tertiary)",
                fontSize: 11,
                textTransform: "uppercase",
                letterSpacing: 0,
              }}
            >
              Recent activity
            </div>
            {[...recent].reverse().map((entry, index) => (
              <div
                key={`${entry.at}-${index}`}
                title={entry.text}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 8,
                  minWidth: 0,
                  fontSize: 11,
                  color: "var(--text-secondary)",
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
                  {entry.text}
                </span>
                <span
                  style={{
                    flexShrink: 0,
                    color: "var(--text-tertiary)",
                    fontSize: 11,
                  }}
                >
                  {activityAgo(entry.at)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div
            data-testid={`${testIdPrefix}-task-empty`}
            style={{
              color: "var(--text-secondary)",
              fontSize: 11,
              lineHeight: 1.35,
            }}
          >
            {emptyText}
          </div>
        )
      ) : (
        <div style={styles.terminalBodyTaskList}>
          {rows.map((task) => {
            const done = task.state === "Done";
            return (
              <div
                key={task.id}
                style={{
                  ...styles.terminalBodyTaskRow,
                  opacity: done ? 0.62 : 1,
                }}
                data-testid={`${testIdPrefix}-task-row`}
                title={`${task.task} · ${task.state} · Next: ${task.next}`}
              >
                <span
                  style={{
                    ...styles.terminalBodyTaskMarker,
                    background: done
                      ? "var(--accent-live)"
                      : "color-mix(in srgb, var(--surface-rail) 90%, transparent)",
                  }}
                  aria-hidden="true"
                />
                <span style={{ minWidth: 0 }}>
                  {task.meta && (
                    <div style={styles.terminalBodyTaskEyebrow}>
                      {task.meta}
                    </div>
                  )}
                  <div
                    style={{
                      ...styles.terminalBodyTaskTitle,
                      color: done
                        ? "color-mix(in srgb, var(--text-secondary) 68%, transparent)"
                        : styles.terminalBodyTaskTitle.color,
                      textDecoration: done ? "line-through" : "none",
                      textDecorationThickness: done ? 1 : undefined,
                      textDecorationColor: done
                        ? "color-mix(in srgb, var(--text-tertiary) 48%, transparent)"
                        : undefined,
                    }}
                  >
                    {task.task}
                  </div>
                  <div
                    style={{
                      ...styles.agentTaskMeta,
                      textDecoration: done ? "line-through" : "none",
                      textDecorationThickness: done ? 1 : undefined,
                      textDecorationColor: done
                        ? "color-mix(in srgb, var(--text-tertiary) 42%, transparent)"
                        : undefined,
                    }}
                  >
                    <span data-testid={`${testIdPrefix}-task-state`}>
                      {task.state}
                    </span>
                    <span style={{ color: "var(--text-tertiary)" }}>·</span>
                    <span
                      style={styles.agentTaskNext}
                      data-testid={`${testIdPrefix}-task-next`}
                    >
                      Next: {task.next}
                    </span>
                  </div>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
