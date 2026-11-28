import type { TaskLineupItem, TerminalRuntimeStatus } from "../lib/types";

export const STATUS_LABELS: Record<TerminalRuntimeStatus, string> = {
  starting: "starting",
  running: "running",
  reconnected: "reconnected",
  stale: "stale",
  failed: "failed",
  exited: "exited",
};

export type SplitTaskRow = {
  id: string;
  task: string;
  state: string;
  next: string;
  meta?: string;
};

export function mapTaskLineupToSplitRows(
  taskLineup: TaskLineupItem[] | undefined,
  formatNext: (item: TaskLineupItem) => string = (item) =>
    item.status === "completed"
      ? "Done"
      : item.status === "in_progress"
        ? "In progress"
        : item.status === "cancelled"
          ? "Cancelled"
          : "Queued",
): SplitTaskRow[] {
  if (!taskLineup?.length) return [];
  return taskLineup.map((item) => ({
    id: item.id,
    task: item.content,
    state:
      item.status === "completed"
        ? "Done"
        : item.status === "in_progress"
          ? "Working"
          : item.status === "cancelled"
            ? "Cancelled"
            : "Not done",
    next: formatNext(item),
  }));
}
