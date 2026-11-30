import type { CSSProperties } from "react";
import type { GridSnapshot } from "../lib/gridSnapshot";
import type { MasterPlanTask } from "../lib/masterPlanTasks";
import type {
  CanvasNode,
  Tab,
  TaskLineupItem,
  WorkstreamStatusSummary,
} from "../lib/types";

export type CanvasRect = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

export type SelectionBox = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type TerminalBodyTaskRow = {
  id: string;
  task: string;
  state: string;
  next: string;
  meta?: string;
};

export type TerminalOverlayBounds = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type ResizeDirection = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export type TerminalPreviewEntry = {
  snapshot: GridSnapshot;
  updatedAt: number;
};

export const TERMINAL_LABEL_COLORS = [
  { label: "Default", value: undefined },
  { label: "Cyan", value: "#7dbac3" },
  { label: "Amber", value: "#dcb875" },
  { label: "Red", value: "#d96767" },
  { label: "Violet", value: "#a890d3" },
];

export const NODE_MIN_SIZE = {
  terminal: { width: 1180, height: 720 },
  preview: { width: 620, height: 420 },
  file: { width: 260, height: 120 },
  note: { width: 220, height: 120 },
  board: { width: 380, height: 280 },
};

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2.2;
export const READABLE_TERMINAL_ZOOM = 1;
export const FOCUS_TERMINAL_ZOOM = 1;
export const MAP_TERMINAL_MAX_RENDER_SCALE = 2;

export function rectsIntersect(a: CanvasRect, b: CanvasRect) {
  return (
    a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY
  );
}

const TASK_STATUS_RANK: Record<MasterPlanTask["status"], number> = {
  "in-progress": 0,
  blocked: 1,
  todo: 2,
  unknown: 3,
  done: 4,
};

export function normalizedTaskSearchText(task: MasterPlanTask) {
  return `${task.id} ${task.title} ${task.status} ${task.rawStatus}`.toLowerCase();
}

export function taskSearchRank(task: MasterPlanTask, query: string) {
  const value = query.trim().toLowerCase();
  if (!value) return TASK_STATUS_RANK[task.status] * 1000;
  const id = task.id.toLowerCase();
  if (id === value) return -3000;
  if (id.startsWith(value)) return -2000 + TASK_STATUS_RANK[task.status];
  if (task.title.toLowerCase().startsWith(value))
    return -1000 + TASK_STATUS_RANK[task.status];
  return TASK_STATUS_RANK[task.status] * 1000;
}

export function visibleTaskOptions(tasks: MasterPlanTask[], query: string) {
  const normalizedQuery = query.trim().toLowerCase();
  return tasks
    .filter(
      (task) =>
        !normalizedQuery ||
        normalizedTaskSearchText(task).includes(normalizedQuery),
    )
    .sort((a, b) => {
      const byRank =
        taskSearchRank(a, normalizedQuery) - taskSearchRank(b, normalizedQuery);
      if (byRank !== 0) return byRank;
      return a.id.localeCompare(b.id, undefined, {
        numeric: true,
        sensitivity: "base",
      });
    });
}

export function firstTaskIdFromText(...values: Array<string | undefined | null>) {
  for (const value of values) {
    const match = value?.match(/\b[A-Za-z]+-\d+\b/);
    if (match) return match[0];
  }
  return undefined;
}

export const isMetaOpeningRequest = (value: string): boolean =>
  /^(?:explain|describe|tell me|show me|what(?:'s| is| about)|how does|why did|give me|summari[sz]e|review|assess|check now|did it improve|what are you doing|what is it|go|continue|i(?:'m| am) not seeing|i do not see|in design(?: or| and)? implementation|in implemenation)\b/i.test(
    value.trim(),
  );

export function mapTerminalRenderScaleForZoom(zoom: number) {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAP_TERMINAL_MAX_RENDER_SCALE, Math.max(1, zoom));
}

export function workstreamLabel(provider?: string) {
  if (provider === "opencode") return "OpenCode";
  if (provider === "agy") return "AGY";
  if (provider === "claude") return "Claude";
  if (provider === "shell") return "Shell";
  return "Codex";
}

export function readableSnapshotText(snapshot?: GridSnapshot) {
  if (!snapshot?.cells.length) return undefined;
  const lines = snapshot.cells
    .map((row) =>
      row
        .map((cell) => (cell.c && cell.c !== "\u0000" ? cell.c : " "))
        .join("")
        .trimEnd(),
    )
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0);
  return lines.slice(-24).join("\n").slice(-1800) || undefined;
}

export function shortEventTime(at: number) {
  return new Date(at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function shortRunId(runId?: string) {
  return runId ? runId.split("-").slice(-1)[0] : "pending";
}

export function runTimestamp(at?: number) {
  return at
    ? new Date(at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "pending";
}

export function activityAgo(at: number): string {
  if (!at) return "";
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.round(minutes / 60)}h`;
}

export function currentLineupTaskRows(
  workstream: Tab["workstream"] | undefined,
  taskLineup: TaskLineupItem[] | undefined,
  summary: WorkstreamStatusSummary | undefined,
  formatNext: (item: TaskLineupItem) => string = (item) =>
    item.status === "completed"
      ? "Done"
      : item.status === "in_progress"
        ? "In progress"
        : item.status === "cancelled"
          ? "Cancelled"
          : "Queued",
): TerminalBodyTaskRow[] {
  void workstream;
  void summary;
  if (taskLineup?.length) {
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
  return [];
}

export function recoveryPromptFor(workstream?: Tab["workstream"]) {
  return `Recover ${workstreamLabel(workstream?.provider)} agent: inspect the failure output, summarize the root cause, and propose the next command.`;
}

export function isDesktopNativeRuntime() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function snapTerminalPixel(
  value: number,
  nodeType: CanvasNode["type"],
  zoom: number,
) {
  return nodeType === "terminal" && zoom === 1 ? Math.round(value) : value;
}

export function clampNodeSize(
  type: CanvasNode["type"],
  width: number,
  height: number,
) {
  const min = NODE_MIN_SIZE[type];
  return {
    width: Math.max(min.width, Math.round(width)),
    height: Math.max(min.height, Math.round(height)),
  };
}

export function cursorForDirection(direction: ResizeDirection) {
  if (direction === "n" || direction === "s") return "ns-resize";
  if (direction === "e" || direction === "w") return "ew-resize";
  if (direction === "ne" || direction === "sw") return "nesw-resize";
  return "nwse-resize";
}

export function handleStyle(
  direction: ResizeDirection,
  styleMap: Record<string, CSSProperties> = {},
): CSSProperties {
  const edge = 6;
  const corner = 14;
  const base = {
    ...styleMap.resizeHandle,
    cursor: cursorForDirection(direction),
  };

  if (direction === "n")
    return {
      ...base,
      ...styleMap.edgeHandle,
      left: corner,
      right: corner,
      top: -edge,
      height: edge * 2,
    };
  if (direction === "s")
    return {
      ...base,
      ...styleMap.edgeHandle,
      left: corner,
      right: corner,
      bottom: -edge,
      height: edge * 2,
    };
  if (direction === "e")
    return {
      ...base,
      ...styleMap.edgeHandle,
      top: corner,
      bottom: corner,
      right: -edge,
      width: edge * 2,
    };
  if (direction === "w")
    return {
      ...base,
      ...styleMap.edgeHandle,
      top: corner,
      bottom: corner,
      left: -edge,
      width: edge * 2,
    };
  if (direction === "ne")
    return {
      ...base,
      ...styleMap.cornerHandle,
      top: -corner / 2,
      right: -corner / 2,
    };
  if (direction === "nw")
    return {
      ...base,
      ...styleMap.cornerHandle,
      top: -corner / 2,
      left: -corner / 2,
    };
  if (direction === "se")
    return {
      ...base,
      ...styleMap.cornerHandle,
      bottom: -corner / 2,
      right: -corner / 2,
    };
  return {
    ...base,
    ...styleMap.cornerHandle,
    bottom: -corner / 2,
    left: -corner / 2,
  };
}

export function nextNodePosition(count: number) {
  return {
    x: 120 + (count % 4) * 36,
    y: 90 + (count % 5) * 34,
  };
}
