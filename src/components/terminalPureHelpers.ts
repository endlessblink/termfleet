import type { GridSnapshot } from "../lib/gridSnapshot";
import { XTERM_THEME_FALLBACK } from "../lib/tokens.ts";
import type {
  TerminalActivitySummary,
  TerminalRuntimeStatus,
  WorkstreamActivityKind,
  WorkstreamPhase,
  WorkstreamReadiness,
  WorkstreamStatus,
} from "../lib/types";

const LOCALHOST_URL_PATTERN =
  /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):(\d{2,5})(?:[/?#][^\s"'<>]*)?/gi;
const LOCALHOST_HOST_PORT_PATTERN =
  /(?:localhost|127\.0\.0\.1|0\.0\.0\.0):(\d{2,5})(?:[/?#][^\s"'<>]*)?/gi;
export const STRUCTURED_AGENT_SIGNAL_PATTERN =
  /\[\[TERMFLEET_AGENT_EVENT\s+({[^\]]+})\]\]/g;
export const STRUCTURED_TODO_WRITE_PATTERN =
  /\[\[TERMFLEET_TODO_WRITE\s+([\s\S]*?)\]\]/g;
export const ANSI_SEQUENCE_PATTERN =
  /\x1b(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1b\\))/g;

export function validPreviewPort(port: string) {
  const value = Number(port);
  return Number.isInteger(value) && value >= 80 && value <= 65535;
}

export function detectLocalhostPreviewUrl(output: string): string | null {
  const matches = [...output.matchAll(LOCALHOST_URL_PATTERN)];
  const match = matches[matches.length - 1];
  if (match) {
    const raw = match[0].replace("0.0.0.0", "127.0.0.1");
    try {
      const url = new URL(raw);
      return url.toString().replace(/\/$/, "");
    } catch {
      return null;
    }
  }

  const hostPortMatches = [...output.matchAll(LOCALHOST_HOST_PORT_PATTERN)];
  const hostPortMatch = hostPortMatches[hostPortMatches.length - 1];
  if (hostPortMatch && validPreviewPort(hostPortMatch[1])) {
    return `http://127.0.0.1:${hostPortMatch[1]}`;
  }

  return null;
}

export function taskRunIdForActivity(
  activity: TerminalActivitySummary | undefined,
  fallback: string,
) {
  if (!activity?.command) return fallback;
  return `${activity.startedAt ?? activity.updatedAt}:${activity.command}`;
}

export function phaseForStatus(status: WorkstreamStatus): WorkstreamPhase {
  if (status === "waiting") return "needs-input";
  if (status === "done") return "complete";
  if (status === "failed") return "blocked";
  if (status === "stopped") return "interrupted";
  if (status === "ready") return "queued";
  return "active";
}

export function summaryForWorkstreamStatus(status: WorkstreamStatus): {
  lastSummary: string;
  nextAction: string;
} {
  if (status === "waiting") {
    return {
      lastSummary: "Provider is waiting for operator input",
      nextAction: "Send a follow-up prompt",
    };
  }
  if (status === "done") {
    return {
      lastSummary: "Provider reported completion",
      nextAction: "Review output or restart",
    };
  }
  if (status === "failed") {
    return {
      lastSummary: "Provider reported a failure",
      nextAction: "Inspect output and send recovery prompt",
    };
  }
  if (status === "stopped") {
    return {
      lastSummary: "Workstream stopped",
      nextAction: "Restart or close the workstream",
    };
  }
  if (status === "ready") {
    return {
      lastSummary: "Workstream queued",
      nextAction: "Watch provider startup",
    };
  }
  return {
    lastSummary: "Provider is running",
    nextAction: "Watch provider response",
  };
}

export function activityKindForStatus(
  status: WorkstreamStatus,
): WorkstreamActivityKind {
  if (status === "waiting") return "waiting";
  if (status === "failed") return "blocked";
  if (status === "done") return "complete";
  if (status === "stopped") return "idle";
  if (status === "ready") return "starting";
  return "running";
}

export function workstreamStatusForTerminalStatus(
  status?: TerminalRuntimeStatus,
): WorkstreamStatus {
  if (status === "failed") return "failed";
  if (status === "exited") return "stopped";
  if (status === "starting") return "ready";
  return "running";
}

export function isTerminalStateDowngrade(
  updates: {
    status?: WorkstreamStatus;
    phase?: WorkstreamPhase;
    structuredStatus?: boolean;
  },
  current: { phase?: WorkstreamPhase; structuredStatus?: boolean },
) {
  if (!current.structuredStatus || updates.structuredStatus) return false;
  const finalPhase =
    current.phase === "complete" ||
    current.phase === "blocked" ||
    current.phase === "reviewed" ||
    current.phase === "interrupted";
  if (!finalPhase) return false;
  if (updates.status === "stopped" || updates.phase === "interrupted")
    return false;
  return Boolean(updates.status || updates.phase);
}

export function shouldPreserveWorkstreamOnReady(current?: {
  status?: WorkstreamStatus;
  phase?: WorkstreamPhase;
  readiness?: WorkstreamReadiness;
}) {
  return (
    current?.phase === "needs-input" ||
    current?.phase === "blocked" ||
    current?.phase === "complete" ||
    current?.phase === "reviewed" ||
    current?.phase === "interrupted" ||
    current?.phase === "cancelling" ||
    current?.status === "waiting" ||
    current?.status === "failed" ||
    current?.status === "done" ||
    current?.status === "stopped" ||
    current?.readiness === "auth-required"
  );
}

export function readableOutputExcerpt(output: string) {
  const cleaned = output
    .replace(STRUCTURED_AGENT_SIGNAL_PATTERN, "")
    .replace(STRUCTURED_TODO_WRITE_PATTERN, "")
    .replace(ANSI_SEQUENCE_PATTERN, "")
    .replace(/\r/g, "\n");
  const lines = cleaned
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0)
    .filter((line) => !/^[\w.@:/~+-]+[$#>]$/.test(line));
  return lines.slice(-18).join("\n").slice(-1600) || undefined;
}

// Header/activity text does not need to track the canvas frame rate. Cap the
// (O(rows×cols) string rebuild + regex + store write) excerpt work so terminal
// output cannot cascade whole-cockpit React renders while the user is typing.
export const SNAPSHOT_EXCERPT_THROTTLE_MS = 500;

export function readableSnapshotExcerpt(snapshot: GridSnapshot) {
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

export function isWorkstreamStatus(value: unknown): value is WorkstreamStatus {
  return (
    value === "ready" ||
    value === "running" ||
    value === "waiting" ||
    value === "failed" ||
    value === "done" ||
    value === "stopped"
  );
}

export function isWorkstreamPhase(value: unknown): value is WorkstreamPhase {
  return (
    value === "queued" ||
    value === "launching" ||
    value === "active" ||
    value === "needs-input" ||
    value === "complete" ||
    value === "reviewed" ||
    value === "cancelling" ||
    value === "interrupted" ||
    value === "blocked"
  );
}

export function isWorkstreamReadiness(
  value: unknown,
): value is WorkstreamReadiness {
  return (
    value === "path-checked" ||
    value === "provider-ready" ||
    value === "auth-required" ||
    value === "unknown"
  );
}

export function resolveCssToken(
  styles: CSSStyleDeclaration,
  token: string,
  fallback: string,
): string {
  const raw = styles.getPropertyValue(token).trim();
  if (!raw) return fallback;

  const variable = raw.match(/^var\((--[^),\s]+)/)?.[1];
  if (variable) {
    return resolveCssToken(styles, variable, fallback);
  }

  return raw;
}

export function terminalThemeFromTokens(element: HTMLElement) {
  const styles = getComputedStyle(element);
  const f = XTERM_THEME_FALLBACK;
  const color = (token: string, fallback: string) =>
    resolveCssToken(styles, token, fallback);

  return {
    background: color("--terminal-bg", f.background),
    foreground: color("--terminal-fg", f.foreground),
    cursor: color("--terminal-cursor", f.cursor),
    cursorAccent: color("--terminal-bg", f.cursorAccent),
    selectionBackground: color("--terminal-selection-bg", f.selectionBackground),
    selectionForeground: color("--terminal-selection-fg", f.selectionForeground),
    black: color("--terminal-ansi-black", f.black),
    red: color("--terminal-ansi-red", f.red),
    green: color("--terminal-ansi-green", f.green),
    yellow: color("--terminal-ansi-yellow", f.yellow),
    blue: color("--terminal-ansi-blue", f.blue),
    magenta: color("--terminal-ansi-magenta", f.magenta),
    cyan: color("--terminal-ansi-cyan", f.cyan),
    white: color("--terminal-ansi-white", f.white),
    brightBlack: color("--terminal-ansi-bright-black", f.brightBlack),
    brightRed: color("--terminal-ansi-bright-red", f.brightRed),
    brightGreen: color("--terminal-ansi-bright-green", f.brightGreen),
    brightYellow: color("--terminal-ansi-bright-yellow", f.brightYellow),
    brightBlue: color("--terminal-ansi-bright-blue", f.brightBlue),
    brightMagenta: color("--terminal-ansi-bright-magenta", f.brightMagenta),
    brightCyan: color("--terminal-ansi-bright-cyan", f.brightCyan),
    brightWhite: color("--terminal-ansi-bright-white", f.brightWhite),
  };
}
