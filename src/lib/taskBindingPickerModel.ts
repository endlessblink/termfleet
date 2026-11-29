import type { MasterPlanTask } from "./masterPlanTasks";
import {
  formatCardTitle,
  taskAreaForTask,
  taskKindForTask,
  type TaskAreaId,
  type TaskKindId,
} from "./projectPlansBoardModel.ts";

export type TaskPickerPriorityBucket = "P0" | "P1" | "P2" | "other" | "done";

export interface TaskPickerItem {
  task: MasterPlanTask;
  headline: string;
  overflow: string | null;
  priority: "P0" | "P1" | "P2" | "P3" | "P4" | null;
  bucket: TaskPickerPriorityBucket;
  area: TaskAreaId | null;
  kind: TaskKindId;
  isBound: boolean;
}

export interface TaskPickerGroup {
  id: TaskPickerPriorityBucket;
  label: string;
  hint: string;
  items: TaskPickerItem[];
}

export interface TaskPickerFilters {
  priority: "all" | "P0" | "P1" | "P2";
  area: "all" | TaskAreaId;
  kind: "all" | TaskKindId;
  openOnly: boolean;
}

export const DEFAULT_TASK_PICKER_FILTERS: TaskPickerFilters = {
  priority: "all",
  area: "all",
  kind: "all",
  openOnly: false,
};

const GROUP_META: Record<
  TaskPickerPriorityBucket,
  { label: string; hint: string; rank: number }
> = {
  P0: { label: "P0 · Critical", hint: "Assign first", rank: 0 },
  P1: { label: "P1 · High priority", hint: "Recommended next", rank: 1 },
  P2: { label: "P2 · Standard", hint: "Queued work", rank: 2 },
  other: { label: "Other open tasks", hint: "No priority tag", rank: 3 },
  done: { label: "Completed", hint: "Already done", rank: 4 },
};

const STATUS_ASSIGN_RANK: Record<MasterPlanTask["status"], number> = {
  todo: 0,
  "in-progress": 1,
  blocked: 2,
  unknown: 3,
  done: 4,
};

function normalizePriorityTag(
  task: Pick<MasterPlanTask, "priority" | "title">,
): "P0" | "P1" | "P2" | "P3" | "P4" | null {
  const raw = task.priority?.trim().toUpperCase();
  if (raw === "P0" || raw === "P1" || raw === "P2" || raw === "P3" || raw === "P4") {
    return raw;
  }
  const inline = /\b(P[0-4])\b/i.exec(task.title);
  if (inline) {
    return inline[1].toUpperCase() as "P0" | "P1" | "P2" | "P3" | "P4";
  }
  return null;
}

function bucketForTask(
  task: Pick<MasterPlanTask, "status" | "priority" | "title">,
  priority: TaskPickerItem["priority"],
): TaskPickerPriorityBucket {
  if (task.status === "done") return "done";
  if (priority === "P0" || priority === "P1" || priority === "P2") return priority;
  return "other";
}

function taskIdSortNumber(id: string): number {
  const matches = id.match(/\d+/g);
  if (!matches || matches.length === 0) return 0;
  return Number(matches[matches.length - 1]);
}

export function buildTaskPickerItems(
  tasks: MasterPlanTask[],
  boundTaskId: string | null | undefined,
  projectRoot?: string | null,
): TaskPickerItem[] {
  const boundLower = boundTaskId?.trim().toLowerCase() ?? "";
  return tasks.map((task) => {
    const { headline, overflow } = formatCardTitle(task.title);
    const priority = normalizePriorityTag(task);
    const bucket = bucketForTask(task, priority);
    const area = taskAreaForTask(task, projectRoot ?? undefined);
    const kind = taskKindForTask(task);
    const isBound = Boolean(boundLower && task.id.toLowerCase() === boundLower);
    return {
      task,
      headline,
      overflow,
      priority,
      bucket,
      area,
      kind,
      isBound,
    };
  });
}

export function filterTaskPickerItems(
  items: TaskPickerItem[],
  filters: TaskPickerFilters,
): TaskPickerItem[] {
  return items.filter((item) => {
    if (filters.openOnly && item.task.status === "done") return false;
    if (filters.priority !== "all" && item.priority !== filters.priority) return false;
    if (filters.area !== "all" && item.area !== filters.area) return false;
    if (filters.kind !== "all" && item.kind !== filters.kind) return false;
    return true;
  });
}

export function groupTaskPickerItems(items: TaskPickerItem[]): TaskPickerGroup[] {
  const buckets = new Map<TaskPickerPriorityBucket, TaskPickerItem[]>();
  for (const item of items) {
    const list = buckets.get(item.bucket);
    if (list) list.push(item);
    else buckets.set(item.bucket, [item]);
  }

  const order: TaskPickerPriorityBucket[] = ["P0", "P1", "P2", "other", "done"];
  const groups: TaskPickerGroup[] = [];
  for (const bucketId of order) {
    const list = buckets.get(bucketId);
    if (!list || list.length === 0) continue;
    list.sort((a, b) => {
      if (a.isBound !== b.isBound) return a.isBound ? -1 : 1;
      const statusDiff =
        STATUS_ASSIGN_RANK[a.task.status] - STATUS_ASSIGN_RANK[b.task.status];
      if (statusDiff !== 0) return statusDiff;
      const numDiff = taskIdSortNumber(a.task.id) - taskIdSortNumber(b.task.id);
      if (numDiff !== 0) return numDiff;
      return a.task.id.localeCompare(b.task.id);
    });
    const meta = GROUP_META[bucketId];
    groups.push({
      id: bucketId,
      label: meta.label,
      hint: meta.hint,
      items: list,
    });
  }
  return groups;
}

export function availableTaskPickerFacets(items: TaskPickerItem[]) {
  const priorities = new Set<"P0" | "P1" | "P2">();
  const areas = new Set<TaskAreaId>();
  const kinds = new Set<TaskKindId>();
  let openCount = 0;
  let doneCount = 0;

  for (const item of items) {
    if (item.task.status === "done") doneCount += 1;
    else openCount += 1;
    if (item.priority === "P0" || item.priority === "P1" || item.priority === "P2") {
      priorities.add(item.priority);
    }
    if (item.area) areas.add(item.area);
    kinds.add(item.kind);
  }

  return {
    priorities: (["P0", "P1", "P2"] as const).filter((p) => priorities.has(p)),
    areas: [...areas],
    kinds: [...kinds],
    openCount,
    doneCount,
  };
}
