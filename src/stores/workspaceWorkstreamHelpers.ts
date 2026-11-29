import type {
  AgentProvider,
  WorkstreamEvent,
  WorkstreamEventKind,
  WorkstreamLaunchProfile,
  WorkstreamStatus,
} from "../lib/types";

export type WorkstreamEventInput = {
  kind: WorkstreamEventKind;
  label: string;
  detail?: string;
  status?: WorkstreamStatus;
};

export function launchModeForAgent(
  label: string,
  fallback: string,
  launchProfile: WorkstreamLaunchProfile,
) {
  return launchProfile === "headless"
    ? `${label} headless status stream`
    : fallback;
}

export function createWorkstreamEvent(input: WorkstreamEventInput): WorkstreamEvent {
  return {
    id: crypto.randomUUID(),
    at: Date.now(),
    ...input,
  };
}

export function appendWorkstreamEvent(
  events: WorkstreamEvent[] | undefined,
  input: WorkstreamEventInput,
) {
  return [...(events ?? []), createWorkstreamEvent(input)].slice(-12);
}

export function createAgentWorkstreamRunId(
  provider: AgentProvider,
  createdAt: number,
) {
  const suffix = crypto.randomUUID().slice(0, 6);
  return `${provider}-${createdAt.toString(36)}-${suffix}`;
}

export function recoveryReviewPriority(session: { lifecycle?: string }) {
  switch (session.lifecycle) {
    case "recoverable":
      return 3;
    case "unknown":
      return 2;
    case "backup-only":
      return 1;
    case "intentional-kill":
    default:
      return 0;
  }
}
