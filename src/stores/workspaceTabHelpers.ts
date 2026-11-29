import type { AgentProvider, Tab, WorkstreamLaunchProfile } from "../lib/types";

export interface ClosedRestoreTargetShape {
  cwd: string;
  title?: string;
  providerName?: string;
}

export function restoreTargetForTab(
  tab: Tab,
  liveCwds: Record<string, string> = {},
): ClosedRestoreTargetShape | null {
  const cwd =
    tab.initialCwd?.trim() ||
    tab.terminals
      .map((terminal) => liveCwds[terminal.id]?.trim())
      .find((candidate): candidate is string => Boolean(candidate));
  if (!cwd) return null;
  return {
    cwd,
    title: tab.title?.trim() || undefined,
    providerName: tab.restoreName?.trim() || undefined,
  };
}

export function startupCommandForAgent(
  provider: AgentProvider,
  command: string | undefined,
  launchProfile: WorkstreamLaunchProfile,
  mission: string,
  quoteFn: (value: string) => string,
) {
  if (!command) return undefined;
  if (launchProfile === "terminal") return command;
  const quotedMission = quoteFn(mission);
  if (command.includes("agent-provider-adapter.sh")) {
    return `${command} headless ${quotedMission}`;
  }
  if (provider === "codex") return `${command} exec --json ${quotedMission}`;
  if (provider === "claude") return `${command} -p --output-format=stream-json ${quotedMission}`;
  return `${command} ${quotedMission}`;
}
