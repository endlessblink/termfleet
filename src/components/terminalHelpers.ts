import { inferProviderProcessExit } from "../lib/providerProcessExit";
import { providerReadinessCue } from "../lib/providerReadinessCue";
import {
  normalizeTaskLineupItems,
  terminalOutputClosesTaskLineup,
} from "../lib/taskLineup";
import type {
  TaskLineupItem,
  WorkstreamActivityKind,
  WorkstreamPhase,
  WorkstreamReadiness,
  WorkstreamStatus,
} from "../lib/types";
import {
  isWorkstreamActivityKind,
  normalizeActivityText,
} from "../lib/workstreamActivity";
import {
  ANSI_SEQUENCE_PATTERN,
  STRUCTURED_AGENT_SIGNAL_PATTERN,
  STRUCTURED_TODO_WRITE_PATTERN,
  isWorkstreamPhase,
  isWorkstreamReadiness,
  isWorkstreamStatus,
} from "./terminalPureHelpers";

export * from "./terminalPureHelpers";

export function inferWorkstreamStatus(
  output: string,
): "waiting" | "failed" | "done" | null {
  const text = output.toLowerCase();
  if (
    /\b(waiting for input|needs input|press enter|continue\?|yes\/no|y\/n)\b/.test(
      text,
    )
  ) {
    return "waiting";
  }
  if (/\b(failed|error|panic|exception|fatal)\b/.test(text)) {
    return "failed";
  }
  if (
    terminalOutputClosesTaskLineup(output) ||
    /\b(done|completed|complete|successfully|all tests passed)\b/.test(text)
  ) {
    return "done";
  }
  return null;
}

export function inferProcessExit(
  output: string,
): { code: number; success: boolean } | null {
  const exit = inferProviderProcessExit(output);
  return exit ? { code: exit.code, success: exit.code === 0 } : null;
}

export function inferProviderReadiness(output: string): {
  readiness: WorkstreamReadiness;
  label: string;
  detail?: string;
  status?: WorkstreamStatus;
  phase?: WorkstreamPhase;
  lastSummary?: string;
  nextAction?: string;
} | null {
  const cue = providerReadinessCue(output);
  if (cue === "auth-required") {
    return {
      readiness: "auth-required",
      label: "Provider auth required",
      detail: "CLI output indicates login, API key, or sign-in is required.",
      status: "waiting",
      phase: "needs-input",
      lastSummary: "Provider requires authentication",
      nextAction:
        "Authenticate the CLI, then restart or send a recovery prompt",
    };
  }
  if (cue === "provider-ready") {
    return {
      readiness: "provider-ready",
      label: "Provider session ready",
      detail: "CLI output indicates provider session readiness.",
      status: "running",
      phase: "active",
      lastSummary: "Provider session is ready",
      nextAction: "Send a task or watch provider response",
    };
  }
  if (cue === "interrupted") {
    return {
      readiness: "provider-ready",
      label: "Provider interrupted",
      detail: "CLI output indicates the run was interrupted or canceled.",
      status: "stopped",
      phase: "interrupted",
      lastSummary: "Provider acknowledged cancellation",
      nextAction: "Restart or close the workstream",
    };
  }
  return null;
}

export function latestReadableOutput(output: string) {
  const cleaned = output
    .replace(STRUCTURED_AGENT_SIGNAL_PATTERN, "")
    .replace(STRUCTURED_TODO_WRITE_PATTERN, "")
    .replace(ANSI_SEQUENCE_PATTERN, "")
    .replace(/\r/g, "\n");
  const lines = cleaned
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0)
    .filter((line) => !/^[\w.@:/~+-]+[$#>]$/.test(line))
    .filter((line) => !/^use\s+\/\w+/i.test(line))
    .filter((line) => !/^[«‹›|│┃¦\s•·-]*gpt[-\w. ]+\s+default\b/i.test(line));
  const latest = lines[lines.length - 1];
  return latest ? normalizeActivityText(latest, 180) : undefined;
}

export interface StructuredAgentSignal {
  status?: WorkstreamStatus;
  phase?: WorkstreamPhase;
  readiness?: WorkstreamReadiness;
  exitCode?: number;
  summary?: string;
  nextAction?: string;
  evidence?: string;
  memory?: string;
  stage?: string;
  artifact?: string;
  confidence?: string;
  risk?: string;
  currentActivity?: string;
  activityKind?: WorkstreamActivityKind;
  providerSessionId?: string;
  label?: string;
  detail?: string;
}

export function parseStructuredAgentSignals(output: string) {
  return [...output.matchAll(STRUCTURED_AGENT_SIGNAL_PATTERN)].flatMap(
    (match) => {
      const raw = match[0];
      try {
        const parsed = JSON.parse(match[1]) as Record<string, unknown>;
        const signal: StructuredAgentSignal = {};
        if (isWorkstreamStatus(parsed.status)) signal.status = parsed.status;
        if (isWorkstreamPhase(parsed.phase)) signal.phase = parsed.phase;
        if (isWorkstreamReadiness(parsed.readiness))
          signal.readiness = parsed.readiness;
        if (Number.isInteger(parsed.exitCode))
          signal.exitCode = parsed.exitCode as number;
        if (typeof parsed.summary === "string")
          signal.summary = parsed.summary.slice(0, 160);
        if (typeof parsed.nextAction === "string")
          signal.nextAction = parsed.nextAction.slice(0, 160);
        if (typeof parsed.evidence === "string")
          signal.evidence = parsed.evidence.slice(0, 160);
        if (typeof parsed.memory === "string")
          signal.memory = parsed.memory.slice(0, 240);
        if (typeof parsed.stage === "string")
          signal.stage = parsed.stage.slice(0, 80);
        if (typeof parsed.artifact === "string")
          signal.artifact = parsed.artifact.slice(0, 160);
        if (typeof parsed.confidence === "string")
          signal.confidence = parsed.confidence.slice(0, 80);
        if (typeof parsed.risk === "string")
          signal.risk = parsed.risk.slice(0, 160);
        if (typeof parsed.activity === "string")
          signal.currentActivity = normalizeActivityText(parsed.activity, 140);
        if (isWorkstreamActivityKind(parsed.activityKind))
          signal.activityKind = parsed.activityKind;
        if (typeof parsed.providerSessionId === "string")
          signal.providerSessionId = parsed.providerSessionId.slice(0, 160);
        if (typeof parsed.sessionId === "string" && !signal.providerSessionId)
          signal.providerSessionId = parsed.sessionId.slice(0, 160);
        if (typeof parsed.label === "string")
          signal.label = parsed.label.slice(0, 80);
        if (typeof parsed.detail === "string")
          signal.detail = parsed.detail.slice(0, 240);
        return Object.keys(signal).length > 0 ? [{ raw, signal }] : [];
      } catch {
        return [];
      }
    },
  );
}

export function parseStructuredTodoWrites(output: string) {
  return [...output.matchAll(STRUCTURED_TODO_WRITE_PATTERN)].flatMap(
    (match) => {
      const raw = match[0];
      try {
        const parsed = JSON.parse(match[1]) as Record<string, unknown>;
        const rawItems = Array.isArray(parsed.tasks)
          ? parsed.tasks
          : Array.isArray(parsed.todos)
            ? parsed.todos
            : [];
        const taskLineup = normalizeTaskLineupItems(
          rawItems.flatMap((item) =>
            item && typeof item === "object"
              ? [item as Partial<TaskLineupItem> & { text?: string }]
              : [],
          ),
          "todo-write",
        );
        return [{ raw, taskLineup }];
      } catch {
        return [];
      }
    },
  );
}
