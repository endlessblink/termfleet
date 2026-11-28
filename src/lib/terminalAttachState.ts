export type TerminalAttachStage =
  | "daemon-unreachable"
  | "attach-busy"
  | "attach-failed"
  | "snapshot-failed"
  | "diff-failed";

export interface TerminalAttachFailure {
  stage: TerminalAttachStage;
  detail: string;
  sessionLiveInDaemon: boolean;
}

export interface TerminalAttachPresentation {
  title: string;
  subtitle: string;
  stageLabel: string;
  canRetry: boolean;
  declaresStopped: boolean;
}

export function classifyAttachFailureStage(
  rawDetail: string,
  fallbackStage: TerminalAttachStage,
): TerminalAttachStage {
  const lower = rawDetail.toLowerCase();
  if (
    lower.includes("daemon") &&
    (lower.includes("not reachable") ||
      lower.includes("not running") ||
      lower.includes("unreachable") ||
      lower.includes("refused") ||
      lower.includes("enoent"))
  ) {
    return "daemon-unreachable";
  }
  return fallbackStage;
}

/**
 * Present a terminal display/attachment failure honestly (TF-181):
 * - Never declares a terminal "not running" when the daemon reports the PTY
 *   is still live, or when only the screen feed (snapshot/diff) failed, or
 *   while a transient busy retry is already in progress.
 * - Always exposes the exact stage so display disconnects are separated from
 *   stopped processes.
 */
export function presentTerminalAttachFailure(
  failure: TerminalAttachFailure,
): TerminalAttachPresentation {
  if (failure.stage === "attach-busy") {
    return {
      title: "Connecting to terminal…",
      subtitle: "The terminal service is busy; retrying automatically.",
      stageLabel: "waiting for terminal service",
      canRetry: false,
      declaresStopped: false,
    };
  }
  if (failure.stage === "daemon-unreachable") {
    return {
      title: "Terminal service is not responding",
      subtitle:
        "The background terminal service did not answer. Try reconnecting — running shells stay safe until the service stops.",
      stageLabel: "terminal service unreachable",
      canRetry: true,
      declaresStopped: false,
    };
  }
  if (
    failure.sessionLiveInDaemon ||
    failure.stage === "snapshot-failed" ||
    failure.stage === "diff-failed"
  ) {
    const stageLabel =
      failure.stage === "snapshot-failed"
        ? "screen refresh failed"
        : failure.stage === "diff-failed"
          ? "screen update failed"
          : "screen attachment failed";
    return {
      title: "Terminal is running — display disconnected",
      subtitle:
        "The process is still alive in the background. Click Try again to reconnect the screen.",
      stageLabel,
      canRetry: true,
      declaresStopped: false,
    };
  }
  return {
    title: "This terminal is not running",
    subtitle: "Try again here, or start it from its card on the map.",
    stageLabel: "terminal session not attached",
    canRetry: true,
    declaresStopped: true,
  };
}
