import type { MasterPlanTask } from "../lib/masterPlanTasks";
import type {
  Tab,
  TaskLineupItem,
  WorkstreamMetadata,
} from "../lib/types";
import type { RecoverySessionRecord } from "../stores/workspace";

export function workstreamLabel(provider?: string) {
  if (provider === "opencode") return "OpenCode";
  if (provider === "agy") return "AGY";
  if (provider === "claude") return "Claude";
  if (provider === "shell") return "Shell";
  return "Codex";
}

export function recoverySessionLabel(session: Pick<RecoverySessionRecord, "lifecycle">) {
  if (session.lifecycle === "intentional-kill") return "closed by you · never restored";
  if (session.lifecycle === "recoverable") return "dead · recoverable";
  if (session.lifecycle === "backup-only") return "backup · review";
  return "needs review · close source unproven";
}

export function workstreamScanStatus(workstream: WorkstreamMetadata) {
  if (
    workstream.status === "done" ||
    workstream.phase === "complete" ||
    workstream.phase === "reviewed"
  )
    return "done";
  if (
    workstream.status === "failed" ||
    workstream.phase === "blocked" ||
    workstream.readiness === "auth-required"
  )
    return "blocked";
  if (
    workstream.status === "waiting" ||
    workstream.phase === "needs-input" ||
    workstream.activityKind === "waiting"
  )
    return "waiting";
  if (workstream.status === "stopped" || workstream.phase === "interrupted")
    return "idle";
  if (
    workstream.status === "running" ||
    workstream.phase === "active" ||
    workstream.phase === "launching"
  )
    return "working";
  return "idle";
}

export function workstreamAttentionText(workstream: WorkstreamMetadata) {
  if (workstream.readiness === "auth-required") return "needs auth";
  if (workstream.status === "failed" || workstream.phase === "blocked")
    return "recovery";
  if (workstream.risk && !/^none$/i.test(workstream.risk)) return "risk";
  if (workstream.evidence) return "has evidence";
  if (workstream.phase === "reviewed") return "reviewed";
  if (workstream.status === "done" || workstream.phase === "complete")
    return "review ready";
  if (workstream.activityKind === "testing") return "needs proof";
  return workstream.nextAction ?? "watch";
}

export function countLabel(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) {
    const label = value.trim();
    if (!label) continue;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([label, count]) => ({ label, count }));
}

export function terminalForTab(tab: Pick<Tab, "terminals" | "activePaneId">) {
  return (
    tab.terminals.find((terminal) => terminal.paneId === tab.activePaneId) ??
    tab.terminals[0]
  );
}

export function boundTaskLineup(task?: MasterPlanTask): TaskLineupItem[] | undefined {
  if (!task) return undefined;
  return [
    {
      id: task.id,
      content: task.title,
      status: task.status === "done" ? "completed" : "in_progress",
      source: "todo-write",
      updatedAt: 0,
    },
  ];
}

export function localServiceStatusText(service: { status?: string }) {
  if (service.status === "live") return "live";
  if (service.status === "failed") return "failed";
  if (service.status === "waiting") return "waiting";
  if (service.status === "stopped") return "stopped";
  return "unknown";
}

export function localServiceHostText(service: { url: string }) {
  try {
    const host = new URL(service.url).hostname;
    if (host) return host;
  } catch {
    // Fall through to plain host:port stripping
  }
  return service.url.replace(/^https?:\/\//, "").replace(/:\d+$/, "");
}
