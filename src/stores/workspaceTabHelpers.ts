import type { AgentProvider, Tab, WorkstreamLaunchProfile } from "../lib/types";
import { getProviderCommand } from "../lib/providerConfig.ts";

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

export function buildAgyStartupCommand(
  baseCommand: string,
  {
    model,
    effort,
    task,
    quoteFn,
  }: {
    model?: string;
    effort?: string;
    task?: string;
    quoteFn: (value: string) => string;
  },
): string {
  const trimmedBase = baseCommand.trim() || "agy";
  const args: string[] = [];
  if (model?.trim()) args.push(`--model ${quoteFn(model.trim())}`);
  if (effort?.trim()) args.push(`--effort ${quoteFn(effort.trim())}`);
  if (task?.trim()) args.push(`-i ${quoteFn(task)}`);
  const envPrefix = `TC_CONFIG_DIR="\${TC_CONFIG_DIR:-$HOME/.config/termcontrol}" MASTER_PLAN_HOME="\${MASTER_PLAN_HOME:-$HOME/.local/share/master-plan}"`;
  return args.length ? `${envPrefix} ${trimmedBase} ${args.join(" ")}` : `${envPrefix} ${trimmedBase}`;
}

export function startupCommandForAgent(
  provider: AgentProvider,
  command: string | undefined,
  launchProfile: WorkstreamLaunchProfile,
  mission: string,
  quoteFn: (value: string) => string,
) {
  if (provider === "agy") {
    const resolved = command?.trim() || getProviderCommand("agy");
    return buildAgyStartupCommand(resolved, {
      task: launchProfile === "terminal" ? undefined : mission,
      quoteFn,
    });
  }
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
