import {
FileText,
ListTodo,
Search,
X
} from "lucide-react";
import { createPortal } from "react-dom";
import {
taskStatusColor,
taskStatusLabel
} from "../lib/masterPlanTasks";
import type {
CanvasNode
} from "../lib/types";
import { styles } from "./magicCanvasStyles";
// A temporary status poll must not erase a pane's last accepted purpose. The key is
// pane-owned, so one terminal can never borrow another terminal's Goal.
import type { MasterPlanTask as PlanTask } from "../lib/masterPlanTasks";

export interface CanvasNodeTaskBindingModalProps {
  workspaceLabel: string;
  taskPlanPath: string;
  node: CanvasNode;
  boundTask: PlanTask | undefined;
  taskPickerQuery: string;
  setTaskPickerQuery: (q: string) => void;
  taskOptions: PlanTask[];
  rootTasks: PlanTask[];
  normalizedTaskRoot: string | null | undefined;
  manualTaskId: string;
  setManualTaskId: (id: string) => void;
  bindTaskId: (id: string) => void;
  clearTaskBinding: () => void;
  closeTaskPicker: () => void;
}

export function CanvasNodeTaskBindingModal({
  workspaceLabel,
  taskPlanPath,
  node,
  boundTask,
  taskPickerQuery,
  setTaskPickerQuery,
  taskOptions,
  rootTasks,
  normalizedTaskRoot,
  manualTaskId,
  setManualTaskId,
  bindTaskId,
  clearTaskBinding,
  closeTaskPicker,
}: CanvasNodeTaskBindingModalProps) {
  if (typeof document === "undefined") return null;
  return (
        createPortal(
          <>
            <div
              data-testid="task-binding-picker-scrim"
              style={styles.taskPickerScrim}
              onMouseDown={closeTaskPicker}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Bind MASTER_PLAN task"
              data-testid="task-binding-picker"
              style={styles.taskPicker}
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === "Escape") closeTaskPicker();
              }}
            >
              <div style={styles.taskPickerHeader}>
                <div style={{ minWidth: 0 }}>
                  <div style={styles.taskPickerTitle}>
                    <ListTodo size={16} strokeWidth={1.8} />
                    <span>Bind MASTER_PLAN task</span>
                  </div>
                  <div style={styles.taskPickerMeta}>
                    <span style={styles.taskPickerPill} title={workspaceLabel}>
                      Workspace · {workspaceLabel}
                    </span>
                    <span style={styles.taskPickerPill} title={taskPlanPath}>
                      <FileText size={12} strokeWidth={1.8} />
                      {taskPlanPath}
                    </span>
                    {node.taskBinding && (
                      <span
                        style={styles.taskPickerPill}
                        title={
                          boundTask
                            ? boundTask.title
                            : "Current binding is not present in parsed tasks"
                        }
                      >
                        Current · {node.taskBinding.taskId}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  style={styles.taskPickerButton}
                  aria-label="Close task picker"
                  onClick={closeTaskPicker}
                >
                  <X size={14} strokeWidth={1.8} />
                </button>
              </div>

              <div style={styles.taskPickerSearchRow}>
                <label style={styles.taskPickerSearch}>
                  <Search size={14} strokeWidth={1.8} />
                  <input
                    data-testid="task-binding-search"
                    style={styles.taskPickerInput}
                    value={taskPickerQuery}
                    placeholder="Search task id, title, or status"
                    aria-label="Search MASTER_PLAN tasks"
                    autoFocus
                    onChange={(event) =>
                      setTaskPickerQuery(event.currentTarget.value)
                    }
                  />
                </label>
                <span style={{ color: "var(--text-secondary)", fontSize: 11 }}>
                  {taskOptions.length} of {rootTasks.length}
                </span>
              </div>

              <div
                style={styles.taskPickerList}
                data-testid="task-binding-options"
              >
                {!normalizedTaskRoot ? (
                  <div style={styles.taskPickerEmpty}>
                    This terminal does not have a project root yet. Open it from
                    a project workspace before binding a plan task.
                  </div>
                ) : rootTasks.length === 0 ? (
                  <div style={styles.taskPickerEmpty}>
                    No tasks were parsed from MASTER_PLAN.md. Use the manual
                    task id field below if the task exists in another ledger
                    format.
                  </div>
                ) : taskOptions.length === 0 ? (
                  <div style={styles.taskPickerEmpty}>
                    No tasks match this search. Try a task id, status, or a
                    shorter phrase.
                  </div>
                ) : (
                  taskOptions.map((task) => {
                    const active =
                      task.id.toLowerCase() ===
                      node.taskBinding?.taskId.toLowerCase();
                    return (
                      <button
                        key={task.id}
                        type="button"
                        data-testid="task-binding-option"
                        data-task-id={task.id}
                        style={{
                          ...styles.taskPickerRow,
                          ...(active ? styles.taskPickerRowActive : null),
                        }}
                        title={`${task.id} · ${taskStatusLabel(task.status)} · ${task.title}`}
                        onClick={() => bindTaskId(task.id)}
                      >
                        <span style={styles.taskPickerTaskId}>{task.id}</span>
                        <span style={{ minWidth: 0 }}>
                          <span style={styles.taskPickerTaskTitle}>
                            {task.title}
                          </span>
                          <span style={styles.taskPickerTaskMeta}>
                            {task.rawStatus || taskStatusLabel(task.status)}
                          </span>
                        </span>
                        <span
                          style={{
                            ...styles.taskPickerStatus,
                            background: `color-mix(in srgb, ${taskStatusColor(task.status)} 14%, var(--surface-rail))`,
                          }}
                        >
                          <span
                            style={{
                              ...styles.taskDot,
                              background: taskStatusColor(task.status),
                            }}
                          />
                          {active ? "Bound" : taskStatusLabel(task.status)}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <div style={styles.taskPickerFooter}>
                <label style={styles.taskPickerManualBlock}>
                  <span style={styles.taskPickerLabel}>Manual task id</span>
                  <input
                    data-testid="task-binding-manual-input"
                    style={styles.taskPickerManual}
                    value={manualTaskId}
                    placeholder="TC-021"
                    aria-label="Manual task id"
                    onChange={(event) =>
                      setManualTaskId(event.currentTarget.value)
                    }
                    onKeyDown={(event) => {
                      if (event.key !== "Enter") return;
                      event.preventDefault();
                      bindTaskId(manualTaskId);
                    }}
                  />
                </label>
                <div style={styles.taskPickerActions}>
                  {node.taskBinding && (
                    <button
                      type="button"
                      data-testid="task-binding-clear"
                      style={{
                        ...styles.taskPickerButton,
                        ...styles.taskPickerDangerButton,
                      }}
                      onClick={clearTaskBinding}
                    >
                      Clear binding
                    </button>
                  )}
                  <button
                    type="button"
                    style={styles.taskPickerButton}
                    onClick={closeTaskPicker}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="task-binding-manual-bind"
                    style={{
                      ...styles.taskPickerButton,
                      ...styles.taskPickerPrimaryButton,
                      opacity:
                        normalizedTaskRoot && manualTaskId.trim() ? 1 : 0.52,
                      cursor:
                        normalizedTaskRoot && manualTaskId.trim()
                          ? "pointer"
                          : "default",
                    }}
                    disabled={!normalizedTaskRoot || !manualTaskId.trim()}
                    onClick={() => bindTaskId(manualTaskId)}
                  >
                    Bind
                  </button>
                </div>
              </div>
            </div>
          </>,
          document.body,
        )
  );
}
