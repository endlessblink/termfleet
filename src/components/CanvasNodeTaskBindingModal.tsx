import {
  FileText,
  ListTodo,
  Search,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  taskStatusColor,
  taskStatusLabel,
  type MasterPlanTask as PlanTask,
} from "../lib/masterPlanTasks";
import {
  AREA_META,
  KIND_META,
} from "../lib/projectPlansBoardModel";
import {
  availableTaskPickerFacets,
  buildTaskPickerItems,
  DEFAULT_TASK_PICKER_FILTERS,
  filterTaskPickerItems,
  groupTaskPickerItems,
  type TaskPickerFilters,
  type TaskPickerItem,
} from "../lib/taskBindingPickerModel";
import type { CanvasNode } from "../lib/types";
import { styles } from "./magicCanvasStyles";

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

function priorityBadgeStyle(priority: TaskPickerItem["priority"]) {
  if (priority === "P0") {
    return {
      ...styles.taskPickerPriorityBadge,
      background: "color-mix(in srgb, var(--accent-danger) 18%, var(--surface-raised))",
      color: "var(--accent-danger)",
      border: "1px solid color-mix(in srgb, var(--accent-danger) 36%, transparent)",
    };
  }
  if (priority === "P1") {
    return {
      ...styles.taskPickerPriorityBadge,
      background: "color-mix(in srgb, var(--accent-warn, #d99b38) 18%, var(--surface-raised))",
      color: "var(--accent-warn, #d99b38)",
      border: "1px solid color-mix(in srgb, var(--accent-warn, #d99b38) 36%, transparent)",
    };
  }
  return {
    ...styles.taskPickerPriorityBadge,
    background: "color-mix(in srgb, var(--text-secondary) 12%, var(--surface-raised))",
    color: "var(--text-secondary)",
    border: "1px solid var(--border-subtle)",
  };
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
  const [filters, setFilters] = useState<TaskPickerFilters>(DEFAULT_TASK_PICKER_FILTERS);

  const allPickerItems = useMemo(
    () => buildTaskPickerItems(rootTasks, node.taskBinding?.taskId, normalizedTaskRoot),
    [rootTasks, node.taskBinding?.taskId, normalizedTaskRoot],
  );

  const pickerItems = useMemo(
    () => buildTaskPickerItems(taskOptions, node.taskBinding?.taskId, normalizedTaskRoot),
    [taskOptions, node.taskBinding?.taskId, normalizedTaskRoot],
  );

  const facets = useMemo(() => availableTaskPickerFacets(allPickerItems), [allPickerItems]);

  const filteredItems = useMemo(
    () => filterTaskPickerItems(pickerItems, filters),
    [pickerItems, filters],
  );

  const groups = useMemo(() => groupTaskPickerItems(filteredItems), [filteredItems]);

  const hasActiveFilter =
    filters.openOnly ||
    filters.priority !== "all" ||
    filters.area !== "all" ||
    filters.kind !== "all";

  if (typeof document === "undefined") return null;

  return createPortal(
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
              placeholder="Search task id, title, priority, or status"
              aria-label="Search MASTER_PLAN tasks"
              autoFocus
              onChange={(event) =>
                setTaskPickerQuery(event.currentTarget.value)
              }
            />
          </label>
          <span style={{ color: "var(--text-secondary)", fontSize: 11, whiteSpace: "nowrap" }}>
            {filteredItems.length} of {rootTasks.length}
          </span>
        </div>

        <div style={styles.taskPickerFilterRow} data-testid="task-binding-filters">
          {facets.doneCount > 0 && (
            <button
              type="button"
              data-testid="task-binding-filter-open"
              style={{
                ...styles.taskPickerFilterChip,
                ...(filters.openOnly ? styles.taskPickerFilterChipActive : null),
              }}
              onClick={() =>
                setFilters((prev) => ({ ...prev, openOnly: !prev.openOnly }))
              }
            >
              Open only ({facets.openCount})
            </button>
          )}
          {facets.priorities.map((priority) => {
            const active = filters.priority === priority;
            return (
              <button
                key={priority}
                type="button"
                data-testid={`task-binding-filter-${priority.toLowerCase()}`}
                style={{
                  ...styles.taskPickerFilterChip,
                  ...(active ? styles.taskPickerFilterChipActive : null),
                }}
                onClick={() =>
                  setFilters((prev) => ({
                    ...prev,
                    priority: prev.priority === priority ? "all" : priority,
                  }))
                }
              >
                {priority}
              </button>
            );
          })}
          {facets.areas.map((area) => {
            const active = filters.area === area;
            const meta = AREA_META[area];
            return (
              <button
                key={area}
                type="button"
                data-testid={`task-binding-filter-area-${area}`}
                style={{
                  ...styles.taskPickerFilterChip,
                  ...(active ? styles.taskPickerFilterChipActive : null),
                }}
                onClick={() =>
                  setFilters((prev) => ({
                    ...prev,
                    area: prev.area === area ? "all" : area,
                  }))
                }
              >
                <span
                  style={{
                    ...styles.taskDot,
                    background: meta.colorVar,
                  }}
                />
                {meta.label}
              </button>
            );
          })}
          {facets.kinds.length > 1 &&
            facets.kinds.map((kind) => {
              const active = filters.kind === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  data-testid={`task-binding-filter-kind-${kind}`}
                  style={{
                    ...styles.taskPickerFilterChip,
                    ...(active ? styles.taskPickerFilterChipActive : null),
                  }}
                  onClick={() =>
                    setFilters((prev) => ({
                      ...prev,
                      kind: prev.kind === kind ? "all" : kind,
                    }))
                  }
                >
                  {KIND_META[kind].label}
                </button>
              );
            })}
          {hasActiveFilter && (
            <button
              type="button"
              style={styles.taskPickerFilterChip}
              onClick={() => setFilters(DEFAULT_TASK_PICKER_FILTERS)}
            >
              Reset
            </button>
          )}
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
          ) : filteredItems.length === 0 ? (
            <div style={styles.taskPickerEmpty}>
              No tasks match this search or filter. Try clearing a chip or
              searching a shorter phrase.
            </div>
          ) : (
            groups.map((group) => (
              <div
                key={group.id}
                style={styles.taskPickerGroup}
                data-testid={`task-binding-group-${group.id}`}
              >
                <div style={styles.taskPickerGroupHeader}>
                  <span style={styles.taskPickerGroupTitle}>
                    <span>{group.label}</span>
                    <span style={{ opacity: 0.7 }}>({group.items.length})</span>
                  </span>
                  <span style={styles.taskPickerGroupHint}>{group.hint}</span>
                </div>
                {group.items.map((item) => {
                  const { task, headline, priority, area, kind, isBound } = item;
                  const areaMeta = area ? AREA_META[area] : null;
                  const kindMeta = KIND_META[kind];
                  const rawNote =
                    task.rawStatus &&
                    task.rawStatus.trim().toLowerCase() !==
                      taskStatusLabel(task.status).toLowerCase() &&
                    task.rawStatus.trim().toLowerCase() !== "planned" &&
                    task.rawStatus.trim().toLowerCase() !== "working" &&
                    task.rawStatus.trim().toLowerCase() !== "done"
                      ? task.rawStatus
                      : null;

                  return (
                    <button
                      key={task.id}
                      type="button"
                      data-testid="task-binding-option"
                      data-task-id={task.id}
                      style={{
                        ...styles.taskPickerRow,
                        ...(item.bucket === "P0" ? styles.taskPickerRowP0 : null),
                        ...(item.bucket === "P1" ? styles.taskPickerRowP1 : null),
                        ...(item.bucket === "done" ? styles.taskPickerRowDone : null),
                        ...(isBound ? styles.taskPickerRowActive : null),
                      }}
                      title={`${task.id}${priority ? ` · ${priority}` : ""} · ${taskStatusLabel(task.status)} · ${task.title}`}
                      onClick={() => bindTaskId(task.id)}
                    >
                      <span style={styles.taskPickerIdCol}>
                        <span style={styles.taskPickerTaskId}>{task.id}</span>
                        {priority && (
                          <span style={priorityBadgeStyle(priority)}>
                            {priority}
                          </span>
                        )}
                      </span>

                      <span style={styles.taskPickerBodyCol}>
                        <span style={styles.taskPickerTaskTitle}>
                          {headline}
                        </span>
                        <span style={styles.taskPickerTaskMeta}>
                          {areaMeta && (
                            <span style={styles.taskPickerTag}>
                              <span
                                style={{
                                  ...styles.taskDot,
                                  background: areaMeta.colorVar,
                                }}
                              />
                              {areaMeta.label}
                            </span>
                          )}
                          <span style={styles.taskPickerTag}>
                            {kindMeta.label}
                          </span>
                          {task.size && (
                            <span style={styles.taskPickerTag}>
                              {task.size}
                            </span>
                          )}
                          {rawNote && (
                            <span style={styles.taskPickerTag}>
                              {rawNote}
                            </span>
                          )}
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
                        {isBound ? "Bound" : taskStatusLabel(task.status)}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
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
  );
}
